import type { FdsScenario } from "./contracts";

/**
 * Safe development-only starter case. It is intentionally small and obvious.
 * This is a starting point for the manual/AI-guided builder, not a
 * controlled engineering default -- the UI must make that distinction
 * visible (see provenance note below).
 */
export function createDevelopmentScenario(): FdsScenario {
  return {
    schemaVersion: "1.0",
    title: "New prescribed fire case",
    scenarioType: "PRESCRIBED_SURFACE_FIRE",
    domain: { xMin: 0, xMax: 5, yMin: 0, yMax: 5, zMin: 0, zMax: 2.5 },
    mesh: { requestedCellSizeM: 0.2 },
    simulation: { tEndS: 60, dtHrrS: 1, dtDevcS: 1 },
    reaction: { fuel: "PROPANE", sootYield: 0.01 },
    fire: {
      id: "FIRE_01",
      surfaceBounds: [2, 3, 2, 3, 0, 0],
      hrrpuaKwM2: 500,
      ramp: [
        { timeS: 0, fraction: 0 },
        { timeS: 10, fraction: 1 },
        { timeS: 60, fraction: 1 },
      ],
    },
    obstructions: [],
    openings: [
      { id: "OPEN_XMAX", type: "FULL_FACE", face: "XMAX" },
      { id: "OPEN_YMAX", type: "FULL_FACE", face: "YMAX" },
      { id: "OPEN_ZMAX", type: "FULL_FACE", face: "ZMAX" },
    ],
    devices: [{ id: "TEMP_CEILING", quantity: "TEMPERATURE", xyz: [2.5, 2.5, 2.4] }],
    slices: [{ id: "TEMP_MID_Y", quantity: "TEMPERATURE", planeAxis: "Y", planeValue: 2.5 }],
    assumptions: ["Starter example; replace with the case-specific approved scenario before running."],
    provenance: [
      {
        path: "/",
        status: "ASSUMED_USER_APPROVED",
        requiredForRun: false,
        note: "Starter example only; not a controlled engineering default.",
      },
    ],
  };
}
