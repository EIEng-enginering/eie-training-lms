import { CalculationsPortalShell } from "@/components/calculations/CalculationsPortalShell";
import Link from "next/link";
import { Role } from "@prisma/client";
import { MetricCard } from "@/components/metric-card";
import { ProjectCreateForm } from "@/components/calculations/ProjectCreateForm";
import { calculationActor, canAccessCalculationModule, isCalculationAdmin, requireCalculationUser } from "@/lib/calculations/access";
import { listCases, listProjects } from "@/lib/calculations/case-db";
import { portalCatalogueCards } from "@/lib/calculations/portal-catalogue";
import { listRecentCalculationRuns } from "@/lib/calculations/store";
import { canUseFds } from "@/lib/fds/access";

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

export default async function CalculationsPage() {
  const user = await requireCalculationUser();
  const principal = calculationActor(user);
  const modules = portalCatalogueCards(user.role);
  const projects = await listProjects(principal);
  const allCases = (await listCases(principal)).filter((item) =>
    canAccessCalculationModule(user.role, { slug: item.moduleSlug }),
  );
  const cases = allCases.slice(0, 12);
  const recentRuns = isCalculationAdmin(principal) ? await listRecentCalculationRuns(8) : [];
  const displayName = [user.firstName, user.lastName].filter(Boolean).join(" ");

  return (
    <CalculationsPortalShell>
    <div className="space-y-6">
      <section className="surface-card space-y-5 p-6 sm:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-3">
            <p className="eyebrow">EIE Safety & Risk Modelling Portal</p>
            <h1 className="font-[family-name:var(--font-display)] text-3xl font-bold tracking-[0.04em] text-slate-900">
              {displayName ? `Welcome, ${displayName}` : "Calculation Modules"}
            </h1>
            <p className="max-w-3xl text-sm leading-7 text-slate-600">
              Secure calculation workflows for consequence, fire, risk, and safety modelling.
              Run a module to create a case and append a run. Training records stay separate.
            </p>
          </div>
          <Link
            href="/"
            className="rounded-full border border-[color:var(--border)] bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
          >
            Back to training home
          </Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <MetricCard label="Projects" value={String(projects.length)} detail="Calculation projects in the local case store." />
          <MetricCard label="Cases" value={String(allCases.length)} detail="Saved cases, not loose JSON files." />
          <MetricCard label="Modules" value={String(modules.length)} detail="Catalogue entries ready to open." />
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/calculations/jet-fire" className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white">
            Run Jet Fire
          </Link>
          {user.role === Role.STUDENT ? null : (
            <Link href="/calculations/pool-fire" className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700">
              Run Pool Fire
            </Link>
          )}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.8fr)]">
        <div className="surface-card space-y-4 p-6">
          <div>
            <p className="eyebrow">Projects and cases</p>
            <h2 className="mt-2 font-[family-name:var(--font-display)] text-2xl font-bold tracking-[0.04em] text-slate-900">
              Saved work
            </h2>
            <p className="mt-2 text-sm leading-7 text-slate-600">
              Each run creates or updates a case inside a project, then appends the result. Older JSON files stay listed as unsaved.
            </p>
          </div>
          {projects.length ? (
            <div className="space-y-3">
              {projects.map((project) => (
                <Link
                  key={project.id}
                  href={`/calculations/projects/${project.id}`}
                  className="block rounded-2xl border border-slate-200 px-4 py-3 transition hover:border-[color:var(--primary)] hover:bg-slate-50"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="block text-sm font-semibold text-slate-900">{project.name}</span>
                      <span className="mt-1 block text-sm text-slate-600">
                        {project.reference || "No reference"} · {project.caseCount} case{project.caseCount === 1 ? "" : "s"}
                      </span>
                    </div>
                    <span className="text-xs font-medium text-slate-500">{formatRunTime(project.updatedAt)}</span>
                  </div>
                  <span className="mt-2 block text-xs text-slate-500">{project.ownerEmail || project.ownerName || "Owner recorded"}</span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-600">No project yet. Create one, or run a module to land in a default project.</p>
          )}
          {cases.length ? (
            <div className="space-y-2 border-t border-slate-100 pt-4">
              <h3 className="text-sm font-semibold text-slate-900">Recent cases</h3>
              {cases.map((item) => (
                <Link
                  key={item.id}
                  href={`/calculations/cases/${item.id}`}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 px-4 py-3 transition hover:border-[color:var(--primary)] hover:bg-slate-50"
                >
                  <div>
                    <span className="block text-sm font-semibold text-slate-900">{item.title}</span>
                    <span className="mt-1 block text-sm text-slate-600">
                      {item.projectName} · {item.moduleName} · {item.workflowStatus} · {item.runCount} run{item.runCount === 1 ? "" : "s"}
                    </span>
                  </div>
                  <span className="shrink-0 text-xs font-medium text-slate-500">{formatRunTime(item.updatedAt)}</span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>
        <ProjectCreateForm />
      </section>

      <section className="space-y-4">
        <div>
          <p className="eyebrow">Module Catalogue</p>
          <h2 className="mt-2 font-[family-name:var(--font-display)] text-2xl font-bold tracking-[0.04em] text-slate-900">
            Calculation Modules
          </h2>
            <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-600">
            {user.role === Role.STUDENT
              ? "The full modelling catalogue is shown for awareness. Student accounts can open and run the Jet Fire model only."
              : "The modelling portal catalogue. Opening a module and choosing Run model creates a case and appends a run."}
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {modules.map((item) => {
            const cardContent = (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="eyebrow">{item.category}</p>
                    <h3 className="mt-2 font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.03em] text-slate-900">
                      {item.name}
                    </h3>
                  </div>
                  <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                    item.canOpen ? "bg-sky-50 text-[color:var(--primary)]" : "bg-slate-100 text-slate-500"
                  }`}>
                    {item.canOpen ? item.badge : "View only"}
                  </span>
                </div>
                <p className="mt-3 flex-1 text-sm leading-6 text-slate-600">{item.shortDescription}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                    {item.version}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                    {item.canOpen ? "active" : "not available to student accounts"}
                  </span>
                </div>
                <div className={`mt-5 border-t border-slate-100 pt-4 text-sm font-semibold ${
                  item.canOpen ? "text-[color:var(--primary)]" : "text-slate-500"
                }`}>
                  {item.canOpen ? "Open module" : "Model information only"}
                </div>
              </>
            );

            return item.canOpen ? (
              <Link
                key={item.slug}
                href={item.href}
                className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-[color:var(--primary)] hover:bg-slate-50"
              >
                {cardContent}
              </Link>
            ) : (
              <article
                key={item.slug}
                className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 opacity-85 shadow-sm"
              >
                {cardContent}
              </article>
            );
          })}
          {(() => {
            const canOpenFds = canUseFds(user.role);
            const cardContent = (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="eyebrow">Fire and Explosion Modelling</p>
                    <h3 className="mt-2 font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.03em] text-slate-900">
                      AI-Assisted FDS Fire CFD
                    </h3>
                  </div>
                  <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                    canOpenFds ? "bg-sky-50 text-[color:var(--primary)]" : "bg-slate-100 text-slate-500"
                  }`}>
                    {canOpenFds ? "Trainer/Admin" : "View only"}
                  </span>
                </div>
                <p className="mt-3 flex-1 text-sm leading-6 text-slate-600">
                  AI-assisted case definition backed by the official NIST FDS solver: describe a scenario, review
                  AI-proposed inputs, approve the canonical case, then run and monitor the CFD simulation.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">v0.1.0</span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                    {canOpenFds ? "active" : "not available to student accounts"}
                  </span>
                </div>
                <div className={`mt-5 border-t border-slate-100 pt-4 text-sm font-semibold ${
                  canOpenFds ? "text-[color:var(--primary)]" : "text-slate-500"
                }`}>
                  {canOpenFds ? "Open module" : "Model information only"}
                </div>
              </>
            );
            return canOpenFds ? (
              <Link
                href="/calculations/fds-cfd"
                className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-[color:var(--primary)] hover:bg-slate-50"
              >
                {cardContent}
              </Link>
            ) : (
              <article className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 opacity-85 shadow-sm">
                {cardContent}
              </article>
            );
          })()}
        </div>
      </section>

      {recentRuns.length ? (
        <section className="surface-card space-y-4 p-6">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.04em] text-slate-900">
              Unsaved JSON runs
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Older loose JSON files. New saves go through the project, case, and run store.
            </p>
          </div>
          <div className="space-y-2">
            {recentRuns.map((run) => {
              const moduleLabel = modules.find((item) => item.slug === run.slug)?.name ?? run.slug;
              return (
                <Link
                  key={run.id}
                  href={`/calculations/${run.slug}/results/${run.id}`}
                  className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 px-4 py-3 transition hover:border-[color:var(--primary)] hover:bg-slate-50"
                >
                  <div>
                    <span className="block text-sm font-semibold text-slate-900">{run.title || moduleLabel}</span>
                    <span className="mt-1 block text-sm text-slate-600">{moduleLabel} · unsaved / imported</span>
                  </div>
                  <span className="shrink-0 text-xs font-medium text-slate-500">{formatRunTime(run.createdAt)}</span>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
    </CalculationsPortalShell>
  );
}
