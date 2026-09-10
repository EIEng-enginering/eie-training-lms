import { randomInt } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export type StoredCalculationRun = {
  id: string;
  moduleKey: string;
  slug: string;
  title: string;
  inputs: Record<string, unknown>;
  actorName: string;
  warning?: string;
  version?: string;
  createdAt: string;
  result: Record<string, unknown>;
};

export function getCalculationStoreDir() {
  return path.resolve(
    process.env.CALCULATION_STORE_DIR ||
      path.join(/* turbopackIgnore: true */ process.cwd(), "storage", "calculations"),
  );
}

export async function ensureCalculationStore() {
  await fs.mkdir(getCalculationStoreDir(), { recursive: true });
}

function runPath(runId: string) {
  if (!/^\d{10,18}$/.test(runId)) {
    throw new Error("Invalid calculation run id.");
  }
  return path.join(getCalculationStoreDir(), `${runId}.json`);
}

export function newCalculationRunId() {
  return `${Date.now()}${randomInt(0, 1000).toString().padStart(3, "0")}`;
}

export async function saveCalculationRun(run: StoredCalculationRun) {
  await ensureCalculationStore();
  await fs.writeFile(runPath(run.id), JSON.stringify(run, null, 2), "utf8");
  return run;
}

export async function readCalculationRun(runId: string) {
  const raw = await fs.readFile(runPath(runId), "utf8");
  return JSON.parse(raw) as StoredCalculationRun;
}

export async function listRecentCalculationRuns(limit = 8) {
  const dir = getCalculationStoreDir();
  let names: string[] = [];

  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }

  const runs: StoredCalculationRun[] = [];

  for (const name of names) {
    if (!name.endsWith(".json")) {
      continue;
    }

    try {
      const raw = await fs.readFile(path.join(dir, name), "utf8");
      const parsed = JSON.parse(raw) as StoredCalculationRun;
      if (!parsed?.id || !parsed?.slug) {
        continue;
      }
      runs.push(parsed);
    } catch {
      continue;
    }
  }

  runs.sort((left, right) => String(right.createdAt || "").localeCompare(String(left.createdAt || "")));
  return runs.slice(0, limit);
}
