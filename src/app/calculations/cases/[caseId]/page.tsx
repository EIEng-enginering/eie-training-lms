import { CalculationsPortalShell } from "@/components/calculations/CalculationsPortalShell";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CaseActions } from "@/components/calculations/CaseActions";
import { calculationActor, canAccessCalculationModule, requireCalculationUser } from "@/lib/calculations/access";
import { getCaseDetail } from "@/lib/calculations/case-db";

export const dynamic = "force-dynamic";

function formatRunTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return (
    new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Perth",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date) + " PT"
  );
}

export default async function CalculationCasePage({
  params,
}: {
  params: Promise<{ caseId: string }>;
}) {
  const user = await requireCalculationUser();
  const principal = calculationActor(user);
  const { caseId } = await params;
  const id = Number(caseId);
  const detail = Number.isInteger(id) ? await getCaseDetail(principal, id) : null;
  if (!detail || !canAccessCalculationModule(user.role, { slug: detail.moduleSlug, key: detail.moduleKey })) {
    notFound();
  }
  const issued = detail.workflowStatus === "Issued";

  return (
    <CalculationsPortalShell>
    <div className="space-y-6">
      <section className="surface-card space-y-3 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="eyebrow">Calculation case</p>
            <h1 className="mt-2 font-[family-name:var(--font-display)] text-3xl font-bold tracking-[0.04em] text-slate-900">
              {detail.title}
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              {detail.projectName} · {detail.moduleName} · {detail.workflowStatus} · input v{detail.latestInputVersion}
            </p>
            {detail.clonedFromCaseId ? (
              <p className="mt-2 text-sm text-slate-600">
                Cloned from{" "}
                <Link href={`/calculations/cases/${detail.clonedFromCaseId}`} className="font-semibold text-[color:var(--primary)]">
                  case {detail.clonedFromCaseId}
                </Link>
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/calculations/projects/${detail.projectId}`} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700">
              Project
            </Link>
            <Link
              href={`/calculations/${detail.moduleSlug}?projectId=${detail.projectId}&caseId=${detail.id}`}
              className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white"
            >
              {issued ? "Open module" : "Run again"}
            </Link>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
        <section className="surface-card space-y-4 p-6">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.04em] text-slate-900">Runs</h2>
          {detail.runs.length ? (
            <div className="space-y-2">
              {detail.runs.map((run) => (
                <Link
                  key={run.id}
                  href={run.href}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 px-4 py-3 transition hover:border-[color:var(--primary)] hover:bg-slate-50"
                >
                  <div>
                    <span className="block text-sm font-semibold text-slate-900">Run {run.publicId}</span>
                    <span className="mt-1 block text-sm text-slate-600">
                      {run.status} · {run.moduleVersion} · input v{run.inputVersion ?? "—"} · {run.triggeredByName || run.triggeredByEmail || "user"}
                    </span>
                  </div>
                  <span className="shrink-0 text-xs font-medium text-slate-500">{formatRunTime(run.executedAt)}</span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-600">No runs yet.</p>
          )}

          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-sm font-semibold text-slate-900">Input versions</h3>
            <div className="mt-2 space-y-1 text-sm text-slate-600">
              {detail.inputs.length ? (
                detail.inputs.map((item) => (
                  <p key={item.id}>
                    Version {item.version} · {item.savedByEmail || "user"} · {formatRunTime(item.createdAt)}
                  </p>
                ))
              ) : (
                <p>No saved inputs yet.</p>
              )}
            </div>
          </div>
        </section>

        <section className="surface-card p-6">
          <CaseActions
            caseId={detail.id}
            title={detail.title}
            notes={detail.notes}
            assumptions={detail.assumptions}
            workflowStatus={detail.workflowStatus}
            issued={issued}
          />
        </section>
      </div>

      <section className="surface-card space-y-3 p-6">
        <h2 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.04em] text-slate-900">Exports</h2>
        <p className="text-sm text-slate-600">JSON and CSV are saved with each run. PDF and XLSX are not yet wired.</p>
        {detail.exports.length ? (
          <div className="space-y-2">
            {detail.exports.map((item) => (
              <a
                key={item.id}
                href={`/api/calculations/exports/${item.id}`}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 px-4 py-3 text-sm transition hover:border-[color:var(--primary)] hover:bg-slate-50"
              >
                <span>
                  {item.fileName} · {item.exportType.toUpperCase()} · run {item.runId ?? "—"}
                </span>
                <span className="text-xs text-slate-500">{formatRunTime(item.createdAt)}</span>
              </a>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-600">No export files yet.</p>
        )}
      </section>

      <section className="surface-card space-y-3 p-6">
        <h2 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.04em] text-slate-900">Uploads</h2>
        {detail.uploads.length ? (
          <div className="space-y-2">
            {detail.uploads.map((item) => (
              <a
                key={item.id}
                href={`/api/calculations/uploads/${item.id}`}
                className="block rounded-2xl border border-slate-200 px-4 py-3 text-sm text-slate-800 transition hover:border-[color:var(--primary)] hover:bg-slate-50"
              >
                {item.originalName} · {formatRunTime(item.createdAt)}
              </a>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-600">No attached files yet.</p>
        )}
      </section>

      <section className="surface-card space-y-3 p-6">
        <h2 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.04em] text-slate-900">Audit trail</h2>
        {detail.audit.length ? (
          <div className="space-y-2">
            {detail.audit.map((item) => (
              <div key={item.id} className="rounded-2xl border border-slate-200 px-4 py-3 text-sm">
                <span className="font-semibold text-slate-900">{item.actionType}</span>
                <span className="mt-1 block text-slate-600">{item.message}</span>
                <span className="mt-1 block text-xs text-slate-500">
                  {item.actorEmail || "user"} · {formatRunTime(item.createdAt)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-600">No audit events yet.</p>
        )}
        {detail.workflowEvents.length ? (
          <div className="border-t border-slate-100 pt-3 text-sm text-slate-600">
            {detail.workflowEvents.map((event) => (
              <p key={event.id}>
                Status {event.fromStatus} to {event.toStatus}
                {event.note ? ` · ${event.note}` : ""} · {formatRunTime(event.createdAt)}
              </p>
            ))}
          </div>
        ) : null}
      </section>
    </div>
    </CalculationsPortalShell>
  );
}
