import sharp from "sharp";
import path from "path";
import fs from "fs";
import { BoundingBox } from "./schema/pipeline-run";

// Text is NEVER in the AI-generated image. This file handles all typography
// and logo placement on top of generated images using Sharp's SVG composite.
//
// Text placement strategy:
//   1. Use Gemini Vision bounding boxes to find where the product sits.
//   2. Place text in the region with the most vertical open space
//      (above or below the product bounding box).
//   3. If no bounding box data is available, default to the bottom third.
//
// Contrast strategy:
//   Sample the average background color in the text placement region.
//   Compute WCAG relative luminance and pick black or white text accordingly.

export interface CompositorInput {
  imageBuffer:  Buffer;
  message:      string;
  productName:  string;
  boundingBoxes: BoundingBox[];
  logoPath?:    string;
  brandPrimaryColor:   string;  // hex e.g. "#FF4500"
  brandSecondaryColor: string;  // hex e.g. "#FFFFFF"
}

export async function compose(input: CompositorInput): Promise<Buffer> {
  const meta   = await sharp(input.imageBuffer).metadata();
  const width  = meta.width  ?? 1024;
  const height = meta.height ?? 1024;

  // --- Determine text placement region ---
  const textRegion = pickTextRegion(input.boundingBoxes, width, height);

  // --- Sample background color to determine text color (WCAG) ---
  const textColor = await pickTextColor(
    input.imageBuffer,
    textRegion,
    input.brandPrimaryColor,
    input.brandSecondaryColor
  );

  // --- Build SVG overlay for text ---
  const textSvg = buildTextSvg(
    input.message,
    input.productName,
    textRegion,
    textColor,
    width,
    height
  );

  // --- Composite text onto image ---
  let composited = await sharp(input.imageBuffer)
    .composite([{ input: Buffer.from(textSvg), top: 0, left: 0 }])
    .toBuffer();

  // --- Composite logo if available ---
  if (input.logoPath && fs.existsSync(input.logoPath)) {
    composited = await addLogo(composited, input.logoPath, width, height);
  }

  return composited;
}

// --- Text region selection ---

interface Region {
  x:      number;
  y:      number;
  width:  number;
  height: number;
}

// Returns the region with the most vertical open space above or below the product.
// Falls back to the bottom third if no bounding boxes are available.
function pickTextRegion(
  boundingBoxes: BoundingBox[],
  imageWidth:   number,
  imageHeight:  number
): Region {
  if (boundingBoxes.length === 0) {
    // Default: bottom third of the image
    return {
      x:      Math.round(imageWidth * 0.05),
      y:      Math.round(imageHeight * 0.67),
      width:  Math.round(imageWidth * 0.90),
      height: Math.round(imageHeight * 0.28),
    };
  }

  // Find the product's vertical extent across all bounding boxes.
  const topEdge    = Math.min(...boundingBoxes.map((b) => b.y));
  const bottomEdge = Math.max(...boundingBoxes.map((b) => b.y + b.height));

  const spaceAbove = topEdge;
  const spaceBelow = 1 - bottomEdge;

  const padding = 0.03;  // leave a small gap between text and product

  if (spaceAbove > spaceBelow && spaceAbove > 0.15) {
    // Place text above the product
    return {
      x:      Math.round(imageWidth * 0.05),
      y:      Math.round(imageHeight * padding),
      width:  Math.round(imageWidth * 0.90),
      height: Math.round(imageHeight * (spaceAbove - padding * 2)),
    };
  }

  // Place text below the product
  return {
    x:      Math.round(imageWidth * 0.05),
    y:      Math.round(imageHeight * (bottomEdge + padding)),
    width:  Math.round(imageWidth * 0.90),
    height: Math.round(imageHeight * (spaceBelow - padding)),
  };
}

// Opacity of the dark scrim rendered behind the text. Must match buildTextSvg.
const SCRIM_ALPHA = 0.25;

// --- WCAG contrast selection ---

// Samples the average RGB in the text placement region, applies the scrim
// blend to get the actual rendered background luminance, then picks the brand
// color that meets WCAG AA contrast (≥4.5:1 for normal text).
// Falls back to black or white if neither brand color meets the threshold.
async function pickTextColor(
  imageBuffer: Buffer,
  region:      Region,
  primaryHex:  string,
  secondaryHex: string
): Promise<string> {
  const { data } = await sharp(imageBuffer)
    .extract({ left: region.x, top: region.y, width: Math.max(region.width, 1), height: Math.max(region.height, 1) })
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Account for the dark scrim: text sits on top of rgba(0,0,0,SCRIM_ALPHA),
  // so the effective background is darker than the raw image sample.
  const rawLuminance    = averageLuminance(data);
  const scrimLuminance  = rawLuminance * (1 - SCRIM_ALPHA);

  const primaryLum   = hexToLuminance(primaryHex);
  const secondaryLum = hexToLuminance(secondaryHex);

  if (contrastRatio(scrimLuminance, primaryLum) >= 4.5) return primaryHex;
  if (contrastRatio(scrimLuminance, secondaryLum) >= 4.5) return secondaryHex;

  // Fallback: standard black or white against the scrimmed background
  return scrimLuminance > 0.179 ? "#000000" : "#FFFFFF";
}

function averageLuminance(rawRgb: Buffer): number {
  let rSum = 0, gSum = 0, bSum = 0;
  const pixels = rawRgb.length / 3;
  for (let i = 0; i < rawRgb.length; i += 3) {
    rSum += rawRgb[i];
    gSum += rawRgb[i + 1];
    bSum += rawRgb[i + 2];
  }
  const r = (rSum / pixels) / 255;
  const g = (gSum / pixels) / 255;
  const b = (bSum / pixels) / 255;
  return toLinear(r) * 0.2126 + toLinear(g) * 0.7152 + toLinear(b) * 0.0722;
}

function hexToLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return toLinear(r) * 0.2126 + toLinear(g) * 0.7152 + toLinear(b) * 0.0722;
}

function toLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker  = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

// --- SVG text overlay ---

// Builds a transparent SVG with the campaign message and product name
// positioned in the given region. Uses a semi-transparent background
// scrim behind the text to improve legibility on busy backgrounds.
function buildTextSvg(
  message:     string,
  productName: string,
  region:      Region,
  color:       string,
  canvasWidth: number,
  canvasHeight: number
): string {
  const msgFontSize  = Math.max(24, Math.round(canvasWidth * 0.036));
  const nameFontSize = Math.max(16, Math.round(canvasWidth * 0.022));
  const lineHeight   = msgFontSize * 1.3;

  const textX = region.x + region.width / 2;  // center-aligned
  const textY = region.y + region.height * 0.4;

  // Escape XML entities to prevent SVG injection
  const safeMessage     = escapeXml(message);
  const safeProductName = escapeXml(productName);

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${canvasHeight}">
  <rect
    x="${region.x}" y="${region.y}"
    width="${region.width}" height="${region.height}"
    fill="rgba(0,0,0,${SCRIM_ALPHA})" rx="8"
  />
  <text
    x="${textX}" y="${textY}"
    font-family="Inter, Helvetica, Arial, sans-serif"
    font-size="${msgFontSize}"
    font-weight="bold"
    fill="${color}"
    text-anchor="middle"
    dominant-baseline="middle"
  >${safeMessage}</text>
  <text
    x="${textX}" y="${textY + lineHeight}"
    font-family="Inter, Helvetica, Arial, sans-serif"
    font-size="${nameFontSize}"
    fill="${color}"
    text-anchor="middle"
    dominant-baseline="middle"
    opacity="0.85"
  >${safeProductName}</text>
</svg>`.trim();
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// --- Logo compositing ---

// Places the logo in the bottom-right corner at 10% of canvas width.
async function addLogo(
  imageBuffer: Buffer,
  logoPath:    string,
  canvasWidth: number,
  canvasHeight: number
): Promise<Buffer> {
  const logoSize = Math.round(canvasWidth * 0.10);
  const margin   = Math.round(canvasWidth * 0.02);

  const resizedLogo = await sharp(logoPath)
    .resize(logoSize, logoSize, { fit: "inside" })
    .toBuffer();

  const logoMeta = await sharp(resizedLogo).metadata();
  const logoW    = logoMeta.width  ?? logoSize;
  const logoH    = logoMeta.height ?? logoSize;

  return sharp(imageBuffer)
    .composite([{
      input: resizedLogo,
      left:  canvasWidth  - logoW - margin,
      top:   canvasHeight - logoH - margin,
    }])
    .toBuffer();
}
