import { MetricCard } from "@/components/metric-card";
import { SectionHeading } from "@/components/section-heading";
import { getStudentDashboard } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export default async function DashboardPage() {
  const user = await requireUser();
  const dashboard = await getStudentDashboard(user.id);

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="Overview"
        title={`Welcome back, ${user.firstName}.`}
        description="Continue active training, review recent attempts, and keep certificates close at hand."
      />
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Active Access" value={`${dashboard?.enrolments.length ?? 0}`} />
        <MetricCard label="Module Progress" value={`${dashboard?.moduleProgress.length ?? 0}`} />
        <MetricCard label="Certificates" value={`${dashboard?.certificates.length ?? 0}`} />
        <MetricCard label="Orders" value={`${dashboard?.orders.length ?? 0}`} />
      </div>
    </div>
  );
}
