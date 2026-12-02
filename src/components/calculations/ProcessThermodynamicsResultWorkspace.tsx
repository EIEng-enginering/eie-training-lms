"use client";

import { useState } from "react";
import type { ProcessThermoInterpretationResponse } from "@/lib/calculations/processThermodynamicsAiProvider";
import type { CaseRecord } from "./types";
import { InfoBanner, MetricCard, Panel } from "./ui";

type RecordValue = Record<string, unknown>;

function asRecord(value: unknown): RecordValue {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};
}

function primitiveRows(value: unknown, prefix = "", depth = 0): Array<{ label: string; value: string }> {
  if (depth > 3) return [];
  if (value === null || value === undefined) return [];
  if (["string", "number", "boolean"].includes(typeof value)) return [{ label: prefix || "Value", value: String(value) }];
  if (Array.isArray(value)) {
    if (value.every((item) => ["string", "number", "boolean"].includes(typeof item))) {
      return [{ label: prefix || "Values", value: value.join(", ") }];
    }
    return [];
  }
  if (typeof value !== "object") return [];
  return Object.entries(value as RecordValue).flatMap(([key, item]) => primitiveRows(item, prefix ? `${prefix} / ${key}` : key, depth + 1));
}

function downloadText(filename: string, text: string, contentType: string) {
  const blob = new Blob([text], { type: contentType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function ProcessThermodynamicsResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  const summary = caseRecord.result?.summary;
  const moduleResult = asRecord(summary?.module_result);
  const results = asRecord(moduleResult.results);
  const reportPackage = asRecord(moduleResult.report_package);
  const assumptions = Array.isArray(moduleResult.assumptions) ? moduleResult.assumptions.map(String) : [];
  const warnings = Array.isArray(moduleResult.warnings) ? moduleResult.warnings.map(String) : [];
  const limitations = Array.isArray(moduleResult.limitations) ? moduleResult.limitations.map(String) : [];
  const metrics = summary?.metrics ?? {};
  const rows = primitiveRows(results).slice(0, 100);

  const [aiResult, setAiResult] = useState<ProcessThermoInterpretationResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  async function interpret() {
    setAiLoading(true);
    setAiError(null);
    try {
      const response = await fetch("/api/calculations/process-thermodynamics/ai/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportPackage }),
      });
      const payload = (await response.json()) as ProcessThermoInterpretationResponse & { error?: string };
      if (!response.ok) throw new Error(payload.error || "AI interpretation did not complete.");
      setAiResult(payload);
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "AI interpretation did not complete.");
    } finally {
      setAiLoading(false);
    }
  }

  const externalPrompt = [
    "You are preparing an engineering report from the EIE Process & Thermodynamics deterministic results package below.",
    "Treat all numeric results as authoritative. Do not recalculate or invent missing data. Clearly separate calculations from interpretation and preserve assumptions, warnings, limitations and provenance.",
    "Produce the report in the format I request after this package.",
    "",
    JSON.stringify(reportPackage, null, 2),
  ].join("\n");

  return (
    <div className="space-y-6">
      <InfoBanner tone="warning">Screening-level Process & Thermodynamics result. Review methodology, assumptions, warnings and limitations before engineering use.</InfoBanner>

      <Panel title="Engineering Summary" description="Key values returned by the deterministic calculation engine.">
        <div className="metric-grid">
          {Object.entries(metrics).slice(0, 8).map(([label, value]) => <MetricCard key={label} label={label} value={value === null ? "—" : String(value)} />)}
        </div>
      </Panel>

      <Panel title="Calculated Results" description="Structured deterministic outputs. Complex composition objects are retained in the downloadable report package.">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead><tr><th className="p-2 text-left">Parameter</th><th className="p-2 text-left">Value</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.label} className="border-t border-slate-200"><td className="p-2 font-medium">{row.label.replaceAll("_", " ")}</td><td className="p-2">{row.value}</td></tr>)}</tbody>
          </table>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Assumptions & Warnings">
          <div className="space-y-4 text-sm">
            <div><strong>Assumptions</strong><ul className="mt-2 list-disc pl-5">{assumptions.map((item) => <li key={item}>{item}</li>)}</ul></div>
            <div><strong>Warnings</strong><ul className="mt-2 list-disc pl-5">{warnings.length ? warnings.map((item) => <li key={item}>{item}</li>) : <li>No calculation-specific warnings returned.</li>}</ul></div>
          </div>
        </Panel>
        <Panel title="Model Limitations">
          <ul className="list-disc space-y-1 pl-5 text-sm">{limitations.map((item) => <li key={item}>{item}</li>)}</ul>
        </Panel>
      </div>

      <Panel title="AI / Report Handoff" description="The report package is generated by deterministic code first. AI receives this package only as reporting/interpretation context.">
        <div className="flex flex-wrap gap-3">
          <button type="button" className="rounded-xl bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={aiLoading || !Object.keys(reportPackage).length} onClick={() => void interpret()}>
            {aiLoading ? "Interpreting..." : "Ask AI about these results"}
          </button>
          <button type="button" className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold" onClick={() => downloadText(`process-thermodynamics-case-${caseRecord.id}-report-package.json`, JSON.stringify(reportPackage, null, 2), "application/json")}>Download report package (JSON)</button>
          <button type="button" className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold" onClick={() => downloadText(`process-thermodynamics-case-${caseRecord.id}-external-ai-prompt.md`, externalPrompt, "text/markdown")}>Download external-AI report prompt</button>
        </div>
        {aiError ? <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{aiError}</p> : null}
        {aiResult ? (
          <div className="mt-5 space-y-4 text-sm">
            <div className="rounded-xl border border-slate-200 p-4"><strong>AI interpretation — advisory only</strong><p className="mt-2 whitespace-pre-wrap">{aiResult.narrative}</p></div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-4"><strong>Key results</strong><ul className="mt-2 list-disc pl-5">{aiResult.keyResults.map((item) => <li key={item}>{item}</li>)}</ul></div>
              <div className="rounded-xl border border-slate-200 p-4"><strong>Engineering observations</strong><ul className="mt-2 list-disc pl-5">{aiResult.engineeringObservations.map((item) => <li key={item}>{item}</li>)}</ul></div>
              <div className="rounded-xl border border-slate-200 p-4"><strong>Suggested next checks</strong><ul className="mt-2 list-disc pl-5">{aiResult.suggestedNextChecks.map((item) => <li key={item}>{item}</li>)}</ul></div>
              <div className="rounded-xl border border-slate-200 p-4"><strong>Suggested report outline</strong><ol className="mt-2 list-decimal pl-5">{aiResult.reportOutline.map((item) => <li key={item}>{item}</li>)}</ol></div>
            </div>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}
