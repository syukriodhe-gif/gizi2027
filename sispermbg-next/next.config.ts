import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ["@neondatabase/serverless"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
