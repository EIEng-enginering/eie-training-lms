import { MetricCard } from "@/components/metric-card";
import { SectionHeading } from "@/components/section-heading";
import { getAdminOverviewMetrics } from "@/lib/queries";
import { currencyFormatter } from "@/lib/utils";

export default async function AdminPage() {
  const metrics = await getAdminOverviewMetrics();

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="Overview"
        title="System overview"
        description="Track learners, revenue, pending manual approvals, certificates, and the current course footprint."
      />
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-5">
        <MetricCard label="Students" value={`${metrics.students}`} />
        <MetricCard label="Revenue" value={currencyFormatter(metrics.revenue)} />
        <MetricCard label="Pending Transfers" value={`${metrics.bankTransfers}`} />
        <MetricCard label="Certificates" value={`${metrics.certificates}`} />
        <MetricCard label="Courses" value={`${metrics.courses}`} />
      </div>
    </div>
  );
}
