import Anthropic from "@anthropic-ai/sdk";
import { Product } from "../schema/campaign-brief";
import { CampaignBrief } from "../schema/campaign-brief";

export interface VisualPrompt {
  visualPrompt: string;  // Descriptive scene prompt for the image model
  stylePrompt:  string;  // Aesthetic modifiers (lighting, mood, technique)
}

// Calls Claude to convert product + brief context into a structured image-gen prompt.
// The system prompt explicitly forbids including any text, headlines, or taglines
// in the output — text is added at the compositing stage by compositor.ts.
export async function buildPrompt(
  product:  Product,
  brief:    CampaignBrief,
  apiKey:   string
): Promise<VisualPrompt> {
  const client = new Anthropic({ apiKey });

  const userMessage = `
Generate an image generation prompt for the following product and campaign context.

Product name: ${product.name}
Product description: ${product.description}
Target region: ${brief.region}
Target audience: ${brief.audience}
Brand tone: ${brief.brandTone}

CRITICAL RULES:
- Do NOT include any text, words, letters, headlines, taglines, or slogans in the prompts.
- Do NOT reference the campaign message ("${brief.message}") — that will be overlaid in post-production.
- The image must clearly feature the product as the hero subject.
- The visual should feel appropriate for ${brief.region} and resonate with: ${brief.audience}.

Respond with a JSON object containing exactly these two fields:
{
  "visualPrompt": "<scene description: subject, setting, composition, lighting>",
  "stylePrompt":  "<aesthetic modifiers: photography style, color palette, mood, quality>"
}

Respond with only the JSON — no explanation, no markdown fences.
`.trim();

  const message = await client.messages.create({
    model:      "claude-opus-4-6",
    max_tokens: 512,
    messages:   [{ role: "user", content: userMessage }],
  });

  const content = message.content[0];
  if (content.type !== "text") {
    throw new Error("Claude returned a non-text response for prompt building");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content.text);
  } catch {
    throw new Error(`Claude returned invalid JSON for prompt building: ${content.text}`);
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as Record<string, unknown>).visualPrompt !== "string" ||
    typeof (parsed as Record<string, unknown>).stylePrompt  !== "string"
  ) {
    throw new Error(`Claude response missing required fields: ${content.text}`);
  }

  return parsed as VisualPrompt;
}
