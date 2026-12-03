// Wrapper so a plain `node scripts/start-standalone.js` (no shell env-var
// syntax needed) starts the Next.js standalone production server on the
// port this app's NEXTAUTH_URL expects, after applying the two fixups a
// fresh `npm run build` output always needs before `.next/standalone/
// server.js` will actually serve anything:
//
// 1. .next/standalone/.next/static/ doesn't get created by the build --
//    the README's own "final local standalone validation" instructions
//    say to copy .next/static there manually.
// 2. Next's standalone output tracing misses next/dist/server/async-storage
//    entirely; server.js crashes on startup with "Cannot find module
//    '../async-storage/request-store'" until it's copied in. This is the
//    same gap scripts/build-azure-package.ps1 already works around for
//    Azure packaging (Copy-Item ...async-storage...) -- confirmed by
//    actually starting the server and hitting the crash before this fix
//    was added here.
//
// Both are idempotent (safe to re-run after every build).
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");

function copyDirRecursive(src, dest, { skipDirNames } = {}) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.isDirectory() && skipDirNames && skipDirNames.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath, { skipDirNames });
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

const staticSrc = path.join(root, ".next", "static");
const staticDest = path.join(root, ".next", "standalone", ".next", "static");
if (fs.existsSync(staticSrc)) {
  copyDirRecursive(staticSrc, staticDest);
}

const asyncStorageSrc = path.join(root, "node_modules", "next", "dist", "server", "async-storage");
const asyncStorageDest = path.join(root, ".next", "standalone", "node_modules", "next", "dist", "server", "async-storage");
if (fs.existsSync(asyncStorageSrc) && !fs.existsSync(asyncStorageDest)) {
  copyDirRecursive(asyncStorageSrc, asyncStorageDest);
}

// 3. `npm run build` snapshots the repo-root .env into
//    .next/standalone/.env at build time; the standalone server reads that
//    copy (relative to its own chdir()'d directory), not the live repo-root
//    .env. Editing .env and just restarting this script silently kept
//    serving the stale build-time values until this sync was added --
//    confirmed by watching EIE_FDS_JOB_ROOT stay wrong after an edit and a
//    restart with no rebuild in between. Re-sync on every start so an .env
//    edit only needs a restart of this script, not a full rebuild.
const envSrc = path.join(root, ".env");
const envDest = path.join(root, ".next", "standalone", ".env");
if (fs.existsSync(envSrc)) {
  fs.copyFileSync(envSrc, envDest);
}

// 4. Next's output tracing copies calculations/fds/ (referenced via
//    `python -m eie_fds`, a module invocation) but does NOT reliably trace
//    calculations/app/ (referenced only via a Python-level `import
//    app.calculations...` inside run_module.py, invisible to a JS/TS
//    bundler) -- confirmed by an empty
//    .next/standalone/calculations/app/ after a real `next build` while
//    calculations/fds/ was present and current. Every module the generic
//    /api/calculations/run route can invoke lives under calculations/app/,
//    so re-sync the whole calculations/ tree from the live repo on every
//    start, the same reasoning as the .env re-sync above -- don't trust
//    Next's tracing to have gotten Python source right.
const calculationsSrc = path.join(root, "calculations");
const calculationsDest = path.join(root, ".next", "standalone", "calculations");
if (fs.existsSync(calculationsSrc)) {
  fs.rmSync(calculationsDest, { recursive: true, force: true });
  copyDirRecursive(calculationsSrc, calculationsDest, { skipDirNames: new Set(["__pycache__"]) });
}

process.env.PORT = process.env.PORT || "3020";
require("../.next/standalone/server.js");
