"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FdsJobPublic, FdsScenario, PrescribedSurfaceFireScenario, RawFdsTextScenario } from "@/lib/fds/contracts";
import { applyAcceptedScalarProposal } from "@/lib/fds/aiProposalPaths";
import { FdsChart } from "./FdsChart";
import { FdsSliceViewer } from "./FdsSliceViewer";

type PolicySummary = {
  allowedFuels: string[];
  allowedDeviceQuantities: string[];
  allowedSliceQuantities: string[];
  maxCells: number;
  maxSimulationTimeS: number;
  maxWallClockS: number;
};

type ValidateResponse = { ok: boolean; errors: string[]; warnings: string[]; mesh: { i: number; j: number; k: number; totalCells: number; dxM: number; dyM: number; dzM: number } | null };
type PreviewResponse = { ok: boolean; errors?: string[]; fdsText?: string; chid?: string; sha256?: string };
type DraftResponse = {
  assistantMessage: string;
  fieldProposals: Array<{ path: string; proposedValue: unknown; provenanceStatus: string; sourceId?: string; reason: string }>;
  questions: Array<{ id: string; question: string; importance: string }>;
  assumptions: string[];
  warnings: string[];
};
type InterpretResponse = {
  narrative: string;
  notableFindings: string[];
  limitations: string[];
  suggestedFollowUpCases: Array<{ title: string; rationale: string }>;
};
type RawDraftResponse = {
  assistantMessage: string;
  rawFdsText: string;
  title: string;
  assumptions: string[];
  warnings: string[];
  questions: Array<{ id: string; question: string; importance: string }>;
};

const ACTIVE_STATUSES = new Set(["QUEUED", "VALIDATING", "RUNNING", "POSTPROCESSING"]);
const DIAGNOSABLE_STATUSES = new Set(["FAILED_VALIDATION", "FAILED_EXECUTION", "FAILED_POSTPROCESSING", "TIMED_OUT"]);
type DiagnoseResponse =
  | { scenarioType: "RAW_FDS_TEXT"; originalScenario: RawFdsTextScenario; draft: RawDraftResponse }
  | { scenarioType: "PRESCRIBED_SURFACE_FIRE"; originalScenario: PrescribedSurfaceFireScenario; draft: DraftResponse };

function startingRawScenario(): RawFdsTextScenario {
  return {
    schemaVersion: "1.0",
    title: "New raw FDS case",
    scenarioType: "RAW_FDS_TEXT",
    rawFdsText: "",
    assumptions: [],
    provenance: [],
  };
}

function startingScenario(): PrescribedSurfaceFireScenario {
  return {
    schemaVersion: "1.0",
    title: "New prescribed fire case",
    scenarioType: "PRESCRIBED_SURFACE_FIRE",
    domain: { xMin: 0, xMax: 5, yMin: 0, yMax: 5, zMin: 0, zMax: 2.5 },
    mesh: { requestedCellSizeM: 0.2 },
    simulation: { tEndS: 60, dtHrrS: 1, dtDevcS: 1 },
    reaction: { fuel: "PROPANE", sootYield: 0.01 },
    fire: {
      id: "FIRE_01",
      surfaceBounds: [2, 3, 2, 3, 0, 0],
      hrrpuaKwM2: 500,
      ramp: [
        { timeS: 0, fraction: 0 },
        { timeS: 10, fraction: 1 },
        { timeS: 60, fraction: 1 },
      ],
    },
    obstructions: [],
    openings: [
      { id: "OPEN_XMAX", type: "FULL_FACE", face: "XMAX" },
      { id: "OPEN_YMAX", type: "FULL_FACE", face: "YMAX" },
      { id: "OPEN_ZMAX", type: "FULL_FACE", face: "ZMAX" },
    ],
    devices: [{ id: "TEMP_CEILING", quantity: "TEMPERATURE", xyz: [2.5, 2.5, 2.4] }],
    slices: [{ id: "TEMP_MID_Y", quantity: "TEMPERATURE", planeAxis: "Y", planeValue: 2.5 }],
    assumptions: ["Starter example; replace with the case-specific approved scenario before running."],
    provenance: [
      { path: "/", status: "ASSUMED_USER_APPROVED", requiredForRun: false, note: "Starter example only." },
    ],
  };
}

function jsonField<T>(value: T) {
  return JSON.stringify(value, null, 2);
}

export function FdsCaseWorkspace({ caseId, policy, initialJobs }: { caseId: number; policy: PolicySummary; initialJobs: FdsJobPublic[] }) {
  const [scenario, setScenario] = useState<FdsScenario>(startingScenario());
  const [rawAiDescription, setRawAiDescription] = useState("");
  const [rawAiDraft, setRawAiDraft] = useState<RawDraftResponse | null>(null);
  const [rawReviewed, setRawReviewed] = useState(false);
  const [rawFixNote, setRawFixNote] = useState("");
  const [diagnoseNote, setDiagnoseNote] = useState("");
  const [diagnoseError, setDiagnoseError] = useState<string | null>(null);
  const [arraysText, setArraysText] = useState({
    obstructions: jsonField(startingScenario().obstructions),
    openings: jsonField(startingScenario().openings),
    devices: jsonField(startingScenario().devices),
    slices: jsonField(startingScenario().slices),
    ramp: jsonField(startingScenario().fire.ramp),
  });
  const [arrayErrors, setArrayErrors] = useState<Record<string, string | null>>({});
  const [validation, setValidation] = useState<ValidateResponse | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<FdsJobPublic[]>(initialJobs);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(initialJobs[0]?.id ?? null);
  const [aiDescription, setAiDescription] = useState("");
  const [aiDraft, setAiDraft] = useState<DraftResponse | null>(null);
  const [interpretation, setInterpretation] = useState<InterpretResponse | null>(null);
  const [smokeviewDescription, setSmokeviewDescription] = useState("");
  const [smokeviewImageUrl, setSmokeviewImageUrl] = useState<string | null>(null);
  const [smokeviewRationale, setSmokeviewRationale] = useState<string | null>(null);
  const [smokeviewError, setSmokeviewError] = useState<string | null>(null);
  const [smokeviewOpenMessage, setSmokeviewOpenMessage] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  const selectedJob = useMemo(() => jobs.find((j) => j.id === selectedJobId) ?? null, [jobs, selectedJobId]);

  useEffect(() => {
    return () => {
      if (smokeviewImageUrl) URL.revokeObjectURL(smokeviewImageUrl);
    };
  }, [smokeviewImageUrl]);

  function switchScenarioMode(mode: "PRESCRIBED_SURFACE_FIRE" | "RAW_FDS_TEXT") {
    if (scenario.scenarioType === mode) return;
    setValidation(null);
    setPreview(null);
    setSubmitError(null);
    setAiDraft(null);
    setRawAiDraft(null);
    setRawReviewed(false);
    if (mode === "RAW_FDS_TEXT") {
      setScenario(startingRawScenario());
    } else {
      const next = startingScenario();
      setScenario(next);
      setArraysText({
        obstructions: jsonField(next.obstructions),
        openings: jsonField(next.openings),
        devices: jsonField(next.devices),
        slices: jsonField(next.slices),
        ramp: jsonField(next.fire.ramp),
      });
    }
  }

  const refreshJobs = useCallback(async () => {
    const res = await fetch(`/api/fds/jobs?caseId=${caseId}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { jobs: FdsJobPublic[] };
    setJobs(data.jobs);
  }, [caseId]);

  useEffect(() => {
    const hasActive = jobs.some((j) => ACTIVE_STATUSES.has(j.status));
    if (!hasActive) return;
    const timer = setInterval(refreshJobs, 3000);
    return () => clearInterval(timer);
  }, [jobs, refreshJobs]);

  function updateArrayField(key: keyof typeof arraysText, text: string) {
    setArraysText((prev) => ({ ...prev, [key]: text }));
    try {
      const parsed = JSON.parse(text);
      setArrayErrors((prev) => ({ ...prev, [key]: null }));
      setScenario((prev) => {
        if (prev.scenarioType !== "PRESCRIBED_SURFACE_FIRE") return prev;
        if (key === "ramp") return { ...prev, fire: { ...prev.fire, ramp: parsed } };
        return { ...prev, [key]: parsed };
      });
    } catch {
      setArrayErrors((prev) => ({ ...prev, [key]: "Invalid JSON" }));
    }
  }

  async function runValidate() {
    setBusy("validate");
    setSubmitError(null);
    try {
      const res = await fetch("/api/fds/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(scenario),
      });
      const data = (await res.json()) as ValidateResponse;
      setValidation(data);
    } catch {
      setSubmitError("Could not reach the validator.");
    } finally {
      setBusy(null);
    }
  }

  async function runPreview() {
    setBusy("preview");
    setSubmitError(null);
    try {
      const res = await fetch("/api/fds/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(scenario),
      });
      const data = (await res.json()) as PreviewResponse;
      setPreview(data);
    } catch {
      setSubmitError("Could not reach the preview generator.");
    } finally {
      setBusy(null);
    }
  }

  async function approveAndQueue() {
    setBusy("submit");
    setSubmitError(null);
    try {
      const res = await fetch("/api/fds/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseId, scenario, idempotencyKey: idempotencyKeyRef.current }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(Array.isArray(data.errors) ? data.errors.join("; ") : data.error || "Submission failed.");
        return;
      }
      idempotencyKeyRef.current = crypto.randomUUID();
      await refreshJobs();
      setSelectedJobId(data.id);
    } catch {
      setSubmitError("Could not reach the job queue.");
    } finally {
      setBusy(null);
    }
  }

  async function cancelJob(jobId: string) {
    await fetch(`/api/fds/jobs/${jobId}/cancel`, { method: "POST" });
    await refreshJobs();
  }

  /**
   * "Problem solve for the run": loads a failed job's actual scenario back
   * into the editor (otherwise unrecoverable from the browser -- a terminal
   * job's full scenarioJson isn't part of FdsJobPublic) and asks the AI to
   * diagnose why the real FDS run failed and propose a fix, reusing the
   * exact same review UI as a fresh draft (structured field proposals, or
   * a full raw-text redraft). One clean path: diagnose -> review -> accept/
   * load -> re-validate -> Approve and queue as a new job.
   */
  async function diagnoseJob(jobId: string) {
    setBusy("diagnose");
    setDiagnoseError(null);
    setAiDraft(null);
    setRawAiDraft(null);
    try {
      const res = await fetch(`/api/fds/jobs/${jobId}/diagnose`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: diagnoseNote }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDiagnoseError(data.error || "Could not diagnose this job.");
        return;
      }
      const result = data as DiagnoseResponse;
      setValidation(null);
      setPreview(null);
      setSubmitError(null);
      if (result.scenarioType === "RAW_FDS_TEXT") {
        setScenario(result.originalScenario);
        setRawReviewed(false);
        setRawAiDraft(result.draft);
      } else {
        const s = result.originalScenario;
        setScenario(s);
        setArraysText({
          obstructions: jsonField(s.obstructions),
          openings: jsonField(s.openings),
          devices: jsonField(s.devices),
          slices: jsonField(s.slices),
          ramp: jsonField(s.fire.ramp),
        });
        setAiDraft(result.draft);
      }
    } catch {
      setDiagnoseError("Could not reach the AI diagnosis assistant.");
    } finally {
      setBusy(null);
    }
  }

  async function askAi() {
    setBusy("ai-draft");
    setAiDraft(null);
    try {
      const res = await fetch("/api/fds/ai/case-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: aiDescription, currentScenario: scenario }),
      });
      const data = (await res.json()) as DraftResponse;
      setAiDraft(data);
    } catch {
      setSubmitError("Could not reach the AI case assistant.");
    } finally {
      setBusy(null);
    }
  }

  function acceptProposal(proposal: DraftResponse["fieldProposals"][number]) {
    setSubmitError(null);
    setScenario((prev) => {
      try {
        return applyAcceptedScalarProposal(prev, {
          path: proposal.path,
          proposedValue: proposal.proposedValue,
          provenanceStatus: proposal.provenanceStatus,
          sourceId: proposal.sourceId,
          reason: proposal.reason,
        });
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : "Could not apply that AI proposal.");
        return prev;
      }
    });
    setAiDraft((prev) => (prev ? { ...prev, fieldProposals: prev.fieldProposals.filter((p) => p !== proposal) } : prev));
  }

  async function askRawAi() {
    setBusy("ai-draft-raw");
    setRawAiDraft(null);
    try {
      const res = await fetch("/api/fds/ai/case-draft-raw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: rawAiDescription,
          currentRawFdsText: scenario.scenarioType === "RAW_FDS_TEXT" ? scenario.rawFdsText : undefined,
        }),
      });
      const data = (await res.json()) as RawDraftResponse;
      setRawAiDraft(data);
    } catch {
      setSubmitError("Could not reach the AI case assistant.");
    } finally {
      setBusy(null);
    }
  }

  async function fixRawAi() {
    if (scenario.scenarioType !== "RAW_FDS_TEXT" || !validation?.errors.length) return;
    setBusy("ai-fix-raw");
    setRawAiDraft(null);
    try {
      const res = await fetch("/api/fds/ai/case-draft-raw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: rawFixNote,
          currentRawFdsText: scenario.rawFdsText,
          validationErrors: validation.errors,
        }),
      });
      const data = (await res.json()) as RawDraftResponse;
      setRawAiDraft(data);
    } catch {
      setSubmitError("Could not reach the AI case assistant.");
    } finally {
      setBusy(null);
    }
  }

  function loadRawDraftIntoEditor() {
    if (!rawAiDraft) return;
    setRawReviewed(false);
    setScenario((prev) => {
      if (prev.scenarioType !== "RAW_FDS_TEXT") return prev;
      return {
        ...prev,
        title: rawAiDraft.title || prev.title,
        rawFdsText: rawAiDraft.rawFdsText,
        assumptions: rawAiDraft.assumptions,
        provenance: [
          {
            path: "/rawFdsText",
            status: "AI_SUGGESTED_UNCONFIRMED",
            requiredForRun: true,
            note: "Full AI-drafted FDS input; not yet reviewed by a human.",
          },
        ],
      };
    });
  }

  function markRawTextReviewed() {
    setRawReviewed(true);
    setValidation(null);
    setScenario((prev) => {
      if (prev.scenarioType !== "RAW_FDS_TEXT") return prev;
      return {
        ...prev,
        provenance: prev.provenance.map((p) =>
          p.path === "/rawFdsText" ? { ...p, status: "ASSUMED_USER_APPROVED", note: "Reviewed and approved by a human before validation." } : p,
        ),
      };
    });
  }

  async function requestInterpretation() {
    if (!selectedJob) return;
    setBusy("interpret");
    setInterpretation(null);
    try {
      const res = await fetch("/api/fds/ai/result-interpretation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: selectedJob.id }),
      });
      const data = (await res.json()) as InterpretResponse;
      setInterpretation(data);
    } catch {
      setSubmitError("Could not reach the AI interpretation assistant.");
    } finally {
      setBusy(null);
    }
  }

  async function openInSmokeview() {
    if (!selectedJob) return;
    setBusy("smokeview-open");
    setSmokeviewOpenMessage(null);
    try {
      const res = await fetch(`/api/fds/jobs/${selectedJob.id}/smokeview/open`, { method: "POST" });
      const data = await res.json();
      setSmokeviewOpenMessage(res.ok ? "Smokeview is opening on the server machine." : data.error || "Could not open Smokeview.");
    } catch {
      setSmokeviewOpenMessage("Could not reach the server.");
    } finally {
      setBusy(null);
    }
  }

  async function renderSmokeviewView() {
    if (!selectedJob || !smokeviewDescription.trim()) return;
    setBusy("smokeview-render");
    setSmokeviewError(null);
    setSmokeviewImageUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    try {
      const res = await fetch(`/api/fds/jobs/${selectedJob.id}/smokeview/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: smokeviewDescription }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setSmokeviewError(data.error || "Could not render the requested view.");
        return;
      }
      const rationale = res.headers.get("X-Smokeview-Rationale");
      setSmokeviewRationale(rationale ? decodeURIComponent(rationale) : null);
      const blob = await res.blob();
      setSmokeviewImageUrl(URL.createObjectURL(blob));
    } catch {
      setSmokeviewError("Could not reach the server.");
    } finally {
      setBusy(null);
    }
  }

  const hrr = selectedJob?.resultSummary && typeof selectedJob.resultSummary === "object"
    ? (selectedJob.resultSummary as { hrr?: { timeS: number[]; hrr: number[] } }).hrr
    : null;
  const devicesSummary = selectedJob?.resultSummary && typeof selectedJob.resultSummary === "object"
    ? (selectedJob.resultSummary as { devices?: { timeS: number[]; devices: Record<string, { values: number[] }> } }).devices
    : null;
  const artifacts = selectedJob?.artifactManifest && typeof selectedJob.artifactManifest === "object"
    ? (selectedJob.artifactManifest as { artifacts?: Array<{ key: string; sizeBytes: number }> }).artifacts ?? []
    : [];
  const sliceArtifacts = artifacts.filter(
    (a) => a.key.startsWith("processed/slice_") && a.key.endsWith(".json"),
  );

  const isRawMode = scenario.scenarioType === "RAW_FDS_TEXT";

  return (
    <div className="space-y-6">
      <section className="surface-card space-y-3 p-6">
        <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-slate-900">Scenario mode</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => switchScenarioMode("PRESCRIBED_SURFACE_FIRE")}
            className={`rounded-full border px-4 py-2 text-sm font-semibold ${!isRawMode ? "border-[color:var(--primary)] bg-slate-50 text-[color:var(--primary)]" : "border-slate-200 text-slate-700"}`}
          >
            Prescribed fire (structured)
          </button>
          <button
            type="button"
            onClick={() => switchScenarioMode("RAW_FDS_TEXT")}
            className={`rounded-full border px-4 py-2 text-sm font-semibold ${isRawMode ? "border-[color:var(--primary)] bg-slate-50 text-[color:var(--primary)]" : "border-slate-200 text-slate-700"}`}
          >
            Raw FDS text (AI-authored)
          </button>
        </div>
        <p className="text-xs text-slate-500">
          {isRawMode
            ? "The AI can author full FDS namelist input (any scenario FDS supports, not just a prescribed fire) -- it is parsed and validated against a real allowlist before anything can run, and a human must review the full text before it can be queued."
            : "The AI proposes explicit field changes into a fixed, fire-only schema for you to accept or reject."}
        </p>
      </section>

      {isRawMode ? (
        <section className="surface-card space-y-4 p-6">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-slate-900">AI Case Assistant (raw FDS text)</h2>
          <p className="text-sm text-slate-600">
            Describe the scenario in plain language -- including things the structured mode can&apos;t model, like a
            pure gas-dispersion release with mass-fraction contours. The assistant drafts the full FDS input text;
            nothing runs until you read it below and mark it reviewed.
          </p>
          <textarea
            className="w-full rounded-xl border border-slate-200 p-3 text-sm"
            rows={4}
            placeholder="e.g. A methane release at 100 bar and 28C from a 3-inch pipe 1m above ground, 1 m/s wind, show 100%/50%/10% LFL mass-fraction contours up to 100m downwind, no ignition."
            value={rawAiDescription}
            onChange={(e) => setRawAiDescription(e.target.value)}
          />
          <button
            type="button"
            onClick={askRawAi}
            disabled={busy === "ai-draft-raw" || !rawAiDescription.trim()}
            className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy === "ai-draft-raw" ? "Thinking..." : "Ask assistant"}
          </button>
          {rawAiDraft ? (
            <div className="space-y-3 rounded-xl border border-slate-200 p-4">
              <p className="text-sm text-slate-700">{rawAiDraft.assistantMessage}</p>
              <pre className="max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{rawAiDraft.rawFdsText}</pre>
              {rawAiDraft.assumptions.length ? (
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Assumptions</h3>
                  <ul className="list-disc pl-5 text-sm text-slate-600">
                    {rawAiDraft.assumptions.map((a, i) => <li key={i}>{a}</li>)}
                  </ul>
                </div>
              ) : null}
              {rawAiDraft.questions.length ? (
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-slate-900">Open questions</h3>
                  {rawAiDraft.questions.map((q) => (
                    <p key={q.id} className="text-sm text-slate-600">
                      <span className="mr-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">{q.importance}</span>
                      {q.question}
                    </p>
                  ))}
                </div>
              ) : null}
              <button
                type="button"
                onClick={loadRawDraftIntoEditor}
                className="rounded-full border border-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-[color:var(--primary)]"
              >
                Load draft into editor
              </button>
            </div>
          ) : null}
        </section>
      ) : (
      <section className="surface-card space-y-4 p-6">
        <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-slate-900">AI Case Assistant</h2>
        <p className="text-sm text-slate-600">
          Describe the fire scenario in plain language. The assistant proposes explicit field changes for you to accept
          or reject -- it never writes the .fds file or edits the scenario directly.
        </p>
        <textarea
          className="w-full rounded-xl border border-slate-200 p-3 text-sm"
          rows={3}
          placeholder="e.g. A 500 kW/m2 propane pool fire in a 5x5x2.5m compartment with three open faces..."
          value={aiDescription}
          onChange={(e) => setAiDescription(e.target.value)}
        />
        <button
          type="button"
          onClick={askAi}
          disabled={busy === "ai-draft" || !aiDescription.trim()}
          className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy === "ai-draft" ? "Thinking..." : "Ask assistant"}
        </button>
        {aiDraft ? (
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <p className="text-sm text-slate-700">{aiDraft.assistantMessage}</p>
            {aiDraft.fieldProposals.length ? (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-900">Proposals</h3>
                {aiDraft.fieldProposals.map((p, i) => (
                  <div key={`${p.path}-${i}`} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
                    <div>
                      <span className="font-mono text-xs text-slate-500">{p.path}</span>
                      <span className="ml-2 font-semibold">{String(p.proposedValue)}</span>
                      <p className="text-xs text-slate-500">{p.reason}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => acceptProposal(p)}
                      className="shrink-0 rounded-full border border-[color:var(--primary)] px-3 py-1 text-xs font-semibold text-[color:var(--primary)]"
                    >
                      Accept
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
            {aiDraft.questions.length ? (
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">Open questions</h3>
                {aiDraft.questions.map((q) => (
                  <p key={q.id} className="text-sm text-slate-600">
                    <span className="mr-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">{q.importance}</span>
                    {q.question}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
      )}

      <section className="surface-card space-y-4 p-6">
        <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-slate-900">Scenario</h2>
        {scenario.scenarioType === "RAW_FDS_TEXT" ? (
          <div className="space-y-4">
            <label className="text-sm font-semibold text-slate-700">
              Title
              <input
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={scenario.title}
                onChange={(e) => setScenario((s) => (s.scenarioType === "RAW_FDS_TEXT" ? { ...s, title: e.target.value } : s))}
              />
            </label>
            <label className="text-sm font-semibold text-slate-700">
              FDS input text (excluding &amp;HEAD -- CHID/TITLE are added automatically)
              <textarea
                className="mt-1 h-72 w-full rounded-lg border border-slate-200 p-3 font-mono text-xs"
                spellCheck={false}
                value={scenario.rawFdsText}
                onChange={(e) =>
                  setScenario((s) =>
                    s.scenarioType === "RAW_FDS_TEXT"
                      ? {
                          ...s,
                          rawFdsText: e.target.value,
                          provenance: s.provenance.map((p) =>
                            p.path === "/rawFdsText" ? { ...p, status: "AI_SUGGESTED_UNCONFIRMED" } : p,
                          ),
                        }
                      : s,
                  )
                }
              />
            </label>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
              <p className="font-semibold text-amber-900">Read the full input above before validating.</p>
              <p className="mt-1 text-amber-800">
                Nothing runs until you approve it -- accepting an AI draft only loads it into this editor for review.
              </p>
              <label className="mt-2 flex items-center gap-2 text-sm text-amber-900">
                <input
                  type="checkbox"
                  checked={rawReviewed}
                  onChange={(e) => (e.target.checked ? markRawTextReviewed() : setRawReviewed(false))}
                />
                I have read the FDS input above and approve it.
              </label>
            </div>
          </div>
        ) : (
        <>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="text-sm font-semibold text-slate-700">
            Title
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={scenario.title}
              onChange={(e) => setScenario((s) => ({ ...s, title: e.target.value }))}
            />
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Fuel
            <select
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={scenario.reaction.fuel}
              onChange={(e) =>
                setScenario((s) => (s.scenarioType === "PRESCRIBED_SURFACE_FIRE" ? { ...s, reaction: { ...s.reaction, fuel: e.target.value } } : s))
              }
            >
              {policy.allowedFuels.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
          </label>
        </div>

        <fieldset className="rounded-xl border border-slate-200 p-4">
          <legend className="px-1 text-sm font-semibold text-slate-900">Domain (m)</legend>
          <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
            {(["xMin", "xMax", "yMin", "yMax", "zMin", "zMax"] as const).map((key) => (
              <label key={key} className="text-xs font-semibold text-slate-600">
                {key}
                <input
                  type="number"
                  step="any"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
                  value={scenario.domain[key]}
                  onChange={(e) =>
                    setScenario((s) =>
                      s.scenarioType === "PRESCRIBED_SURFACE_FIRE" ? { ...s, domain: { ...s.domain, [key]: Number(e.target.value) } } : s,
                    )
                  }
                />
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 md:grid-cols-3">
          <label className="text-xs font-semibold text-slate-600">
            Requested cell size (m)
            <input
              type="number" step="any"
              className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
              value={scenario.mesh.requestedCellSizeM}
              onChange={(e) =>
                setScenario((s) => (s.scenarioType === "PRESCRIBED_SURFACE_FIRE" ? { ...s, mesh: { requestedCellSizeM: Number(e.target.value) } } : s))
              }
            />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Simulation end time (s)
            <input
              type="number" step="any"
              className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
              value={scenario.simulation.tEndS}
              onChange={(e) =>
                setScenario((s) =>
                  s.scenarioType === "PRESCRIBED_SURFACE_FIRE" ? { ...s, simulation: { ...s.simulation, tEndS: Number(e.target.value) } } : s,
                )
              }
            />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            HRRPUA (kW/m2)
            <input
              type="number" step="any"
              className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
              value={scenario.fire.hrrpuaKwM2}
              onChange={(e) =>
                setScenario((s) => (s.scenarioType === "PRESCRIBED_SURFACE_FIRE" ? { ...s, fire: { ...s.fire, hrrpuaKwM2: Number(e.target.value) } } : s))
              }
            />
          </label>
        </div>

        <p className="text-xs text-slate-500">
          Policy limits: max {policy.maxCells.toLocaleString()} cells, max {policy.maxSimulationTimeS}s simulation time,
          max {policy.maxWallClockS}s wall-clock runtime.
        </p>

        <div className="grid gap-4 md:grid-cols-2">
          {(["obstructions", "openings", "devices", "slices", "ramp"] as const).map((key) => (
            <label key={key} className="text-xs font-semibold text-slate-600">
              {key === "ramp" ? "fire.ramp (JSON)" : `${key} (JSON array)`}
              <textarea
                className="mt-1 h-32 w-full rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs"
                value={arraysText[key]}
                onChange={(e) => updateArrayField(key, e.target.value)}
              />
              {arrayErrors[key] ? <span className="text-xs text-red-600">{arrayErrors[key]}</span> : null}
            </label>
          ))}
        </div>
        </>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={runValidate} disabled={busy === "validate"} className="rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">
            {busy === "validate" ? "Validating..." : "Validate"}
          </button>
          <button type="button" onClick={runPreview} disabled={busy === "preview"} className="rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">
            {busy === "preview" ? "Generating..." : "Preview .fds"}
          </button>
          <button
            type="button"
            onClick={approveAndQueue}
            disabled={busy === "submit" || !validation?.ok}
            className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            title={!validation?.ok ? "Run Validate and resolve all errors first" : undefined}
          >
            {busy === "submit" ? "Submitting..." : "Approve and queue simulation"}
          </button>
        </div>
        {submitError ? <p className="text-sm text-red-600">{submitError}</p> : null}

        {validation ? (
          <div className="rounded-xl border border-slate-200 p-4 text-sm">
            <p className={validation.ok ? "font-semibold text-emerald-700" : "font-semibold text-red-700"}>
              {validation.ok ? "Scenario is valid." : "Scenario has errors."}
            </p>
            {validation.mesh ? (
              <p className="mt-1 text-slate-600">
                Mesh: {validation.mesh.i} x {validation.mesh.j} x {validation.mesh.k} = {validation.mesh.totalCells.toLocaleString()} cells
                (dx={validation.mesh.dxM.toFixed(3)}m, dy={validation.mesh.dyM.toFixed(3)}m, dz={validation.mesh.dzM.toFixed(3)}m)
              </p>
            ) : null}
            {validation.errors.length ? (
              <ul className="mt-2 list-disc pl-5 text-red-700">
                {validation.errors.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            ) : null}
            {validation.warnings.length ? (
              <ul className="mt-2 list-disc pl-5 text-amber-700">
                {validation.warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            ) : null}
            {isRawMode && validation.errors.length ? (
              <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                <p className="text-xs font-semibold text-slate-700">Let the AI fix these errors</p>
                <label className="block text-xs font-semibold text-slate-600">
                  Anything you want to tell it about how to fix the file (optional)
                  <textarea
                    className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm"
                    rows={2}
                    placeholder="e.g. Keep the mesh resolution the same, just fix the disallowed group."
                    value={rawFixNote}
                    onChange={(e) => setRawFixNote(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  onClick={fixRawAi}
                  disabled={busy === "ai-fix-raw"}
                  className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy === "ai-fix-raw" ? "Fixing..." : "Fix with AI"}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {preview?.fdsText ? (
          <details className="rounded-xl border border-slate-200 p-4 text-sm">
            <summary className="cursor-pointer font-semibold text-slate-900">Generated .fds preview (SHA-256: {preview.sha256?.slice(0, 12)}...)</summary>
            <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{preview.fdsText}</pre>
          </details>
        ) : preview && !preview.ok ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {(preview.errors ?? []).map((e, i) => <p key={i}>{e}</p>)}
          </div>
        ) : null}
      </section>

      <section className="surface-card space-y-4 p-6">
        <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-slate-900">Simulation jobs</h2>
        {jobs.length ? (
          <div className="space-y-2">
            {jobs.map((job) => (
              <button
                key={job.id}
                type="button"
                onClick={() => setSelectedJobId(job.id)}
                className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition ${
                  job.id === selectedJobId ? "border-[color:var(--primary)] bg-slate-50" : "border-slate-200"
                }`}
              >
                <div>
                  <span className="block font-semibold text-slate-900">{job.title}</span>
                  <span className="mt-1 block text-xs text-slate-500">
                    {job.status}
                    {job.progressFraction != null ? ` - ${(job.progressFraction * 100).toFixed(0)}% simulated` : ""}
                    {" - "}{new Date(job.createdAt).toLocaleString()}
                  </span>
                </div>
                {ACTIVE_STATUSES.has(job.status) ? (
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      void cancelJob(job.id);
                    }}
                    className="shrink-0 rounded-full border border-red-200 px-3 py-1 text-xs font-semibold text-red-600"
                  >
                    Cancel
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-600">No simulations queued yet for this case.</p>
        )}

        {selectedJob ? (
          <div className="space-y-4 border-t border-slate-100 pt-4">
            <div className="grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
              <p>Status: <span className="font-semibold text-slate-900">{selectedJob.status}</span></p>
              <p>Mesh: {selectedJob.mesh.i} x {selectedJob.mesh.j} x {selectedJob.mesh.k}</p>
              <p>FDS version: {selectedJob.fdsVersion ?? "not yet run"}</p>
              <p>Input SHA-256: {selectedJob.fdsInputSha256?.slice(0, 16) ?? "-"}...</p>
              {selectedJob.errorMessage ? <p className="text-red-700 sm:col-span-2">Error ({selectedJob.errorCode}): {selectedJob.errorMessage}</p> : null}
            </div>

            {DIAGNOSABLE_STATUSES.has(selectedJob.status) ? (
              <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm">
                <p className="font-semibold text-red-900">This run didn&apos;t complete. Let the AI diagnose and fix it.</p>
                <p className="text-red-800">
                  Loads this job&apos;s actual scenario back into the editor above, along with the AI&apos;s diagnosis
                  and a proposed fix -- review it there the same way as a fresh draft, then re-validate and queue.
                </p>
                <label className="block text-xs font-semibold text-red-900">
                  Anything you want to tell it (optional)
                  <textarea
                    className="mt-1 w-full rounded-lg border border-red-200 p-2 text-sm"
                    rows={2}
                    placeholder="e.g. I think the mesh is too fine for the wall-clock limit."
                    value={diagnoseNote}
                    onChange={(e) => setDiagnoseNote(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => diagnoseJob(selectedJob.id)}
                  disabled={busy === "diagnose"}
                  className="rounded-full bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy === "diagnose" ? "Diagnosing..." : "Diagnose and fix"}
                </button>
                {diagnoseError ? <p className="text-red-900">{diagnoseError}</p> : null}
              </div>
            ) : null}

            {hrr ? (
              <FdsChart title="Heat Release Rate" xLabel="Time (s)" yLabel="HRR (kW)" traces={[{ x: hrr.timeS, y: hrr.hrr, name: "HRR" }]} />
            ) : null}
            {devicesSummary ? (
              <FdsChart
                title="Device readings"
                xLabel="Time (s)"
                yLabel="Value"
                traces={Object.entries(devicesSummary.devices).map(([name, d]) => ({ x: devicesSummary.timeS, y: d.values, name }))}
              />
            ) : null}

            {sliceArtifacts.length ? (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-900">Slice fields</h3>
                {sliceArtifacts.map((a) => (
                  <FdsSliceViewer key={a.key} jobId={selectedJob.id} artifactKey={a.key} />
                ))}
              </div>
            ) : null}

            {artifacts.length ? (
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Artifacts</h3>
                <ul className="mt-1 space-y-1 text-sm">
                  {artifacts.map((a) => (
                    <li key={a.key}>
                      <a className="text-[color:var(--primary)] underline" href={`/api/fds/jobs/${selectedJob.id}/artifact?key=${encodeURIComponent(a.key)}`}>
                        {a.key}
                      </a>
                      <span className="ml-2 text-xs text-slate-500">{(a.sizeBytes / 1024).toFixed(1)} KB</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {selectedJob.status === "COMPLETE" ? (
              <div>
                <button
                  type="button"
                  onClick={requestInterpretation}
                  disabled={busy === "interpret"}
                  className="rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
                >
                  {busy === "interpret" ? "Interpreting..." : "Request AI-assisted interpretation"}
                </button>
                {interpretation ? (
                  <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm">
                    <p className="font-semibold text-sky-900">AI-assisted interpretation (not a calculated result)</p>
                    <p className="mt-2 text-slate-700">{interpretation.narrative}</p>
                    {interpretation.limitations.length ? (
                      <ul className="mt-2 list-disc pl-5 text-slate-600">
                        {interpretation.limitations.map((l, i) => <li key={i}>{l}</li>)}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-3 border-t border-slate-100 pt-4">
              <h3 className="text-sm font-semibold text-slate-900">Smokeview</h3>
              <p className="text-xs text-slate-500">
                Requires the official NIST Smokeview to be installed and configured on this server
                (SMOKEVIEW_EXECUTABLE_PATH) -- local development only.
              </p>
              <button
                type="button"
                onClick={openInSmokeview}
                disabled={busy === "smokeview-open"}
                className="rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
              >
                {busy === "smokeview-open" ? "Opening..." : "Open in Smokeview"}
              </button>
              {smokeviewOpenMessage ? <p className="text-xs text-slate-600">{smokeviewOpenMessage}</p> : null}

              {sliceArtifacts.length ? (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-600">
                    Describe what you want to see
                    <textarea
                      className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm"
                      rows={2}
                      placeholder="e.g. Show me the temperature field near the end of the simulation"
                      value={smokeviewDescription}
                      onChange={(e) => setSmokeviewDescription(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={renderSmokeviewView}
                    disabled={busy === "smokeview-render" || !smokeviewDescription.trim()}
                    className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {busy === "smokeview-render" ? "Rendering..." : "Render view"}
                  </button>
                  {smokeviewError ? <p className="text-sm text-red-600">{smokeviewError}</p> : null}
                  {smokeviewImageUrl ? (
                    <div className="rounded-xl border border-slate-200 p-3">
                      {smokeviewRationale ? <p className="mb-2 text-xs text-slate-500">{smokeviewRationale}</p> : null}
                      {/* eslint-disable-next-line @next/next/no-img-element -- a locally-rendered, ephemeral snapshot, not a Next-optimizable static asset */}
                      <img src={smokeviewImageUrl} alt="Smokeview rendered view" className="w-full rounded-lg" />
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-slate-500">This job requested no slices, so there is nothing to render a view of.</p>
              )}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
