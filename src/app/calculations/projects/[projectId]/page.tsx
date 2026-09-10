import { CalculationsPortalShell } from "@/components/calculations/CalculationsPortalShell";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Role } from "@prisma/client";
import { calculationActor, canAccessCalculationModule, requireCalculationUser } from "@/lib/calculations/access";
import { getProject, listCases } from "@/lib/calculations/case-db";
import { portalCatalogueCards } from "@/lib/calculations/portal-catalogue";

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

export default async function CalculationProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const user = await requireCalculationUser();
  const principal = calculationActor(user);
  const { projectId } = await params;
  const id = Number(projectId);
  const project = Number.isInteger(id) ? await getProject(principal, id) : null;
  if (!project) {
    notFound();
  }
  const cases = (await listCases(principal, project.id)).filter((item) =>
    canAccessCalculationModule(user.role, { slug: item.moduleSlug }),
  );
  const modules = portalCatalogueCards(user.role);

  return (
    <CalculationsPortalShell>
    <div className="space-y-6">
      <section className="surface-card space-y-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="eyebrow">Calculation project</p>
            <h1 className="mt-2 font-[family-name:var(--font-display)] text-3xl font-bold tracking-[0.04em] text-slate-900">
              {project.name}
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              {project.reference || "No reference"} · {project.ownerEmail || project.ownerName || "Owner recorded"}
            </p>
            {project.description ? <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600">{project.description}</p> : null}
          </div>
          <Link href="/calculations" className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700">
            All calculations
          </Link>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/calculations/jet-fire?projectId=${project.id}`}
            className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white"
          >
            Run Jet Fire
          </Link>
          {user.role === Role.STUDENT ? null : (
            <Link
              href={`/calculations/pool-fire?projectId=${project.id}`}
              className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Run Pool Fire
            </Link>
          )}
        </div>
      </section>

      <section className="surface-card space-y-4 p-6">
        <h2 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.04em] text-slate-900">Cases</h2>
        {cases.length ? (
          <div className="space-y-2">
            {cases.map((item) => (
              <Link
                key={item.id}
                href={`/calculations/cases/${item.id}`}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 px-4 py-3 transition hover:border-[color:var(--primary)] hover:bg-slate-50"
              >
                <div>
                  <span className="block text-sm font-semibold text-slate-900">{item.title}</span>
                  <span className="mt-1 block text-sm text-slate-600">
                    {item.moduleName} · {item.workflowStatus} · input v{item.latestInputVersion} · {item.runCount} run{item.runCount === 1 ? "" : "s"}
                  </span>
                </div>
                <span className="shrink-0 text-xs font-medium text-slate-500">{formatRunTime(item.updatedAt)}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-600">No cases yet. Run a module into this project to create one.</p>
        )}
      </section>

      <section className="surface-card space-y-3 p-6">
        <h2 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.04em] text-slate-900">
          {user.role === Role.STUDENT ? "Model catalogue for this project" : "Run a module into this project"}
        </h2>
        {user.role === Role.STUDENT ? (
          <p className="text-sm leading-7 text-slate-600">
            Student accounts can view all model information, but only Jet Fire can be opened and run.
          </p>
        ) : null}
        <div className="grid gap-2 md:grid-cols-2">
          {modules.map((item) =>
            item.canOpen ? (
              <Link
                key={item.slug}
                href={`/calculations/${item.slug}?projectId=${project.id}`}
                className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-800 transition hover:border-[color:var(--primary)] hover:bg-slate-50"
              >
                {item.name}
              </Link>
            ) : (
              <div
                key={item.slug}
                className="rounded-2xl border border-slate-200 px-4 py-3 text-sm text-slate-600"
              >
                <span className="block font-semibold text-slate-800">{item.name}</span>
                <span className="mt-1 block text-xs font-medium text-slate-500">Model information only</span>
              </div>
            ),
          )}
        </div>
      </section>
    </div>
    </CalculationsPortalShell>
  );
}
