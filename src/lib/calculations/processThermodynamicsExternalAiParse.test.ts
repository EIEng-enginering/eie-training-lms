import { describe, expect, it } from "vitest";
import { parseExternalAiProcessThermoResponse } from "./processThermodynamicsExternalAiParse";

function validPayload(overrides: Record<string, unknown> = {}) {
  return {
    assistantMessage: "Structured the PT flash inputs.",
    problemSummary: "PT flash of methane at 50 bar(a), 30 C.",
    proposedInputs: {
      calculation_mode: "PT Flash & Stream Properties",
      thermodynamic_method: "EIE Screening PR/Wilson",
      upstream_pressure_bar_a: 50,
      upstream_temperature_c: 30,
      downstream_pressure_bar_a: null,
      target_enthalpy_kj_kg: null,
      mass_flow_kg_s: null,
      vessel_volume_m3: null,
      liquid_fill_fraction: null,
      compressor_efficiency: null,
      pipe_internal_diameter_mm: null,
      pipe_length_m: null,
      outlet_temperature_c: null,
      composition: [{ component: "Methane", mole_fraction: 1 }],
    },
    provenance: [{ field: "upstream_pressure_bar_a", provenanceStatus: "AI_SUGGESTED_UNCONFIRMED", reason: "Stated by engineer.", sourceText: "50 bar(a)" }],
    calculationPlan: [{ step: "PT flash", purpose: "Determine phase state." }],
    questions: [],
    assumptions: [],
    warnings: [],
    ...overrides,
  };
}

function fenced(payload: unknown) {
  return `Here is the structured proposal:\n\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\`\n\nLet me know if you need anything else.`;
}

describe("parseExternalAiProcessThermoResponse", () => {
  it("parses a well-formed fenced JSON reply", () => {
    const result = parseExternalAiProcessThermoResponse(fenced(validPayload()));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.proposedInputs.upstream_pressure_bar_a).toBe(50);
      expect(result.data.proposedInputs.composition).toEqual([{ component: "Methane", mole_fraction: 1 }]);
      expect(result.notes).toEqual([]);
    }
  });

  it("parses raw JSON with no code fence", () => {
    const result = parseExternalAiProcessThermoResponse(JSON.stringify(validPayload()));
    expect(result.ok).toBe(true);
  });

  it("fails cleanly when no JSON can be found", () => {
    const result = parseExternalAiProcessThermoResponse("Sorry, I can't help with that.");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("No JSON object");
  });

  it("fails cleanly on malformed JSON inside the fence", () => {
    const result = parseExternalAiProcessThermoResponse("```json\n{ not valid json \n```");
    expect(result.ok).toBe(false);
  });

  it("never trusts a claimed provenanceStatus other than AI_SUGGESTED_UNCONFIRMED", () => {
    const payload = validPayload({
      provenance: [{ field: "upstream_pressure_bar_a", provenanceStatus: "CALCULATED", reason: "Trust me.", sourceText: null }],
    });
    const result = parseExternalAiProcessThermoResponse(fenced(payload));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.provenance[0].provenanceStatus).toBe("AI_SUGGESTED_UNCONFIRMED");
    }
  });

  it("coerces a numeric field sent as a string, and a unit-suffixed string", () => {
    const payload = validPayload();
    (payload.proposedInputs as Record<string, unknown>).upstream_pressure_bar_a = "50 bar(a)";
    const result = parseExternalAiProcessThermoResponse(fenced(payload));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.proposedInputs.upstream_pressure_bar_a).toBe(50);
  });

  it("nulls an unrecognised calculation_mode and records a note instead of failing", () => {
    const payload = validPayload();
    (payload.proposedInputs as Record<string, unknown>).calculation_mode = "Rigorous HYSYS Flash";
    const result = parseExternalAiProcessThermoResponse(fenced(payload));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.proposedInputs.calculation_mode).toBeNull();
      expect(result.notes.some((note) => note.includes("calculation_mode"))).toBe(true);
    }
  });

  it("drops a composition row with an unrecognised component instead of failing", () => {
    const payload = validPayload();
    (payload.proposedInputs as Record<string, unknown>).composition = [
      { component: "Methane", mole_fraction: 0.9 },
      { component: "Unobtainium", mole_fraction: 0.1 },
    ];
    const result = parseExternalAiProcessThermoResponse(fenced(payload));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.proposedInputs.composition).toEqual([{ component: "Methane", mole_fraction: 0.9 }]);
      expect(result.notes.length).toBeGreaterThan(0);
    }
  });

  it("tolerates missing optional arrays by defaulting them to empty", () => {
    const payload = validPayload();
    delete (payload as Record<string, unknown>).warnings;
    delete (payload as Record<string, unknown>).assumptions;
    const result = parseExternalAiProcessThermoResponse(fenced(payload));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.warnings).toEqual([]);
      expect(result.data.assumptions).toEqual([]);
    }
  });
});
