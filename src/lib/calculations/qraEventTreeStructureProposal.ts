import type { QraBranchFields, QraScenarioStructureFields } from "./qraAiProvider";

/**
 * Applies an accepted QRA event-tree/scenario *structure* AI proposal into
 * form-ready rows, following the same pattern as
 * qraProjectProposal.ts::buildAcceptedSystemRow() -- an explicit field
 * allowlist (there is nothing to spread here either way, since
 * QraBranchFields/QraScenarioStructureFields already only carry the
 * structural fields), a textual audit note, and never written into
 * `values` until an explicit per-item Accept click.
 *
 * The one property that matters most here: `probability`,
 * `occupancy_factor` and `wind_direction_probability` are always written
 * as an empty string, exactly matching QRAManualForm.tsx's own "Add
 * branch"/"Add scenario" row templates for a blank manually-added row.
 * QRASystem's Pydantic model requires a real float 0-1 for probability
 * with no default (qra_module.py), so this is not just a UI nicety --
 * the case genuinely cannot execute until a human fills these in. The
 * assistant that produced the proposal (QRA_EVENT_TREE_STRUCTURE_SYSTEM_RULES)
 * has no field in its response schema to put a probability in even if it
 * tried; this row builder enforces the same boundary a second time on the
 * way into the form, independent of what the AI response happened to
 * contain.
 */

function auditNote(origin: string, actorName: string, reason: string, acceptedAt: Date): string {
  return `${origin}; accepted by ${actorName} on ${acceptedAt.toISOString()}. Rationale: ${reason}`;
}

export function buildAcceptedBranchRow(
  proposal: { branch: QraBranchFields; reason: string },
  actor: { name: string },
  acceptedAt: Date = new Date(),
): Record<string, unknown> {
  const branch = proposal.branch;
  return {
    tree_name: branch.tree_name,
    hazard_family: branch.hazard_family,
    branch_group: branch.branch_group,
    branch_name: branch.branch_name,
    probability: "",
    source_ref: "",
    notes: auditNote(
      "AI-drafted structure (no probability proposed) by the QRA event-tree assistant -- fill in a probability from your approved methodology before this case can run",
      actor.name,
      proposal.reason,
      acceptedAt,
    ),
  };
}

export function buildAcceptedScenarioStructureRow(
  proposal: { scenario: QraScenarioStructureFields; reason: string },
  actor: { name: string },
  acceptedAt: Date = new Date(),
): Record<string, unknown> {
  const scenario = proposal.scenario;
  return {
    scenario_name: scenario.scenario_name,
    tree_name: scenario.tree_name,
    material_name: scenario.material_name,
    inventory_name: scenario.inventory_name,
    applies_to_system: scenario.applies_to_system,
    applies_to_hole_size_classes: [],
    selected_branch_names: scenario.selected_branch_names,
    consequence_modes: scenario.consequence_modes,
    occupancy_factor: "",
    wind_direction_probability: "",
    weather_case_name: "",
    notes: auditNote(
      "AI-drafted structure (no occupancy/wind-direction probability proposed) by the QRA event-tree assistant -- fill in occupancy factor, wind-direction probability and hole-size classes before this case can run",
      actor.name,
      proposal.reason,
      acceptedAt,
    ),
  };
}
