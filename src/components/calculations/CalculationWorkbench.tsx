"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CSEMEMManualForm } from "@/components/calculations/CSEMEMManualForm";
import { EERATRManualForm } from "@/components/calculations/EERATRManualForm";
import { FireExplosionStudyManualForm } from "@/components/calculations/FireExplosionStudyManualForm";
import { GasDispersionManualForm } from "@/components/calculations/GasDispersionManualForm";
import { HAZIDManualForm } from "@/components/calculations/HAZIDManualForm";
import { JetFireManualForm } from "@/components/calculations/JetFireManualForm";
import { LeakFrequencyManualForm } from "@/components/calculations/LeakFrequencyManualForm";
import { OilSpillManualForm } from "@/components/calculations/OilSpillManualForm";
import { PoolFireManualForm } from "@/components/calculations/PoolFireManualForm";
import { ProcessSafetyMonteCarloLabManualForm } from "@/components/calculations/ProcessSafetyMonteCarloLabManualForm";
import { ProcessThermodynamicsManualForm } from "@/components/calculations/ProcessThermodynamicsManualForm";
import { QRAManualForm } from "@/components/calculations/QRAManualForm";
import { ReleaseFlowManualForm } from "@/components/calculations/ReleaseFlowManualForm";
import { SmokeFireManualForm } from "@/components/calculations/SmokeFireManualForm";
import { CalculationWorkScreen } from "@/components/calculations/CalculationWorkScreen";
import type { CalculationModuleDef } from "@/lib/calculations/catalog";
import type { InputValue, ModuleDetail } from "@/components/calculations/types";

type SchemaResponse = {
  warning?: string;
  inputSchema?: ModuleDetail["inputSchema"];
  defaults?: Record<string, unknown>;
  error?: string;
};

const SCHEMA_LOAD_TIMEOUT_MS = 12000;

function mergeInputs(defaults: Record<string, unknown>, current: Record<string, unknown>, patch?: Record<string, unknown>) {
  return { ...defaults, ...current, ...(patch ?? {}) };
}

export function CalculationWorkbench({
  module,
  saveContext,
}: {
  module: CalculationModuleDef;
  saveContext?: {
    projectId?: number;
    projectName?: string;
    caseId?: number;
    caseTitle?: string;
    inputs?: Record<string, unknown>;
  };
}) {
  const router = useRouter();
  const [schema, setSchema] = useState<ModuleDetail["inputSchema"]>([]);
  const [warning, setWarning] = useState(module.description);
  const [values, setValues] = useState<Record<string, InputValue>>(() => ({
    ...(module.demoInputs ?? {}),
    ...(saveContext?.inputs ?? {}),
  }) as Record<string, InputValue>);
  const [defaults, setDefaults] = useState<Record<string, unknown>>(module.demoInputs ?? {});
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [caseTitle, setCaseTitle] = useState(saveContext?.caseTitle || module.title);
  const [projectId, setProjectId] = useState(saveContext?.projectId ? String(saveContext.projectId) : "");
  const [projects, setProjects] = useState<Array<{ id: number; name: string }>>([]);
  const hasCardRun = module.key === "jet-fire-radiation" || module.key === "smoke-fire-visibility" || module.key === "pool-fire-thermal-radiation";

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), SCHEMA_LOAD_TIMEOUT_MS);
      try {
        const response = await fetch(`/api/calculations/schema?module=${encodeURIComponent(module.key)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json()) as SchemaResponse;
        if (!response.ok) {
          throw new Error(payload.error || "Could not load calculation inputs.");
        }
        if (cancelled) return;
        const nextDefaults = { ...(payload.defaults ?? {}), ...(module.demoInputs ?? {}) };
        setSchema(Array.isArray(payload.inputSchema) ? payload.inputSchema : []);
        setWarning(payload.warning || module.description);
        setDefaults(nextDefaults);
        setValues((current) => ({ ...nextDefaults, ...(saveContext?.inputs ?? {}), ...current }) as Record<string, InputValue>);
      } catch (caught) {
        if (!cancelled) {
          if (module.key === "jet-fire-radiation") {
            const fallbackDefaults = module.demoInputs ?? {};
            setSchema([]);
            setWarning(`${module.description} Input labels are using built-in defaults because the schema service did not respond.`);
            setDefaults(fallbackDefaults);
            setValues((current) => ({ ...fallbackDefaults, ...(saveContext?.inputs ?? {}), ...current }) as Record<string, InputValue>);
            setError(null);
          } else {
            setError(caught instanceof Error ? caught.message : "Could not load calculation inputs.");
          }
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [module]);


  useEffect(() => {
    let cancelled = false;
    async function loadProjects() {
      try {
        const response = await fetch("/api/calculations/projects", { cache: "no-store" });
        const payload = (await response.json()) as { projects?: Array<{ id: number; name: string }> };
        if (!cancelled && response.ok) {
          setProjects(payload.projects ?? []);
        }
      } catch {
        if (!cancelled) setProjects([]);
      }
    }
    void loadProjects();
    return () => {
      cancelled = true;
    };
  }, []);
  const onChange = useCallback((name: string, value: InputValue) => {
    setValues((current) => ({ ...current, [name]: value }));
  }, []);

  async function runModel(patch?: Record<string, unknown>) {
    setRunning(true);
    setError(null);
    const inputs = mergeInputs(defaults, values, patch);
    try {
      const response = await fetch("/api/calculations/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: module.slug,
          title: caseTitle.trim() || module.title,
          inputs,
          projectId: projectId ? Number(projectId) : saveContext?.projectId,
          caseId: saveContext?.caseId,
        }),
      });
      const payload = (await response.json()) as { error?: string; href?: string };
      if (!response.ok || !payload.href) {
        throw new Error(payload.error || "Run model did not finish.");
      }
      router.push(payload.href);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Run model did not finish.");
      setRunning(false);
    }
  }

  return (
    <CalculationWorkScreen slug={module.slug} moduleName={module.title} caseId={saveContext?.caseId ?? null}>
      <section className="calc-work-casebar">
        <label>
          Case title
          <input
            value={caseTitle}
            onChange={(event) => setCaseTitle(event.target.value)}
          />
        </label>
        <label>
          Project
          <select
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
            disabled={Boolean(saveContext?.caseId)}
          >
            <option value="">{saveContext?.projectName ? `Current: ${saveContext.projectName}` : "Default project"}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <p>
          {saveContext?.caseId
            ? `Run model adds another run on case ${saveContext.caseId}.`
            : "Run model creates a new case, or use Previous case to load a saved one."}
        </p>
      </section>
      {warning ? <p className="calc-work-warning">{warning}</p> : null}
      <section className="calc-work-form">
        {loading ? <p className="text-sm text-slate-600">Loading calculation inputs...</p> : null}
        {error ? <p className="mb-4 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
        <div className="calc-root">
          {!loading && module.key === "jet-fire-radiation" ? (
            <JetFireManualForm schema={schema} values={values} onChange={onChange} onRunModel={runModel} running={running} runError={error} />
          ) : null}
          {!loading && module.key === "smoke-fire-visibility" ? (
            <SmokeFireManualForm schema={schema} values={values} onChange={onChange} onRunModel={runModel} running={running} runError={error} />
          ) : null}
          {!loading && module.key === "pool-fire-thermal-radiation" ? (
            <PoolFireManualForm schema={schema} values={values} onChange={onChange} onRunModel={runModel} running={running} runError={error} />
          ) : null}
          {!loading && module.key === "gas-dispersion-screening" ? (
            <GasDispersionManualForm schema={schema} values={values} onChange={(name, value) => onChange(name, value)} />
          ) : null}
          {!loading && module.key === "c-semem-explosion" ? (
            <CSEMEMManualForm schema={schema} values={values} onChange={onChange} />
          ) : null}
          {!loading && module.key === "qra" ? <QRAManualForm schema={schema} values={values} onChange={onChange} /> : null}
          {!loading && module.key === "escape-evacuation-rescue" ? (
            <EERATRManualForm schema={schema} values={values} onChange={onChange} />
          ) : null}
          {!loading && module.key === "oil-spill-dispersion" ? (
            <OilSpillManualForm schema={schema} values={values} onChange={onChange} />
          ) : null}
          {!loading && module.key === "hazid-hazop-support" ? (
            <HAZIDManualForm schema={schema} values={values} onChange={onChange} />
          ) : null}
          {!loading && module.key === "consequence-modelling" ? (
            <FireExplosionStudyManualForm schema={schema} values={values} onChange={onChange} />
          ) : null}
          {!loading && module.key === "leak-frequency-parts-count" ? (
            <LeakFrequencyManualForm schema={schema} values={values} onChange={onChange} />
          ) : null}
          {!loading && module.key === "release-flow-rates" ? (
            <ReleaseFlowManualForm schema={schema} values={values} onChange={onChange} />
          ) : null}
          {!loading && module.key === "process-safety-monte-carlo-lab" ? (
            <ProcessSafetyMonteCarloLabManualForm values={values} onChange={onChange} />
          ) : null}
          {!loading && module.key === "process-thermodynamics" ? (
            <ProcessThermodynamicsManualForm schema={schema} values={values} onChange={onChange} />
          ) : null}
        </div>
        {!hasCardRun ? (
          <div className="mt-6">
            <button
              type="button"
              className="rounded-2xl bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white disabled:opacity-60"
              onClick={() => void runModel()}
              disabled={running || loading}
            >
              {running ? "Running..." : "Run model"}
            </button>
          </div>
        ) : null}
      </section>
    </CalculationWorkScreen>
  );
}

