import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DEVELOPMENT_PYTHON = process.platform === "win32" ? "python" : "python3";
const RUNTIME_NOT_CONFIGURED =
  "Calculation Python runtime is not configured. Set CALCULATION_PYTHON on the server before enabling calculations.";
const RUNTIME_LAUNCH_FAILED =
  "Calculation Python runtime could not be launched. Check server configuration and deployment preflight logs.";

export class CalculationRuntimeConfigurationError extends Error {
  constructor(message = RUNTIME_NOT_CONFIGURED) {
    super(message);
    this.name = "CalculationRuntimeConfigurationError";
  }
}

export function calculationPythonPath() {
  const configured = process.env.CALCULATION_PYTHON?.trim();
  if (configured) {
    return configured;
  }

  if (process.env.NODE_ENV === "production") {
    throw new CalculationRuntimeConfigurationError();
  }

  return process.env.CALCULATION_PYTHON_DEV_FALLBACK?.trim() || DEVELOPMENT_PYTHON;
}

export function runCalculationPython(args: string[], stdin?: string) {
  const python = calculationPythonPath();
  const script = path.join(/* turbopackIgnore: true */ process.cwd(), "calculations", "run_module.py");
  const runtimeRoot = path.dirname(python);
  const packagedProjData = path.join(runtimeRoot, "share", "proj");
  const projData = process.env.PROJ_DATA || (fs.existsSync(packagedProjData) ? packagedProjData : undefined);

  return new Promise<string>((resolve, reject) => {
    const child = spawn(python, [script, ...args], {
      cwd: process.cwd(),
      windowsHide: true,
      env: {
        ...process.env,
        ...(projData ? { PROJ_DATA: projData } : {}),
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1",
      },
    });

    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Calculation engine timed out."));
    }, 180000);

    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", (error) => {
      clearTimeout(timer);
      console.error("Calculation engine launch failed.", {
        code: (error as NodeJS.ErrnoException).code,
        message: error.message,
      });
      reject(new Error(RUNTIME_LAUNCH_FAILED));
    });
    child.on("close", () => {
      clearTimeout(timer);
      const out = Buffer.concat(stdout).toString("utf8").trim();
      if (!out) {
        const stderrText = Buffer.concat(stderr).toString("utf8").trim();
        if (stderrText) {
          console.error("Calculation engine returned no output.", { stderr: stderrText });
        }
        reject(new Error("Calculation engine returned no output. Check server logs for details."));
        return;
      }
      resolve(out);
    });

    if (stdin) {
      child.stdin.write(stdin);
    }
    child.stdin.end();
  });
}
