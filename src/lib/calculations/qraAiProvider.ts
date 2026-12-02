import OpenAI from "openai";
import { z } from "zod";
import {
  QRA_EVENT_TREE_STRUCTURE_SYSTEM_RULES,
  QRA_MATERIAL_INPUT_ASSISTANT_SYSTEM_RULES,
  QRA_PROJECT_DRAFT_SYSTEM_RULES,
  QRA_RUN_INTERPRETATION_SYSTEM_RULES,
} from "./qraAiPrompts";

/**
 * QRA Input Assistant provider (Integrated QRA programme, Phase 6 --
 * docs/consequence/INTEGRATED_QRA_PROGRAMME.md). Modelled directly on
 * src/lib/fds/aiProvider.ts's EngineeringAiProvider pattern: a Mock
 * fallback when OPENAI_API_KEY is unset, a real OpenAI provider using the
 * Responses API with strict json_schema structured output
 * (SECURITY_AND_OPENAI_INTEGRATION.md section 4/14), and a factory that
 * picks between them.
 *
 * V1 scope: QRA material records only (AI_INPUT_ASSISTANT_SPEC.md
 * section 3's "material/service" extraction target). Other entity types
 * (systems, inventories, population, weather, event-tree branches) are
 * not covered by this phase -- see docs/consequence/INTEGRATED_QRA_PROGRAMME.md
 * Phase 6's decision record for why.
 *
 * Model selection: configurable via QRA_AI_MODEL rather than hardcoded
 * (SECURITY_AND_OPENAI_INTEGRATION.md section 14: "Do not hardcode a
 * specific model ID into engineering contracts; keep model selection
 * configurable"). Defaults to a real, currently-documented OpenAI model
 * (confirmed against platform.openai.com/docs/models, not guessed) --
 * but "the latest" model changes faster than this codebase gets
 * redeployed, so set QRA_AI_MODEL in the environment to whatever exact
 * model ID your own OpenAI account currently has access to rather than
 * relying on this default staying current.
 */
export const DEFAULT_QRA_AI_MODEL = "gpt-5.2";

/**
 * Shared description-length ceiling for the QRA AI assistant routes
 * (material-draft, project-draft). ~100,000 characters comfortably fits
 * a very long, detailed facility description (roughly 10,000-15,000
 * words at typical English word length) with headroom, while still
 * being a real bound rather than unlimited -- well inside gpt-5.2's
 * context window, and consistent across both routes so a user isn't
 * surprised by a different limit depending on which assistant they use.
 */
export const QRA_AI_DESCRIPTION_MAX_CHARS = 100_000;

export function qraAiModel(): string {
  return process.env.QRA_AI_MODEL?.trim() || DEFAULT_QRA_AI_MODEL;
}

const HAZARD_CLASSES = ["flammable_gas", "flammable_liquid", "toxic_gas", "toxic_liquid", "combustion_product"] as const;
const PHASES = ["gas", "liquid", "two_phase"] as const;

const nullableNumber = z
  .union([z.number(), z.null()])
  .optional()
  .transform((v) => v ?? undefined);

const MaterialFieldsSchema = z.object({
  name: z.string().min(1).max(200),
  representative_substance: z.string().max(200),
  phase: z.enum(PHASES),
  hazard_class: z.enum(HAZARD_CLASSES),
  molecular_weight_g_mol: nullableNumber,
  k_ratio: nullableNumber,
  gas_constant_j_kgk: nullableNumber,
  liquid_density_kg_m3: nullableNumber,
  lower_heating_value_mj_kg: nullableNumber,
  flammable_endpoint_ppm: nullableNumber,
  toxic_endpoint_ppm: nullableNumber,
  notes: z.string().max(1000),
});

export type QraMaterialFields = z.infer<typeof MaterialFieldsSchema>;

export const QraMaterialDraftResponseSchema = z.object({
  assistantMessage: z.string(),
  materialProposals: z
    .array(
      z.object({
        material: MaterialFieldsSchema,
        provenanceStatus: z.literal("AI_SUGGESTED_UNCONFIRMED"),
        sourceId: z
          .union([z.string().max(200), z.null()])
          .optional()
          .transform((v) => v ?? undefined),
        reason: z.string().max(1000),
      }),
    )
    .max(20),
  questions: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      importance: z.enum(["REQUIRED_BEFORE_RUN", "RECOMMENDED", "OPTIONAL"]),
    }),
  ),
  assumptions: z.array(z.string()),
  warnings: z.array(z.string()),
});

export type QraMaterialDraftResponse = z.infer<typeof QraMaterialDraftResponseSchema>;

export type QraMaterialDraftRequest = {
  description: string;
  currentMaterials?: unknown;
};

/**
 * QRA whole-project draft assistant. Extends the material-only assistant
 * (Phase 6) to also propose systems/inventories/one illustrative weather
 * case/population points from a single plant description -- see
 * QRA_PROJECT_DRAFT_SYSTEM_RULES for the full rules, in particular that
 * event-tree branches, scenario definitions and leak-frequency
 * parts-count rows are deliberately never proposed (they need an
 * approved probability methodology and a real equipment register, never
 * a language-model guess).
 */
const STABILITY_CLASSES = ["A", "B", "C", "D", "E", "F"] as const;
const SEGMENT_KINDS = ["topsides", "subsea", "pipeline", "wellhead", "utility"] as const;

const SystemFieldsSchema = z.object({
  system_name: z.string().min(1).max(200),
  fluid: z.string().max(200),
  phase: z.enum(PHASES),
  segment_kind: z.enum(SEGMENT_KINDS),
  operating_pressure_barg: nullableNumber,
  operating_temperature_c: nullableNumber,
  notes: z.string().max(1000),
});
export type QraSystemFields = z.infer<typeof SystemFieldsSchema>;

const InventoryFieldsSchema = z.object({
  inventory_name: z.string().min(1).max(200),
  system_name: z.string().min(1).max(200),
  material_name: z.string().min(1).max(200),
  operating_pressure_barg: nullableNumber,
  operating_temperature_c: nullableNumber,
  inventory_kg: nullableNumber,
  notes: z.string().max(1000),
});
export type QraInventoryFields = z.infer<typeof InventoryFieldsSchema>;

const WeatherFieldsSchema = z.object({
  name: z.string().min(1).max(200),
  stability_class: z.enum(STABILITY_CLASSES),
  wind_speed_m_s: z.number().gt(0),
  wind_direction_sector: z.string().max(50),
  notes: z.string().max(1000),
});
export type QraWeatherFields = z.infer<typeof WeatherFieldsSchema>;

const PopulationPointFieldsSchema = z.object({
  name: z.string().min(1).max(200),
  population: z.number().min(0),
  x_m: nullableNumber,
  y_m: nullableNumber,
  indoor_fraction: nullableNumber,
});

const PopulationSetFieldsSchema = z.object({
  name: z.string().min(1).max(200),
  points: z.array(PopulationPointFieldsSchema).max(20),
});
export type QraPopulationSetFields = z.infer<typeof PopulationSetFieldsSchema>;

const reasonField = z.string().max(1000);

export const QraProjectDraftResponseSchema = z.object({
  assistantMessage: z.string(),
  materialProposals: z.array(z.object({ material: MaterialFieldsSchema, reason: reasonField })).max(20),
  systemProposals: z.array(z.object({ system: SystemFieldsSchema, reason: reasonField })).max(20),
  inventoryProposals: z.array(z.object({ inventory: InventoryFieldsSchema, reason: reasonField })).max(20),
  weatherProposals: z.array(z.object({ weather: WeatherFieldsSchema, reason: reasonField })).max(3),
  populationProposals: z.array(z.object({ populationSet: PopulationSetFieldsSchema, reason: reasonField })).max(5),
  deferredSections: z.array(z.object({ section: z.string(), reason: z.string() })),
  questions: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      importance: z.enum(["REQUIRED_BEFORE_RUN", "RECOMMENDED", "OPTIONAL"]),
    }),
  ),
  assumptions: z.array(z.string()),
  warnings: z.array(z.string()),
});

export type QraProjectDraftResponse = z.infer<typeof QraProjectDraftResponseSchema>;

export type QraProjectDraftRequest = {
  description: string;
  /** Materials/systems/inventories/weather/population already accepted
   * into this project, for iterative refinement -- when supplied, the
   * assistant is instructed not to repropose an existing entry and to
   * focus on what's still missing (QRA_PROJECT_DRAFT_SYSTEM_RULES's
   * "Iteration" rule). Omit on the first call for a brand-new project. */
  currentProject?: unknown;
};

/**
 * QRA event-tree/scenario *structure* assistant (names and logical
 * groupings only -- see QRA_EVENT_TREE_STRUCTURE_SYSTEM_RULES for why
 * this is a separate, stricter tool from the project draft assistant
 * above). Every accepted branch is written with probability left blank
 * by qraEventTreeStructureProposal.ts, exactly like a manually added
 * row -- there is deliberately no field in this schema for a
 * probability, frequency, occupancy factor or wind-direction
 * probability to ever occupy.
 */
const branchProposalReason = z.string().max(1000);

const BranchFieldsSchema = z.object({
  tree_name: z.string().min(1).max(200),
  hazard_family: z.string().min(1).max(200),
  branch_group: z.string().min(1).max(200),
  branch_name: z.string().min(1).max(200),
});
export type QraBranchFields = z.infer<typeof BranchFieldsSchema>;

const ScenarioStructureFieldsSchema = z.object({
  scenario_name: z.string().min(1).max(200),
  tree_name: z.string().min(1).max(200),
  material_name: z.string().min(1).max(200),
  inventory_name: z.string().max(200),
  applies_to_system: z.string().max(200),
  selected_branch_names: z.array(z.string().min(1).max(200)).min(1).max(10),
  consequence_modes: z.array(z.string().min(1).max(50)).min(1).max(6),
});
export type QraScenarioStructureFields = z.infer<typeof ScenarioStructureFieldsSchema>;

export const QraEventTreeStructureResponseSchema = z.object({
  assistantMessage: z.string(),
  branchProposals: z.array(z.object({ branch: BranchFieldsSchema, reason: branchProposalReason })).max(40),
  scenarioProposals: z.array(z.object({ scenario: ScenarioStructureFieldsSchema, reason: branchProposalReason })).max(40),
  questions: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      importance: z.enum(["REQUIRED_BEFORE_RUN", "RECOMMENDED", "OPTIONAL"]),
    }),
  ),
  assumptions: z.array(z.string()),
  warnings: z.array(z.string()),
});

export type QraEventTreeStructureResponse = z.infer<typeof QraEventTreeStructureResponseSchema>;

export type QraEventTreeStructureRequest = {
  description: string;
  /** Materials/systems/weather already accepted into this project -- the
   * assistant may only reference names it's actually given here, never
   * an invented material/system name. */
  currentProject: unknown;
};

/**
 * QRA Output Analyst (Integrated QRA programme, Phase 7). Response shape
 * matches AI_OUTPUT_ANALYST_SPEC.md section 4's "automatic run summary"
 * fields (most important result, applicable model/regime, major
 * assumptions, warnings, principal result drivers, noteworthy anomalies,
 * limitations, suggested next engineering check) and section 3's
 * authoritative-boundary rule: `advisoryOnly` is always true, and this
 * response is never used to alter or replace the deterministic run.
 */
export const QraRunInterpretationResponseSchema = z.object({
  narrative: z.string(),
  mostImportantResult: z.string(),
  principalResultDrivers: z.array(z.string()),
  majorAssumptions: z.array(z.string()),
  noteworthyAnomalies: z.array(z.string()),
  limitations: z.array(z.string()),
  suggestedNextChecks: z.array(z.string()),
  advisoryOnly: z.literal(true),
});

export type QraRunInterpretationResponse = z.infer<typeof QraRunInterpretationResponseSchema>;

export type QraRunInterpretationRequest = {
  /** Built by qraRunSummary.ts::buildQraRunSummaryForAi() -- a bounded,
   * data-minimized extract of an already-completed run's stored output,
   * never the raw full run. */
  runSummary: unknown;
};

export interface QraAiProvider {
  draftMaterial(request: QraMaterialDraftRequest): Promise<QraMaterialDraftResponse>;
  draftProject(request: QraProjectDraftRequest): Promise<QraProjectDraftResponse>;
  draftEventTreeStructure(request: QraEventTreeStructureRequest): Promise<QraEventTreeStructureResponse>;
  interpretRun(request: QraRunInterpretationRequest): Promise<QraRunInterpretationResponse>;
}

/** Offline-safe fallback, matching src/lib/fds/aiProvider.ts's
 * MockEngineeringAiProvider -- used whenever OPENAI_API_KEY is not
 * configured. */
export class MockQraAiProvider implements QraAiProvider {
  async draftMaterial(): Promise<QraMaterialDraftResponse> {
    return {
      assistantMessage:
        "AI material assistant is not configured (OPENAI_API_KEY is unset). Add materials manually, or set OPENAI_API_KEY to enable natural-language material drafting.",
      materialProposals: [],
      questions: [
        { id: "provider-not-configured", question: "Set OPENAI_API_KEY to enable AI-assisted material drafting.", importance: "RECOMMENDED" },
      ],
      assumptions: [],
      warnings: [],
    };
  }

  async draftProject(): Promise<QraProjectDraftResponse> {
    return {
      assistantMessage:
        "AI project assistant is not configured (OPENAI_API_KEY is unset). Build the project manually, or set OPENAI_API_KEY to enable natural-language project drafting.",
      materialProposals: [],
      systemProposals: [],
      inventoryProposals: [],
      weatherProposals: [],
      populationProposals: [],
      deferredSections: [],
      questions: [
        { id: "provider-not-configured", question: "Set OPENAI_API_KEY to enable AI-assisted project drafting.", importance: "RECOMMENDED" },
      ],
      assumptions: [],
      warnings: [],
    };
  }

  async draftEventTreeStructure(): Promise<QraEventTreeStructureResponse> {
    return {
      assistantMessage:
        "AI event-tree assistant is not configured (OPENAI_API_KEY is unset). Add branches and scenarios manually, or set OPENAI_API_KEY to enable structure drafting.",
      branchProposals: [],
      scenarioProposals: [],
      questions: [
        { id: "provider-not-configured", question: "Set OPENAI_API_KEY to enable AI-assisted event-tree structure drafting.", importance: "RECOMMENDED" },
      ],
      assumptions: [],
      warnings: [],
    };
  }

  async interpretRun(): Promise<QraRunInterpretationResponse> {
    return {
      narrative: "AI run interpretation is not configured (OPENAI_API_KEY is unset). Review the deterministic result tables directly, or set OPENAI_API_KEY to enable AI-assisted interpretation.",
      mostImportantResult: "Not available -- AI provider not configured.",
      principalResultDrivers: [],
      majorAssumptions: [],
      noteworthyAnomalies: [],
      limitations: ["No AI provider is configured for this deployment."],
      suggestedNextChecks: [],
      advisoryOnly: true,
    };
  }
}

const MATERIAL_DRAFT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["assistantMessage", "materialProposals", "questions", "assumptions", "warnings"],
  properties: {
    assistantMessage: { type: "string" },
    materialProposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["material", "provenanceStatus", "sourceId", "reason"],
        properties: {
          material: {
            type: "object",
            additionalProperties: false,
            required: [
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
            ],
            properties: {
              name: { type: "string" },
              representative_substance: { type: "string" },
              phase: { type: "string", enum: [...PHASES] },
              hazard_class: { type: "string", enum: [...HAZARD_CLASSES] },
              molecular_weight_g_mol: { type: ["number", "null"] },
              k_ratio: { type: ["number", "null"] },
              gas_constant_j_kgk: { type: ["number", "null"] },
              liquid_density_kg_m3: { type: ["number", "null"] },
              lower_heating_value_mj_kg: { type: ["number", "null"] },
              flammable_endpoint_ppm: { type: ["number", "null"] },
              toxic_endpoint_ppm: { type: ["number", "null"] },
              notes: { type: "string" },
            },
          },
          // OpenAI strict mode requires every property listed in `required`;
          // provenanceStatus is constrained to the single allowed literal by
          // the enum below rather than left for the model to choose, so it
          // can never propose CONTROLLED_DATABASE/CALCULATED in the first
          // place (defense in depth alongside the zod .literal() above and
          // qraMaterialProposal.ts's server-side enforcement).
          provenanceStatus: { type: "string", enum: ["AI_SUGGESTED_UNCONFIRMED"] },
          sourceId: { type: ["string", "null"] },
          reason: { type: "string" },
        },
      },
    },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "question", "importance"],
        properties: {
          id: { type: "string" },
          question: { type: "string" },
          importance: { type: "string", enum: ["REQUIRED_BEFORE_RUN", "RECOMMENDED", "OPTIONAL"] },
        },
      },
    },
    assumptions: { type: "array", items: { type: "string" } },
    warnings: { type: "array", items: { type: "string" } },
  },
};

const MATERIAL_FIELDS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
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
  ],
  properties: {
    name: { type: "string" },
    representative_substance: { type: "string" },
    phase: { type: "string", enum: [...PHASES] },
    hazard_class: { type: "string", enum: [...HAZARD_CLASSES] },
    molecular_weight_g_mol: { type: ["number", "null"] },
    k_ratio: { type: ["number", "null"] },
    gas_constant_j_kgk: { type: ["number", "null"] },
    liquid_density_kg_m3: { type: ["number", "null"] },
    lower_heating_value_mj_kg: { type: ["number", "null"] },
    flammable_endpoint_ppm: { type: ["number", "null"] },
    toxic_endpoint_ppm: { type: ["number", "null"] },
    notes: { type: "string" },
  },
};

const PROJECT_DRAFT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "assistantMessage",
    "materialProposals",
    "systemProposals",
    "inventoryProposals",
    "weatherProposals",
    "populationProposals",
    "deferredSections",
    "questions",
    "assumptions",
    "warnings",
  ],
  properties: {
    assistantMessage: { type: "string" },
    materialProposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["material", "reason"],
        properties: { material: MATERIAL_FIELDS_JSON_SCHEMA, reason: { type: "string" } },
      },
    },
    systemProposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["system", "reason"],
        properties: {
          system: {
            type: "object",
            additionalProperties: false,
            required: ["system_name", "fluid", "phase", "segment_kind", "operating_pressure_barg", "operating_temperature_c", "notes"],
            properties: {
              system_name: { type: "string" },
              fluid: { type: "string" },
              phase: { type: "string", enum: [...PHASES] },
              segment_kind: { type: "string", enum: [...SEGMENT_KINDS] },
              operating_pressure_barg: { type: ["number", "null"] },
              operating_temperature_c: { type: ["number", "null"] },
              notes: { type: "string" },
            },
          },
          reason: { type: "string" },
        },
      },
    },
    inventoryProposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["inventory", "reason"],
        properties: {
          inventory: {
            type: "object",
            additionalProperties: false,
            required: ["inventory_name", "system_name", "material_name", "operating_pressure_barg", "operating_temperature_c", "inventory_kg", "notes"],
            properties: {
              inventory_name: { type: "string" },
              system_name: { type: "string" },
              material_name: { type: "string" },
              operating_pressure_barg: { type: ["number", "null"] },
              operating_temperature_c: { type: ["number", "null"] },
              inventory_kg: { type: ["number", "null"] },
              notes: { type: "string" },
            },
          },
          reason: { type: "string" },
        },
      },
    },
    weatherProposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["weather", "reason"],
        properties: {
          weather: {
            type: "object",
            additionalProperties: false,
            required: ["name", "stability_class", "wind_speed_m_s", "wind_direction_sector", "notes"],
            properties: {
              name: { type: "string" },
              stability_class: { type: "string", enum: [...STABILITY_CLASSES] },
              wind_speed_m_s: { type: "number" },
              wind_direction_sector: { type: "string" },
              notes: { type: "string" },
            },
          },
          reason: { type: "string" },
        },
      },
    },
    populationProposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["populationSet", "reason"],
        properties: {
          populationSet: {
            type: "object",
            additionalProperties: false,
            required: ["name", "points"],
            properties: {
              name: { type: "string" },
              points: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["name", "population", "x_m", "y_m", "indoor_fraction"],
                  properties: {
                    name: { type: "string" },
                    population: { type: "number" },
                    x_m: { type: ["number", "null"] },
                    y_m: { type: ["number", "null"] },
                    indoor_fraction: { type: ["number", "null"] },
                  },
                },
              },
            },
          },
          reason: { type: "string" },
        },
      },
    },
    deferredSections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["section", "reason"],
        properties: { section: { type: "string" }, reason: { type: "string" } },
      },
    },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "question", "importance"],
        properties: {
          id: { type: "string" },
          question: { type: "string" },
          importance: { type: "string", enum: ["REQUIRED_BEFORE_RUN", "RECOMMENDED", "OPTIONAL"] },
        },
      },
    },
    assumptions: { type: "array", items: { type: "string" } },
    warnings: { type: "array", items: { type: "string" } },
  },
};

const RUN_INTERPRETATION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "narrative",
    "mostImportantResult",
    "principalResultDrivers",
    "majorAssumptions",
    "noteworthyAnomalies",
    "limitations",
    "suggestedNextChecks",
    "advisoryOnly",
  ],
  properties: {
    narrative: { type: "string" },
    mostImportantResult: { type: "string" },
    principalResultDrivers: { type: "array", items: { type: "string" } },
    majorAssumptions: { type: "array", items: { type: "string" } },
    noteworthyAnomalies: { type: "array", items: { type: "string" } },
    limitations: { type: "array", items: { type: "string" } },
    suggestedNextChecks: { type: "array", items: { type: "string" } },
    // Constrained to the single literal `true` -- this response can never
    // claim to be anything other than advisory (AI_OUTPUT_ANALYST_SPEC.md
    // section 3/20).
    advisoryOnly: { type: "boolean", enum: [true] },
  },
};

const EVENT_TREE_STRUCTURE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["assistantMessage", "branchProposals", "scenarioProposals", "questions", "assumptions", "warnings"],
  properties: {
    assistantMessage: { type: "string" },
    branchProposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["branch", "reason"],
        properties: {
          // Deliberately no probability/frequency field anywhere in this
          // object -- see QRA_EVENT_TREE_STRUCTURE_SYSTEM_RULES.
          branch: {
            type: "object",
            additionalProperties: false,
            required: ["tree_name", "hazard_family", "branch_group", "branch_name"],
            properties: {
              tree_name: { type: "string" },
              hazard_family: { type: "string" },
              branch_group: { type: "string" },
              branch_name: { type: "string" },
            },
          },
          reason: { type: "string" },
        },
      },
    },
    scenarioProposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["scenario", "reason"],
        properties: {
          // Deliberately no occupancy_factor/wind_direction_probability
          // field anywhere in this object either.
          scenario: {
            type: "object",
            additionalProperties: false,
            required: ["scenario_name", "tree_name", "material_name", "inventory_name", "applies_to_system", "selected_branch_names", "consequence_modes"],
            properties: {
              scenario_name: { type: "string" },
              tree_name: { type: "string" },
              material_name: { type: "string" },
              inventory_name: { type: "string" },
              applies_to_system: { type: "string" },
              selected_branch_names: { type: "array", items: { type: "string" } },
              consequence_modes: { type: "array", items: { type: "string" } },
            },
          },
          reason: { type: "string" },
        },
      },
    },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "question", "importance"],
        properties: {
          id: { type: "string" },
          question: { type: "string" },
          importance: { type: "string", enum: ["REQUIRED_BEFORE_RUN", "RECOMMENDED", "OPTIONAL"] },
        },
      },
    },
    assumptions: { type: "array", items: { type: "string" } },
    warnings: { type: "array", items: { type: "string" } },
  },
};

/** Real provider, using the same OpenAI client/Responses-API convention as
 * src/lib/fds/aiProvider.ts and src/lib/openai.ts
 * (SECURITY_AND_OPENAI_INTEGRATION.md section 10: "reuse existing OpenAI
 * client conventions where practical"). The model never receives write
 * access to the project -- it only ever returns this JSON shape, which the
 * caller runs through qraMaterialProposal.ts's allowlist before anything
 * reaches a material row. */
export class OpenAiQraAiProvider implements QraAiProvider {
  constructor(private readonly client: OpenAI) {}

  async draftMaterial(request: QraMaterialDraftRequest): Promise<QraMaterialDraftResponse> {
    const response = await this.client.responses.create({
      model: qraAiModel(),
      input: [
        { role: "system", content: QRA_MATERIAL_INPUT_ASSISTANT_SYSTEM_RULES },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: [
                `User's material description:\n${request.description}`,
                request.currentMaterials
                  ? `Materials already defined in this project (JSON, for context/avoiding duplicates -- do not repropose an identical existing entry):\n${JSON.stringify(request.currentMaterials)}`
                  : "No materials have been defined in this project yet.",
              ].join("\n\n"),
            },
          ],
        },
      ],
      text: {
        format: { type: "json_schema", name: "eie_qra_material_draft", strict: true, schema: MATERIAL_DRAFT_JSON_SCHEMA },
      },
    });
    return QraMaterialDraftResponseSchema.parse(JSON.parse(response.output_text));
  }

  async draftProject(request: QraProjectDraftRequest): Promise<QraProjectDraftResponse> {
    const response = await this.client.responses.create({
      model: qraAiModel(),
      input: [
        { role: "system", content: QRA_PROJECT_DRAFT_SYSTEM_RULES },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: [
                `User's plant/facility description:\n${request.description}`,
                request.currentProject
                  ? `Already defined in this project (JSON, for iterative refinement -- do not repropose an entry that already exists; propose only new or complementary records the description supports that are still missing):\n${JSON.stringify(request.currentProject)}`
                  : "Nothing has been defined in this project yet -- this is the first draft.",
              ].join("\n\n"),
            },
          ],
        },
      ],
      text: {
        format: { type: "json_schema", name: "eie_qra_project_draft", strict: true, schema: PROJECT_DRAFT_JSON_SCHEMA },
      },
    });
    return QraProjectDraftResponseSchema.parse(JSON.parse(response.output_text));
  }

  async draftEventTreeStructure(request: QraEventTreeStructureRequest): Promise<QraEventTreeStructureResponse> {
    const response = await this.client.responses.create({
      model: qraAiModel(),
      input: [
        { role: "system", content: QRA_EVENT_TREE_STRUCTURE_SYSTEM_RULES },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: [
                `Optional additional guidance from the engineer:\n${request.description || "(none -- propose structure from the project context alone.)"}`,
                `Materials/systems/weather/branches/scenarios already defined in this project (JSON -- only reference names that appear here; do not invent a material or system name):\n${JSON.stringify(request.currentProject)}`,
              ].join("\n\n"),
            },
          ],
        },
      ],
      text: {
        format: { type: "json_schema", name: "eie_qra_event_tree_structure_draft", strict: true, schema: EVENT_TREE_STRUCTURE_JSON_SCHEMA },
      },
    });
    return QraEventTreeStructureResponseSchema.parse(JSON.parse(response.output_text));
  }

  async interpretRun(request: QraRunInterpretationRequest): Promise<QraRunInterpretationResponse> {
    const response = await this.client.responses.create({
      model: qraAiModel(),
      input: [
        { role: "system", content: QRA_RUN_INTERPRETATION_SYSTEM_RULES },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: `Deterministic QRA run summary (JSON, already calculated -- treat as authoritative and final):\n${JSON.stringify(request.runSummary)}`,
            },
          ],
        },
      ],
      text: {
        format: { type: "json_schema", name: "eie_qra_run_interpretation", strict: true, schema: RUN_INTERPRETATION_JSON_SCHEMA },
      },
    });
    return QraRunInterpretationResponseSchema.parse(JSON.parse(response.output_text));
  }
}

export function getQraAiProvider(): QraAiProvider {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return new MockQraAiProvider();
  }
  return new OpenAiQraAiProvider(new OpenAI({ apiKey }));
}
