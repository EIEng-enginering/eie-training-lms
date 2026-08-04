import { saveCourseAction } from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { getCourseFormErrorMessage } from "@/lib/course-form";

export default async function AdminNewCoursePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const query = await searchParams;
  const errorMessage = getCourseFormErrorMessage(query.error);

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="New Course"
        title="Create a new course"
        description="Seed the catalogue with a new course, then add modules, uploads, exams, and products from the follow-up screens."
      />
      {errorMessage ? (
        <div className="surface-card border-rose-200 bg-rose-50/90 p-5 text-sm text-rose-700">
          {errorMessage}
        </div>
      ) : null}
      <div className="surface-card p-8">
        <form action={saveCourseAction} className="grid gap-4 md:grid-cols-2">
          <input type="hidden" name="returnTo" value="/admin/courses/new" />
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
            Enter a title to create the course. If you leave the descriptions blank, EIE Training will generate professional placeholder copy for you.
          </p>
          <div className="md:col-span-2">
            <SubmitButton label="Create course" pendingLabel="Saving..." />
          </div>
        </form>
      </div>
    </div>
  );
}
