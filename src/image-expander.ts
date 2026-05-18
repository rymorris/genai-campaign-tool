import sharp from "sharp";
import { FireflyGenerator, FireflyAuthError } from "./generators/firefly-generator";
import { DallEGenerator } from "./generators/dall-e-generator";
import { ASPECT_RATIOS, AspectRatio } from "./schema/config";
import { RunLogger } from "./reporter";

// Produces all three aspect ratios from the 1:1 base image.
//
// For each non-square ratio the expansion strategy is:
//   1. Try Firefly expand (outpaints intelligently from the original square)
//   2. Fall back to: pad canvas with white space in ONE direction → DALL-E outpaint
//
// Why one direction only?
//   Adding white space on a single side (left for 16:9, top for 9:16) keeps
//   the product composition intact and gives the outpainting model a clean,
//   unambiguous region to fill — no guessing which edges are "new".
export async function expandToRatios(
  baseImageBuffer: Buffer,
  visualPrompt:    string,
  firefly:         FireflyGenerator | null,
  dalle:           DallEGenerator,
  logger:          RunLogger
): Promise<Record<AspectRatio, Buffer>> {
  const base = baseImageBuffer;
  const result: Partial<Record<AspectRatio, Buffer>> = {};

  for (const [ratioKey, dims] of Object.entries(ASPECT_RATIOS) as [AspectRatio, { width: number; height: number }][]) {
    if (ratioKey === "1:1") {
      // Resize the 1:1 base to the exact square dimensions if needed.
      result["1:1"] = await sharp(base)
        .resize(dims.width, dims.height, { fit: "cover" })
        .jpeg({ quality: 90 })
        .toBuffer();
      continue;
    }

    result[ratioKey] = await expandSingleRatio(
      base,
      ratioKey,
      dims,
      visualPrompt,
      firefly,
      dalle,
      logger
    );
  }

  return result as Record<AspectRatio, Buffer>;
}

async function expandSingleRatio(
  base:         Buffer,
  ratioKey:     AspectRatio,
  dims:         { width: number; height: number },
  visualPrompt: string,
  firefly:      FireflyGenerator | null,
  dalle:        DallEGenerator,
  logger:       RunLogger
): Promise<Buffer> {
  // Strategy 1: Firefly expand
  if (firefly) {
    try {
      logger.info(`Expanding to ${ratioKey} via Firefly`);
      return await firefly.expand(base, dims.width, dims.height);
    } catch (err) {
      if (err instanceof FireflyAuthError) {
        logger.warn("Firefly expand unavailable, falling back to DALL-E outpaint");
      } else {
        logger.warn(`Firefly expand failed, falling back to DALL-E outpaint: ${String(err)}`);
      }
    }
  }

  // Strategy 2: Pad canvas with white space → DALL-E outpaint
  // White space is added in ONE direction only:
  //   16:9 (landscape) — extend to the left  (product stays right-anchored)
  //   9:16 (portrait)  — extend above        (product stays bottom-anchored)
  logger.info(`Expanding to ${ratioKey} via DALL-E outpaint`);
  return await padAndOutpaint(base, ratioKey, dims, visualPrompt, dalle);
}

async function padAndOutpaint(
  base:         Buffer,
  ratioKey:     AspectRatio,
  dims:         { width: number; height: number },
  visualPrompt: string,
  dalle:        DallEGenerator
): Promise<Buffer> {
  const { width: targetW, height: targetH } = dims;

  // Resize the 1:1 base image to fill one dimension of the target canvas.
  // For landscape (16:9): constrain by height so the image is as tall as the canvas.
  //   → A 1024×1024 source at targetH=1080 becomes 1080×1080, padded left by 840px.
  // For portrait (9:16): constrain by width so the image is as wide as the canvas.
  //   → A 1024×1024 source at targetW=608 becomes 608×608, padded above by 472px.
  const resized = await sharp(base)
    .resize(
      ratioKey === "9:16" ? targetW   : undefined,  // portrait: fix width
      ratioKey === "16:9" ? targetH   : undefined,  // landscape: fix height
      { fit: "inside" }
    )
    .toBuffer();

  const resizedMeta = await sharp(resized).metadata();
  const resizedW    = resizedMeta.width  ?? 1024;
  const resizedH    = resizedMeta.height ?? 1024;

  // Determine padding offset: left-pad for landscape, top-pad for portrait.
  const left = ratioKey === "16:9" ? targetW - resizedW : 0;
  const top  = ratioKey === "9:16" ? targetH - resizedH : 0;

  // Build the padded image (white background + original image offset to one side).
  const paddedImage = await sharp({
    create: {
      width:      targetW,
      height:     targetH,
      channels:   3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .composite([{ input: resized, left, top }])
    .png()
    .toBuffer();

  // Build a mask: white (255) where we want DALL-E to fill, black (0) where we want to keep.
  const maskData = Buffer.alloc(targetW * targetH * 4);
  for (let y = 0; y < targetH; y++) {
    for (let x = 0; x < targetW; x++) {
      const idx   = (y * targetW + x) * 4;
      const inNew = x < left || y < top;  // true = new white-space area
      maskData[idx]     = 0;
      maskData[idx + 1] = 0;
      maskData[idx + 2] = 0;
      maskData[idx + 3] = inNew ? 0 : 255;  // transparent = fill here, opaque = keep
    }
  }

  const maskBuffer = await sharp(maskData, {
    raw: { width: targetW, height: targetH, channels: 4 },
  })
    .png()
    .toBuffer();

  // DALL-E 2 edits only supports 1024×1024. The padded image and mask are
  // scaled to 1024×1024 before sending; the caller receives a square output
  // which should be resized to the true target dimensions if needed for production.
  const squarePadded = await sharp(paddedImage).resize(1024, 1024).png().toBuffer();
  const squareMask   = await sharp(maskBuffer).resize(1024, 1024).png().toBuffer();

  return dalle.outpaint(squarePadded, squareMask, visualPrompt, 1024, 1024);
}
