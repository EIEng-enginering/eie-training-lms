import Link from "next/link";
import { SectionHeading } from "@/components/section-heading";
import { isTestCheckoutEnabled } from "@/lib/checkout";
import { isAdminRole } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { getAdminDashboardCourses, getStudentDashboard } from "@/lib/queries";

export default async function DashboardCoursesPage() {
  const user = await requireUser();
  const dashboard = await getStudentDashboard(user.id);
  const testCheckoutEnabled = isTestCheckoutEnabled();
  const enrolments = dashboard?.enrolments ?? [];
  const adminCourses = isAdminRole(user.role) ? await getAdminDashboardCourses() : [];

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow={isAdminRole(user.role) ? "Admin Course Access" : "My Courses"}
        title={
          isAdminRole(user.role)
            ? "All local courses are available for admin review."
            : "Your current enrolments and modules."
        }
        description={
          isAdminRole(user.role)
            ? "Admin read access lets you open course and module content without creating a purchase, payment, or enrolment record."
            : testCheckoutEnabled
              ? "Local test checkout is enabled, so purchases are marked paid immediately and access is granted straight away."
              : "Published training can currently be opened by any signed-in account while EIE finalises the commercial rollout."
        }
      />
      {isAdminRole(user.role) ? null : (
        <div className="surface-card flex flex-col gap-4 p-6 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Browse published training</h2>
            <p className="mt-2 text-sm text-slate-600">
              Open any published course from the catalogue, launch the lesson viewer,
              and sit the recorded assessments from your signed-in account.
            </p>
          </div>
          <Link
            href="/courses"
            className="inline-flex rounded-full border border-[color:var(--border)] px-5 py-3 text-sm font-semibold text-slate-700"
          >
            Browse courses
          </Link>
        </div>
      )}
      <div className="grid gap-6">
        {adminCourses.length ? (
          adminCourses.map((course) => (
            <article key={course.id} className="surface-card p-6">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <h2 className="text-xl font-semibold text-slate-900">{course.title}</h2>
                  <p className="mt-3 text-sm text-slate-600">
                    Status: {course.status.replaceAll("_", " ")}. Modules: {course.modules.length}.
                  </p>
                  {course.modules.length ? (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {course.modules.map((module) => (
                        <Link
                          key={module.id}
                          href={`/dashboard/modules/${module.slug}`}
                          className="rounded-full border border-[color:var(--border)] px-4 py-2 text-xs font-semibold text-slate-700"
                        >
                          {module.title} ({module.status.toLowerCase()})
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </div>
                <Link
                  href={`/dashboard/courses/${course.slug}`}
                  className="inline-flex rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white"
                >
                  Open course
                </Link>
              </div>
            </article>
          ))
        ) : enrolments.length ? (
          enrolments.map((enrolment) => (
          <article key={enrolment.id} className="surface-card p-6">
            <h2 className="text-xl font-semibold text-slate-900">
              {enrolment.course?.title || enrolment.module?.title || "General access"}
            </h2>
            <p className="mt-3 text-sm text-slate-600">
              Access type: {enrolment.accessType.replaceAll("_", " ")}
            </p>
            {enrolment.course ? (
              <Link
                href={`/dashboard/courses/${enrolment.course.slug}`}
                className="mt-5 inline-flex rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white"
              >
                Open course
              </Link>
            ) : enrolment.module ? (
              <Link
                href={`/dashboard/modules/${enrolment.module.slug}`}
                className="mt-5 inline-flex rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white"
              >
                Open module
              </Link>
            ) : null}
          </article>
          ))
        ) : (
          <article className="surface-card p-6 text-sm leading-7 text-slate-600">
            {isAdminRole(user.role)
              ? "No courses are available in the local database yet."
              : "No enrolment records are attached to this account yet. You can still browse the published catalogue and open the current training rollout from there while EIE finalises the access model."}
          </article>
        )}
      </div>
    </div>
  );
}
