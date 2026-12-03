/**
 * Process & Thermodynamics -- external-AI round-trip prompt builder.
 *
 * Unlike every other AI-assisted calculation module in this codebase (QRA,
 * FDS), this module does NOT call OpenAI itself to draft structured setup
 * inputs. Instead it generates a self-contained prompt the engineer copies
 * into whatever AI tool they already use (ChatGPT, Claude, Copilot, ...),
 * and later pastes that AI's reply back into this module for parsing
 * (processThermodynamicsExternalAiParse.ts) -- a deliberate, user-requested
 * deviation from the in-app-assistant pattern, not an oversight. The
 * contract this prompt asks for is the exact same JSON shape
 * ProcessThermoSetupResponseSchema already validates
 * (processThermodynamicsAiProvider.ts), so every downstream piece --
 * parsing, the allowlist in processThermodynamicsProposal.ts, the review/
 * accept UI -- is unchanged by where the JSON came from.
 */

export type ProcessThermoExternalAiPromptMode = "organize" | "research";

const FIELD_REFERENCE = `
Return values for exactly these fields inside "proposedInputs" (omit nothing -- use null for any value you are not given or do not know):

- calculation_mode: one of "PT Flash & Stream Properties", "PH Flash", "Bubble / Dew Pressure", "Vessel Inventory", "Gas Compression", "Pressure Reduction (Isenthalpic)", "Gas Line Inventory & Velocity", "Sensible Heat Duty" -- or null if you are not sure which one applies.
- thermodynamic_method: always exactly "EIE Screening PR/Wilson" (this is the only method this tool supports) or null.
- upstream_pressure_bar_a: number, absolute pressure of the primary/inlet state, bar(a).
- upstream_temperature_c: number, temperature of the primary/inlet state, degrees C.
- downstream_pressure_bar_a: number, bar(a) -- used by PH Flash, Gas Compression, Pressure Reduction.
- target_enthalpy_kj_kg: number, kJ/kg -- PH Flash only.
- mass_flow_kg_s: number, kg/s -- used by Gas Compression, Gas Line, Sensible Heat Duty.
- vessel_volume_m3: number, m3 -- Vessel Inventory only.
- liquid_fill_fraction: number, 0-1 -- Vessel Inventory only.
- compressor_efficiency: number, 0-1 (isentropic efficiency) -- Gas Compression only.
- pipe_internal_diameter_mm: number, mm -- Gas Line only.
- pipe_length_m: number, m -- Gas Line only.
- outlet_temperature_c: number, degrees C -- Sensible Heat Duty target outlet temperature.
- composition: an array of { "component": <name>, "mole_fraction": <number> } rows, or null. component MUST be one of exactly: Methane, Ethane, Propane, i-Butane, n-Butane, n-Pentane, n-Hexane, Carbon Dioxide, Nitrogen, Water -- this tool cannot represent any other substance. Do not invent a component outside this list; if the real fluid contains something else, say so in "warnings" instead of forcing it into this list.
`.trim();

const OUTPUT_CONTRACT = `
Reply with ONE fenced JSON code block and nothing else outside it (no preamble, no closing remarks). The JSON object must have exactly this shape:

\`\`\`json
{
  "assistantMessage": "<one or two sentences summarising what you did>",
  "problemSummary": "<your understanding of the engineering problem, one or two sentences>",
  "proposedInputs": { ...all fields from the list above, every key present, unknowns as null... },
  "provenance": [ { "field": "<field name from proposedInputs>", "provenanceStatus": "AI_SUGGESTED_UNCONFIRMED", "reason": "<why you proposed this value>", "sourceText": "<the part of the problem description this came from, or null>" } ],
  "calculationPlan": [ { "step": "<short step name>", "purpose": "<what it establishes>" } ],
  "questions": [ { "id": "<short id>", "question": "<text>", "importance": "REQUIRED_BEFORE_RUN" | "RECOMMENDED" | "OPTIONAL" } ],
  "assumptions": [ "<string>" ],
  "warnings": [ "<string>" ]
}
\`\`\`

Every provenance entry's "provenanceStatus" must always be exactly the string "AI_SUGGESTED_UNCONFIRMED" -- never any other status, and never claim a value is measured, calculated or from a controlled database.
`.trim();

const MODE_INSTRUCTIONS: Record<ProcessThermoExternalAiPromptMode, string> = {
  organize: `
Mode: ORGANIZE ONLY.
Only propose a numeric value or a composition row that the problem description below actually states or clearly implies. Never invent, estimate or look up a value that isn't given -- leave it null and raise a REQUIRED_BEFORE_RUN or RECOMMENDED question instead. Your job here is purely to structure what the engineer already told you, not to add engineering knowledge.
`.trim(),
  research: `
Mode: ALLOW RESEARCH.
You may propose a typical/representative value (e.g. a common operating pressure for this kind of stream, or a standard component slate for "sweet natural gas") when the description doesn't state one explicitly, using your general process-engineering knowledge. Every such value MUST be clearly marked as an assumption in "assumptions" (not stated as if it were given), and its provenance "reason" must say it is a typical/representative estimate, not a stated fact. Still never invent a value for something highly case-specific (e.g. an actual measured flow rate, vessel size, or compressor efficiency) -- ask a question for those instead.
`.trim(),
};

export function buildProcessThermoExternalAiPrompt(params: { description: string; mode: ProcessThermoExternalAiPromptMode }): string {
  const description = params.description.trim() || "(No description was entered -- ask the engineer what process/design question they need help with before proposing anything.)";
  return [
    "You are helping an engineer prepare structured input for EIE's Process & Thermodynamics screening calculator.",
    "This is a screening tool, not a rigorous simulator (it reuses a simplified Peng-Robinson/Wilson property model) -- do not treat this as a request for final design values, and do not present any output as validated or certified.",
    "",
    MODE_INSTRUCTIONS[params.mode],
    "",
    "Engineer's description of the problem:",
    "\"\"\"",
    description,
    "\"\"\"",
    "",
    FIELD_REFERENCE,
    "",
    OUTPUT_CONTRACT,
    "",
    "Nothing you output here is applied automatically -- the engineer will review and accept or reject each proposed value individually before any calculation runs, so it is safe (and expected) to leave fields null and ask questions rather than guess.",
  ].join("\n");
}
