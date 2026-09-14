import fs from "node:fs";
import path from "node:path";
import type { FdsPolicy } from "./resourceEstimate";

// Single source of truth shared with the Python worker (see
// calculations/fds/eie_fds/config.py, which reads the same file via
// EIE_FDS_POLICY_FILE). Keep the two readers' field lists in sync --
// calculations/fds/tests/test_policy_parity.py and this module's own test
// both assert every key the other side expects is present.
let cached: FdsPolicy | null = null;

export function getFdsPolicy(): FdsPolicy {
  if (cached) return cached;
  const policyPath = path.join(/* turbopackIgnore: true */ process.cwd(), "calculations", "fds", "policy.json");
  const raw = JSON.parse(fs.readFileSync(policyPath, "utf8")) as Record<string, unknown>;
  cached = {
    maxCells: Number(raw.maxCells),
    maxSimulationTimeS: Number(raw.maxSimulationTimeS),
    maxDevices: Number(raw.maxDevices),
    maxSlices: Number(raw.maxSlices),
    maxObstructions: Number(raw.maxObstructions),
    maxOpenings: Number(raw.maxOpenings),
    maxWallClockS: Number(raw.maxWallClockS),
    minCellSizeM: Number(raw.minCellSizeM),
    maxCellSizeM: Number(raw.maxCellSizeM),
    maxHrrpuaKwM2: Number(raw.maxHrrpuaKwM2),
    maxJobOutputBytes: Number(raw.maxJobOutputBytes),
    minDeviceOutputIntervalS: Number(raw.minDeviceOutputIntervalS),
    minHrrOutputIntervalS: Number(raw.minHrrOutputIntervalS),
    maxQueuedJobsPerUser: Number(raw.maxQueuedJobsPerUser),
    maxRunningJobsPerUser: Number(raw.maxRunningJobsPerUser),
    maxWorkerAttempts: Number(raw.maxWorkerAttempts),
    allowedFuels: Array.isArray(raw.allowedFuels) ? (raw.allowedFuels as string[]) : [],
    allowedDeviceQuantities: Array.isArray(raw.allowedDeviceQuantities) ? (raw.allowedDeviceQuantities as string[]) : [],
    allowedSliceQuantities: Array.isArray(raw.allowedSliceQuantities) ? (raw.allowedSliceQuantities as string[]) : [],
    rawFds: (() => {
      const rawFds = (raw.rawFds ?? {}) as Record<string, unknown>;
      return {
        allowedNamelistGroups: Array.isArray(rawFds.allowedNamelistGroups) ? (rawFds.allowedNamelistGroups as string[]) : [],
        allowedQuantities: Array.isArray(rawFds.allowedQuantities) ? (rawFds.allowedQuantities as string[]) : [],
        maxMeshBlocks: Number(rawFds.maxMeshBlocks),
      };
    })(),
  };
  return cached;
}

/** Test-only: force the next getFdsPolicy() call to re-read the file. */
export function resetFdsPolicyCacheForTests() {
  cached = null;
}
