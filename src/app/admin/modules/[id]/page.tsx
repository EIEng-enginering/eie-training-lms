import { notFound } from "next/navigation";
import { saveModuleAction, uploadModuleAssetAction } from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { getModuleFormErrorMessage } from "@/lib/module-form";
import { prisma } from "@/lib/prisma";
import { dateFormatter } from "@/lib/utils";

export default async function AdminModulePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const moduleRecord = await prisma.module.findUnique({
    where: { id },
    include: {
      course: true,
      lessonAssets: {
        orderBy: { createdAt: "desc" },
      },
      exams: true,
    },
  });

  if (!moduleRecord) {
    notFound();
  }

  const saveErrorMessage = getModuleFormErrorMessage(query.error);

  return (
    <div className="space-y-8">
      <SectionHeading
        eyebrow="Module Management"
        title={moduleRecord.title}
        description="Update module settings, upload PowerPoint files, and route the module into assessment workflows."
      />
      {query.saved ? (
        <p className="surface-card border-emerald-200 bg-emerald-50/90 p-5 text-sm text-emerald-700">
          Module saved successfully.
        </p>
      ) : null}
      {saveErrorMessage ? (
        <p className="surface-card border-rose-200 bg-rose-50/90 p-5 text-sm text-rose-700">
          {saveErrorMessage}
        </p>
      ) : null}
      <div className="surface-card p-8">
        <form action={saveModuleAction} className="grid gap-4 md:grid-cols-2">
          <input type="hidden" name="id" value={moduleRecord.id} />
          <input type="hidden" name="courseId" value={moduleRecord.courseId} />
          <input type="hidden" name="returnTo" value={`/admin/modules/${moduleRecord.id}`} />
          <input name="title" defaultValue={moduleRecord.title} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="slug" defaultValue={moduleRecord.slug} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <textarea name="description" defaultValue={moduleRecord.description} className="rounded-2xl border border-[color:var(--border)] px-4 py-3 md:col-span-2" />
          <input name="sortOrder" defaultValue={moduleRecord.sortOrder} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="estimatedMinutes" defaultValue={moduleRecord.estimatedMinutes} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="priceAud" defaultValue={moduleRecord.priceAud.toString()} className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <select name="status" defaultValue={moduleRecord.status} className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          <label className="flex items-center gap-3 text-sm text-slate-700 md:col-span-2">
            <input name="isPreview" type="checkbox" defaultChecked={moduleRecord.isPreview} />
            Preview module
          </label>
          <div className="md:col-span-2">
            <SubmitButton label="Save module" pendingLabel="Saving..." />
          </div>
        </form>
      </div>

      <div className="surface-card p-8">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
          PowerPoint upload
        </h2>
        <p className="mt-3 text-sm text-slate-600">
          Uploaded PowerPoint files stay in private storage. The application extracts secure web-viewable slide content and never exposes the original file publicly.
        </p>
        <div className="mt-4 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm leading-7 text-sky-900">
          Enhanced presentation is active for learner viewing. The slide is used as
          the visual anchor, speaker notes are separated into guide/source areas
          where possible, and a Word course-book placeholder is shown until the
          course book upload workflow is completed.
        </div>
        {query.error && !saveErrorMessage ? (
          <p className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-700">
            {query.error}
          </p>
        ) : null}
        {query.uploaded ? (
          <p className="mt-4 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            PowerPoint uploaded successfully.
          </p>
        ) : null}
        <form
          action={uploadModuleAssetAction}
          className="mt-6 grid gap-4 md:grid-cols-[1fr_auto]"
        >
          <input type="hidden" name="moduleId" value={moduleRecord.id} />
          <input
            name="file"
            type="file"
            accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
            required
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <SubmitButton label="Upload PPTX" pendingLabel="Uploading..." />
        </form>
        <p className="mt-3 text-xs text-slate-500">
          Phase 1 accepts `.pptx` files that follow the Office Open XML PresentationML standard.
          Legacy `.ppt` files need to be resaved as `.pptx` before upload.
        </p>
        <div className="mt-6 grid gap-4">
          {moduleRecord.lessonAssets.map((asset) => (
            <article key={asset.id} className="rounded-2xl border border-[color:var(--border)] bg-slate-50 p-5 text-sm text-slate-600">
              {asset.originalFileName} • {asset.status.replaceAll("_", " ")} • {asset.slideCount} slides • {dateFormatter(asset.createdAt)}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
