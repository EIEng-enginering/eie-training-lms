import OpenAI from "openai";
import { z } from "zod";
import { PROCESS_THERMO_INTERPRET_SYSTEM_RULES } from "./processThermodynamicsAiPrompts";

export const PROCESS_THERMO_AI_DESCRIPTION_MAX_CHARS = 100_000;
export const PROCESS_THERMO_AI_REPORT_PACKAGE_MAX_CHARS = 250_000;
export const DEFAULT_PROCESS_THERMO_AI_MODEL = "gpt-5.2";

export function processThermoAiModel(): string {
  return process.env.PROCESS_THERMO_AI_MODEL?.trim() || process.env.QRA_AI_MODEL?.trim() || DEFAULT_PROCESS_THERMO_AI_MODEL;
}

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
  "Methane",
  "Ethane",
  "Propane",
  "i-Butane",
  "n-Butane",
  "n-Pentane",
  "n-Hexane",
  "Carbon Dioxide",
  "Nitrogen",
  "Water",
] as const;

const NullableNumber = z.union([z.number(), z.null()]);
const NullableString = z.union([z.string(), z.null()]);

const CompositionRowSchema = z.object({
  component: z.enum(COMPONENTS),
  mole_fraction: z.number().min(0),
});

const ProposedInputsSchema = z.object({
  calculation_mode: z.union([z.enum(MODES), z.null()]),
  thermodynamic_method: z.union([z.literal("EIE Screening PR/Wilson"), z.null()]),
  upstream_pressure_bar_a: NullableNumber,
  upstream_temperature_c: NullableNumber,
  downstream_pressure_bar_a: NullableNumber,
  target_enthalpy_kj_kg: NullableNumber,
  mass_flow_kg_s: NullableNumber,
  vessel_volume_m3: NullableNumber,
  liquid_fill_fraction: NullableNumber,
  compressor_efficiency: NullableNumber,
  pipe_internal_diameter_mm: NullableNumber,
  pipe_length_m: NullableNumber,
  outlet_temperature_c: NullableNumber,
  composition: z.union([z.array(CompositionRowSchema).max(20), z.null()]),
});
export type ProcessThermoProposedInputs = z.infer<typeof ProposedInputsSchema>;

const ProvenanceProposalSchema = z.object({
  field: z.string().min(1).max(100),
  provenanceStatus: z.literal("AI_SUGGESTED_UNCONFIRMED"),
  reason: z.string().max(1000),
  sourceText: NullableString,
});

const QuestionSchema = z.object({
  id: z.string().min(1).max(100),
  question: z.string().min(1).max(1000),
  importance: z.enum(["REQUIRED_BEFORE_RUN", "RECOMMENDED", "OPTIONAL"]),
});

/**
 * Contract for a structured setup proposal -- used to be produced by this
 * module's own OpenAI call (draftSetup()); now it is instead the shape an
 * EXTERNAL AI is asked to reply with, via the copy/paste prompt in
 * processThermodynamicsExternalAiPrompt.ts, and validated (tolerantly) by
 * processThermodynamicsExternalAiParse.ts. Kept here because it is still
 * the one place this shape is defined, and processThermodynamicsProposal.ts's
 * allowlist / the review UI are unchanged by where the JSON came from.
 */
export const ProcessThermoSetupResponseSchema = z.object({
  assistantMessage: z.string(),
  problemSummary: z.string(),
  proposedInputs: ProposedInputsSchema,
  provenance: z.array(ProvenanceProposalSchema).max(30),
  calculationPlan: z.array(z.object({ step: z.string().max(200), purpose: z.string().max(1000) })).max(20),
  questions: z.array(QuestionSchema).max(30),
  assumptions: z.array(z.string()).max(30),
  warnings: z.array(z.string()).max(30),
});
export type ProcessThermoSetupResponse = z.infer<typeof ProcessThermoSetupResponseSchema>;

export const ProcessThermoInterpretationResponseSchema = z.object({
  narrative: z.string(),
  keyResults: z.array(z.string()).max(30),
  engineeringObservations: z.array(z.string()).max(30),
  assumptions: z.array(z.string()).max(50),
  warnings: z.array(z.string()).max(50),
  limitations: z.array(z.string()).max(50),
  suggestedNextChecks: z.array(z.string()).max(30),
  reportOutline: z.array(z.string()).max(30),
  advisoryOnly: z.literal(true),
});
export type ProcessThermoInterpretationResponse = z.infer<typeof ProcessThermoInterpretationResponseSchema>;

export type ProcessThermoInterpretationRequest = {
  reportPackage: unknown;
};

export interface ProcessThermodynamicsAiProvider {
  interpretRun(request: ProcessThermoInterpretationRequest): Promise<ProcessThermoInterpretationResponse>;
}

export class MockProcessThermodynamicsAiProvider implements ProcessThermodynamicsAiProvider {
  async interpretRun(): Promise<ProcessThermoInterpretationResponse> {
    return {
      narrative: "AI result interpretation is not configured. Review the deterministic result package directly, or set OPENAI_API_KEY to enable advisory interpretation.",
      keyResults: [],
      engineeringObservations: [],
      assumptions: [],
      warnings: [],
      limitations: ["No AI provider is configured for this deployment."],
      suggestedNextChecks: [],
      reportOutline: [],
      advisoryOnly: true,
    };
  }
}

const INTERPRET_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["narrative", "keyResults", "engineeringObservations", "assumptions", "warnings", "limitations", "suggestedNextChecks", "reportOutline", "advisoryOnly"],
  properties: {
    narrative: { type: "string" },
    keyResults: { type: "array", items: { type: "string" } },
    engineeringObservations: { type: "array", items: { type: "string" } },
    assumptions: { type: "array", items: { type: "string" } },
    warnings: { type: "array", items: { type: "string" } },
    limitations: { type: "array", items: { type: "string" } },
    suggestedNextChecks: { type: "array", items: { type: "string" } },
    reportOutline: { type: "array", items: { type: "string" } },
    advisoryOnly: { type: "boolean", enum: [true] },
  },
};

export class OpenAiProcessThermodynamicsAiProvider implements ProcessThermodynamicsAiProvider {
  constructor(private readonly client: OpenAI) {}

  async interpretRun(request: ProcessThermoInterpretationRequest): Promise<ProcessThermoInterpretationResponse> {
    const response = await this.client.responses.create({
      model: processThermoAiModel(),
      input: [
        { role: "system", content: PROCESS_THERMO_INTERPRET_SYSTEM_RULES },
        {
          role: "user",
          content: [{ type: "input_text", text: `Deterministic report package (JSON):\n${JSON.stringify(request.reportPackage)}` }],
        },
      ],
      text: { format: { type: "json_schema", name: "eie_process_thermo_interpretation", strict: true, schema: INTERPRET_JSON_SCHEMA } },
    });
    return ProcessThermoInterpretationResponseSchema.parse(JSON.parse(response.output_text));
  }
}

export function getProcessThermodynamicsAiProvider(): ProcessThermodynamicsAiProvider {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return new MockProcessThermodynamicsAiProvider();
  return new OpenAiProcessThermodynamicsAiProvider(new OpenAI({ apiKey }));
}
