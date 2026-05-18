import OpenAI from "openai";
import { ImageGenerator } from "./image-generator.interface";

// gpt-image-1-mini implementation of the ImageGenerator strategy.
// Used when Firefly credentials are absent (primary flow) or when the
// Firefly generator throws a FireflyAuthError during a run.
//
// Also provides an outpaint() method for expanding padded images —
// called by image-expander.ts as the Firefly expand fallback.
export class DallEGenerator implements ImageGenerator {
  readonly name = "dall-e";
  private readonly client: OpenAI;

  constructor(apiKey: string) {
    this.client = new OpenAI({ apiKey });
  }

  // Generates a 1:1 base image using gpt-image-1-mini.
  // Supported sizes: 1024x1024 (square), 1024x1536 (portrait), 1536x1024 (landscape).
  // width/height are snapped to the nearest supported size.
  async generate(prompt: string, width: number, height: number): Promise<Buffer> {
    const size = this.snapToSupportedSize(width, height);

    const response = await this.client.images.generate({
      model:  "gpt-image-1-mini",
      prompt: `${prompt}. Important: no text, letters, words, or typography in the image.`,
      n:      1,
      size,
    });

    const b64 = response.data?.[0]?.b64_json;
    if (!b64) {
      throw new Error(
        `gpt-image-1-mini generate (size: ${size}) returned no image data. ` +
        "Verify OPENAI_API_KEY is valid and the prompt does not violate content policy."
      );
    }

    return Buffer.from(b64, "base64");
  }

  // Sends a white-space-padded image to gpt-image-1-mini for outpainting via the edits endpoint.
  // The mask marks the new canvas area (white space) as the region to fill.
  // Called by image-expander.ts when Firefly expand is unavailable.
  async outpaint(
    paddedImageBuffer: Buffer,
    maskBuffer:        Buffer,
    prompt:            string,
    width:             number,
    height:            number
  ): Promise<Buffer> {
    const imageFile = await OpenAI.toFile(paddedImageBuffer, "image.png", { type: "image/png" });
    const maskFile  = await OpenAI.toFile(maskBuffer,        "mask.png",  { type: "image/png" });

    const response = await this.client.images.edit({
      model:  "gpt-image-1-mini",
      image:  imageFile,
      mask:   maskFile,
      prompt: `${prompt}. Seamlessly extend the background to fill the empty area. No text or typography.`,
      n:      1,
      size:   this.snapToSupportedSize(width, height),
    });

    const b64 = response.data?.[0]?.b64_json;
    if (!b64) {
      throw new Error(
        "DALL-E 2 edit (outpaint) returned no image data. " +
        "Ensure the image and mask are valid PNG files with alpha channel and are exactly 1024×1024 pixels."
      );
    }

    return Buffer.from(b64, "base64");
  }

  // gpt-image-1-mini accepts three fixed sizes. This snaps width x height to the closest one.
  private snapToSupportedSize(
    width:  number,
    height: number
  ): "1024x1024" | "1024x1536" | "1536x1024" {
    const ratio = width / height;
    if (ratio > 1.2)  return "1536x1024";  // landscape
    if (ratio < 0.8)  return "1024x1536";  // portrait
    return "1024x1024";                     // square
  }
}
