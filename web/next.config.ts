import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Videos never pass through Vercel: they go browser -> HF Space directly.
  poweredByHeader: false,
};

export default nextConfig;
