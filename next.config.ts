import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  reactStrictMode: true,
  experimental: {
    serverActions: {
      bodySizeLimit: `${Number(process.env.MAX_PDF_UPLOAD_MB ?? 50) + 1}mb`,
    },
  },
};

export default nextConfig;
