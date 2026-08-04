import Link from "next/link";
import { saveCourseAction } from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { getCourseFormErrorMessage } from "@/lib/course-form";
import { prisma } from "@/lib/prisma";
import { currencyFormatter, decimalToNumber } from "@/lib/utils";

export default async function AdminCoursesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const query = await searchParams;
  const courses = await prisma.course.findMany({
    include: {
      modules: true,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
  const errorMessage = getCourseFormErrorMessage(query.error);

  return (
    <div className="space-y-8">
      <SectionHeading
        eyebrow="Courses"
        title="Course catalogue management"
        description="Create, edit, publish, archive, and price professional engineering courses."
        action={
          <Link
            href="/admin/courses/new"
            className="rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white"
          >
            New course
          </Link>
        }
      />
      {query.archived ? (
        <div className="surface-card border-emerald-200 bg-emerald-50/90 p-5 text-sm text-emerald-700">
          Course archived. Customer history, payments, progress, attempts, and certificates were preserved.
        </div>
      ) : null}
      {query.error ? (
        <div className="surface-card border-rose-200 bg-rose-50/90 p-5 text-sm text-rose-700">
          {errorMessage || "The course action could not be completed. Try again."}
        </div>
      ) : null}
      <div className="grid gap-4">
        {courses.map((course) => (
          <article key={course.id} className="surface-card flex items-center justify-between gap-4 p-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{course.title}</h2>
              <p className="mt-2 text-sm text-slate-600">
                {course.modules.length} modules • {course.status.replaceAll("_", " ")} • {currencyFormatter(decimalToNumber(course.priceAud))}
              </p>
            </div>
            <Link
              href={`/admin/courses/${course.id}`}
              className="rounded-full border border-[color:var(--border)] px-5 py-3 text-sm font-semibold text-slate-700"
            >
              Manage
            </Link>
          </article>
        ))}
      </div>
      <div className="surface-card p-8">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
          Quick create
        </h2>
        <form action={saveCourseAction} className="mt-6 grid gap-4 md:grid-cols-2">
          <input type="hidden" name="returnTo" value="/admin/courses" />
          <input name="title" placeholder="Course title" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="slug" placeholder="course-slug" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <textarea name="shortDescription" placeholder="Short description (optional)" className="rounded-2xl border border-[color:var(--border)] px-4 py-3 md:col-span-2" />
          <textarea name="description" placeholder="Full description (optional)" className="rounded-2xl border border-[color:var(--border)] px-4 py-3 md:col-span-2" />
          <input name="featuredImage" placeholder="/eie-logo.jpg" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="priceAud" placeholder="2495" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <select name="status" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          <select name="gstMode" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="INCLUSIVE">GST Inclusive</option>
            <option value="EXCLUSIVE">GST Exclusive</option>
            <option value="EXEMPT">GST Exempt</option>
          </select>
          <p className="text-sm text-slate-500 md:col-span-2">
            Title is the only required field here. The form will generate placeholder descriptions if you leave them blank.
          </p>
          <div className="md:col-span-2">
            <SubmitButton label="Create course" pendingLabel="Saving..." />
          </div>
        </form>
      </div>
    </div>
  );
}
