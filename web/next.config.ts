import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The output/ directory lives one level above the web/ directory.
  // Images are served through the /api/image route handler which reads from disk,
  // so no external image domains need to be configured here.
};

export default nextConfig;
