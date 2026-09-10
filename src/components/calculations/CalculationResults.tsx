"use client";

import { useEffect, useState } from "react";
import { CalculationWorkScreen } from "@/components/calculations/CalculationWorkScreen";
import { ResultWorkspace } from "@/components/calculations/resultWorkspace";
import type { CaseRecord } from "@/components/calculations/types";

type RunPayload = {
  error?: string;
  caseRecord?: CaseRecord;
  savedCase?: { id: number; href: string } | null;
  run?: { slug?: string; title?: string };
};

export function CalculationResults({ slug, runId, moduleName }: { slug: string; runId: string; moduleName?: string }) {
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
      setRecord(payload.caseRecord);
      setSavedCase(payload.savedCase ?? null);
    }
    void load().catch((caught: unknown) => {
      if (!cancelled) setError(caught instanceof Error ? caught.message : "Calculation result was not found.");
    });
    return () => {
      cancelled = true;
    };
  }, [runId]);

  return (
    <CalculationWorkScreen slug={slug} moduleName={moduleName || record?.title || "Calculation"} caseId={savedCase?.id ?? null} runId={runId}>
      {error ? <p className="calc-work-error">{error}</p> : null}
      {!record && !error ? <p className="text-sm text-slate-600">Loading result...</p> : null}
      {record ? (
        <div className="calc-root">
          <ResultWorkspace caseRecord={record} />
        </div>
      ) : null}
    </CalculationWorkScreen>
  );
}
