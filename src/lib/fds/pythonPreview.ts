import { spawn } from "node:child_process";
import path from "node:path";
import { calculationPythonPath } from "@/lib/calculations/runner";

/**
 * Stateless validate/preview bridge to calculations/fds/eie_fds/__main__.py,
 * mirroring src/lib/calculations/runner.ts's pattern for the existing
 * synchronous modules. This never touches the database and never launches
 * FDS -- see calculations/fds/eie_fds/worker.py for the async execution
 * path, which is a separate long-running process, not something an HTTP
 * request spawns.
 *
 * Reuses CALCULATION_PYTHON (the existing calculation runtime interpreter)
 * rather than a dedicated FDS interpreter: this command only imports
 * calculations/fds/eie_fds's models/validation/generator modules, which are
 * stdlib-only and carry no dependency on psycopg (the one package-specific
 * dependency, needed only by the long-running worker process).
 */
export type FdsPreviewCommand = "validate" | "preview";

export function runFdsPython(command: FdsPreviewCommand, scenario: unknown): Promise<unknown> {
  const python = calculationPythonPath();
  const fdsPackageRoot = path.join(/* turbopackIgnore: true */ process.cwd(), "calculations", "fds");
  const policyFile = path.join(fdsPackageRoot, "policy.json");

  return new Promise((resolvePromise, reject) => {
    const child = spawn(python, ["-m", "eie_fds"], {
      cwd: fdsPackageRoot,
      shell: false,
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONPATH: fdsPackageRoot,
        EIE_FDS_POLICY_FILE: policyFile,
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    const maxBytes = 4_000_000;
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("FDS preview/validate generator timed out."));
    }, 20_000);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (stdout.length > maxBytes) child.kill();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (stderr.length > maxBytes) child.kill();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (!stdout) {
        reject(new Error(`FDS ${command} generator produced no output (exit ${code}): ${stderr.slice(-2000)}`));
        return;
      }
      try {
        resolvePromise(JSON.parse(stdout));
      } catch {
        reject(new Error(`FDS ${command} generator returned invalid JSON: ${stdout.slice(0, 1000)}`));
      }
    });

    child.stdin.end(JSON.stringify({ command, scenario }));
  });
}
