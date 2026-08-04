import Link from "next/link";
import { notFound } from "next/navigation";
import { Role } from "@prisma/client";
import { archiveCourseAction, saveCourseAction, saveModuleAction } from "@/actions/admin-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { getCourseFormErrorMessage } from "@/lib/course-form";
import { getModuleFormErrorMessage } from "@/lib/module-form";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";

export default async function AdminCourseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const { id } = await params;
  const query = await searchParams;
  const course = await prisma.course.findUnique({
    where: { id },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
      },
    },
  });

  if (!course) {
    notFound();
  }

  const errorMessage = getCourseFormErrorMessage(query.error) || getModuleFormErrorMessage(query.error);

  return (
    <div className="space-y-8">
      <SectionHeading
        eyebrow="Course Detail"
        title={course.title}
        description="Update course settings, then add or manage modules from the list below."
        action={
          actor.role === Role.SUPER_ADMIN ? (
            <form action={archiveCourseAction}>
              <input type="hidden" name="courseId" value={course.id} />
              <ConfirmSubmitButton
                label="Archive course"
                pendingLabel="Archiving..."
                confirmMessage={`Archive the course \"${course.title}\"? This will remove it from public sale and learning lists while preserving customer history.`}
              />
            </form>
          ) : null
        }
      />
      {query.saved ? (
        <div className="surface-card border-emerald-200 bg-emerald-50/90 p-5 text-sm text-emerald-700">
          Course saved successfully.
        </div>
      ) : null}
      {query.moduleSaved ? (
        <div className="surface-card border-emerald-200 bg-emerald-50/90 p-5 text-sm text-emerald-700">
          Module added successfully.
        </div>
      ) : null}
      {errorMessage ? (
        <div className="surface-card border-rose-200 bg-rose-50/90 p-5 text-sm text-rose-700">
          {errorMessage}
        </div>
      ) : null}
      <div className="surface-card p-8">
        <form action={saveCourseAction} className="grid gap-4 md:grid-cols-2">
          <input type="hidden" name="id" value={course.id} />
          <input type="hidden" name="returnTo" value={`/admin/courses/${course.id}`} />
          <input name="title" defaultValue={course.title} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="slug" defaultValue={course.slug} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <textarea name="shortDescription" defaultValue={course.shortDescription} className="rounded-2xl border border-[color:var(--border)] px-4 py-3 md:col-span-2" />
          <textarea name="description" defaultValue={course.description} className="rounded-2xl border border-[color:var(--border)] px-4 py-3 md:col-span-2" />
          <input name="featuredImage" defaultValue={course.featuredImage || ""} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="priceAud" defaultValue={course.priceAud.toString()} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <select name="status" defaultValue={course.status} className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            {course.status === "ARCHIVED" ? <option value="ARCHIVED">Archived</option> : null}
          </select>
          <select name="gstMode" defaultValue={course.gstMode} className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="INCLUSIVE">GST Inclusive</option>
            <option value="EXCLUSIVE">GST Exclusive</option>
            <option value="EXEMPT">GST Exempt</option>
          </select>
          <div className="md:col-span-2">
            <SubmitButton label="Save course" pendingLabel="Saving..." />
          </div>
        </form>
      </div>

      <div className="surface-card p-8">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
          Modules
        </h2>
        <div id="modules" className="mt-6 grid gap-4">
          {course.modules.map((module) => (
            <article key={module.id} className="flex items-center justify-between gap-4 rounded-2xl border border-[color:var(--border)] bg-slate-50 p-5">
              <div>
                <h3 className="font-semibold text-slate-900">{module.title}</h3>
                <p className="mt-2 text-sm text-slate-600">{module.status.replaceAll("_", " ")}</p>
              </div>
              <Link href={`/admin/modules/${module.id}`} className="rounded-full border border-[color:var(--border)] px-4 py-2 text-sm font-semibold text-slate-700">
                Manage module
              </Link>
            </article>
          ))}
        </div>
        <form action={saveModuleAction} className="mt-8 grid gap-4 md:grid-cols-2">
          <input type="hidden" name="courseId" value={course.id} />
          <input type="hidden" name="returnTo" value={`/admin/courses/${course.id}#modules`} />
          <input name="title" placeholder="New module title" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="slug" placeholder="module-slug" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <textarea name="description" placeholder="Module description (optional)" className="rounded-2xl border border-[color:var(--border)] px-4 py-3 md:col-span-2" />
          <input name="sortOrder" placeholder={`Sort order (default ${course.modules.length + 1})`} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="estimatedMinutes" placeholder="Estimated minutes (default 30)" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="priceAud" placeholder="Module price (default 0)" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <select name="status" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          <label className="flex items-center gap-3 text-sm text-slate-700 md:col-span-2">
            <input name="isPreview" type="checkbox" />
            Preview module
          </label>
          <p className="text-sm text-slate-500 md:col-span-2">
            Enter a title to add the module. EIE Training will fill in the standard description, next sort order, default duration, and zero price if you leave them blank.
          </p>
          <div className="md:col-span-2">
            <SubmitButton label="Add module" pendingLabel="Saving..." />
          </div>
        </form>
      </div>
    </div>
  );
}
