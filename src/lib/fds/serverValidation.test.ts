import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateForQueue } from "./serverValidation";
import { getFdsPolicy } from "./policy";
import type { PrescribedSurfaceFireScenario } from "./contracts";

function loadExample(): PrescribedSurfaceFireScenario {
  const fixturePath = path.join(process.cwd(), "calculations", "fds", "examples", "scenario.prescribed-pool-fire.json");
  return JSON.parse(readFileSync(fixturePath, "utf8"));
}

describe("validateForQueue", () => {
  const policy = getFdsPolicy();

  it("accepts the shared example fixture", () => {
    const result = validateForQueue(loadExample(), policy);
    expect(result.ok).toBe(true);
    expect(result.mesh?.totalCells).toBe(25 * 25 * 13);
  });

  it("rejects a mesh that exceeds the policy cell limit", () => {
    const scenario = loadExample();
    scenario.mesh.requestedCellSizeM = policy.minCellSizeM;
    scenario.domain = { xMin: 0, xMax: 50, yMin: 0, yMax: 50, zMin: 0, zMax: 10 };
    const result = validateForQueue(scenario, policy);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.toLowerCase().includes("cell"))).toBe(true);
  });

  it("rejects a disallowed fuel", () => {
    const scenario = loadExample();
    scenario.reaction.fuel = "HYDROGEN";
    const result = validateForQueue(scenario, policy);
    expect(result.ok).toBe(false);
  });

  it("rejects an unconfirmed AI value still required for run", () => {
    const scenario = loadExample();
    scenario.provenance.push({ path: "fire.hrrpuaKwM2", status: "AI_SUGGESTED_UNCONFIRMED", requiredForRun: true });
    const result = validateForQueue(scenario, policy);
    expect(result.ok).toBe(false);
  });

  it("rejects a device output interval below the policy minimum", () => {
    const scenario = loadExample();
    scenario.simulation.dtDevcS = policy.minDeviceOutputIntervalS / 10;
    const result = validateForQueue(scenario, policy);
    expect(result.ok).toBe(false);
  });
});
