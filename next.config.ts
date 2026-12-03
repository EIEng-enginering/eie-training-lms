import type { NextConfig } from "next";

const outputMode = process.env.NEXT_OUTPUT_MODE === "default" ? undefined : "standalone";
// Output file tracing matches these globs anywhere in a traced path, so a broad "./storage/**/*"
// also removed next/dist/server/async-storage/* and broke the standalone server. Keep each pattern
// specific to a project folder.
const standaloneTraceExcludes = [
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
