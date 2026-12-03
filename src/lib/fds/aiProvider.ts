import OpenAI from "openai";
import { z } from "zod";
import { FDS_CASE_SYSTEM_RULES, FDS_RAW_TEXT_SYSTEM_RULES, FDS_RESULT_SYSTEM_RULES, FDS_SMOKEVIEW_VIEW_SYSTEM_RULES } from "./aiPrompts";

const provenanceEnum = [
  "USER_SUPPLIED",
  "PROJECT_SOURCE",
  "CONTROLLED_DATABASE",
  "CALCULATED",
  "FDS_DEFAULT",
  "AI_SUGGESTED_UNCONFIRMED",
  "ASSUMED_USER_APPROVED",
] as const;

export const DraftCaseResponseSchema = z.object({
  assistantMessage: z.string(),
  fieldProposals: z
    .array(
      z.object({
        path: z.string().min(1).max(200),
        proposedValue: z.union([z.string(), z.number(), z.boolean()]),
        provenanceStatus: z.enum(provenanceEnum),
        // OpenAI's strict JSON schema mode requires every property to be
        // listed in `required`, so an "optional" field must be sent as
        // `null` rather than omitted -- normalize that back to undefined
        // here so the rest of the app can keep treating it as optional.
        sourceId: z
          .union([z.string().max(200), z.null()])
          .optional()
          .transform((v) => v ?? undefined),
        reason: z.string().max(1000),
      }),
    )
    .max(100),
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

export type DraftCaseResponse = z.infer<typeof DraftCaseResponseSchema>;

export type DraftCaseRequest = {
  description: string;
  currentScenario?: unknown;
  conversation?: Array<{ role: "user" | "assistant"; content: string }>;
};

export const InterpretResultResponseSchema = z.object({
  narrative: z.string(),
  notableFindings: z.array(z.string()),
  limitations: z.array(z.string()),
  suggestedFollowUpCases: z.array(z.object({ title: z.string(), rationale: z.string() })),
});

export type InterpretResultResponse = z.infer<typeof InterpretResultResponseSchema>;

export type InterpretResultRequest = {
  scenario: unknown;
  resultSummary: unknown;
};

export const SmokeviewViewProposalSchema = z.object({
  sliceId: z.string().min(1).max(80),
  timeS: z.number().finite(),
  rationale: z.string().max(500),
});

export type SmokeviewViewProposal = z.infer<typeof SmokeviewViewProposalSchema>;

export type SmokeviewViewRequest = {
  description: string;
  availableSlices: Array<{ id: string; quantity: string; planeAxis: string; planeValue: number }>;
  simulationTimeS: number;
};

export const RawFdsDraftResponseSchema = z.object({
  assistantMessage: z.string(),
  rawFdsText: z.string(),
  title: z.string(),
  assumptions: z.array(z.string()),
  warnings: z.array(z.string()),
  questions: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      importance: z.enum(["REQUIRED_BEFORE_RUN", "RECOMMENDED", "OPTIONAL"]),
    }),
  ),
});

export type RawFdsDraftResponse = z.infer<typeof RawFdsDraftResponseSchema>;

export type RawFdsDraftRequest = {
  description: string;
  currentRawFdsText?: string;
  /** Errors from a prior Validate call on currentRawFdsText. When present,
   * the assistant's job is to fix exactly these rather than draft fresh --
   * see FDS_RAW_TEXT_SYSTEM_RULES. */
  validationErrors?: string[];
  allowedNamelistGroups: string[];
  allowedQuantities: string[];
  conversation?: Array<{ role: "user" | "assistant"; content: string }>;
};

export interface EngineeringAiProvider {
  draftFdsCase(request: DraftCaseRequest): Promise<DraftCaseResponse>;
  draftRawFdsCase(request: RawFdsDraftRequest): Promise<RawFdsDraftResponse>;
  interpretFdsResult(request: InterpretResultRequest): Promise<InterpretResultResponse>;
  proposeSmokeviewView(request: SmokeviewViewRequest): Promise<SmokeviewViewProposal>;
}

/** Offline-safe fallback. Used whenever OPENAI_API_KEY is not configured, so
 * the rest of the module (schema, validation, generation, execution) can be
 * developed and demoed without a live AI provider -- consistent with how
 * src/lib/openai.ts falls back to buildFallbackExam(). */
export class MockEngineeringAiProvider implements EngineeringAiProvider {
  async draftFdsCase(request: DraftCaseRequest): Promise<DraftCaseResponse> {
    return {
      assistantMessage:
        "AI case assistant is not configured (OPENAI_API_KEY is unset). Use the manual builder, or set OPENAI_API_KEY to enable natural-language case drafting.",
      fieldProposals: [],
      questions: [
        {
          id: "provider-not-configured",
          question: "Set OPENAI_API_KEY to enable AI-assisted case drafting.",
          importance: "RECOMMENDED",
        },
      ],
      assumptions: [],
      warnings: request.description.length > 5000 ? ["Description is unusually long"] : [],
    };
  }

  async draftRawFdsCase(request: RawFdsDraftRequest): Promise<RawFdsDraftResponse> {
    return {
      assistantMessage:
        "AI case assistant is not configured (OPENAI_API_KEY is unset). Use the manual editor, or set OPENAI_API_KEY to enable natural-language raw-FDS-text drafting.",
      rawFdsText: request.currentRawFdsText ?? "",
      title: "New raw FDS case",
      assumptions: [],
      warnings: [],
      questions: [
        {
          id: "provider-not-configured",
          question: "Set OPENAI_API_KEY to enable AI-assisted raw FDS text drafting.",
          importance: "RECOMMENDED",
        },
      ],
    };
  }

  async interpretFdsResult(): Promise<InterpretResultResponse> {
    return {
      narrative: "AI-assisted interpretation is not configured (OPENAI_API_KEY is unset).",
      notableFindings: [],
      limitations: ["No AI provider is configured for this deployment."],
      suggestedFollowUpCases: [],
    };
  }

  async proposeSmokeviewView(request: SmokeviewViewRequest): Promise<SmokeviewViewProposal> {
    const first = request.availableSlices[0];
    if (!first) throw new Error("This job has no slices to visualize.");
    return {
      sliceId: first.id,
      timeS: request.simulationTimeS,
      rationale: "AI view assistant is not configured (OPENAI_API_KEY is unset); showing the first available slice at the final simulated time.",
    };
  }
}

const DRAFT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["assistantMessage", "fieldProposals", "questions", "assumptions", "warnings"],
  properties: {
    assistantMessage: { type: "string" },
    fieldProposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        // sourceId must be listed here too (OpenAI strict mode requires
        // every property in `required`); its type allows null so the model
        // can send "no source" without violating the schema.
        required: ["path", "proposedValue", "provenanceStatus", "sourceId", "reason"],
        properties: {
          path: { type: "string" },
          proposedValue: { type: ["string", "number", "boolean"] },
          provenanceStatus: { type: "string", enum: [...provenanceEnum] },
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

const RAW_DRAFT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["assistantMessage", "rawFdsText", "title", "assumptions", "warnings", "questions"],
  properties: {
    assistantMessage: { type: "string" },
    rawFdsText: { type: "string" },
    title: { type: "string" },
    assumptions: { type: "array", items: { type: "string" } },
    warnings: { type: "array", items: { type: "string" } },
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
  },
};

const INTERPRET_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["narrative", "notableFindings", "limitations", "suggestedFollowUpCases"],
  properties: {
    narrative: { type: "string" },
    notableFindings: { type: "array", items: { type: "string" } },
    limitations: { type: "array", items: { type: "string" } },
    suggestedFollowUpCases: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "rationale"],
        properties: { title: { type: "string" }, rationale: { type: "string" } },
      },
    },
  },
};

const SMOKEVIEW_VIEW_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["sliceId", "timeS", "rationale"],
  properties: {
    sliceId: { type: "string" },
    timeS: { type: "number" },
    rationale: { type: "string" },
  },
};

/** Real provider backed by the same OpenAI SDK/convention already used for
 * exam generation (src/lib/openai.ts): OPENAI_API_KEY, `responses.create`,
 * strict json_schema output. The AI never sees this as an invitation to run
 * anything -- it only ever returns this JSON shape, which the caller then
 * runs through applyAcceptedScalarProposal() and the deterministic
 * validator before anything reaches the FDS generator. */
export class OpenAiEngineeringAiProvider implements EngineeringAiProvider {
  constructor(private readonly client: OpenAI) {}

  async draftFdsCase(request: DraftCaseRequest): Promise<DraftCaseResponse> {
    const response = await this.client.responses.create({
      model: "gpt-4.1-mini",
      input: [
        { role: "system", content: FDS_CASE_SYSTEM_RULES },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: [
                `User's fire scenario description:\n${request.description}`,
                request.currentScenario
                  ? `Current canonical scenario (JSON):\n${JSON.stringify(request.currentScenario)}`
                  : "No canonical scenario has been started yet.",
              ].join("\n\n"),
            },
          ],
        },
      ],
      text: {
        format: { type: "json_schema", name: "eie_fds_case_draft", strict: true, schema: DRAFT_JSON_SCHEMA },
      },
    });
    return DraftCaseResponseSchema.parse(JSON.parse(response.output_text));
  }

  async draftRawFdsCase(request: RawFdsDraftRequest): Promise<RawFdsDraftResponse> {
    const response = await this.client.responses.create({
      model: "gpt-4.1-mini",
      input: [
        { role: "system", content: FDS_RAW_TEXT_SYSTEM_RULES },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: [
                request.description ? `User's scenario description:\n${request.description}` : "",
                request.currentRawFdsText
                  ? `Current draft FDS input text:\n${request.currentRawFdsText}`
                  : "No draft has been started yet.",
                request.validationErrors?.length
                  ? `The current draft above failed validation with these errors -- fix exactly these, preserving everything else that already works:\n${request.validationErrors.map((e) => `- ${e}`).join("\n")}`
                  : "",
                `Allowed namelist groups for this deployment: ${request.allowedNamelistGroups.join(", ")}`,
                `Allowed DEVC/SLCF/BNDF QUANTITY values for this deployment: ${request.allowedQuantities.join(", ")}`,
              ]
                .filter(Boolean)
                .join("\n\n"),
            },
          ],
        },
      ],
      text: {
        format: { type: "json_schema", name: "eie_fds_raw_case_draft", strict: true, schema: RAW_DRAFT_JSON_SCHEMA },
      },
    });
    return RawFdsDraftResponseSchema.parse(JSON.parse(response.output_text));
  }

  async interpretFdsResult(request: InterpretResultRequest): Promise<InterpretResultResponse> {
    const response = await this.client.responses.create({
      model: "gpt-4.1-mini",
      input: [
        { role: "system", content: FDS_RESULT_SYSTEM_RULES },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: [
                `Approved scenario (JSON):\n${JSON.stringify(request.scenario)}`,
                `Deterministic FDS result summary (JSON):\n${JSON.stringify(request.resultSummary)}`,
              ].join("\n\n"),
            },
          ],
        },
      ],
      text: {
        format: { type: "json_schema", name: "eie_fds_result_interpretation", strict: true, schema: INTERPRET_JSON_SCHEMA },
      },
    });
    return InterpretResultResponseSchema.parse(JSON.parse(response.output_text));
  }

  async proposeSmokeviewView(request: SmokeviewViewRequest): Promise<SmokeviewViewProposal> {
    if (!request.availableSlices.length) {
      throw new Error("This job has no slices to visualize.");
    }
    const response = await this.client.responses.create({
      model: "gpt-4.1-mini",
      input: [
        { role: "system", content: FDS_SMOKEVIEW_VIEW_SYSTEM_RULES },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: [
                `What the user wants to see:\n${request.description}`,
                `Available slices for this job (JSON):\n${JSON.stringify(request.availableSlices)}`,
                `Simulation time range: 0 to ${request.simulationTimeS} seconds.`,
              ].join("\n\n"),
            },
          ],
        },
      ],
      text: {
        format: { type: "json_schema", name: "eie_fds_smokeview_view", strict: true, schema: SMOKEVIEW_VIEW_JSON_SCHEMA },
      },
    });
    const parsed = SmokeviewViewProposalSchema.parse(JSON.parse(response.output_text));
    const validIds = new Set(request.availableSlices.map((s) => s.id));
    if (!validIds.has(parsed.sliceId)) {
      throw new Error(`AI proposed an unknown slice id: ${parsed.sliceId}`);
    }
    return {
      ...parsed,
      timeS: Math.min(Math.max(parsed.timeS, 0), request.simulationTimeS),
    };
  }
}

export function getEngineeringAiProvider(): EngineeringAiProvider {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return new MockEngineeringAiProvider();
  }
  return new OpenAiEngineeringAiProvider(new OpenAI({ apiKey }));
}
