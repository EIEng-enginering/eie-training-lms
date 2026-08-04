import { MetricCard } from "@/components/metric-card";
import { SectionHeading } from "@/components/section-heading";
import { getTrainerDashboard } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export default async function TrainerPage() {
  const user = await requireUser();
  const dashboard = await getTrainerDashboard(user.id);

  return (
    <div className="space-y-6">
      <SectionHeading eyebrow="Trainer Overview" title="Assigned teaching footprint" description="Track the courses and modules currently assigned to you for review and support." />
      <div className="grid gap-6 md:grid-cols-3">
        <MetricCard label="Assignments" value={`${dashboard?.trainerAssignments.length ?? 0}`} />
        <MetricCard label="Courses" value={`${dashboard?.trainerAssignments.filter((item) => item.courseId).length ?? 0}`} />
        <MetricCard label="Modules" value={`${dashboard?.trainerAssignments.filter((item) => item.moduleId).length ?? 0}`} />
      </div>
    </div>
  );
}
