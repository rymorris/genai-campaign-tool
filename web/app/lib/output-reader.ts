import fs from "fs";
import path from "path";

// The output/ directory is one level above the web/ directory.
const BASE_OUTPUT_DIR = path.resolve(process.cwd(), "..", "output");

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

export interface RunSummary {
  runId:    string;
  report:   RunReport;
  products: string[];
}

// Returns the most recent timestamped run directory (the one with the newest name
// that also contains a run_report.json). ISO timestamp names sort lexicographically.
function getLatestRunDir(): string | null {
  if (!fs.existsSync(BASE_OUTPUT_DIR)) return null;
  const dirs = fs.readdirSync(BASE_OUTPUT_DIR)
    .filter((n) => {
      const p = path.join(BASE_OUTPUT_DIR, n);
      return fs.statSync(p).isDirectory() &&
             fs.existsSync(path.join(p, "run_report.json"));
    })
    .sort()
    .reverse();
  return dirs.length ? path.join(BASE_OUTPUT_DIR, dirs[0]) : null;
}

function resolveRunDir(runId?: string): string | null {
  if (runId) {
    const p = path.join(BASE_OUTPUT_DIR, runId);
    return fs.existsSync(p) ? p : null;
  }
  return getLatestRunDir();
}

function listProductsInDir(runDir: string): string[] {
  return fs.readdirSync(runDir).filter((name) => {
    const p = path.join(runDir, name);
    return fs.statSync(p).isDirectory() &&
           fs.existsSync(path.join(p, "manifest.json"));
  });
}

// Returns all run summaries sorted newest-first.
export function listAllRuns(): RunSummary[] {
  if (!fs.existsSync(BASE_OUTPUT_DIR)) return [];
  return fs.readdirSync(BASE_OUTPUT_DIR)
    .filter((n) => {
      const p = path.join(BASE_OUTPUT_DIR, n);
      return fs.statSync(p).isDirectory() &&
             fs.existsSync(path.join(p, "run_report.json"));
    })
    .sort()
    .reverse()
    .map((runId) => {
      const runDir = path.join(BASE_OUTPUT_DIR, runId);
      const report = JSON.parse(
        fs.readFileSync(path.join(runDir, "run_report.json"), "utf-8")
      ) as RunReport;
      return { runId, report, products: listProductsInDir(runDir) };
    });
}

// Reads run_report.json from the latest run directory.
// Returns null if no runs exist yet.
export function readRunReport(): RunReport | null {
  const runDir = getLatestRunDir();
  if (!runDir) return null;
  return JSON.parse(fs.readFileSync(path.join(runDir, "run_report.json"), "utf-8")) as RunReport;
}

// Returns a list of product IDs from the latest run that have a manifest.
export function listProducts(): string[] {
  const runDir = getLatestRunDir();
  if (!runDir) return [];
  return listProductsInDir(runDir);
}

// Reads the manifest and finds all generated final.jpg files for a product.
// If runId is provided, reads from that specific run; otherwise uses the latest run.
// Returns relative paths (including the run ID segment) suitable for use in the /api/image route.
export function readProductCreatives(productId: string, runId?: string): ProductCreatives | null {
  const runDir = resolveRunDir(runId);
  if (!runDir) return null;

  const productDir   = path.join(runDir, productId);
  const manifestPath = path.join(productDir, "manifest.json");

  if (!fs.existsSync(manifestPath)) return null;

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as ProductManifest;
  const ratios:   { ratio: string; locale: string; relativePath: string }[] = [];

  if (!fs.existsSync(productDir)) return { manifest, ratios };

  for (const locale of fs.readdirSync(productDir)) {
    const localeDir = path.join(productDir, locale);
    if (!fs.statSync(localeDir).isDirectory()) continue;

    for (const ratioDir of fs.readdirSync(localeDir)) {
      const finalPath = path.join(localeDir, ratioDir, "final.jpg");
      if (fs.existsSync(finalPath)) {
        ratios.push({
          ratio:        ratioDir.replace("x", ":"),
          locale,
          relativePath: path.relative(BASE_OUTPUT_DIR, finalPath),
        });
      }
    }
  }

  return { manifest, ratios };
}

// Returns the absolute filesystem path for an image given its relative path.
// Used by the /api/image route to serve files from disk.
export function resolveImagePath(relativePath: string): string {
  const resolved = path.resolve(BASE_OUTPUT_DIR, relativePath);
  if (!resolved.startsWith(BASE_OUTPUT_DIR + path.sep)) {
    throw new Error("Invalid image path: attempted directory traversal");
  }
  return resolved;
}
