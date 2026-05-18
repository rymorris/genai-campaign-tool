import fs from "fs";
import path from "path";

// The output/ directory is one level above the web/ directory.
const OUTPUT_DIR = path.resolve(process.cwd(), "..", "output");

export interface RunReport {
  briefPath:           string;
  productsProcessed:   string[];
  assetsReused:        number;
  assetsGenerated:     number;
  assetsFailed:        string[];
  complianceWarnings:  string[];
  outputDir:           string;
  durationSeconds:     number;
  completedAt:         string;
}

export interface ProductManifest {
  productId:      string;
  productName:    string;
  locales:        string[];
  localizations?: Record<string, { localizedProductName: string; localizedMessage: string }>;
  region:         string;
  message:        string;
  generatedAt:    string;
  generator:      string;
}

export interface ProductCreatives {
  manifest: ProductManifest;
  ratios:   { ratio: string; locale: string; relativePath: string }[];
}

// Reads run_report.json from the output directory.
// Returns null if the file doesn't exist yet (pipeline hasn't run).
export function readRunReport(): RunReport | null {
  const reportPath = path.join(OUTPUT_DIR, "run_report.json");
  if (!fs.existsSync(reportPath)) return null;
  return JSON.parse(fs.readFileSync(reportPath, "utf-8")) as RunReport;
}

// Returns a list of product IDs that have an output folder with a manifest.
export function listProducts(): string[] {
  if (!fs.existsSync(OUTPUT_DIR)) return [];
  return fs.readdirSync(OUTPUT_DIR).filter((name) => {
    const manifestPath = path.join(OUTPUT_DIR, name, "manifest.json");
    return fs.statSync(path.join(OUTPUT_DIR, name)).isDirectory() &&
           fs.existsSync(manifestPath);
  });
}

// Reads the manifest and finds all generated final.jpg files for a product.
// Returns relative paths suitable for use in the /api/image route.
export function readProductCreatives(productId: string): ProductCreatives | null {
  const productDir   = path.join(OUTPUT_DIR, productId);
  const manifestPath = path.join(productDir, "manifest.json");

  if (!fs.existsSync(manifestPath)) return null;

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as ProductManifest;
  const ratios:   { ratio: string; relativePath: string }[] = [];

  // Walk locale → ratio directories looking for final.jpg
  if (!fs.existsSync(productDir)) return { manifest, ratios };

  for (const locale of fs.readdirSync(productDir)) {
    const localeDir = path.join(productDir, locale);
    if (!fs.statSync(localeDir).isDirectory()) continue;

    for (const ratioDir of fs.readdirSync(localeDir)) {
      const finalPath = path.join(localeDir, ratioDir, "final.jpg");
      if (fs.existsSync(finalPath)) {
        // Build a relative path like "hydro-boost-serum/en-US/1x1/final.jpg"
        ratios.push({
          ratio:        ratioDir.replace("x", ":"),  // "1x1" → "1:1" for display
          locale,
          relativePath: path.relative(OUTPUT_DIR, finalPath),
        });
      }
    }
  }

  return { manifest, ratios };
}

// Returns the absolute filesystem path for an image given its relative path.
// Used by the /api/image route to serve files from disk.
export function resolveImagePath(relativePath: string): string {
  // Prevent directory traversal — relativePath must stay within OUTPUT_DIR
  const resolved = path.resolve(OUTPUT_DIR, relativePath);
  if (!resolved.startsWith(OUTPUT_DIR)) {
    throw new Error("Invalid image path: attempted directory traversal");
  }
  return resolved;
}
