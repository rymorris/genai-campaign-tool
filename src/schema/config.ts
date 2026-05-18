import { z } from "zod";

// Aspect ratios the pipeline produces for every product.
// Width and height are the pixel dimensions used for image generation and compositing.
export const ASPECT_RATIOS = {
  "1:1":  { width: 1024, height: 1024 },
  "9:16": { width: 608,  height: 1080 },
  "16:9": { width: 1920, height: 1080 },
} as const;

export type AspectRatio = keyof typeof ASPECT_RATIOS;

// Words that will trigger an immediate halt in the legal check stage.
// The legal-check validator runs a fuzzy match against this list before
// escalating to the LLM for contextual violations.
export const PROHIBITED_WORDS: string[] = [
  "guaranteed",
  "cure",
  "miracle",
  "instant results",
  "100% effective",
  "clinically proven",
  "doctor approved",
  "free",
];

// Validated environment configuration loaded at startup.
// Zod coerces the raw process.env strings and provides readable errors
// for any missing required keys before the pipeline begins.
export const ConfigSchema = z.object({
  // Adobe Firefly — optional; pipeline falls back to DALL-E when absent
  fireflyClientId:     z.string().optional(),
  fireflyClientSecret: z.string().optional(),

  // Anthropic Claude — required for prompt engineering and legal checks
  anthropicApiKey: z.string().min(1, "ANTHROPIC_API_KEY is required"),

  // OpenAI — required as Firefly fallback for image generation and outpainting
  openaiApiKey: z.string().min(1, "OPENAI_API_KEY is required"),

  // Google Gemini — required for image understanding and bounding box detection
  googleApiKey: z.string().min(1, "GOOGLE_API_KEY is required"),

  // Brand configuration — optional; brand compliance checks are skipped when absent
  brandPrimaryColor:   z.string().default("#000000"),
  brandSecondaryColor: z.string().default("#FFFFFF"),
  brandLogoPath:       z.string().optional(),

  // Runtime paths — supplied by the CLI, not the .env file
  assetsDir: z.string(),
  outputDir: z.string(),
});

export type Config = z.infer<typeof ConfigSchema>;

// Maps raw process.env keys to the camelCase Config fields and parses them.
// Throws a ZodError with readable messages if any required key is missing.
export function loadConfig(assetsDir: string, outputDir: string): Config {
  return ConfigSchema.parse({
    fireflyClientId:     process.env.FIREFLY_CLIENT_ID,
    fireflyClientSecret: process.env.FIREFLY_CLIENT_SECRET,
    anthropicApiKey:     process.env.ANTHROPIC_API_KEY,
    openaiApiKey:        process.env.OPENAI_API_KEY,
    googleApiKey:        process.env.GOOGLE_API_KEY,
    brandPrimaryColor:   process.env.BRAND_PRIMARY_COLOR,
    brandSecondaryColor: process.env.BRAND_SECONDARY_COLOR,
    brandLogoPath:       process.env.BRAND_LOGO_PATH,
    assetsDir,
    outputDir,
  });
}
