import { describe, expect, it } from "vitest";
import {
  MockProcessThermodynamicsAiProvider,
  ProcessThermoInterpretationResponseSchema,
  ProcessThermoSetupResponseSchema,
} from "./processThermodynamicsAiProvider";

describe("ProcessThermoSetupResponseSchema", () => {
  it("accepts a controlled setup proposal with null missing data", () => {
    const parsed = ProcessThermoSetupResponseSchema.parse({
      assistantMessage: "Need more data.",
      problemSummary: "PT flash of a gas stream.",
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
        composition: null,
      },
      provenance: [],
      calculationPlan: [],
      questions: [{ id: "composition", question: "What is the fluid composition?", importance: "REQUIRED_BEFORE_RUN" }],
      assumptions: [],
      warnings: [],
    });
    expect(parsed.proposedInputs.upstream_pressure_bar_a).toBe(50);
  });
});

describe("ProcessThermoInterpretationResponseSchema", () => {
  it("requires advisoryOnly=true", () => {
    expect(() => ProcessThermoInterpretationResponseSchema.parse({
      narrative: "x", keyResults: [], engineeringObservations: [], assumptions: [], warnings: [], limitations: [], suggestedNextChecks: [], reportOutline: [], advisoryOnly: false,
    })).toThrow();
  });
});

describe("MockProcessThermodynamicsAiProvider", () => {
  it("keeps result interpretation usable without an AI provider", async () => {
    const provider = new MockProcessThermodynamicsAiProvider();
    const interpretation = await provider.interpretRun();
    expect(interpretation.narrative).toContain("not configured");
    expect(interpretation.advisoryOnly).toBe(true);
  });
});
