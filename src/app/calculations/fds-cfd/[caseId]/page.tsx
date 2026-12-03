import { notFound } from "next/navigation";
import Link from "next/link";
import { requireFdsUser } from "@/lib/fds/access";
import { getAuthorizedFdsCase } from "@/lib/fds/caseSetup";
import { listJobsForCase } from "@/lib/fds/repository";
import { toPublicJob } from "@/lib/fds/publicJob";
import { getFdsPolicy } from "@/lib/fds/policy";
import { FdsCaseWorkspace } from "@/components/fds/FdsCaseWorkspace";
import { CalculationsPortalShell } from "@/components/calculations/CalculationsPortalShell";

export const dynamic = "force-dynamic";

export default async function FdsCasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId: caseIdParam } = await params;
  const caseId = Number(caseIdParam);
  if (!Number.isInteger(caseId) || caseId <= 0) {
    notFound();
  }

  const user = await requireFdsUser();
  const caseRow = await getAuthorizedFdsCase(user, caseId);
  if (!caseRow) {
    // Fail closed: an unauthorized or nonexistent case both render 404, so a
    // trainer cannot distinguish "not yours" from "does not exist".
    notFound();
  }

  const jobs = await listJobsForCase(user, caseId);
  const policy = getFdsPolicy();

  return (
    <CalculationsPortalShell>
      <div className="space-y-6">
        <section className="surface-card space-y-2 p-6">
          <Link href="/calculations/fds-cfd" className="text-sm font-semibold text-[color:var(--primary)]">
            Back to CFD cases
          </Link>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-[0.04em] text-slate-900">
            {caseRow.title}
          </h1>
        </section>
        <FdsCaseWorkspace
          caseId={caseId}
          initialJobs={jobs.map(toPublicJob)}
          policy={{
            allowedFuels: policy.allowedFuels,
            allowedDeviceQuantities: policy.allowedDeviceQuantities,
            allowedSliceQuantities: policy.allowedSliceQuantities,
            maxCells: policy.maxCells,
            maxSimulationTimeS: policy.maxSimulationTimeS,
            maxWallClockS: policy.maxWallClockS,
          }}
        />
      </div>
    </CalculationsPortalShell>
  );
}
