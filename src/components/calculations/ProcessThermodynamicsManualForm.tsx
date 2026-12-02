"use client";

import { useMemo, useState } from "react";

import { buildAcceptedProcessThermoProposal } from "@/lib/calculations/processThermodynamicsProposal";
import type { ProcessThermoSetupResponse } from "@/lib/calculations/processThermodynamicsAiProvider";
import { buildProcessThermoExternalAiPrompt, type ProcessThermoExternalAiPromptMode } from "@/lib/calculations/processThermodynamicsExternalAiPrompt";
import { parseExternalAiProcessThermoResponse } from "@/lib/calculations/processThermodynamicsExternalAiParse";
import type { InputValue, ModuleDetail } from "./types";

type SchemaField = ModuleDetail["inputSchema"][number];
type CompositionRow = { component: string; mole_fraction: string };

const COMPONENTS = [
  "Methane", "Ethane", "Propane", "i-Butane", "n-Butane", "n-Pentane", "n-Hexane", "Carbon Dioxide", "Nitrogen", "Water",
];

const MODES = [
  "PT Flash & Stream Properties",
  "PH Flash",
  "Bubble / Dew Pressure",
  "Vessel Inventory",
  "Gas Compression",
  "Pressure Reduction (Isenthalpic)",
  "Gas Line Inventory & Velocity",
  "Sensible Heat Duty",
];

function helperText(field?: SchemaField) {
  return field?.helpText ?? field?.help_text ?? "";
}

function defaultValue(field?: SchemaField) {
  if (!field || field.default === undefined || field.default === null) return "";
  return String(field.default);
}

function parseComposition(value: InputValue | undefined, fallback: InputValue | undefined): CompositionRow[] {
  const source = Array.isArray(value) ? value : Array.isArray(fallback) ? fallback : [];
  const rows = source
    .map((row) => {
      if (!row || typeof row !== "object") return null;
      const record = row as Record<string, unknown>;
      const component = String(record.component ?? "").trim();
      if (!component) return null;
      return { component, mole_fraction: String(record.mole_fraction ?? "") };
    })
    .filter((row): row is CompositionRow => row !== null);
  return rows.length ? rows : [{ component: "Methane", mole_fraction: "1" }];
}

function NumberField({ field, value, onChange }: { field?: SchemaField; value: string; onChange: (value: string) => void }) {
  if (!field) return null;
  return (
    <label className="field">
      <span>{field.label}{field.required ? " *" : ""}</span>
      <div className="gas-input-group">
        <input type="number" value={value} onChange={(event) => onChange(event.target.value)} />
        {field.unit ? <div className="gas-input-suffix">{field.unit}</div> : null}
      </div>
      {helperText(field) ? <small>{helperText(field)}</small> : null}
    </label>
  );
}

export function ProcessThermodynamicsManualForm({
  schema,
  values,
  onChange,
}: {
  schema: ModuleDetail["inputSchema"];
  values: Record<string, InputValue>;
  onChange: (name: string, value: InputValue) => void;
}) {
  const fieldMap = useMemo(() => Object.fromEntries(schema.map((field) => [field.name, field])), [schema]);
  const read = (name: string) => values[name] !== undefined && values[name] !== null ? String(values[name]) : defaultValue(fieldMap[name]);
  const mode = read("calculation_mode") || "PT Flash & Stream Properties";

  const [aiDescription, setAiDescription] = useState(() => read("problem_description"));
  const [promptMode, setPromptMode] = useState<ProcessThermoExternalAiPromptMode>("organize");
  const [generatedPrompt, setGeneratedPrompt] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [pastedResponse, setPastedResponse] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseNotes, setParseNotes] = useState<string[]>([]);
  const [aiDraft, setAiDraft] = useState<ProcessThermoSetupResponse | null>(null);
  const [acceptedFields, setAcceptedFields] = useState<string[]>([]);
  const composition = useMemo(
    () => parseComposition(values.composition, fieldMap.composition?.default),
    [values.composition, fieldMap.composition?.default],
  );

  function pushComposition(next: CompositionRow[]) {
    onChange("composition", next.map((row) => ({ component: row.component, mole_fraction: Number(row.mole_fraction) || 0 })));
  }

  function generatePrompt() {
    const description = aiDescription.trim();
    onChange("problem_description", description);
    setGeneratedPrompt(buildProcessThermoExternalAiPrompt({ description, mode: promptMode }));
    setCopyStatus(null);
  }

  async function copyPrompt() {
    if (!generatedPrompt) return;
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      setCopyStatus("Copied to clipboard.");
    } catch {
      setCopyStatus("Could not copy automatically -- select the text below and copy it manually.");
    }
  }

  function downloadPrompt() {
    if (!generatedPrompt) return;
    const blob = new Blob([generatedPrompt], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "process-thermodynamics-external-ai-prompt.txt";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function parsePastedResponse() {
    setParseError(null);
    setParseNotes([]);
    const result = parseExternalAiProcessThermoResponse(pastedResponse);
    if (!result.ok) {
      setParseError(result.error);
      return;
    }
    setAiDraft(result.data);
    setParseNotes(result.notes);
    const nonNull = Object.entries(result.data.proposedInputs)
      .filter(([, value]) => value !== null && value !== undefined)
      .map(([name]) => name);
    setAcceptedFields(nonNull);
  }

  function applyAiProposal() {
    if (!aiDraft) return;
    const accepted = buildAcceptedProcessThermoProposal(aiDraft, acceptedFields);
    Object.entries(accepted.patch).forEach(([name, value]) => onChange(name, value));
    const existing = values.input_provenance && typeof values.input_provenance === "object" && !Array.isArray(values.input_provenance)
      ? values.input_provenance as Record<string, InputValue>
      : {};
    onChange("input_provenance", { ...existing, ...accepted.provenancePatch });
  }

  const proposedEntries = aiDraft
    ? Object.entries(aiDraft.proposedInputs).filter(([, value]) => value !== null && value !== undefined)
    : [];

  const totalFraction = composition.reduce((sum, row) => sum + (Number(row.mole_fraction) || 0), 0);

  return (
    <div className="release-form-stack">
      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>External AI Engineering Setup</h3>
            <p>
              This module does not call an AI itself to draft inputs. Instead: describe the problem below, generate a prompt, run that prompt
              through whatever AI tool you already use (ChatGPT, Claude, ...), then paste its reply back here. Nothing is applied until you
              review and accept each value individually.
            </p>
          </div>
        </div>
        <label className="field field-span">
          <span>Describe the engineering problem</span>
          <textarea
            rows={6}
            value={aiDescription}
            placeholder="Example: Natural gas enters an onshore separator at 70 bar(a) and 35 C. Calculate the phase state, vessel inventory and the temperature after pressure reduction to 10 bar(a)..."
            onChange={(event) => {
              setAiDescription(event.target.value);
              onChange("problem_description", event.target.value);
            }}
          />
        </label>

        <fieldset className="mt-3 gas-form-section-fieldset field-span">
          <legend>What may the external AI do?</legend>
          <div className="gas-radio-grid">
            <label className={`gas-radio-card ${promptMode === "organize" ? "is-selected" : ""}`.trim()}>
              <input type="radio" name="process-thermo-prompt-mode" checked={promptMode === "organize"} onChange={() => setPromptMode("organize")} />
              <span>Only organize what I state -- never add a value I didn&apos;t give it</span>
            </label>
            <label className={`gas-radio-card ${promptMode === "research" ? "is-selected" : ""}`.trim()}>
              <input type="radio" name="process-thermo-prompt-mode" checked={promptMode === "research"} onChange={() => setPromptMode("research")} />
              <span>Allow it to suggest typical/representative values, clearly flagged as assumptions</span>
            </label>
          </div>
        </fieldset>

        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className="rounded-xl bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white" onClick={generatePrompt}>
            Generate prompt for an external AI
          </button>
        </div>

        {generatedPrompt ? (
          <div className="mt-4 space-y-2">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
              <li>Copy the prompt below.</li>
              <li>Paste it into an AI tool of your choice (ChatGPT, Claude, Copilot, ...) and send it.</li>
              <li>Copy that AI&apos;s complete reply and paste it into the box further down, then click Parse response.</li>
            </ol>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold" onClick={() => void copyPrompt()}>Copy prompt</button>
              <button type="button" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold" onClick={downloadPrompt}>Download prompt (.txt)</button>
              {copyStatus ? <span className="self-center text-xs text-slate-500">{copyStatus}</span> : null}
            </div>
            <textarea readOnly rows={10} value={generatedPrompt} className="font-mono text-xs" onFocus={(event) => event.currentTarget.select()} />
          </div>
        ) : null}

        <label className="field field-span mt-4">
          <span>Paste the external AI&apos;s reply here</span>
          <textarea
            rows={8}
            value={pastedResponse}
            placeholder="Paste the AI's complete reply, including its ```json code block."
            onChange={(event) => setPastedResponse(event.target.value)}
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className="rounded-xl bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" onClick={parsePastedResponse} disabled={!pastedResponse.trim()}>
            Parse response
          </button>
          <span className="text-xs text-slate-500 self-center">Parsed suggestions remain unconfirmed until you apply them.</span>
        </div>
        {parseError ? <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{parseError}</p> : null}
        {parseNotes.length ? (
          <div className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <strong>Some parts of the pasted response were adjusted:</strong>
            <ul className="mt-1 list-disc pl-5">{parseNotes.map((note) => <li key={note}>{note}</li>)}</ul>
          </div>
        ) : null}

        {aiDraft ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-slate-200 p-4">
              <strong>AI summary</strong>
              <p className="mt-1 text-sm text-slate-700">{aiDraft.assistantMessage}</p>
              <p className="mt-2 text-sm"><strong>Problem understood as:</strong> {aiDraft.problemSummary}</p>
            </div>

            {proposedEntries.length ? (
              <div className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>Proposed structured inputs</strong>
                  <button type="button" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold" onClick={applyAiProposal}>Apply selected proposal</button>
                </div>
                <div className="mt-3 grid gap-2 md:grid-cols-2">
                  {proposedEntries.map(([name, value]) => (
                    <label key={name} className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-sm">
                      <input
                        type="checkbox"
                        checked={acceptedFields.includes(name)}
                        onChange={(event) => setAcceptedFields((current) => event.target.checked ? [...new Set([...current, name])] : current.filter((item) => item !== name))}
                      />
                      <span><strong>{name.replaceAll("_", " ")}</strong><br />{Array.isArray(value) ? JSON.stringify(value) : String(value)}</span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            {aiDraft.calculationPlan.length ? (
              <div className="rounded-xl border border-slate-200 p-4">
                <strong>Proposed calculation plan</strong>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-700">
                  {aiDraft.calculationPlan.map((step, index) => <li key={`${step.step}-${index}`}><strong>{step.step}:</strong> {step.purpose}</li>)}
                </ol>
              </div>
            ) : null}

            {aiDraft.questions.length ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <strong>Information still needed</strong>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {aiDraft.questions.map((item) => <li key={item.id}><strong>{item.importance.replaceAll("_", " ")}:</strong> {item.question}</li>)}
                </ul>
              </div>
            ) : null}

            {aiDraft.warnings.length ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm">
                <strong>AI warnings</strong>
                <ul className="mt-2 list-disc pl-5">{aiDraft.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header"><div><h3>Calculation Model</h3><p>Review the model selected by you or proposed by AI.</p></div></div>
        <fieldset className="gas-form-section-fieldset field-span">
          <legend>{fieldMap.calculation_mode?.label ?? "Calculation Mode"}</legend>
          <div className="gas-radio-grid">
            {(fieldMap.calculation_mode?.options ?? MODES).map((item) => (
              <label key={item} className={`gas-radio-card ${mode === item ? "is-selected" : ""}`.trim()}>
                <input type="radio" name="process-thermo-mode" checked={mode === item} onChange={() => onChange("calculation_mode", item)} />
                <span>{item}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="field field-span mt-4">
          <span>{fieldMap.thermodynamic_method?.label ?? "Thermodynamic Method"}</span>
          <select value={read("thermodynamic_method")} onChange={(event) => onChange("thermodynamic_method", event.target.value)}>
            {(fieldMap.thermodynamic_method?.options ?? ["EIE Screening PR/Wilson"]).map((item) => <option key={item}>{item}</option>)}
          </select>
          <small>{helperText(fieldMap.thermodynamic_method)}</small>
        </label>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header"><div><h3>Primary Process Conditions</h3><p>Absolute pressure and temperature defining the inlet or primary thermodynamic state.</p></div></div>
        <div className="field-grid">
          <NumberField field={fieldMap.upstream_pressure_bar_a} value={read("upstream_pressure_bar_a")} onChange={(value) => onChange("upstream_pressure_bar_a", value)} />
          <NumberField field={fieldMap.upstream_temperature_c} value={read("upstream_temperature_c")} onChange={(value) => onChange("upstream_temperature_c", value)} />
          {["PH Flash", "Gas Compression", "Pressure Reduction (Isenthalpic)"].includes(mode) ? <NumberField field={fieldMap.downstream_pressure_bar_a} value={read("downstream_pressure_bar_a")} onChange={(value) => onChange("downstream_pressure_bar_a", value)} /> : null}
          {mode === "PH Flash" ? <NumberField field={fieldMap.target_enthalpy_kj_kg} value={read("target_enthalpy_kj_kg")} onChange={(value) => onChange("target_enthalpy_kj_kg", value)} /> : null}
          {mode === "Gas Compression" ? <NumberField field={fieldMap.mass_flow_kg_s} value={read("mass_flow_kg_s")} onChange={(value) => onChange("mass_flow_kg_s", value)} /> : null}
          {mode === "Gas Compression" ? <NumberField field={fieldMap.compressor_efficiency} value={read("compressor_efficiency")} onChange={(value) => onChange("compressor_efficiency", value)} /> : null}
          {mode === "Vessel Inventory" ? <NumberField field={fieldMap.vessel_volume_m3} value={read("vessel_volume_m3")} onChange={(value) => onChange("vessel_volume_m3", value)} /> : null}
          {mode === "Vessel Inventory" ? <NumberField field={fieldMap.liquid_fill_fraction} value={read("liquid_fill_fraction")} onChange={(value) => onChange("liquid_fill_fraction", value)} /> : null}
          {mode === "Gas Line Inventory & Velocity" ? <NumberField field={fieldMap.mass_flow_kg_s} value={read("mass_flow_kg_s")} onChange={(value) => onChange("mass_flow_kg_s", value)} /> : null}
          {mode === "Gas Line Inventory & Velocity" ? <NumberField field={fieldMap.pipe_internal_diameter_mm} value={read("pipe_internal_diameter_mm")} onChange={(value) => onChange("pipe_internal_diameter_mm", value)} /> : null}
          {mode === "Gas Line Inventory & Velocity" ? <NumberField field={fieldMap.pipe_length_m} value={read("pipe_length_m")} onChange={(value) => onChange("pipe_length_m", value)} /> : null}
          {mode === "Sensible Heat Duty" ? <NumberField field={fieldMap.mass_flow_kg_s} value={read("mass_flow_kg_s")} onChange={(value) => onChange("mass_flow_kg_s", value)} /> : null}
          {mode === "Sensible Heat Duty" ? <NumberField field={fieldMap.outlet_temperature_c} value={read("outlet_temperature_c")} onChange={(value) => onChange("outlet_temperature_c", value)} /> : null}
        </div>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div><h3>Fluid Composition</h3><p>Mole fractions are normalized by the deterministic engine after validation. V0.1 supports the same controlled component set as Release Flow.</p></div>
          <div className="text-sm font-semibold">Total: {totalFraction.toFixed(5)}</div>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead><tr><th className="p-2 text-left">Component</th><th className="p-2 text-left">Mole fraction</th><th className="p-2">Action</th></tr></thead>
            <tbody>
              {composition.map((row, index) => (
                <tr key={`${row.component}-${index}`} className="border-t border-slate-200">
                  <td className="p-2">
                    <select value={row.component} onChange={(event) => pushComposition(composition.map((item, rowIndex) => rowIndex === index ? { ...item, component: event.target.value } : item))}>
                      {COMPONENTS.map((component) => <option key={component}>{component}</option>)}
                    </select>
                  </td>
                  <td className="p-2"><input type="number" min="0" step="0.001" value={row.mole_fraction} onChange={(event) => pushComposition(composition.map((item, rowIndex) => rowIndex === index ? { ...item, mole_fraction: event.target.value } : item))} /></td>
                  <td className="p-2 text-center"><button type="button" className="rounded-lg border border-slate-300 px-2 py-1" onClick={() => pushComposition(composition.filter((_, rowIndex) => rowIndex !== index))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className="mt-3 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold" onClick={() => pushComposition([...composition, { component: "Methane", mole_fraction: "0" }])}>Add component row</button>
      </section>

      <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
        <strong>V0.1 engineering boundary</strong>
        <p className="mt-1">This module is deliberately screening-level. It does not claim HYSYS-equivalent property accuracy. Use an approved rigorous property/process simulator for final design and safety-critical certification.</p>
      </section>
    </div>
  );
}
