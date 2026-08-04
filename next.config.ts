import type { NextConfig } from "next";

const outputMode = process.env.NEXT_OUTPUT_MODE === "default" ? undefined : "standalone";

const nextConfig: NextConfig = {
  output: outputMode,
  experimental: {
    serverActions: {
      bodySizeLimit: "50mb",
    },
  },
  serverExternalPackages: ["@node-rs/argon2"],
};

export default nextConfig;
