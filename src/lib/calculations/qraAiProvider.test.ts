import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_QRA_AI_MODEL,
  MockQraAiProvider,
  QRA_AI_DESCRIPTION_MAX_CHARS,
  QraEventTreeStructureResponseSchema,
  QraMaterialDraftResponseSchema,
  QraProjectDraftResponseSchema,
  QraRunInterpretationResponseSchema,
  qraAiModel,
} from "./qraAiProvider";

describe("QRA_AI_DESCRIPTION_MAX_CHARS", () => {
  it("is generous enough for a ~10,000-15,000 word facility description", () => {
    // Average English word length (~5 chars) plus a trailing space -- a
    // 15,000-word description should still fit comfortably under the cap.
    const roughCharsFor15000Words = 15_000 * 6;
    expect(QRA_AI_DESCRIPTION_MAX_CHARS).toBeGreaterThan(roughCharsFor15000Words);
  });
});

describe("qraAiModel", () => {
  const originalValue = process.env.QRA_AI_MODEL;
  afterEach(() => {
    if (originalValue === undefined) {
      delete process.env.QRA_AI_MODEL;
    } else {
      process.env.QRA_AI_MODEL = originalValue;
    }
  });

  it("falls back to the documented default when QRA_AI_MODEL is unset", () => {
    delete process.env.QRA_AI_MODEL;
    expect(qraAiModel()).toBe(DEFAULT_QRA_AI_MODEL);
  });

  it("falls back to the default when QRA_AI_MODEL is set to only whitespace", () => {
    process.env.QRA_AI_MODEL = "   ";
    expect(qraAiModel()).toBe(DEFAULT_QRA_AI_MODEL);
  });

  it("uses QRA_AI_MODEL when explicitly set, so a newer model needs no code change", () => {
    process.env.QRA_AI_MODEL = "gpt-6-example";
    expect(qraAiModel()).toBe("gpt-6-example");
  });

  it("trims surrounding whitespace from an explicitly set value", () => {
    process.env.QRA_AI_MODEL = "  gpt-5.3  ";
    expect(qraAiModel()).toBe("gpt-5.3");
  });
});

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

function validProjectDraftResponseObject() {
  return {
    assistantMessage: "Here is a starting draft.",
    materialProposals: [
      {
        material: {
          name: "Natural gas feed",
          representative_substance: "Methane",
          phase: "gas",
          hazard_class: "flammable_gas",
          molecular_weight_g_mol: 16.043,
          k_ratio: null,
          gas_constant_j_kgk: null,
          liquid_density_kg_m3: null,
          lower_heating_value_mj_kg: 50.0,
          flammable_endpoint_ppm: 50000,
          toxic_endpoint_ppm: null,
          notes: "",
        },
        reason: "Description names a natural gas plant.",
      },
    ],
    systemProposals: [
      {
        system: { system_name: "Gas processing train", fluid: "Natural gas", phase: "gas", segment_kind: "topsides", operating_pressure_barg: null, operating_temperature_c: null, notes: "" },
        reason: "Description mentions gas processing.",
      },
    ],
    inventoryProposals: [],
    weatherProposals: [
      {
        weather: { name: "Neutral baseline", stability_class: "D", wind_speed_m_s: 3.5, wind_direction_sector: "prevailing", notes: "" },
        reason: "Common illustrative default.",
      },
    ],
    populationProposals: [],
    deferredSections: [
      { section: "Event tree and scenarios", reason: "Requires an approved ignition/detection/isolation probability methodology." },
    ],
    questions: [{ id: "Q1", question: "What is the actual composition of the feed gas?", importance: "RECOMMENDED" }],
    assumptions: [],
    warnings: [],
  };
}

describe("QraProjectDraftResponseSchema", () => {
  it("parses a well-formed whole-project draft response", () => {
    const parsed = QraProjectDraftResponseSchema.parse(validProjectDraftResponseObject());
    expect(parsed.materialProposals).toHaveLength(1);
    expect(parsed.systemProposals).toHaveLength(1);
    expect(parsed.deferredSections[0].section).toBe("Event tree and scenarios");
  });

  it("has no field anywhere for event-tree branches, scenario definitions or parts-count rows", () => {
    const parsed = QraProjectDraftResponseSchema.parse(validProjectDraftResponseObject());
    const keys = Object.keys(parsed);
    expect(keys.some((key) => /eventTree|scenario|partsCount/i.test(key))).toBe(false);
  });

  it("rejects an unknown weather stability class", () => {
    const invalid = validProjectDraftResponseObject();
    invalid.weatherProposals[0].weather.stability_class = "Z";
    expect(() => QraProjectDraftResponseSchema.parse(invalid)).toThrow();
  });

  it("rejects a non-positive wind speed", () => {
    const invalid = validProjectDraftResponseObject();
    invalid.weatherProposals[0].weather.wind_speed_m_s = 0;
    expect(() => QraProjectDraftResponseSchema.parse(invalid)).toThrow();
  });

  it("rejects an unknown system segment kind", () => {
    const invalid = validProjectDraftResponseObject();
    invalid.systemProposals[0].system.segment_kind = "made_up_segment";
    expect(() => QraProjectDraftResponseSchema.parse(invalid)).toThrow();
  });
});

describe("MockQraAiProvider.draftProject", () => {
  it("returns a not-configured message with no proposals when OPENAI_API_KEY is unset", async () => {
    const provider = new MockQraAiProvider();
    const result = await provider.draftProject();
    expect(result.materialProposals).toEqual([]);
    expect(result.systemProposals).toEqual([]);
    expect(result.inventoryProposals).toEqual([]);
    expect(result.weatherProposals).toEqual([]);
    expect(result.populationProposals).toEqual([]);
    expect(result.deferredSections).toEqual([]);
    expect(result.assistantMessage).toContain("not configured");
  });
});

function validEventTreeStructureResponseObject() {
  return {
    assistantMessage: "Here is a proposed event-tree structure.",
    branchProposals: [
      {
        branch: { tree_name: "Flammable gas release", hazard_family: "flammable_gas", branch_group: "ignition_outcome", branch_name: "Immediate ignition" },
        reason: "Standard ignition-outcome branch.",
      },
    ],
    scenarioProposals: [
      {
        scenario: {
          scenario_name: "Export compressor jet fire",
          tree_name: "Flammable gas release",
          material_name: "Natural gas feed",
          inventory_name: "Compressor inventory",
          applies_to_system: "Export compressor",
          selected_branch_names: ["Immediate ignition"],
          consequence_modes: ["jet_fire"],
        },
        reason: "Gas-phase system implies a jet-fire consequence.",
      },
    ],
    questions: [{ id: "Q1", question: "Confirm the ignition-outcome branch names against your approved event tree.", importance: "REQUIRED_BEFORE_RUN" }],
    assumptions: [],
    warnings: [],
  };
}

describe("QraEventTreeStructureResponseSchema", () => {
  it("parses a well-formed structure-only response", () => {
    const parsed = QraEventTreeStructureResponseSchema.parse(validEventTreeStructureResponseObject());
    expect(parsed.branchProposals).toHaveLength(1);
    expect(parsed.scenarioProposals).toHaveLength(1);
  });

  it("has no field anywhere for probability, frequency or occupancy", () => {
    const parsed = QraEventTreeStructureResponseSchema.parse(validEventTreeStructureResponseObject());
    const branchKeys = Object.keys(parsed.branchProposals[0].branch);
    const scenarioKeys = Object.keys(parsed.scenarioProposals[0].scenario);
    const forbidden = /probability|frequency|occupancy/i;
    expect(branchKeys.some((key) => forbidden.test(key))).toBe(false);
    expect(scenarioKeys.some((key) => forbidden.test(key))).toBe(false);
  });

  it("rejects an unrecognized field on a branch proposal (e.g. a smuggled probability)", () => {
    const invalid = validEventTreeStructureResponseObject() as unknown as Record<string, unknown>;
    (invalid.branchProposals as Array<Record<string, unknown>>)[0].branch = {
      ...(invalid.branchProposals as Array<{ branch: Record<string, unknown> }>)[0].branch,
      probability: 0.1,
    };
    // zod's default object parsing strips unknown keys rather than
    // throwing, so assert the strip actually happened instead of
    // expecting a throw.
    const parsed = QraEventTreeStructureResponseSchema.parse(invalid);
    expect("probability" in parsed.branchProposals[0].branch).toBe(false);
  });
});

describe("MockQraAiProvider.draftEventTreeStructure", () => {
  it("returns a not-configured message with no proposals when OPENAI_API_KEY is unset", async () => {
    const provider = new MockQraAiProvider();
    const result = await provider.draftEventTreeStructure();
    expect(result.branchProposals).toEqual([]);
    expect(result.scenarioProposals).toEqual([]);
    expect(result.assistantMessage).toContain("not configured");
  });
});
