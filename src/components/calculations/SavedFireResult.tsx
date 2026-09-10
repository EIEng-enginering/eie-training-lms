"use client";

import { useEffect, useState } from "react";
import { CalculationWorkScreen } from "@/components/calculations/CalculationWorkScreen";
import { JetFireResultWorkspace } from "@/components/calculations/JetFireResultWorkspace";
import { PoolFireResultWorkspace } from "@/components/calculations/PoolFireResultWorkspace";
import { SmokeFireResultWorkspace } from "@/components/calculations/SmokeFireResultWorkspace";
import type { CaseRecord } from "@/components/calculations/types";
import "@/components/calculations/calc-scoped.css";

type RunPayload = {
  error?: string;
  caseRecord?: CaseRecord;
  savedCase?: { id: number; href: string } | null;
};

const MODULE_KEY_BY_SLUG: Record<string, string> = {
  "jet-fire": "jet-fire-radiation",
  smoke: "smoke-fire-visibility",
  "pool-fire": "pool-fire-thermal-radiation",
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function withStoredPlot(record: CaseRecord, slug: string): CaseRecord {
  const summary = { ...(asRecord(record.result?.summary) ?? {}) };
  const moduleResult = asRecord(summary.module_result) ?? {};
  if (!summary.plot && moduleResult.plot) {
    summary.plot = moduleResult.plot;
  }
  if (!summary.visualisation && moduleResult.visualisation) {
    summary.visualisation = moduleResult.visualisation;
  }
  const expectedKey = MODULE_KEY_BY_SLUG[slug] ?? record.module?.key;
  const result = record.result
    ? { ...record.result, summary }
    : {
        id: record.id,
        summary: {
          warning: "Run the model again so the plot geometry is stored.",
          module_version: "",
          calculation_timestamp: record.updatedAt,
          run_by: "",
          metrics: {},
          recommendations: {},
          ...summary,
        },
        chart: { series: [] },
        riskMatrix: null,
        createdAt: record.updatedAt,
      };
  return {
    ...record,
    module: {
      ...record.module,
      key: record.module?.key || expectedKey,
    },
    result,
  } as CaseRecord;
}

export function SavedFireResult({ slug, runId, moduleName }: { slug: string; runId: string; moduleName?: string }) {
  const [record, setRecord] = useState<CaseRecord | null>(null);
  const [savedCase, setSavedCase] = useState<{ id: number; href: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const response = await fetch(`/api/calculations/runs/${runId}`, { cache: "no-store" });
      const payload = (await response.json()) as RunPayload;
      if (cancelled) return;
      if (!response.ok || !payload.caseRecord) {
        setError(payload.error || "Calculation result was not found.");
        return;
      }
      setRecord(withStoredPlot(payload.caseRecord, slug));
      setSavedCase(payload.savedCase ?? null);
    }
    void load().catch((caught: unknown) => {
      if (!cancelled) setError(caught instanceof Error ? caught.message : "Calculation result was not found.");
    });
    return () => {
      cancelled = true;
    };
  }, [runId, slug]);

  const title = record?.title || (slug === "smoke" ? "Smoke" : slug === "pool-fire" ? "Pool Fire" : "Jet Fire");

  return (
    <CalculationWorkScreen slug={slug} moduleName={moduleName || title} caseId={savedCase?.id ?? null} runId={runId}>
      {error ? <p className="calc-work-error">{error}</p> : null}
      {!record && !error ? <p className="text-sm text-slate-600">Loading plots...</p> : null}
      {record ? (
        <div className="calc-root">
          {slug === "jet-fire" ? <JetFireResultWorkspace caseRecord={record} /> : null}
          {slug === "smoke" ? <SmokeFireResultWorkspace caseRecord={record} /> : null}
          {slug === "pool-fire" ? <PoolFireResultWorkspace caseRecord={record} /> : null}
        </div>
      ) : null}
    </CalculationWorkScreen>
  );
}
