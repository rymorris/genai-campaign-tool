import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import { resolveImagePath } from "../../lib/output-reader";

// Serves generated creative images from the local output/ directory.
//
// Usage: /api/image?path=hydro-boost-serum/en-US/1x1/final.jpg
//
// The path is validated against the output directory to prevent traversal.
export async function GET(request: NextRequest): Promise<NextResponse> {
  const relativePath = request.nextUrl.searchParams.get("path");

  if (!relativePath) {
    return new NextResponse("Missing ?path= parameter", { status: 400 });
  }

  let absolutePath: string;
  try {
    absolutePath = resolveImagePath(relativePath);
  } catch {
    return new NextResponse("Invalid image path", { status: 400 });
  }

  if (!fs.existsSync(absolutePath)) {
    return new NextResponse("Image not found", { status: 404 });
  }

  const buffer = fs.readFileSync(absolutePath);
  return new NextResponse(buffer, {
    headers: {
      "Content-Type":  "image/jpeg",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
