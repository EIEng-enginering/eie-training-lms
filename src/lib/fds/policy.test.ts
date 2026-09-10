import { describe, expect, it } from "vitest";
import { getFdsPolicy, resetFdsPolicyCacheForTests } from "./policy";

describe("getFdsPolicy", () => {
  it("loads every field the Python Policy.from_dict requires (audit item: TS/Python parity)", () => {
    resetFdsPolicyCacheForTests();
    const policy = getFdsPolicy();
    for (const key of [
      "maxCells",
      "maxSimulationTimeS",
      "maxDevices",
      "maxSlices",
      "maxObstructions",
      "maxOpenings",
      "maxWallClockS",
      "minCellSizeM",
      "maxCellSizeM",
      "maxHrrpuaKwM2",
      "maxJobOutputBytes",
      "minDeviceOutputIntervalS",
      "minHrrOutputIntervalS",
      "maxQueuedJobsPerUser",
      "maxRunningJobsPerUser",
      "maxWorkerAttempts",
      "allowedFuels",
      "allowedDeviceQuantities",
      "allowedSliceQuantities",
    ] as const) {
      const value = policy[key];
      expect(value, `policy.${key} should not be NaN/undefined`).not.toBeUndefined();
      if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
    }
    expect(policy.allowedFuels.length).toBeGreaterThan(0);
  });
});
