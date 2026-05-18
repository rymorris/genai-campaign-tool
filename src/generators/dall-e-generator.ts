import OpenAI from "openai";
import { ImageGenerator } from "./image-generator.interface";

// DALL-E 3 implementation of the ImageGenerator strategy.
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

  // Generates a 1:1 base image using DALL-E 3.
  // DALL-E 3 only supports square (1024x1024), portrait (1024x1792),
  // and landscape (1792x1024) sizes — width/height are snapped to the
  // nearest supported size so the caller does not need to know this.
  async generate(prompt: string, width: number, height: number): Promise<Buffer> {
    const size = this.snapToSupportedSize(width, height);

    const response = await this.client.images.generate({
      model:          "dall-e-3",
      prompt:         `${prompt}. Important: no text, letters, words, or typography in the image.`,
      n:              1,
      size,
      response_format: "b64_json",
    });

    const b64 = response.data?.[0]?.b64_json;
    if (!b64) {
      throw new Error(
        `DALL-E 3 generate (size: ${size}) returned no b64_json. ` +
        "Verify OPENAI_API_KEY is valid and the prompt does not violate content policy."
      );
    }

    return Buffer.from(b64, "base64");
  }

  // Sends a white-space-padded image to DALL-E for outpainting via the edits endpoint.
  // The mask marks the new canvas area (white space) as the region to fill.
  // Called by image-expander.ts when Firefly expand is unavailable.
  //
  // Note: the edits endpoint uses DALL-E 2, which only supports square sizes
  // (256x256, 512x512, 1024x1024). The padded image is resized to 1024x1024
  // before sending; the caller is responsible for any final resize afterward.
  async outpaint(
    paddedImageBuffer: Buffer,
    maskBuffer:        Buffer,
    prompt:            string,
    _width:            number,
    _height:           number
  ): Promise<Buffer> {
    const imageFile = await OpenAI.toFile(paddedImageBuffer, "image.png", { type: "image/png" });
    const maskFile  = await OpenAI.toFile(maskBuffer,        "mask.png",  { type: "image/png" });

    const response = await this.client.images.edit({
      model:  "dall-e-2",  // edits endpoint is DALL-E 2
      image:  imageFile,
      mask:   maskFile,
      prompt: `${prompt}. Seamlessly extend the background to fill the empty area. No text or typography.`,
      n:      1,
      size:   "1024x1024",
      response_format: "b64_json",
    });

    const b64 = response.data?.[0]?.b64_json;
    if (!b64) {
      throw new Error(
        "DALL-E 2 edit (outpaint) returned no b64_json. " +
        "Ensure the image and mask are valid PNG files with alpha channel and are exactly 1024×1024 pixels."
      );
    }

    return Buffer.from(b64, "base64");
  }

  // DALL-E only accepts three fixed sizes. This snaps width x height to the closest one.
  private snapToSupportedSize(
    width:  number,
    height: number
  ): "1024x1024" | "1024x1792" | "1792x1024" {
    const ratio = width / height;
    if (ratio > 1.2)  return "1792x1024";  // landscape
    if (ratio < 0.8)  return "1024x1792";  // portrait
    return "1024x1024";                     // square
  }
}
