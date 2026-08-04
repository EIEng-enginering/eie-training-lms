import { updateProfileAction } from "@/actions/student-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { getStudentDashboard } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export default async function DashboardProfilePage() {
  const user = await requireUser();
  const dashboard = await getStudentDashboard(user.id);
  const profile = dashboard?.profile;

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="Profile"
        title="Manage your learner profile."
        description="Profile data supports certificates, reporting, and trainer/admin visibility."
      />
      <div className="surface-card p-8">
        <form action={updateProfileAction} className="grid gap-5 md:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            First name
            <input name="firstName" defaultValue={dashboard?.firstName || user.firstName} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Last name
            <input name="lastName" defaultValue={dashboard?.lastName || user.lastName} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Phone
            <input name="phone" defaultValue={profile?.phone || ""} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Company
            <input name="company" defaultValue={profile?.company || ""} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Job title
            <input name="jobTitle" defaultValue={profile?.jobTitle || ""} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Country
            <input name="country" defaultValue={profile?.country || ""} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <div className="md:col-span-2">
            <SubmitButton label="Save profile" pendingLabel="Saving..." />
          </div>
        </form>
      </div>
    </div>
  );
}
