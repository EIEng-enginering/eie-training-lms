import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Local-only integration with the official NIST Smokeview desktop
 * application, verified against a real install (SMV-6.11.2) rather than
 * assumed from documentation:
 *
 * - `smokeview.exe -runscript <chid>` runs a scripted "batch" session:
 *   it loads whatever the script requests, executes any RENDERONCE
 *   commands, and then EXITS on its own (confirmed: process lifetime
 *   ~1-2s) -- it does not stay open interactively. That makes it exactly
 *   the right tool for "render what was asked for as an image", and the
 *   wrong tool for "open an interactive session", which is why this
 *   module has two separate entry points below rather than one.
 * - Plain `smokeview.exe <chid>` (no -runscript) opens the normal
 *   interactive GUI and stays open until the user closes it.
 * - SETVIEWPOINT requires a named viewpoint already saved in a
 *   case-specific .ini file -- there is no universal built-in "front/
 *   side/top" preset name to script against, so camera angle is left to
 *   Smokeview's own default view and the user's mouse once rendered/
 *   opened, rather than guessing at undocumented .ini camera-matrix
 *   syntax.
 *
 * This only makes sense when the Next.js server and Smokeview run on the
 * same machine (this module's explicit local/offline-first design --
 * see docs/fds/ARCHITECTURE.md) -- there is no server-side GUI on a real
 * Azure deployment, and a shared server should never pop a GUI window on
 * one user's request. Both entry points below throw a clear
 * configuration error unless SMOKEVIEW_EXECUTABLE_PATH is set.
 */

/**
 * Job statuses where the real fds.exe process actually started and could
 * have written a .smv/.sf/output log before stopping -- COMPLETE plus every
 * terminal failure that happens *during or after* execution. Deliberately
 * excludes FAILED_VALIDATION (FDS never ran -- nothing to open) and the
 * non-terminal QUEUED/VALIDATING/RUNNING/POSTPROCESSING states (either not
 * started yet, or files may still be actively written).
 */
export const SMOKEVIEW_ELIGIBLE_STATUSES = new Set([
  "COMPLETE",
  "FAILED_EXECUTION",
  "FAILED_POSTPROCESSING",
  "TIMED_OUT",
  "CANCELLED",
]);

/** Matches calculations/fds/eie_fds/generator.py::safe_chid() exactly --
 * the CHID FDS actually used for this job's output filenames. */
export function safeChid(jobId: string): string {
  const filtered = jobId
    .split("")
    .map((ch) => (/[A-Za-z0-9]/.test(ch) ? ch : "_"))
    .join("")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return `EIE_${filtered || "JOB"}`;
}

export class SmokeviewNotConfiguredError extends Error {
  constructor() {
    super("SMOKEVIEW_EXECUTABLE_PATH is not configured on this server.");
    this.name = "SmokeviewNotConfiguredError";
  }
}

function getSmokeviewExecutablePath(): string {
  const configured = process.env.SMOKEVIEW_EXECUTABLE_PATH?.trim();
  if (!configured) throw new SmokeviewNotConfiguredError();
  return configured;
}

export type SmokeviewViewSpec = {
  /** One of the job's own requested SLCF ids -- never accept an arbitrary
   * string here; callers must validate against the job's actual scenario
   * before constructing this. */
  sliceId: string;
  quantity: string;
  planeAxis: "X" | "Y" | "Z";
  planeValue: number;
  vector: boolean;
  /** Clamped to [0, simulationTimeS] by the caller. */
  timeS: number;
};

const PLANE_KEY: Record<"X" | "Y" | "Z", string> = { X: "PBX", Y: "PBY", Z: "PBZ" };

/** Deterministic .ssf script text. The AI never writes this text directly
 * (mirrors calculations/fds/eie_fds/generator.py's ".fds is never AI-written"
 * rule) -- it only ever proposes a SmokeviewViewSpec, which is validated
 * against the job's real scenario before reaching here. */
export function buildRenderScript(spec: SmokeviewViewSpec, renderBaseName: string): string {
  const parts = [`QUANTITY='${spec.quantity}'`, `${PLANE_KEY[spec.planeAxis]}=${spec.planeValue}`];
  if (spec.vector) parts.push("VECTOR=T");
  return [
    "UNLOADALL",
    "LOADSLCF",
    ` ${parts.join(" ")}`,
    "SETTIMEVAL",
    ` ${spec.timeS}`,
    "RENDERONCE",
    ` ${renderBaseName}`,
  ].join("\n");
}

function safeBaseName(jobId: string): string {
  return jobId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
}

/**
 * Runs a scripted Smokeview render and returns the path to the resulting
 * PNG. Bounded, synchronous (awaitable), no lingering process -- confirmed
 * empirically to exit within a few seconds for a single-frame render.
 */
export function renderSmokeviewSnapshot(args: {
  outputDir: string;
  chid: string;
  jobId: string;
  spec: SmokeviewViewSpec;
  timeoutMs?: number;
}): Promise<{ pngPath: string }> {
  const executable = getSmokeviewExecutablePath();
  const renderBaseName = `eie_render_${safeBaseName(args.jobId)}_${Date.now()}`;
  const scriptPath = path.join(args.outputDir, `${args.chid}.ssf`);
  const pngPath = path.join(args.outputDir, `${renderBaseName}.png`);
  fs.writeFileSync(scriptPath, buildRenderScript(args.spec, renderBaseName), "utf-8");

  return new Promise((resolvePromise, reject) => {
    const child = spawn(executable, ["-runscript", args.chid], {
      cwd: args.outputDir,
      shell: false,
      // windowsHide MUST be false: confirmed empirically that Smokeview's
      // scripted render never completes with it true -- it needs a real
      // (even if only briefly visible) window/OpenGL surface to render
      // into, and hiding the window leaves it hanging indefinitely rather
      // than producing the PNG and exiting. The window flashes briefly on
      // screen during the ~1-3s render; acceptable given this feature is
      // local-only by design (see the module header comment).
      windowsHide: false,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Smokeview render timed out."));
    }, args.timeoutMs ?? 30_000);

    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", () => {
      clearTimeout(timer);
      try {
        fs.unlinkSync(scriptPath);
      } catch {
        // best-effort cleanup only
      }
      if (!fs.existsSync(pngPath)) {
        reject(new Error(`Smokeview did not produce an image. ${stderr.trim().slice(-2000)}`));
        return;
      }
      resolvePromise({ pngPath });
    });
  });
}

/**
 * Opens Smokeview interactively (no script) for a job's .smv file, fully
 * detached from this server process -- the API route that calls this
 * returns as soon as the process is launched, not when the user closes
 * the window.
 */
export function openSmokeviewInteractive(args: { outputDir: string; chid: string }): void {
  const executable = getSmokeviewExecutablePath();
  const child = spawn(executable, [args.chid], {
    cwd: args.outputDir,
    shell: false,
    windowsHide: false,
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}
