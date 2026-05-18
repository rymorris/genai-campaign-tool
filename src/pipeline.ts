import fs from "fs";
import path from "path";
import { CampaignBrief, Product } from "./schema/campaign-brief";
import { Config, ASPECT_RATIOS, AspectRatio } from "./schema/config";
import { GeneratedAsset } from "./schema/pipeline-run";
import { RunLogger } from "./reporter";
import { buildPrompt } from "./generators/prompt-builder";
import { ImageGenerator } from "./generators/image-generator.interface";
import { FireflyGenerator, FireflyAuthError } from "./generators/firefly-generator";
import { DallEGenerator } from "./generators/dall-e-generator";
import { expandToRatios } from "./image-expander";
import { validateImage } from "./validators/image-validator";
import { compose } from "./compositor";
import { checkBrandCompliance } from "./validators/brand-compliance";
import { checkLegalContent } from "./validators/legal-check";

export interface PipelineOptions {
  skipExpand:   boolean;
  skipValidate: boolean;
}

// Selects the image generator based on available credentials.
// FireflyGenerator is instantiated only when both client ID and secret are present.
// All other cases fall back to DALL-E.
function selectGenerator(config: Config): { generator: ImageGenerator; firefly: FireflyGenerator | null } {
  if (config.fireflyClientId && config.fireflyClientSecret) {
    const firefly = new FireflyGenerator(config);
    return { generator: firefly, firefly };
  }
  return { generator: new DallEGenerator(config.openaiApiKey), firefly: null };
}

// Walks the assets directory and maps product IDs to existing image files.
// Matching is done by filename stem (e.g. "hydro-boost-serum.jpg" → product id "hydro-boost-serum").
function resolveExistingAssets(products: Product[], assetsDir: string): Map<string, string> {
  const assetMap = new Map<string, string>();
  if (!fs.existsSync(assetsDir)) return assetMap;

  const files = fs.readdirSync(assetsDir);
  for (const product of products) {
    const match = files.find((f) => path.parse(f).name === product.id);
    if (match) {
      assetMap.set(product.id, path.join(assetsDir, match));
    }
  }
  return assetMap;
}

// Saves a composited image buffer to the organized output directory structure:
// output/{productId}/{locale}/{ratio}/final.jpg
function saveOutput(
  buffer:    Buffer,
  productId: string,
  locale:    string,
  ratio:     AspectRatio,
  outputDir: string
): string {
  const ratioDir = ratio.replace(":", "x");  // "1:1" → "1x1" for filesystem safety
  const dir      = path.join(outputDir, productId, locale, ratioDir);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, "final.jpg");
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

// Main pipeline entry point — called from index.ts after brief and config are loaded.
// Steps execute in strict sequence: each stage produces output that feeds the next.
export async function run(
  brief:     CampaignBrief,
  config:    Config,
  briefPath: string,
  opts:      PipelineOptions
): Promise<void> {
  const logger    = new RunLogger();
  const startTime = Date.now();

  logger.info("Pipeline started", { briefPath, products: brief.products.map((p) => p.id) });

  // --- Stage 1: Legal content check on campaign message ---
  // This runs before any API calls. A fuzzy pre-check catches obvious violations
  // locally; the LLM check only runs if the fuzzy check passes.
  logger.info("Running legal content check on campaign message");
  const legalResult = await checkLegalContent(brief.message, config.anthropicApiKey);
  if (!legalResult.passed) {
    throw new Error(
      `Campaign message failed legal check (method: ${legalResult.method}):\n` +
      legalResult.violations.map((v) => `  • ${v}`).join("\n")
    );
  }
  logger.info("Legal check passed", { method: legalResult.method });

  // --- Stage 2: Resolve existing assets ---
  const assetMap = resolveExistingAssets(brief.products, config.assetsDir);
  logger.info(`Found ${assetMap.size} existing assets`, { found: [...assetMap.keys()] });

  // --- Stage 3: Select image generator ---
  const { generator, firefly } = selectGenerator(config);
  if (!firefly) {
    logger.warn("Firefly credentials not configured — using DALL-E 3 as primary generator");
  }
  logger.info(`Using image generator: ${generator.name}`);

  const dalle = new DallEGenerator(config.openaiApiKey);
  const productsProcessed: string[] = [];

  // --- Stage 4: Process each product ---
  for (const product of brief.products) {
    logger.info(`Processing product: ${product.name}`, { productId: product.id });

    // --- 4a: Build visual prompt via Claude ---
    logger.info("Building visual prompt via Claude", { productId: product.id });
    const prompt = await buildPrompt(product, brief, config.anthropicApiKey);
    logger.info("Visual prompt built", { productId: product.id, visualPrompt: prompt.visualPrompt });

    // --- 4b: Generate or reuse 1:1 base image ---
    let baseImageBuffer: Buffer;
    if (assetMap.has(product.id)) {
      const existingPath = assetMap.get(product.id)!;
      baseImageBuffer    = fs.readFileSync(existingPath);
      logger.recordAssetReused(product.id, "1:1");
    } else {
      logger.info("Generating base image", { productId: product.id, generator: generator.name });
      const { width, height } = ASPECT_RATIOS["1:1"];
      try {
        baseImageBuffer = await generator.generate(
          `${prompt.visualPrompt}. ${prompt.stylePrompt}`,
          width,
          height
        );
        logger.recordAssetGenerated(product.id, "1:1", generator.name);
      } catch (err) {
        // If the selected generator was Firefly and it throws an auth error mid-run,
        // fall back to DALL-E rather than failing the entire product.
        if (err instanceof FireflyAuthError) {
          logger.warn("Firefly failed mid-run, falling back to DALL-E for this product");
          baseImageBuffer = await dalle.generate(`${prompt.visualPrompt}. ${prompt.stylePrompt}`, width, height);
          logger.recordAssetGenerated(product.id, "1:1", "dall-e");
        } else {
          logger.recordAssetFailed(product.id, "1:1", String(err));
          continue;  // skip this product; pipeline continues with the next one
        }
      }
    }

    // --- 4c: Expand to all aspect ratios ---
    let ratioBuffers: Record<AspectRatio, Buffer>;
    if (opts.skipExpand) {
      ratioBuffers = { "1:1": baseImageBuffer, "9:16": baseImageBuffer, "16:9": baseImageBuffer };
    } else {
      logger.info("Expanding to all aspect ratios", { productId: product.id });
      ratioBuffers = await expandToRatios(
        baseImageBuffer,
        prompt.visualPrompt,
        firefly,
        dalle,
        logger
      );
    }

    // --- 4d: Validate, composite, and export each ratio ---
    for (const [ratio, imageBuffer] of Object.entries(ratioBuffers) as [AspectRatio, Buffer][]) {
      // Build a GeneratedAsset record for this ratio
      const asset: GeneratedAsset = {
        productId:  product.id,
        ratio,
        imagePath:  "in-memory",
        source:     assetMap.has(product.id) ? "existing" : generator.name as GeneratedAsset["source"],
        promptUsed: `${prompt.visualPrompt}. ${prompt.stylePrompt}`,
      };

      // Validate with Gemini Vision (optional — skipped with --no-validate)
      let boundingBoxes: import("./schema/pipeline-run").BoundingBox[] = [];
      if (!opts.skipValidate) {
        logger.info(`Validating ${ratio} image via Gemini Vision`, { productId: product.id });
        const validation = await validateImage(imageBuffer, asset, product.name, config.googleApiKey);
        if (!validation.passed) {
          logger.warn(`Validation failed for ${product.id} ${ratio}`, {
            flagged: validation.flaggedContent,
          });
          continue;  // skip compositing for this ratio; continue with the next
        }
        boundingBoxes = validation.boundingBoxes;
      }

      // Composite text and logo onto the image
      logger.info(`Compositing ${ratio} image`, { productId: product.id });
      const composited = await compose({
        imageBuffer,
        message:             brief.message,
        productName:         product.name,
        boundingBoxes,
        logoPath:            config.brandLogoPath,
        brandPrimaryColor:   config.brandPrimaryColor,
        brandSecondaryColor: config.brandSecondaryColor,
      });

      // Brand compliance check (warnings only — does not halt the pipeline)
      const compliance = await checkBrandCompliance(
        composited,
        config.brandLogoPath,
        config.brandPrimaryColor,
        config.brandSecondaryColor
      );
      compliance.warnings.forEach((w) => logger.recordComplianceWarning(w));

      // Save final output
      const outputPath = saveOutput(composited, product.id, brief.locale, ratio, config.outputDir);
      logger.info(`Saved ${ratio} creative`, { productId: product.id, outputPath });
    }

    // Write a manifest for this product
    const manifestPath = path.join(config.outputDir, product.id, "manifest.json");
    fs.writeFileSync(manifestPath, JSON.stringify({
      productId:   product.id,
      productName: product.name,
      locale:      brief.locale,
      region:      brief.region,
      message:     brief.message,
      generatedAt: new Date().toISOString(),
      generator:   generator.name,
    }, null, 2));

    productsProcessed.push(product.id);
    logger.info(`Product complete: ${product.name}`, { productId: product.id });
  }

  // --- Stage 5: Write run report ---
  logger.writeReport(briefPath, productsProcessed, config.outputDir);
  logger.info("Pipeline complete", {
    durationMs: Date.now() - startTime,
    outputDir:  config.outputDir,
  });
}
