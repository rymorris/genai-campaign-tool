import { z } from "zod";

// A single product included in the campaign brief.
// The `id` field is used as the folder name in the output directory,
// so it should be a URL-safe slug (e.g. "hydro-boost-serum").
export const ProductSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9-]+$/, "Product id must be a lowercase slug (e.g. 'hydro-boost-serum')"),
  name: z.string().min(1, "Product name is required"),
  description: z.string().min(1, "Product description is required"),
});

export type Product = z.infer<typeof ProductSchema>;

// The top-level input provided by the campaign team.
// Parsed from a JSON or YAML file and validated before any API calls are made.
export const CampaignBriefSchema = z.object({
  products: z
    .array(ProductSchema)
    .min(2, "Brief must include at least 2 products"),
  region: z.string().min(1, "Target region is required"),
  locales: z.array(z.string().min(1)).min(1, "At least one locale is required").default(["en-US"]),
  audience: z.string().min(1, "Target audience description is required"),
  message: z.string().min(1, "Campaign message is required"),
  brandTone: z.string().default("professional and approachable"),
});

export type CampaignBrief = z.infer<typeof CampaignBriefSchema>;
