import "dotenv/config";
import { Command } from "commander";
import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import { CampaignBriefSchema } from "./schema/campaign-brief";
import { loadConfig } from "./schema/config";
import { run } from "./pipeline";

const program = new Command();

program
  .name("creative-pipeline")
  .description("GenAI creative automation pipeline for social ad campaigns")
  .version("1.0.0");

program
  .command("run")
  .description("Generate campaign creatives from a brief")
  .requiredOption("--brief <path>",  "Path to the campaign brief (JSON or YAML)")
  .option("--assets <path>",  "Directory containing existing product assets", "./input/assets")
  .option("--output <path>",  "Directory to write generated creatives",       "./output")
  .option("--dry-run",        "Validate inputs and print plan without calling any APIs", false)
  .option("--skip-expand",    "Only generate the 1:1 base image, skip ratio expansion", false)
  .option("--skip-validate",  "Skip the Gemini Vision validation step", false)
  .action(async (opts) => {
    // --- Load and validate the campaign brief ---
    const briefPath = path.resolve(opts.brief);
    if (!fs.existsSync(briefPath)) {
      console.error(`Brief not found: ${briefPath}`);
      process.exit(1);
    }

    const raw = fs.readFileSync(briefPath, "utf-8");
    // Try YAML first (js-yaml silently parses plain JSON too), then fall back
    // to strict JSON.parse so we get a clear syntax error for malformed files.
    let parsed: unknown;
    try {
      parsed = yaml.load(raw);
    } catch (yamlErr) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        console.error(`Brief file is not valid YAML or JSON.\n  YAML error: ${String(yamlErr)}`);
        process.exit(1);
      }
    }

    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      console.error(
        "Brief file must be a YAML/JSON object at the root level.\n" +
        `  Got: ${Array.isArray(parsed) ? "array" : typeof parsed}. ` +
        "Ensure the file starts with key-value pairs (e.g. 'products:', 'region:')."
      );
      process.exit(1);
    }

    const briefResult = CampaignBriefSchema.safeParse(parsed);
    if (!briefResult.success) {
      console.error("Invalid campaign brief:");
      briefResult.error.issues.forEach((issue) =>
        console.error(`  ${issue.path.join(".")} — ${issue.message}`)
      );
      process.exit(1);
    }

    const brief = briefResult.data;

    if (opts.dryRun) {
      console.log("\nDry run — brief is valid. Pipeline would process:\n");
      brief.products.forEach((p) =>
        console.log(`  • ${p.name} (${p.id})`)
      );
      console.log(`\n  Region:   ${brief.region}`);
      console.log(`  Locales:  ${brief.locales.join(", ")}`);
      console.log(`  Audience: ${brief.audience}`);
      console.log(`  Message:  "${brief.message}"\n`);
      console.log("No API calls made. Exiting.\n");
      process.exit(0);
    }

    // --- Load and validate environment config ---
    const assetsDir    = path.resolve(opts.assets);
    const baseOutputDir = path.resolve(opts.output);
    const runId        = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const outputDir    = path.join(baseOutputDir, runId);
    fs.mkdirSync(outputDir, { recursive: true });

    let config;
    try {
      config = loadConfig(assetsDir, outputDir);
    } catch (err: unknown) {
      console.error("Configuration error:");
      if (err && typeof err === "object" && "issues" in err) {
        const zodErr = err as { issues: Array<{ path: string[]; message: string }> };
        zodErr.issues.forEach((issue) =>
          console.error(`  ${issue.path.join(".")} — ${issue.message}`)
        );
      } else {
        console.error(err);
      }
      process.exit(1);
    }

    // --- Run the pipeline ---
    try {
      await run(brief, config, briefPath, {
        skipExpand:   opts.skipExpand,
        skipValidate: opts.skipValidate,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`\nPipeline failed: ${message}\n`);
      process.exit(1);
    }
  });

program.parse();
