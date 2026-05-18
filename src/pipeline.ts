import fs from "fs";
import path from "path";
import { CampaignBrief, Product } from "./schema/campaign-brief";
import { Config, ASPECT_RATIOS, AspectRatio, PROHIBITED_WORDS } from "./schema/config";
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
import { buildLocalizedProhibitedWords, localizeProductCopy } from "./localizer";
import { LocalizedCopy } from "./schema/pipeline-run";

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

  // --- Stage 1: Build localized prohibited words per locale ---
  // English locales reuse the base list. All others are translated + expanded
  // via LLM and cached to disk for subsequent runs.
  // Legal content checks run per-locale after copy is localized (stage 4b.5).
  const localizedProhibitedWords = new Map<string, string[]>();
  for (const locale of brief.locales) {
    if (locale.startsWith("en")) {
      localizedProhibitedWords.set(locale, PROHIBITED_WORDS);
    } else {
      logger.info(`Building localized prohibited words for ${locale}`);
      const words = await buildLocalizedProhibitedWords(
        locale, brief.region, brief.audience, PROHIBITED_WORDS, config.openaiApiKey, config.outputDir
      );
      localizedProhibitedWords.set(locale, words);
      logger.info(`Localized prohibited words built`, { locale, count: words.length });
    }
  }

  // --- Stage 2: Resolve existing assets ---
  const assetMap = resolveExistingAssets(brief.products, config.assetsDir);
  logger.info(`Found ${assetMap.size} existing assets`, { found: [...assetMap.keys()] });

  // --- Stage 3: Select image generator ---
  const { generator, firefly } = selectGenerator(config);
  if (!firefly) {
    logger.warn("Firefly credentials not configured — using DALL-E 3 as primary generator");
  }
  if (!config.googleApiKey) {
    logger.warn("GOOGLE_API_KEY not configured — image validation and bounding boxes will be skipped");
  }
  logger.info(`Using image generator: ${generator.name}`);

  const dalle = new DallEGenerator(config.openaiApiKey);
  const productsProcessed: string[] = [];

  // --- Stage 4: Process each product ---
  for (const product of brief.products) {
    logger.info(`Processing product: ${product.name}`, { productId: product.id });

    // --- 4a: Build visual prompt via GPT-4o ---
    logger.info("Building visual prompt via GPT-4o mini", { productId: product.id });
    const prompt = await buildPrompt(product, brief, config.openaiApiKey);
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

      // Persist the newly generated base image to the assets directory.
      // If a later stage fails this run, the next run will find it here and skip regeneration.
      fs.mkdirSync(config.assetsDir, { recursive: true });
      const cachedAssetPath = path.join(config.assetsDir, `${product.id}.jpg`);
      fs.writeFileSync(cachedAssetPath, baseImageBuffer);
      logger.info(`Base image cached to assets`, { productId: product.id, path: cachedAssetPath });
    }

    // --- 4b.5: Localize copy for each locale ---
    const localizedCopies = new Map<string, LocalizedCopy>();
    for (const locale of brief.locales) {
      logger.info(`Localizing copy for ${locale}`, { productId: product.id });
      try {
        const copy = await localizeProductCopy(
          product, brief, locale,
          localizedProhibitedWords.get(locale) ?? PROHIBITED_WORDS,
          config.openaiApiKey
        );
        logger.info(`Copy localized`, { productId: product.id, locale, message: copy.localizedMessage });

        const legalResult = await checkLegalContent(
          copy.localizedMessage,
          config.openaiApiKey,
          localizedProhibitedWords.get(locale) ?? PROHIBITED_WORDS
        );
        if (!legalResult.passed) {
          logger.recordLocalizationError(product.id, locale, legalResult.violations);
          logger.warn(`Legal check failed for ${locale} copy — falling back to original`, { productId: product.id, method: legalResult.method });
          localizedCopies.set(locale, { localizedProductName: product.name, localizedMessage: brief.message });
        } else {
          logger.info(`Legal check passed for ${locale} copy`, { productId: product.id, method: legalResult.method });
          localizedCopies.set(locale, copy);
        }
      } catch (err) {
        logger.error(`Copy localization failed for ${locale} — using original`, { productId: product.id, reason: String(err) });
        localizedCopies.set(locale, { localizedProductName: product.name, localizedMessage: brief.message });
      }
    }

    // --- 4c: Expand to all aspect ratios ---
    let ratioBuffers: Record<AspectRatio, Buffer>;
    if (opts.skipExpand) {
      ratioBuffers = { "1:1": baseImageBuffer, "9:16": baseImageBuffer, "16:9": baseImageBuffer };
    } else {
      logger.info("Expanding to all aspect ratios", { productId: product.id });
      try {
        ratioBuffers = await expandToRatios(
          baseImageBuffer,
          prompt.visualPrompt,
          firefly,
          dalle,
          logger
        );
      } catch (err) {
        logger.recordAssetFailed(product.id, "expand", String(err));
        continue;  // base image already saved to assets; skip outputs for this product
      }
    }

    // --- 4d: Validate, composite, and export each ratio × locale ---
    for (const [ratio, imageBuffer] of Object.entries(ratioBuffers) as [AspectRatio, Buffer][]) {
      // Build a GeneratedAsset record for this ratio
      const asset: GeneratedAsset = {
        productId:  product.id,
        ratio,
        imagePath:  "in-memory",
        source:     assetMap.has(product.id) ? "existing" : generator.name as GeneratedAsset["source"],
        promptUsed: `${prompt.visualPrompt}. ${prompt.stylePrompt}`,
      };

      // Validate once per ratio — bounding boxes are locale-independent
      let boundingBoxes: import("./schema/pipeline-run").BoundingBox[] = [];
      if (!opts.skipValidate && config.googleApiKey) {
        logger.info(`Validating ${ratio} image via Gemini Vision`, { productId: product.id });
        const validation = await validateImage(imageBuffer, asset, product.name, config.googleApiKey);
        if (!validation.passed) {
          logger.warn(`Validation failed for ${product.id} ${ratio}`, {
            flagged: validation.flaggedContent,
          });
          continue;  // skip all locales for this ratio; continue with the next ratio
        }
        boundingBoxes = validation.boundingBoxes;
      }

      // Composite and save for each locale
      for (const locale of brief.locales) {
        const copy = localizedCopies.get(locale) ?? { localizedProductName: product.name, localizedMessage: brief.message };
        const composited = await compose({
          imageBuffer,
          message:             copy.localizedMessage,
          productName:         copy.localizedProductName,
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

        const outputPath = saveOutput(composited, product.id, locale, ratio, config.outputDir);
        logger.info(`Saved ${ratio} creative`, { productId: product.id, locale, outputPath });
      }
    }

    // Write a manifest for this product
    const manifestPath = path.join(config.outputDir, product.id, "manifest.json");
    const localizations = Object.fromEntries(localizedCopies.entries());
    fs.writeFileSync(manifestPath, JSON.stringify({
      productId:     product.id,
      productName:   product.name,
      locales:       brief.locales,
      localizations,
      region:        brief.region,
      message:       brief.message,
      generatedAt:   new Date().toISOString(),
      generator:     generator.name,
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
