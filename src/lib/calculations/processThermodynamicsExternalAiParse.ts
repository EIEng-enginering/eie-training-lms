import { ProcessThermoSetupResponseSchema, type ProcessThermoSetupResponse } from "./processThermodynamicsAiProvider";

/**
 * Parses whatever an engineer pasted back from an external AI tool
 * (ChatGPT, Claude, ...) after sending it the prompt from
 * processThermodynamicsExternalAiPrompt.ts. Deliberately tolerant of small
 * deviations from the requested format -- we do not control that AI's
 * output the way we control our own OpenAI strict-schema calls elsewhere
 * in this codebase, so a single unrecognised enum value or a number sent
 * as a string should not fail the whole paste. What is NOT tolerated:
 * every provenance entry's provenanceStatus is force-normalised to
 * AI_SUGGESTED_UNCONFIRMED regardless of what the pasted text claims --
 * an external AI claiming CALCULATED/CONTROLLED_DATABASE (or anything
 * else) must never survive parsing, matching this codebase's standing
 * rule that only real application code may apply those statuses.
 */

const MODES = [
  "PT Flash & Stream Properties",
  "PH Flash",
  "Bubble / Dew Pressure",
  "Vessel Inventory",
  "Gas Compression",
  "Pressure Reduction (Isenthalpic)",
  "Gas Line Inventory & Velocity",
  "Sensible Heat Duty",
] as const;

const COMPONENTS = [
  "Methane", "Ethane", "Propane", "i-Butane", "n-Butane", "n-Pentane", "n-Hexane", "Carbon Dioxide", "Nitrogen", "Water",
] as const;

const NUMERIC_FIELDS = [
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
] as const;

const IMPORTANCE_VALUES = ["REQUIRED_BEFORE_RUN", "RECOMMENDED", "OPTIONAL"] as const;

export type ExternalAiParseResult =
  | { ok: true; data: ProcessThermoSetupResponse; notes: string[] }
  | { ok: false; error: string };

function extractJsonText(pastedText: string): string | null {
  const fenced = pastedText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const trimmed = pastedText.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) return trimmed;
  const firstBrace = pastedText.indexOf("{");
  const lastBrace = pastedText.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) return pastedText.slice(firstBrace, lastBrace + 1);
  return null;
}

function coerceNullableNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const match = value.match(/-?\d+(\.\d+)?/);
    if (match) {
      const parsed = Number(match[0]);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function normaliseProposedInputs(value: unknown, notes: string[]): Record<string, unknown> {
  const proposed: Record<string, unknown> = value && typeof value === "object" && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {};

  if (typeof proposed.calculation_mode === "string" && !(MODES as readonly string[]).includes(proposed.calculation_mode)) {
    notes.push(`Ignored an unrecognised calculation_mode "${proposed.calculation_mode}".`);
    proposed.calculation_mode = null;
  }
  if (typeof proposed.thermodynamic_method === "string" && proposed.thermodynamic_method !== "EIE Screening PR/Wilson") {
    notes.push(`Ignored an unrecognised thermodynamic_method "${proposed.thermodynamic_method}" -- only "EIE Screening PR/Wilson" is supported.`);
    proposed.thermodynamic_method = null;
  }

  for (const field of NUMERIC_FIELDS) {
    if (field in proposed && proposed[field] !== null && proposed[field] !== undefined) {
      const coerced = coerceNullableNumber(proposed[field]);
      if (coerced === null && proposed[field] !== null) {
        notes.push(`Could not read a number for "${field}" from "${String(proposed[field])}"; left it blank.`);
      }
      proposed[field] = coerced;
    } else {
      proposed[field] = null;
    }
  }

  if (Array.isArray(proposed.composition)) {
    const rows = proposed.composition
      .map((row) => {
        if (!row || typeof row !== "object") return null;
        const record = row as Record<string, unknown>;
        const component = String(record.component ?? "");
        if (!(COMPONENTS as readonly string[]).includes(component)) return null;
        const moleFraction = coerceNullableNumber(record.mole_fraction);
        if (moleFraction === null) return null;
        return { component, mole_fraction: moleFraction };
      })
      .filter((row): row is { component: string; mole_fraction: number } => row !== null);
    if (rows.length !== proposed.composition.length) {
      notes.push("Dropped one or more composition rows with an unrecognised component or missing mole fraction.");
    }
    proposed.composition = rows.length ? rows : null;
  } else {
    proposed.composition = null;
  }

  return proposed;
}

function normaliseProvenance(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && typeof (item as Record<string, unknown>).field === "string")
    .map((item) => ({
      field: item.field,
      // Never trust the pasted text's own claimed status -- see file docstring.
      provenanceStatus: "AI_SUGGESTED_UNCONFIRMED",
      reason: typeof item.reason === "string" ? item.reason : "",
      sourceText: typeof item.sourceText === "string" ? item.sourceText : null,
    }));
}

function normaliseQuestions(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && typeof (item as Record<string, unknown>).question === "string")
    .map((item, index) => ({
      id: typeof item.id === "string" && item.id ? item.id : `q${index + 1}`,
      question: item.question,
      importance: (IMPORTANCE_VALUES as readonly string[]).includes(String(item.importance)) ? item.importance : "RECOMMENDED",
    }));
}

function normaliseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function parseExternalAiProcessThermoResponse(pastedText: string): ExternalAiParseResult {
  const jsonText = extractJsonText(pastedText);
  if (!jsonText) {
    return { ok: false, error: "No JSON object was found in the pasted text. Make sure you copied the AI's whole reply, including the ```json code block." };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "The pasted JSON could not be parsed. Ask the AI to resend its reply as a single, complete JSON code block with no extra text inside it." };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "The pasted JSON must be a single object, not a list or a plain value." };
  }

  const obj = raw as Record<string, unknown>;
  const notes: string[] = [];

  const normalised = {
    assistantMessage: typeof obj.assistantMessage === "string" ? obj.assistantMessage : "",
    problemSummary: typeof obj.problemSummary === "string" ? obj.problemSummary : "",
    proposedInputs: normaliseProposedInputs(obj.proposedInputs, notes),
    provenance: normaliseProvenance(obj.provenance),
    calculationPlan: Array.isArray(obj.calculationPlan)
      ? obj.calculationPlan.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && typeof (item as Record<string, unknown>).step === "string" && typeof (item as Record<string, unknown>).purpose === "string")
      : [],
    questions: normaliseQuestions(obj.questions),
    assumptions: normaliseStringArray(obj.assumptions),
    warnings: normaliseStringArray(obj.warnings),
  };

  const parsed = ProcessThermoSetupResponseSchema.safeParse(normalised);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const path = firstIssue?.path?.length ? ` (at ${firstIssue.path.join(".")})` : "";
    return { ok: false, error: `The pasted response didn't match the required structure${path}: ${firstIssue?.message ?? "unknown validation error"}.` };
  }

  return { ok: true, data: parsed.data, notes };
}
