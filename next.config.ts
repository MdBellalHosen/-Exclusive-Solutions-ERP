import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone output keeps the Docker image small.
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    // Receipt photos (3 MB) and bank statements (2 MB) are sent through server actions; the default is 1 MB.
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default nextConfig;
