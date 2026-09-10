"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type HistoryRun = {
  id: number;
  publicId: string;
  executedAt: string;
  status: string;
  href: string;
};

type HistoryCase = {
  id: number;
  title: string;
  projectName: string;
  updatedAt: string;
  runCount: number;
  runs: HistoryRun[];
};

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return (
    new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Perth",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date) + " PT"
  );
}

export function CalculationWorkScreen({
  slug,
  moduleName,
  caseId,
  runId,
  children,
}: {
  slug: string;
  moduleName: string;
  caseId?: number | null;
  runId?: string | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [cases, setCases] = useState<HistoryCase[]>([]);
  const [selectedCaseId, setSelectedCaseId] = useState(caseId ? String(caseId) : "");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedCaseId(caseId ? String(caseId) : "");
  }, [caseId]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch(`/api/calculations/history?slug=${encodeURIComponent(slug)}`, { cache: "no-store" });
        const payload = (await response.json()) as { cases?: HistoryCase[]; error?: string };
        if (cancelled) return;
        if (!response.ok) {
          setError(payload.error || "Previous cases could not be loaded.");
          return;
        }
        setCases(payload.cases ?? []);
        setError(null);
      } catch {
        if (!cancelled) setError("Previous cases could not be loaded.");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const selectedCase = useMemo(
    () => cases.find((item) => String(item.id) === selectedCaseId) ?? null,
    [cases, selectedCaseId],
  );
  const runs = selectedCase?.runs ?? [];

  function loadCase(nextCaseId: string) {
    setSelectedCaseId(nextCaseId);
    if (!nextCaseId) {
      return;
    }
    router.push(`/calculations/${slug}?caseId=${encodeURIComponent(nextCaseId)}`);
  }

  function openRun(nextRunId: string) {
    if (!nextRunId) {
      return;
    }
    router.push(`/calculations/${slug}/results/${encodeURIComponent(nextRunId)}`);
  }

  function startNewCase() {
    router.push(`/calculations/${slug}?new=${Date.now()}`);
  }

  function startNewRun() {
    if (selectedCaseId) {
      router.push(`/calculations/${slug}?caseId=${encodeURIComponent(selectedCaseId)}&newRun=${Date.now()}`);
      return;
    }
    startNewCase();
  }

  return (
    <div className="calc-work-screen">
      <header className="calc-work-strip">
        <Link href="/calculations" className="calc-work-back">
          Back to Calculations
        </Link>
        <strong className="calc-work-title">{moduleName}</strong>
        <label className="calc-work-field">
          <span>Previous case</span>
          <select value={selectedCaseId} onChange={(event) => loadCase(event.target.value)}>
            <option value="">{cases.length ? "Load a case" : "No saved cases"}</option>
            {cases.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title} · {item.projectName} · {item.runCount} run{item.runCount === 1 ? "" : "s"}
              </option>
            ))}
          </select>
        </label>
        <label className="calc-work-field">
          <span>Previous run</span>
          <select value={runId ?? ""} onChange={(event) => openRun(event.target.value)} disabled={!runs.length}>
            <option value="">{runs.length ? "Open a run" : "No runs"}</option>
            {runs.map((run) => (
              <option key={run.publicId} value={run.publicId}>
                {formatWhen(run.executedAt)} · {run.status}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="calc-work-action" onClick={startNewRun}>
          New run
        </button>
        <button type="button" className="calc-work-action is-quiet" onClick={startNewCase}>
          New case
        </button>
      </header>
      {error ? <p className="calc-work-error">{error}</p> : null}
      <div className="calc-work-body">{children}</div>
    </div>
  );
}