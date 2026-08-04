import { createAnnouncementAction } from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { prisma } from "@/lib/prisma";

export default async function AdminAnnouncementsPage() {
  const [announcements, courses, modules] = await Promise.all([
    prisma.announcement.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.course.findMany(),
    prisma.module.findMany(),
  ]);

  return (
    <div className="space-y-8">
      <SectionHeading eyebrow="Announcements" title="Email announcements" description="Send announcements to all users, paid students, or learners scoped to a course or module." />
      <div className="grid gap-4">
        {announcements.map((announcement) => (
          <article key={announcement.id} className="surface-card p-6">
            <h2 className="text-lg font-semibold text-slate-900">{announcement.title}</h2>
            <p className="mt-2 text-sm text-slate-600">{announcement.audienceType.replaceAll("_", " ")}</p>
          </article>
        ))}
      </div>
      <div className="surface-card p-8">
        <form action={createAnnouncementAction} className="grid gap-4">
          <input name="title" placeholder="Announcement title" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <textarea name="body" placeholder="Announcement body" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <select name="audienceType" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="ALL_USERS">All users</option>
            <option value="PAID_STUDENTS">Paid students</option>
            <option value="COURSE_STUDENTS">Students in a course</option>
            <option value="MODULE_STUDENTS">Students in a module</option>
            <option value="TEAM_LICENCE_MEMBERS">Team licence members</option>
          </select>
          <select name="courseId" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="">Optional course</option>
            {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
          </select>
          <select name="moduleId" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="">Optional module</option>
            {modules.map((module) => <option key={module.id} value={module.id}>{module.title}</option>)}
          </select>
          <SubmitButton label="Send announcement" pendingLabel="Sending..." />
        </form>
      </div>
    </div>
  );
}
