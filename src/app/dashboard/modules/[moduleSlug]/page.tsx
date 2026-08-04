import Link from "next/link";
import { notFound } from "next/navigation";
import { SectionHeading } from "@/components/section-heading";
import { canAccessModule } from "@/lib/access";
import { manualExamReviewNotice } from "@/lib/exam-management";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { dateFormatter } from "@/lib/utils";

export default async function DashboardModulePage({
  params,
  searchParams,
}: {
  params: Promise<{ moduleSlug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const { moduleSlug } = await params;
  const query = await searchParams;
  const moduleRecord = await prisma.module.findUnique({
    where: { slug: moduleSlug },
    include: {
      course: true,
      lessonAssets: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
      exams: {
        where: { status: "PUBLISHED" },
      },
    },
  });

  if (!moduleRecord) {
    notFound();
  }

  if (moduleRecord.status !== "PUBLISHED" || moduleRecord.course.status !== "PUBLISHED") {
    notFound();
  }

  const access = await canAccessModule(user.id, moduleRecord.id);

  if (!access) {
    notFound();
  }

  const latestExamAttempt = moduleRecord.exams[0]
    ? await prisma.examAttempt.findFirst({
        where: {
          examId: moduleRecord.exams[0].id,
          userId: user.id,
        },
        orderBy: {
          attemptNumber: "desc",
        },
        select: {
          attemptNumber: true,
          score: true,
          passed: true,
          submittedAt: true,
        },
      })
    : null;

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="Module"
        title={moduleRecord.title}
        description={moduleRecord.description}
      />
      {query.purchased ? (
        <div className="surface-card p-6 text-sm text-emerald-700">
          Purchase recorded. This module is now unlocked for your account.
        </div>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <article className="surface-card p-8">
          <h2 className="text-xl font-semibold text-slate-900">Lesson Viewer</h2>
          <p className="mt-3 text-sm leading-7 text-slate-600">
            Launch the immersive lesson player to view large PowerPoint slides,
            persistent slide navigation, and the speaker notes beside each lesson
            screen. Original PowerPoint files remain private and are not linked from
            the student interface.
          </p>
          <Link
            href={`/dashboard/modules/${moduleRecord.slug}/learn`}
            className="mt-6 inline-flex rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white"
          >
            Open full lesson player
          </Link>
        </article>
        <article className="surface-card p-8">
          <h2 className="text-xl font-semibold text-slate-900">Assessment</h2>
          <p className="mt-3 text-sm leading-7 text-slate-600">
            Sit the published module assessment, review explanations after
            submission, and have EIE review the recorded mark before any
            certificate is issued.
          </p>
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-900">
            {manualExamReviewNotice}
          </div>
          {latestExamAttempt ? (
            <div className="mt-4 rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
              Latest recorded attempt: Attempt {latestExamAttempt.attemptNumber}
              {latestExamAttempt.submittedAt
                ? `, ${latestExamAttempt.score}% on ${dateFormatter(latestExamAttempt.submittedAt)}`
                : ", currently in progress"}
              . You can take the exam again at any time while EIE keeps the full
              history on record.
            </div>
          ) : null}
          {moduleRecord.exams[0] ? (
            <Link
              href={`/dashboard/exams/${moduleRecord.exams[0].id}`}
              className="mt-6 inline-flex rounded-full border border-[color:var(--border)] px-5 py-3 text-sm font-semibold text-slate-700"
            >
              {latestExamAttempt ? "Take exam again" : "Start exam"}
            </Link>
          ) : (
            <p className="mt-6 text-sm text-slate-500">No published exam yet.</p>
          )}
        </article>
      </div>
    </div>
  );
}
