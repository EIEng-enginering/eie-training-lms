import type { QraInventoryFields, QraPopulationSetFields, QraSystemFields, QraWeatherFields } from "./qraAiProvider";

/**
 * Applies an accepted QRA whole-project AI proposal (systems, inventories,
 * weather, population) into form-ready rows, following the exact same
 * pattern as qraMaterialProposal.ts::buildAcceptedMaterialRow() -- an
 * explicit field allowlist copy (never a spread of the AI's response),
 * a textual audit note in the row's own `notes` field (these QRA
 * entities have no structured provenance record either, same honest
 * finding as Phase 4/6), and never written into `values` until an
 * explicit per-item Accept click.
 */

const ALLOWED_SYSTEM_PROPOSAL_FIELDS = [
  "system_name",
  "fluid",
  "phase",
  "segment_kind",
  "operating_pressure_barg",
  "operating_temperature_c",
  "notes",
] as const satisfies readonly (keyof QraSystemFields)[];

const ALLOWED_INVENTORY_PROPOSAL_FIELDS = [
  "inventory_name",
  "system_name",
  "material_name",
  "operating_pressure_barg",
  "operating_temperature_c",
  "inventory_kg",
  "notes",
] as const satisfies readonly (keyof QraInventoryFields)[];

const ALLOWED_WEATHER_PROPOSAL_FIELDS = [
  "name",
  "stability_class",
  "wind_speed_m_s",
  "wind_direction_sector",
  "notes",
] as const satisfies readonly (keyof QraWeatherFields)[];

function auditNote(origin: string, actorName: string, reason: string, acceptedAt: Date): string {
  return `${origin}; accepted by ${actorName} on ${acceptedAt.toISOString()}. Rationale: ${reason}`;
}

function allowlistCopy<T extends Record<string, unknown>>(source: T, fields: readonly (keyof T)[]): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const field of fields) {
    const value = source[field];
    if (value !== undefined) {
      row[field as string] = value;
    }
  }
  return row;
}

export function buildAcceptedSystemRow(
  proposal: { system: QraSystemFields; reason: string },
  actor: { name: string },
  acceptedAt: Date = new Date(),
): Record<string, unknown> {
  const row = allowlistCopy(proposal.system, ALLOWED_SYSTEM_PROPOSAL_FIELDS);
  const priorNotes = typeof row.notes === "string" ? row.notes.trim() : "";
  const note = auditNote("AI-drafted by the QRA project assistant", actor.name, proposal.reason, acceptedAt);
  row.notes = priorNotes ? `${priorNotes}\n${note}` : note;
  return row;
}

export function buildAcceptedInventoryRow(
  proposal: { inventory: QraInventoryFields; reason: string },
  actor: { name: string },
  acceptedAt: Date = new Date(),
): Record<string, unknown> {
  const row = allowlistCopy(proposal.inventory, ALLOWED_INVENTORY_PROPOSAL_FIELDS);
  const priorNotes = typeof row.notes === "string" ? row.notes.trim() : "";
  const note = auditNote("AI-drafted by the QRA project assistant", actor.name, proposal.reason, acceptedAt);
  row.notes = priorNotes ? `${priorNotes}\n${note}` : note;
  return row;
}

export function buildAcceptedWeatherRow(
  proposal: { weather: QraWeatherFields; reason: string },
  actor: { name: string },
  acceptedAt: Date = new Date(),
): Record<string, unknown> {
  const row = allowlistCopy(proposal.weather, ALLOWED_WEATHER_PROPOSAL_FIELDS);
  // Weather has no numeric-only field for "this is a placeholder" -- the
  // illustrative-default warning belongs in the row's own notes so it
  // travels with the saved case, not just the transient chat response.
  const priorNotes = typeof row.notes === "string" ? row.notes.trim() : "";
  const note = auditNote(
    "AI-drafted illustrative placeholder weather case by the QRA project assistant -- replace with real site meteorological data before this run is used for anything but screening",
    actor.name,
    proposal.reason,
    acceptedAt,
  );
  row.notes = priorNotes ? `${priorNotes}\n${note}` : note;
  return row;
}

export function buildAcceptedPopulationSetRow(proposal: { populationSet: QraPopulationSetFields; reason: string }): Record<string, unknown> {
  const set = proposal.populationSet;
  // Neither QRAPopulationSet nor QRAPopulationPoint has a notes/
  // provenance field (confirmed by reading qra_module.py before writing
  // this function -- same honest finding as Phase 4's receptor work).
  // Unlike materials/systems/inventories/weather, there is nowhere to
  // record an AI-drafted audit note that Pydantic will actually keep on
  // the next validate/run cycle (an unknown extra key is silently
  // dropped by Pydantic's default extra='ignore', not preserved) -- so,
  // honestly, no per-accept audit note is attempted here. The set's own
  // name carries a plain-text marker instead, which *is* a real,
  // declared, always-preserved field. `proposal.reason` is still shown
  // to the user in the review card before they accept; it just isn't
  // persisted onto the row itself.
  return {
    name: `${set.name} (AI-drafted, review before use)`,
    points: set.points.map((point) => ({
      name: point.name,
      population: point.population,
      x_m: point.x_m ?? 0,
      y_m: point.y_m ?? 0,
      vulnerability_multiplier: 1.0,
      indoor_fraction: point.indoor_fraction ?? 0,
    })),
  };
}
