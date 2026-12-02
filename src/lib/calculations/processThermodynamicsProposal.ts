import type { InputValue } from "@/components/calculations/types";
import type { ProcessThermoSetupResponse } from "./processThermodynamicsAiProvider";

const ALLOWED_FIELDS = [
  "calculation_mode",
  "thermodynamic_method",
  "upstream_pressure_bar_a",
  "upstream_temperature_c",
  "downstream_pressure_bar_a",
  "target_enthalpy_kj_kg",
  "mass_flow_kg_s",
  "vessel_volume_m3",
  "liquid_fill_fraction",
  "compressor_efficiency",
  "pipe_internal_diameter_mm",
  "pipe_length_m",
  "outlet_temperature_c",
  "composition",
] as const;

type AllowedField = (typeof ALLOWED_FIELDS)[number];

export type AcceptedProcessThermoProposal = {
  patch: Record<string, InputValue>;
  provenancePatch: Record<string, InputValue>;
};

/**
 * Explicit allowlist boundary between AI output and editable calculation inputs.
 * The AI response object is never spread into the case. Accepted values remain
 * traceable as AI-originated and human-accepted.
 */
export function buildAcceptedProcessThermoProposal(
  proposal: ProcessThermoSetupResponse,
  acceptedFields?: readonly string[],
): AcceptedProcessThermoProposal {
  const allowed = new Set<AllowedField>(ALLOWED_FIELDS);
  const requested = acceptedFields ? new Set(acceptedFields) : null;
  const patch: Record<string, InputValue> = {};
  const provenancePatch: Record<string, InputValue> = {};
  const proposed = proposal.proposedInputs as Record<string, unknown>;

  for (const field of ALLOWED_FIELDS) {
    if (!allowed.has(field) || (requested && !requested.has(field))) continue;
    const value = proposed[field];
    if (value === null || value === undefined) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || Array.isArray(value)) {
      patch[field] = value as InputValue;
    }
  }

  for (const item of proposal.provenance) {
    if (!allowed.has(item.field as AllowedField)) continue;
    if (requested && !requested.has(item.field)) continue;
    if (!(item.field in patch)) continue;
    provenancePatch[item.field] = {
      type: "ASSUMED_USER_APPROVED",
      origin: "AI_SUGGESTED_UNCONFIRMED",
      reason: item.reason,
      sourceText: item.sourceText ?? "",
    };
  }

  return { patch, provenancePatch };
}
