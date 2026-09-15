import { describe, expect, it } from "vitest";
import { MockQraAiProvider, QraMaterialDraftResponseSchema, QraRunInterpretationResponseSchema } from "./qraAiProvider";

function validResponseObject() {
  return {
    assistantMessage: "Here is a proposal.",
    materialProposals: [
      {
        material: {
          name: "Methane feed gas",
          representative_substance: "Methane",
          phase: "gas",
          hazard_class: "flammable_gas",
          molecular_weight_g_mol: 16.043,
          k_ratio: 1.32,
          gas_constant_j_kgk: 518.3,
          liquid_density_kg_m3: null,
          lower_heating_value_mj_kg: 50.0,
          flammable_endpoint_ppm: 50000,
          toxic_endpoint_ppm: null,
          notes: "",
        },
        provenanceStatus: "AI_SUGGESTED_UNCONFIRMED",
        sourceId: null,
        reason: "User described methane feed gas.",
      },
    ],
    questions: [],
    assumptions: [],
    warnings: [],
  };
}

describe("QraMaterialDraftResponseSchema", () => {
  it("parses a well-formed response, normalizing null optional fields to undefined", () => {
    const parsed = QraMaterialDraftResponseSchema.parse(validResponseObject());
    expect(parsed.materialProposals[0].material.liquid_density_kg_m3).toBeUndefined();
    expect(parsed.materialProposals[0].sourceId).toBeUndefined();
  });

  it("rejects a response that claims CONTROLLED_DATABASE provenance", () => {
    const invalid = validResponseObject();
    invalid.materialProposals[0].provenanceStatus = "CONTROLLED_DATABASE";
    expect(() => QraMaterialDraftResponseSchema.parse(invalid)).toThrow();
  });

  it("rejects a response that claims CALCULATED provenance", () => {
    const invalid = validResponseObject();
    invalid.materialProposals[0].provenanceStatus = "CALCULATED";
    expect(() => QraMaterialDraftResponseSchema.parse(invalid)).toThrow();
  });

  it("rejects an unknown hazard_class", () => {
    const invalid = validResponseObject();
    invalid.materialProposals[0].material.hazard_class = "made_up_class";
    expect(() => QraMaterialDraftResponseSchema.parse(invalid)).toThrow();
  });

  it("rejects an unknown phase", () => {
    const invalid = validResponseObject();
    invalid.materialProposals[0].material.phase = "plasma";
    expect(() => QraMaterialDraftResponseSchema.parse(invalid)).toThrow();
  });

  it("rejects more than 20 material proposals in one response", () => {
    const invalid = validResponseObject();
    invalid.materialProposals = Array.from({ length: 21 }, () => validResponseObject().materialProposals[0]);
    expect(() => QraMaterialDraftResponseSchema.parse(invalid)).toThrow();
  });
});

describe("MockQraAiProvider", () => {
  it("returns a not-configured message with no proposals when OPENAI_API_KEY is unset", async () => {
    const provider = new MockQraAiProvider();
    const result = await provider.draftMaterial();
    expect(result.materialProposals).toEqual([]);
    expect(result.assistantMessage).toContain("not configured");
  });

  it("returns a not-configured advisory-only interpretation when OPENAI_API_KEY is unset", async () => {
    const provider = new MockQraAiProvider();
    const result = await provider.interpretRun();
    expect(result.advisoryOnly).toBe(true);
    expect(result.narrative).toContain("not configured");
    expect(result.principalResultDrivers).toEqual([]);
  });
});

function validInterpretationResponseObject() {
  return {
    narrative: "The dominant scenario is X, contributing most of the individual risk.",
    mostImportantResult: "Maximum individual risk is 2.08e-7 per year.",
    principalResultDrivers: ["Scenario X's jet-fire frequency"],
    majorAssumptions: ["Occupancy factor of 0.35 applied to all scenarios."],
    noteworthyAnomalies: [],
    limitations: ["Screening-level explosion model, not a dedicated study."],
    suggestedNextChecks: ["Review whether Scenario X's isolation philosophy can be improved."],
    advisoryOnly: true,
  };
}

describe("QraRunInterpretationResponseSchema", () => {
  it("parses a well-formed response", () => {
    const parsed = QraRunInterpretationResponseSchema.parse(validInterpretationResponseObject());
    expect(parsed.advisoryOnly).toBe(true);
  });

  it("rejects a response that claims advisoryOnly is false", () => {
    const invalid = { ...validInterpretationResponseObject(), advisoryOnly: false };
    expect(() => QraRunInterpretationResponseSchema.parse(invalid)).toThrow();
  });

  it("rejects a response missing a required field", () => {
    const invalid = validInterpretationResponseObject() as Partial<ReturnType<typeof validInterpretationResponseObject>>;
    delete invalid.limitations;
    expect(() => QraRunInterpretationResponseSchema.parse(invalid)).toThrow();
  });
});
