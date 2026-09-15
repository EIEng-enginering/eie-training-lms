import OpenAI from "openai";
import { z } from "zod";
import { QRA_MATERIAL_INPUT_ASSISTANT_SYSTEM_RULES } from "./qraAiPrompts";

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

export interface QraAiProvider {
  draftMaterial(request: QraMaterialDraftRequest): Promise<QraMaterialDraftResponse>;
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
}

export function getQraAiProvider(): QraAiProvider {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return new MockQraAiProvider();
  }
  return new OpenAiQraAiProvider(new OpenAI({ apiKey }));
}
