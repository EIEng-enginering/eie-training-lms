import type { FdsScenario } from "./contracts";
import { calculateMesh, type FdsPolicy } from "./resourceEstimate";

export type ServerValidationResult = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  mesh: ReturnType<typeof calculateMesh> | null;
};

/**
 * Resource/policy validation mirroring calculations/fds/eie_fds/validation.py.
 * This is the fast, request-time check used by /api/fds/validate and
 * /api/fds/preview so the browser gets immediate feedback. It is NOT a
 * substitute for the Python worker re-validating from the approved
 * canonical JSON before FDS ever runs -- see docs/DATABASE_STATE_MACHINE.md.
 */
export function validateForQueue(scenario: FdsScenario, policy: FdsPolicy): ServerValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // None of the structured field/policy checks below apply to raw FDS text --
  // there's no fixed field list to check client-side. The Python-side
  // runFdsPython("validate", ...) call (still made unconditionally by every
  // caller of this function) is the sole authority for raw mode, parsing and
  // validating the actual namelist text against calculations/fds/eie_fds/
  // raw_validation.py's allowlists and policy limits. Only the generic
  // provenance/human-approval gate applies here, same as structured mode.
  if (scenario.scenarioType === "RAW_FDS_TEXT") {
    for (const provenance of scenario.provenance) {
      if (provenance.requiredForRun && provenance.status === "AI_SUGGESTED_UNCONFIRMED") {
        errors.push(`Required field remains unconfirmed: ${provenance.path}`);
      }
    }
    return { ok: errors.length === 0, errors, warnings, mesh: null };
  }

  let mesh: ReturnType<typeof calculateMesh> | null = null;

  try {
    mesh = calculateMesh(scenario.domain, scenario.mesh.requestedCellSizeM);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : "Invalid mesh");
  }

  if (
    scenario.mesh.requestedCellSizeM < policy.minCellSizeM ||
    scenario.mesh.requestedCellSizeM > policy.maxCellSizeM
  ) {
    errors.push(`mesh.requestedCellSizeM must be between ${policy.minCellSizeM} and ${policy.maxCellSizeM} m`);
  }
  if (mesh && mesh.totalCells > policy.maxCells) {
    errors.push(`Mesh has ${mesh.totalCells.toLocaleString()} cells; policy limit is ${policy.maxCells.toLocaleString()}`);
  }
  if (scenario.simulation.tEndS <= 0 || scenario.simulation.tEndS > policy.maxSimulationTimeS) {
    errors.push(`simulation.tEndS must be > 0 and <= ${policy.maxSimulationTimeS}`);
  }
  if (scenario.simulation.dtHrrS < policy.minHrrOutputIntervalS) {
    errors.push(`simulation.dtHrrS must be >= ${policy.minHrrOutputIntervalS} (output-volume policy)`);
  }
  if (scenario.simulation.dtDevcS < policy.minDeviceOutputIntervalS) {
    errors.push(`simulation.dtDevcS must be >= ${policy.minDeviceOutputIntervalS} (output-volume policy)`);
  }
  if (scenario.devices.length > policy.maxDevices) errors.push("Device count exceeds policy");
  if (scenario.slices.length > policy.maxSlices) errors.push("Slice count exceeds policy");
  if (scenario.obstructions.length > policy.maxObstructions) errors.push("Obstruction count exceeds policy");
  if (scenario.openings.length > policy.maxOpenings) errors.push("Opening count exceeds policy");
  if (scenario.fire.hrrpuaKwM2 > policy.maxHrrpuaKwM2) errors.push("HRRPUA exceeds policy");
  if (!policy.allowedFuels.map((v) => v.toUpperCase()).includes(scenario.reaction.fuel.toUpperCase())) {
    errors.push("Fuel is not allowed by policy");
  }
  for (const device of scenario.devices) {
    if (!policy.allowedDeviceQuantities.map((v) => v.toUpperCase()).includes(device.quantity.toUpperCase())) {
      errors.push(`Unsupported device quantity: ${device.quantity}`);
    }
    if (device.quantity === "GAUGE HEAT FLUX" && !device.ior) {
      errors.push("GAUGE HEAT FLUX devices require IOR orientation");
    }
  }
  for (const slice of scenario.slices) {
    if (!policy.allowedSliceQuantities.map((v) => v.toUpperCase()).includes(slice.quantity.toUpperCase())) {
      errors.push(`Unsupported slice quantity: ${slice.quantity}`);
    }
  }

  for (const provenance of scenario.provenance) {
    if (provenance.requiredForRun && provenance.status === "AI_SUGGESTED_UNCONFIRMED") {
      errors.push(`Required field remains unconfirmed: ${provenance.path}`);
    }
  }

  return { ok: errors.length === 0, errors, warnings, mesh };
}
