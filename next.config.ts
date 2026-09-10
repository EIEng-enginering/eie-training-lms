import type { NextConfig } from "next";

const outputMode = process.env.NEXT_OUTPUT_MODE === "default" ? undefined : "standalone";
const standaloneTraceExcludes = [
  "./storage/**/*",
  "./storage/private/**/*",
  "./storage/certificates/**/*",
  "./storage/dev-emails/**/*",
  "./scripts/**/*",
  "./src/**/*.test.ts",
  "./src/**/*.test.tsx",
  "./.local-postgres/**/*",
  "./.azure-artifacts/**/*",
  "./review-exports/**/*",
];

const nextConfig: NextConfig = {
  output: outputMode,
  outputFileTracingExcludes: {
    "/*": standaloneTraceExcludes,
    "next-server": standaloneTraceExcludes,
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "50mb",
    },
  },
  serverExternalPackages: ["@node-rs/argon2", "node:sqlite"],
};

export default nextConfig;
