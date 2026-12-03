import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FdsScenarioSchema } from "./scenarioSchema";

// Reads the exact fixture the Python test suite validates against
// (calculations/fds/tests/test_validation.py), so a structural change to
// one side that the other doesn't accept is caught here -- audit item 22.2
// (TypeScript/Python parity).
function loadExample() {
  const fixturePath = path.join(process.cwd(), "calculations", "fds", "examples", "scenario.prescribed-pool-fire.json");
  return JSON.parse(readFileSync(fixturePath, "utf8"));
}

describe("FdsScenarioSchema", () => {
  it("accepts the shared example fixture used by the Python test suite", () => {
    const result = FdsScenarioSchema.safeParse(loadExample());
    expect(result.success).toBe(true);
  });

  it("rejects an unknown top-level field", () => {
    const data = { ...loadExample(), unexpectedField: true };
    const result = FdsScenarioSchema.safeParse(data);
    expect(result.success).toBe(false);
  });

  it("rejects an unknown nested field", () => {
    const data = loadExample();
    data.fire.unexpectedField = "x";
    expect(FdsScenarioSchema.safeParse(data).success).toBe(false);
  });

  it("rejects a boolean where a number is expected", () => {
    const data = loadExample();
    data.fire.hrrpuaKwM2 = true;
    expect(FdsScenarioSchema.safeParse(data).success).toBe(false);
  });

  it("rejects NaN and Infinity", () => {
    const withNaN = loadExample();
    withNaN.mesh.requestedCellSizeM = NaN;
    expect(FdsScenarioSchema.safeParse(withNaN).success).toBe(false);

    const withInf = loadExample();
    withInf.simulation.tEndS = Infinity;
    expect(FdsScenarioSchema.safeParse(withInf).success).toBe(false);
  });

  it("rejects an id containing unsafe characters", () => {
    const data = loadExample();
    data.fire.id = "../../etc/passwd";
    expect(FdsScenarioSchema.safeParse(data).success).toBe(false);
  });

  it("rejects a malformed device (wrong xyz length)", () => {
    const data = loadExample();
    data.devices.push({ id: "BAD", quantity: "TEMPERATURE", xyz: [1, 2] });
    expect(FdsScenarioSchema.safeParse(data).success).toBe(false);
  });

  it("rejects a slice quantity outside the allowlist", () => {
    const data = loadExample();
    data.slices.push({ id: "S1", quantity: "PRESSURE", planeAxis: "X", planeValue: 1 });
    expect(FdsScenarioSchema.safeParse(data).success).toBe(false);
  });

  it("rejects a missing required field", () => {
    const data = loadExample();
    delete data.fire.hrrpuaKwM2;
    expect(FdsScenarioSchema.safeParse(data).success).toBe(false);
  });
});
