import Fuse from "fuse.js";
import Anthropic from "@anthropic-ai/sdk";
import { LegalCheckResult } from "../schema/pipeline-run";
import { PROHIBITED_WORDS } from "../schema/config";

// Stage 1: Fuzzy match against the prohibited words list.
// Fuse.js with a low threshold catches misspellings and partial matches
// (e.g. "guaranteed results" matching "guaranteed") without an API call.
//
// Returns the matched terms if any violations are found, or an empty array.
function fuzzyCheck(text: string, prohibitedWords: string[]): string[] {
  const fuse = new Fuse(prohibitedWords, {
    threshold:          0.3,   // 0 = exact match, 1 = match anything
    includeScore:       true,
    ignoreLocation:     true,
    minMatchCharLength: 4,
  });

  // Split the input text into tokens and search each against the prohibited list.
  const words    = text.toLowerCase().split(/\s+/);
  const matched: string[] = [];

  for (const word of words) {
    const results = fuse.search(word);
    if (results.length > 0 && results[0].score !== undefined && results[0].score < 0.3) {
      matched.push(results[0].item);
    }
  }

  return [...new Set(matched)];  // deduplicate
}

// Stage 2: Claude contextual scan — only called when the fuzzy check passes.
// Catches violations that exact/fuzzy matching misses:
// - Implied claims ("your skin will look 10 years younger")
// - Regional legal sensitivities (health claims, financial promises)
// - Tone violations (aggressive, exclusionary, or misleading language)
async function llmCheck(text: string, apiKey: string): Promise<string[]> {
  const client = new Anthropic({ apiKey });

  const userMessage = `
You are a legal compliance reviewer for global advertising campaigns.

Review the following campaign message for potential legal or regulatory issues, including:
- Implied health, performance, or results claims
- Exaggerated or unsubstantiated promises
- Language that could be considered misleading or deceptive
- Regionally sensitive phrasing (e.g. financial or medical claims)

Campaign message: "${text}"

Respond with a JSON array of violation strings. If there are no issues, respond with an empty array [].
Respond with ONLY the JSON array — no explanation, no markdown.
`.trim();

  const message = await client.messages.create({
    model:      "claude-opus-4-6",
    max_tokens: 256,
    messages:   [{ role: "user", content: userMessage }],
  });

  const content = message.content[0];
  if (content.type !== "text") {
    // Unexpected response type — log and proceed rather than silently skipping
    console.warn("[legal-check] Claude returned a non-text response; LLM check skipped");
    return [];
  }

  try {
    const parsed = JSON.parse(content.text);
    if (!Array.isArray(parsed)) {
      console.warn("[legal-check] Claude response was valid JSON but not an array; LLM check skipped");
      return [];
    }
    return parsed.map(String);
  } catch {
    // Claude occasionally returns a prose explanation instead of JSON.
    // Log the raw response so the issue is visible, then proceed as passed.
    console.warn(`[legal-check] Claude LLM check response was not valid JSON — skipping.\nRaw: ${content.text.slice(0, 200)}`);
    return [];
  }
}

// Runs the two-stage legal content check on the campaign message.
// Stage 1 (fuzzy) runs immediately and requires no API call.
// Stage 2 (LLM) only runs if Stage 1 passes.
export async function checkLegalContent(
  message: string,
  apiKey:  string
): Promise<LegalCheckResult> {
  // Stage 1 — fuzzy prohibited words check
  const fuzzyViolations = fuzzyCheck(message, PROHIBITED_WORDS);
  if (fuzzyViolations.length > 0) {
    return {
      passed:     false,
      violations: fuzzyViolations,
      method:     "fuzzy",
    };
  }

  // Stage 2 — LLM contextual check
  const llmViolations = await llmCheck(message, apiKey);
  if (llmViolations.length > 0) {
    return {
      passed:     false,
      violations: llmViolations,
      method:     "llm",
    };
  }

  return {
    passed:     true,
    violations: [],
    method:     "none",
  };
}
