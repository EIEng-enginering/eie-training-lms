import OpenAI from "openai";
import { z } from "zod";
import { QRA_MATERIAL_INPUT_ASSISTANT_SYSTEM_RULES, QRA_RUN_INTERPRETATION_SYSTEM_RULES } from "./qraAiPrompts";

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
 */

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
      model: "gpt-4.1-mini",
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

  async interpretRun(request: QraRunInterpretationRequest): Promise<QraRunInterpretationResponse> {
    const response = await this.client.responses.create({
      model: "gpt-4.1-mini",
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
