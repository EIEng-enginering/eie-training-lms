import { describe, expect, it } from "vitest";
import { buildAcceptedProcessThermoProposal } from "./processThermodynamicsProposal";
import type { ProcessThermoSetupResponse } from "./processThermodynamicsAiProvider";

function proposal(): ProcessThermoSetupResponse {
  return {
    assistantMessage: "Proposal ready.",
    problemSummary: "Compress methane from 50 to 100 bar(a).",
    proposedInputs: {
      calculation_mode: "Gas Compression",
      thermodynamic_method: "EIE Screening PR/Wilson",
      upstream_pressure_bar_a: 50,
      upstream_temperature_c: 30,
      downstream_pressure_bar_a: 100,
      target_enthalpy_kj_kg: null,
      mass_flow_kg_s: 10,
      vessel_volume_m3: null,
      liquid_fill_fraction: null,
      compressor_efficiency: null,
      pipe_internal_diameter_mm: null,
      pipe_length_m: null,
      outlet_temperature_c: null,
      composition: [{ component: "Methane", mole_fraction: 1 }],
    },
    provenance: [
      { field: "upstream_pressure_bar_a", provenanceStatus: "AI_SUGGESTED_UNCONFIRMED", reason: "Stated by user.", sourceText: "50 bar(a)" },
      { field: "downstream_pressure_bar_a", provenanceStatus: "AI_SUGGESTED_UNCONFIRMED", reason: "Stated by user.", sourceText: "100 bar(a)" },
    ],
    calculationPlan: [{ step: "Gas Compression", purpose: "Estimate discharge temperature and screening duty." }],
    questions: [{ id: "eta", question: "What compressor efficiency should be used?", importance: "REQUIRED_BEFORE_RUN" }],
    assumptions: [],
    warnings: [],
  };
}

describe("buildAcceptedProcessThermoProposal", () => {
  it("copies only non-null allowlisted fields selected by the engineer", () => {
    const accepted = buildAcceptedProcessThermoProposal(proposal(), ["calculation_mode", "upstream_pressure_bar_a"]);
    expect(accepted.patch.calculation_mode).toBe("Gas Compression");
    expect(accepted.patch.upstream_pressure_bar_a).toBe(50);
    expect("downstream_pressure_bar_a" in accepted.patch).toBe(false);
    expect("compressor_efficiency" in accepted.patch).toBe(false);
  });

  it("preserves AI origin while recording human acceptance", () => {
    const accepted = buildAcceptedProcessThermoProposal(proposal(), ["upstream_pressure_bar_a"]);
    expect(accepted.provenancePatch.upstream_pressure_bar_a).toMatchObject({
      type: "ASSUMED_USER_APPROVED",
      origin: "AI_SUGGESTED_UNCONFIRMED",
    });
  });
});
