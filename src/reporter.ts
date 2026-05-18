import pino from "pino";
import fs from "fs";
import path from "path";
import { RunReport } from "./schema/pipeline-run";

// Pretty-print to stdout in development; structured JSON in CI/production.
// The pino-pretty transport is only attached when stdout is a TTY.
const transport =
  process.stdout.isTTY
    ? pino.transport({ target: "pino-pretty", options: { colorize: true } })
    : undefined;

const logger = pino({ level: "info" }, transport);

// Tracks a single pipeline run — call the logging methods as steps complete,
// then call writeReport() to flush the summary to disk.
export class RunLogger {
  private startTime = Date.now();
  private assetsReused = 0;
  private assetsGenerated = 0;
  private assetsFailed: string[] = [];
  private complianceWarnings: string[] = [];
  private localizationErrors: { productId: string; locale: string; violations: string[] }[] = [];

  info(message: string, context?: Record<string, unknown>): void {
    logger.info(context ?? {}, message);
  }

  warn(message: string, context?: Record<string, unknown>): void {
    logger.warn(context ?? {}, message);
  }

  error(message: string, context?: Record<string, unknown>): void {
    logger.error(context ?? {}, message);
  }

  recordAssetReused(productId: string, ratio: string): void {
    this.assetsReused++;
    logger.info({ productId, ratio }, "Reusing existing asset");
  }

  recordAssetGenerated(productId: string, ratio: string, source: string): void {
    this.assetsGenerated++;
    logger.info({ productId, ratio, source }, "Asset generated");
  }

  recordAssetFailed(productId: string, ratio: string, reason: string): void {
    this.assetsFailed.push(`${productId}/${ratio}`);
    logger.error({ productId, ratio, reason }, "Asset generation failed");
  }

  recordComplianceWarning(message: string): void {
    this.complianceWarnings.push(message);
    logger.warn({ warning: message }, "Brand compliance warning");
  }

  recordLocalizationError(productId: string, locale: string, violations: string[]): void {
    this.localizationErrors.push({ productId, locale, violations });
    logger.warn({ productId, locale, violations }, "Localized copy contains prohibited words");
  }

  writeReport(
    briefPath: string,
    productsProcessed: string[],
    outputDir: string
  ): void {
    const report: RunReport = {
      briefPath,
      productsProcessed,
      assetsReused:       this.assetsReused,
      assetsGenerated:    this.assetsGenerated,
      assetsFailed:        this.assetsFailed,
      complianceWarnings:  this.complianceWarnings,
      localizationErrors:  this.localizationErrors,
      outputDir,
      durationSeconds:    Math.round((Date.now() - this.startTime) / 100) / 10,
      completedAt:        new Date().toISOString(),
    };

    const reportPath = path.join(outputDir, "run_report.json");
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    logger.info({ reportPath }, "Run complete — report written");
  }
}
