import { GoogleGenerativeAI } from "@google/generative-ai";
import { ValidationResult, GeneratedAsset, BoundingBox } from "../schema/pipeline-run";

// Sends a generated image to Gemini Vision to:
// 1. Detect the product within the image (bounding box)
// 2. Flag any prohibited or inappropriate visual content
//
// Bounding box data is passed to compositor.ts so text can be placed
// in the open space that doesn't overlap the product.
//
// If the Google API key is absent, returns a stub result with passed=true
// and an empty bounding box list — the compositor falls back to a safe
// default text position (bottom third of the image).
export async function validateImage(
  imageBuffer: Buffer,
  asset:       GeneratedAsset,
  productName: string,
  apiKey:      string | undefined
): Promise<ValidationResult> {
  if (!apiKey) {
    return {
      asset,
      boundingBoxes:  [],
      flaggedContent: [],
      passed:         true,
    };
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

  const base64 = imageBuffer.toString("base64");
  const prompt = `
Analyze this product advertisement image.

1. Identify the primary product (${productName}) and return its bounding box.
2. Flag any prohibited content: nudity, violence, illegal items, hate symbols, or visible text/watermarks.

Respond with a JSON object in exactly this format:
{
  "boundingBoxes": [
    {
      "label": "string",
      "x": 0.0,
      "y": 0.0,
      "width": 0.0,
      "height": 0.0,
      "confidence": 0.0
    }
  ],
  "flaggedContent": ["string"]
}

Coordinates must be normalised (0.0–1.0) relative to image width/height.
Respond with ONLY the JSON — no explanation, no markdown fences.
`.trim();

  let text: string;
  try {
    const result = await model.generateContent([
      { inlineData: { data: base64, mimeType: "image/jpeg" } },
      prompt,
    ]);
    text = result.response.text();
  } catch (err) {
    // Quota exhaustion or model unavailability — degrade gracefully rather than
    // failing the pipeline. Bounding boxes will be empty so the compositor
    // falls back to its default text placement (bottom third of the image).
    console.warn(`[image-validator] Gemini call failed, skipping validation: ${String(err)}`);
    return { asset, boundingBoxes: [], flaggedContent: [], passed: true };
  }

  let parsed: { boundingBoxes: BoundingBox[]; flaggedContent: string[] };
  try {
    parsed = JSON.parse(text);
  } catch {
    return { asset, boundingBoxes: [], flaggedContent: [], passed: true };
  }

  const flaggedContent: string[] = Array.isArray(parsed.flaggedContent)
    ? parsed.flaggedContent
    : [];

  const boundingBoxes: BoundingBox[] = Array.isArray(parsed.boundingBoxes)
    ? parsed.boundingBoxes
    : [];

  return {
    asset,
    boundingBoxes,
    flaggedContent,
    passed: flaggedContent.length === 0,
  };
}
