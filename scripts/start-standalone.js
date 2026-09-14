// Wrapper so a plain `node scripts/start-standalone.js` (no shell env-var
// syntax needed) starts the Next.js standalone production server on the
// port this app's NEXTAUTH_URL expects. Standalone server.js only reads
// PORT/HOSTNAME from the environment, and .claude/launch.json's
// runtimeExecutable/runtimeArgs has no way to set env vars directly.
process.env.PORT = process.env.PORT || "3020";
require("../.next/standalone/server.js");
