import type { FdsScenario, ProvenanceStatus } from "./contracts";

/**
 * V1 allowlist of scalar fields the AI assistant may propose. This is
 * deliberately not a generic JSON Patch implementation (master prompt
 * section 14): arrays such as devices/openings/obstructions are handled
 * through their own typed proposal shapes in the UI, not arbitrary
 * JSON-pointer writes, so a malformed AI response can never inject an
 * unvalidated structural change.
 */
export const ALLOWED_AI_SCALAR_PATHS = new Set([
  "/title",
  "/domain/xMin", "/domain/xMax", "/domain/yMin", "/domain/yMax", "/domain/zMin", "/domain/zMax",
  "/mesh/requestedCellSizeM",
  "/simulation/tEndS", "/simulation/dtHrrS", "/simulation/dtDevcS",
  "/reaction/fuel", "/reaction/sootYield", "/reaction/coYield", "/reaction/radiativeFraction",
  "/fire/id", "/fire/hrrpuaKwM2",
]);

export type AiFieldProposal = {
  path: string;
  proposedValue: unknown;
  provenanceStatus: string;
  sourceId?: string;
  reason: string;
};

const KNOWN_PROVENANCE = new Set<ProvenanceStatus>([
  "USER_SUPPLIED",
  "PROJECT_SOURCE",
  "CONTROLLED_DATABASE",
  "CALCULATED",
  "FDS_DEFAULT",
  "AI_SUGGESTED_UNCONFIRMED",
  "ASSUMED_USER_APPROVED",
]);

/**
 * A value the AI proposed and the user accepted becomes ASSUMED_USER_APPROVED
 * (master prompt section 15) -- it is never silently promoted to
 * CONTROLLED_DATABASE or CALCULATED just because the AI's response claimed
 * that status. Only trusted application code (e.g. an actual controlled
 * lookup) may set those statuses.
 */
function acceptedProvenanceStatus(value: string): ProvenanceStatus {
  // AI_SUGGESTED_UNCONFIRMED always becomes ASSUMED_USER_APPROVED once a
  // human accepts it. CONTROLLED_DATABASE/CALCULATED are likewise demoted
  // here -- the AI cannot make its own guess trusted merely by labeling it
  // that way; only trusted application code (a real lookup) may set those.
  if (value === "AI_SUGGESTED_UNCONFIRMED" || value === "CONTROLLED_DATABASE" || value === "CALCULATED") {
    return "ASSUMED_USER_APPROVED";
  }
  return KNOWN_PROVENANCE.has(value as ProvenanceStatus) ? (value as ProvenanceStatus) : "ASSUMED_USER_APPROVED";
}

/**
 * Apply only a proposal the user has explicitly accepted, and record the
 * resulting provenance at the same time.
 */
export function applyAcceptedScalarProposal(scenario: FdsScenario, proposal: AiFieldProposal): FdsScenario {
  if (!ALLOWED_AI_SCALAR_PATHS.has(proposal.path)) {
    throw new Error(`AI proposal path is not allowed in V1: ${proposal.path}`);
  }
  const parts = proposal.path.split("/").filter(Boolean);
  const clone = structuredClone(scenario) as FdsScenario & Record<string, unknown>;
  let cursor: Record<string, unknown> = clone;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    if (!key || key === "__proto__" || key === "constructor" || key === "prototype") {
      throw new Error("Unsafe proposal path");
    }
    const next = cursor[key];
    if (!next || typeof next !== "object" || Array.isArray(next)) throw new Error("Invalid proposal path");
    cursor = next as Record<string, unknown>;
  }
  const key = parts[parts.length - 1];
  if (!key || key === "__proto__" || key === "constructor" || key === "prototype") {
    throw new Error("Unsafe proposal path");
  }
  cursor[key] = proposal.proposedValue;

  const status = acceptedProvenanceStatus(proposal.provenanceStatus);
  const record = {
    path: proposal.path,
    status,
    requiredForRun: false,
    ...(proposal.sourceId ? { sourceId: proposal.sourceId } : {}),
    note: `Accepted AI field proposal. Rationale: ${proposal.reason}`,
  } satisfies FdsScenario["provenance"][number];

  clone.provenance = [...clone.provenance.filter((item) => item.path !== proposal.path), record];
  return clone;
}
