import Link from "next/link";
import { requireFdsUser } from "@/lib/fds/access";
import { listFdsCases } from "@/lib/fds/caseSetup";
import { FdsCaseCreateForm } from "@/components/fds/FdsCaseCreateForm";
import { CalculationsPortalShell } from "@/components/calculations/CalculationsPortalShell";

export const dynamic = "force-dynamic";

export default async function FdsCfdPage() {
  const user = await requireFdsUser();
  const cases = await listFdsCases(user);

  return (
    <CalculationsPortalShell>
      <div className="space-y-6">
        <section className="surface-card space-y-3 p-6 sm:p-8">
          <p className="eyebrow">AI-Assisted FDS Fire CFD</p>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-[0.04em] text-slate-900">
            CFD cases
          </h1>
          <p className="max-w-3xl text-sm leading-7 text-slate-600">
            Describe a fire scenario, review AI-proposed inputs, validate and approve the canonical case, then run the
            official NIST FDS solver. Every input, assumption and approval is recorded against the case.
          </p>
          <Link href="/calculations" className="text-sm font-semibold text-[color:var(--primary)]">
            Back to calculation portal
          </Link>
        </section>

        <section className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.8fr)]">
          <div className="surface-card space-y-3 p-6">
            <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-slate-900">Your cases</h2>
            {cases.length ? (
              <div className="space-y-2">
                {cases.map((c) => (
                  <Link
                    key={c.id}
                    href={`/calculations/fds-cfd/${c.id}`}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 px-4 py-3 transition hover:border-[color:var(--primary)] hover:bg-slate-50"
                  >
                    <div>
                      <span className="block text-sm font-semibold text-slate-900">{c.title}</span>
                      <span className="mt-1 block text-sm text-slate-600">
                        {c.project.name} - {c._count.fdsJobs} job{c._count.fdsJobs === 1 ? "" : "s"}
                      </span>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-slate-500">
                      {new Date(c.updatedAt).toLocaleDateString()}
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-600">No CFD cases yet. Create one to get started.</p>
            )}
          </div>
          <FdsCaseCreateForm />
        </section>
      </div>
    </CalculationsPortalShell>
  );
}
