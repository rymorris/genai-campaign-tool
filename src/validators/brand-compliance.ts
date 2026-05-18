import sharp from "sharp";
import fs from "fs";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { BrandComplianceResult } from "../schema/pipeline-run";

// Checks a composited image for brand compliance.
// Two checks are performed:
//   1. Logo presence — pixel-diff between the expected logo region and the reference logo
//   2. Brand color match — compare dominant image colors to the configured brand palette
//
// Both checks are warnings-only: they do not stop the pipeline.

export async function checkBrandCompliance(
  imageBuffer:    Buffer,
  logoPath:       string | undefined,
  primaryColor:   string,
  secondaryColor: string
): Promise<BrandComplianceResult> {
  const warnings: string[] = [];

  const logoPresent = logoPath
    ? await checkLogoPresence(imageBuffer, logoPath, warnings)
    : true;  // skip logo check if no logo configured

  const colorMatch = await checkBrandColors(imageBuffer, primaryColor, secondaryColor, warnings);

  return { logoPresent, colorMatch, warnings };
}

// Crops the bottom-right region (where the logo was placed by compositor.ts)
// and diffs it against the reference logo using pixelmatch.
// If the diff pixel count is below a threshold, the logo is considered present.
async function checkLogoPresence(
  imageBuffer: Buffer,
  logoPath:    string,
  warnings:    string[]
): Promise<boolean> {
  if (!fs.existsSync(logoPath)) {
    warnings.push(`Logo file not found at ${logoPath} — skipping logo presence check`);
    return true;
  }

  const meta   = await sharp(imageBuffer).metadata();
  const width  = meta.width  ?? 1024;
  const height = meta.height ?? 1024;

  const logoSize  = Math.round(width * 0.10);
  const margin    = Math.round(width * 0.02);
  const regionW   = logoSize + margin;
  const regionH   = logoSize + margin;
  const regionX   = Math.max(0, width  - regionW);
  const regionY   = Math.max(0, height - regionH);

  // Extract the bottom-right region from the composited image
  const regionBuffer = await sharp(imageBuffer)
    .extract({ left: regionX, top: regionY, width: regionW, height: regionH })
    .png()
    .toBuffer();

  // Resize the reference logo to match the region size
  const logoBuffer = await sharp(logoPath)
    .resize(regionW, regionH, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 } })
    .png()
    .toBuffer();

  const imgPng  = PNG.sync.read(regionBuffer);
  const logoPng = PNG.sync.read(logoBuffer);

  const diffPixels = pixelmatch(
    imgPng.data,
    logoPng.data,
    null,
    regionW,
    regionH,
    { threshold: 0.2 }
  );

  const totalPixels   = regionW * regionH;
  const diffPercent   = diffPixels / totalPixels;
  const logoPresent   = diffPercent < 0.85;  // <85% different = logo found

  if (!logoPresent) {
    warnings.push("Brand logo not detected in the expected position (bottom-right)");
  }

  return logoPresent;
}

// Samples the dominant colors in the image and checks whether they are
// close to the configured brand palette using Euclidean RGB distance.
async function checkBrandColors(
  imageBuffer:   Buffer,
  primaryHex:    string,
  secondaryHex:  string,
  warnings:      string[]
): Promise<boolean> {
  // Sample average color of the image via Sharp stats()
  const stats = await sharp(imageBuffer).stats();
  const avgR  = stats.channels[0].mean;
  const avgG  = stats.channels[1].mean;
  const avgB  = stats.channels[2].mean;

  const [pR, pG, pB] = hexToRgb(primaryHex);
  const [sR, sG, sB] = hexToRgb(secondaryHex);

  const distToPrimary   = colorDistance(avgR, avgG, avgB, pR, pG, pB);
  const distToSecondary = colorDistance(avgR, avgG, avgB, sR, sG, sB);

  // Threshold is generous — the image will have many colors, not just brand ones.
  // We're checking for a rough match to catch egregiously off-brand palettes.
  const threshold   = 120;
  const colorMatch  = distToPrimary < threshold || distToSecondary < threshold;

  if (!colorMatch) {
    warnings.push(
      `Brand color mismatch — dominant image color RGB(${Math.round(avgR)}, ${Math.round(avgG)}, ${Math.round(avgB)}) ` +
      `is far from primary ${primaryHex} (dist ${Math.round(distToPrimary)}) ` +
      `and secondary ${secondaryHex} (dist ${Math.round(distToSecondary)})`
    );
  }

  return colorMatch;
}

function hexToRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function colorDistance(
  r1: number, g1: number, b1: number,
  r2: number, g2: number, b2: number
): number {
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}
