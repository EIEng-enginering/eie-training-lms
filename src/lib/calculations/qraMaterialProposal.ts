import type { QraMaterialFields } from "./qraAiProvider";

/**
 * Applies an accepted QRA material AI proposal into a form-ready material
 * row (Integrated QRA programme, Phase 6 --
 * docs/consequence/INTEGRATED_QRA_PROGRAMME.md). Modelled on
 * src/lib/fds/aiProposalPaths.ts's applyAcceptedScalarProposal(), adapted
 * to a whole-entity proposal instead of a scalar JSON-pointer path: QRA
 * materials are array entries (src/components/calculations/QRAManualForm.tsx),
 * so a fragile index-addressed path (SECURITY_AND_OPENAI_INTEGRATION.md
 * section 5's "allowlisted mutation paths") is the wrong shape here --
 * this always builds a brand-new row from an explicit field allowlist,
 * never spreading the AI's response object directly into application
 * state.
 *
 * **Honest scope**: qra_module.py's `QRAMaterial` (and every other QRA
 * input entity) has no field-level provenance record at all -- confirmed
 * by reading the Pydantic model before writing this module, same finding
 * already recorded for QRAPopulationPoint in Phase 4. There is therefore
 * no structured provenance status to write "AI_SUGGESTED_UNCONFIRMED" /
 * "ASSUMED_USER_APPROVED" into on the material object itself. The real
 * safety property this module relies on instead: an AI-proposed material
 * is held only in local review-UI state
 * (QRAManualForm.tsx's ai draft state) and is never written into the
 * project's `values` bag -- the only thing the calculation engine ever
 * sees -- until this function runs, which happens only on an explicit
 * user "Accept" click. An unaccepted proposal cannot reach a run at all,
 * which is at least as strong a guarantee as a status flag that gates
 * validation. What *is* recorded, honestly, is a textual audit note
 * (the material's free-text `notes` field already exists on
 * `QRAMaterial`) stating the AI origin, the accepting user, the
 * timestamp and the AI's stated rationale -- visible and inspectable,
 * but not a structured, queryable provenance record. Building that
 * (DATA_PROVENANCE_AND_REVIEW_SPEC.md's full per-field record shape) for
 * QRA's whole input surface is a real, separate, cross-cutting schema
 * migration, not undertaken in this phase -- see the Phase 6 decision
 * record.
 */
export const ALLOWED_MATERIAL_PROPOSAL_FIELDS = [
  "name",
  "representative_substance",
  "phase",
  "hazard_class",
  "molecular_weight_g_mol",
  "k_ratio",
  "gas_constant_j_kgk",
  "liquid_density_kg_m3",
  "lower_heating_value_mj_kg",
  "flammable_endpoint_ppm",
  "toxic_endpoint_ppm",
  "notes",
] as const satisfies readonly (keyof QraMaterialFields)[];

export type AcceptedMaterialProposal = {
  material: QraMaterialFields;
  reason: string;
  sourceId?: string;
};

export function buildAcceptedMaterialRow(
  proposal: AcceptedMaterialProposal,
  actor: { name: string },
  acceptedAt: Date = new Date(),
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  // Explicit allowlist copy -- never spread proposal.material directly, so
  // a field outside this list (even if it somehow survived the strict
  // OpenAI schema and zod parse upstream) can never reach application
  // state (SECURITY_AND_OPENAI_INTEGRATION.md section 5).
  for (const field of ALLOWED_MATERIAL_PROPOSAL_FIELDS) {
    const value = proposal.material[field];
    if (value !== undefined) {
      row[field] = value;
    }
  }
  // Composition is an array field, deliberately out of scope for this AI
  // proposal shape (see module docstring) -- always starts empty; a human
  // enters it manually, same as any other new material row.
  row.composition_lines = [];

  const priorNotes = typeof row.notes === "string" ? row.notes.trim() : "";
  const sourceNote = proposal.sourceId ? ` (source: ${proposal.sourceId})` : "";
  const auditNote = `AI-drafted by the QRA material input assistant; accepted by ${actor.name} on ${acceptedAt.toISOString()}. Rationale: ${proposal.reason}${sourceNote}`;
  row.notes = priorNotes ? `${priorNotes}\n${auditNote}` : auditNote;

  return row;
}
