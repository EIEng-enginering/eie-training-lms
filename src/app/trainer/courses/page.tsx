import { SectionHeading } from "@/components/section-heading";
import { getTrainerDashboard } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export default async function TrainerCoursesPage() {
  const user = await requireUser();
  const dashboard = await getTrainerDashboard(user.id);

  return (
    <div className="space-y-6">
      <SectionHeading eyebrow="Assigned Courses" title="Trainer allocations" description="Use this area to review which courses and modules are assigned to your trainer role." />
      <div className="grid gap-4">
        {dashboard?.trainerAssignments.map((assignment) => (
          <article key={assignment.id} className="surface-card p-6">
            <h2 className="text-lg font-semibold text-slate-900">
              {assignment.course?.title || assignment.module?.title || "Assignment"}
            </h2>
          </article>
        ))}
      </div>
    </div>
  );
}
