import fs from "fs";
import path from "path";
import OpenAI from "openai";
import { Product, CampaignBrief } from "./schema/campaign-brief";
import { LocalizedCopy } from "./schema/pipeline-run";

// Builds a locale-specific prohibited words list by translating the English base list
// and expanding it with contextual equivalents — idioms and regional phrases that carry
// the same misleading implications even without literal translation.
//
// Results are cached to {outputDir}/prohibited-words-{locale}.json so subsequent runs
// skip the API call if the file already exists.
//
// Note: Multilingual models (LLaMA 3, Mistral, Aya 23) are preferred for this task in
// production due to stronger cross-lingual transfer. gpt-4o-mini is used here for simplicity.
export async function buildLocalizedProhibitedWords(
  locale:    string,
  region:    string,
  audience:  string,
  baseWords: string[],
  apiKey:    string,
  outputDir: string
): Promise<string[]> {
  if (locale.startsWith("en")) return baseWords;

  const cacheFile = path.join(outputDir, `prohibited-words-${locale}.json`);
  if (fs.existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, "utf-8"));
      if (Array.isArray(cached)) return cached as string[];
    } catch {
      // corrupted cache — regenerate below
    }
  }

  const client = new OpenAI({ apiKey });

  const prompt = `
You are a legal compliance specialist for global advertising campaigns.

Given the following English prohibited advertising words, provide their equivalents for locale: ${locale}.

For each term, include:
1. Direct translations
2. Contextual equivalents — idioms, regional expressions, or phrases that carry the same misleading or unsubstantiated implication in ${locale}-speaking markets
3. Cultural variations specific to the region (${region}) and audience (${audience})

English prohibited words:
${baseWords.map((w) => `- ${w}`).join("\n")}

Respond with a flat JSON array of strings — all localized words and phrases to prohibit.
Respond with ONLY the JSON array — no explanation, no markdown.
`.trim();

  const completion = await client.chat.completions.create({
    model:      "gpt-4o-mini",
    max_tokens: 512,
    messages:   [{ role: "user", content: prompt }],
  });

  const content = completion.choices[0].message.content;
  if (content === null) {
    console.warn(`[localizer] OpenAI returned null for prohibited words (${locale}); using base list`);
    return baseWords;
  }

  let words: string[];
  try {
    const parsed = JSON.parse(content);
    if (!Array.isArray(parsed)) throw new Error("not an array");
    words = parsed.map(String);
  } catch {
    console.warn(`[localizer] Could not parse prohibited words for ${locale}; using base list\nRaw: ${content.slice(0, 200)}`);
    return baseWords;
  }

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(words, null, 2));
  return words;
}

// Generates locale-appropriate product name and campaign message.
// Uses an XML-structured prompt to bundle all campaign context clearly.
// Falls back to the original copy if the API call fails (handled by the caller).
//
// Note: Multilingual models (LLaMA 3, Mistral, Aya 23) are recommended for production.
export async function localizeProductCopy(
  product:         Product,
  brief:           CampaignBrief,
  locale:          string,
  prohibitedWords: string[],
  apiKey:          string
): Promise<LocalizedCopy> {
  const client = new OpenAI({ apiKey });

  const prohibitedBlock = prohibitedWords.length > 0
    ? `  <prohibited_words>\n${prohibitedWords.map((w) => `    <word>${w}</word>`).join("\n")}\n  </prohibited_words>`
    : "";

  const userMessage = `
<localization_request>
  <target_locale>${locale}</target_locale>
  <product>
    <name>${product.name}</name>
    <description>${product.description}</description>
  </product>
  <campaign>
    <region>${brief.region}</region>
    <audience>${brief.audience}</audience>
    <original_message>${brief.message}</original_message>
    <brand_tone>${brief.brandTone}</brand_tone>
  </campaign>
${prohibitedBlock}
</localization_request>

Localize the product name and campaign message for the target locale.
Adapt messaging and framing to resonate with local cultures, trends, and consumer preferences.
Avoid all prohibited words and their contextual equivalents.
Maintain the brand tone. Keep the campaign message concise (under 10 words).

Respond with a JSON object:
{
  "localizedProductName": "string",
  "localizedMessage": "string"
}
Respond with ONLY the JSON — no explanation, no markdown.
`.trim();

  const completion = await client.chat.completions.create({
    model:      "gpt-4o-mini",
    max_tokens: 256,
    messages:   [{ role: "user", content: userMessage }],
  });

  const content = completion.choices[0].message.content;
  if (content === null) {
    throw new Error(`OpenAI returned null for copy localization (${locale})`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(`OpenAI returned invalid JSON for copy localization (${locale}): ${content}`);
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as Record<string, unknown>).localizedProductName !== "string" ||
    typeof (parsed as Record<string, unknown>).localizedMessage     !== "string"
  ) {
    throw new Error(`Copy localization response missing required fields (${locale}): ${content}`);
  }

  return parsed as LocalizedCopy;
}

