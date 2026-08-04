import Link from "next/link";
import { notFound } from "next/navigation";
import { SectionHeading } from "@/components/section-heading";
import { canAccessCourse } from "@/lib/access";
import { getCourseBySlug } from "@/lib/queries";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { dateFormatter } from "@/lib/utils";

export default async function DashboardCourseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseSlug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const { courseSlug } = await params;
  const query = await searchParams;
  const course = await getCourseBySlug(courseSlug);

  if (!course) {
    notFound();
  }

  const access = await canAccessCourse(user.id, course.id);

  if (!access) {
    notFound();
  }

  const courseAssessment = course.exams[0] ?? null;
  const latestCourseAttempt = courseAssessment
    ? await prisma.examAttempt.findFirst({
        where: {
          examId: courseAssessment.id,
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
      <SectionHeading eyebrow="Course Access" title={course.title} description={course.description} />
      {query.purchased ? (
        <div className="surface-card p-6 text-sm text-emerald-700">
          Purchase recorded. Your course access is active and the modules below are now available.
        </div>
      ) : null}
      {courseAssessment ? (
        <article className="surface-card p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Course assessment</h2>
              <p className="mt-3 text-sm leading-7 text-slate-600">
                This overall course assessment stays linked to {course.title}. Every
                attempt is recorded, explanations are shown after submission, and EIE
                reviews the mark before approving a certificate.
              </p>
              {latestCourseAttempt ? (
                <p className="mt-4 rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
                  Latest recorded attempt: Attempt {latestCourseAttempt.attemptNumber}
                  {latestCourseAttempt.submittedAt
                    ? `, ${latestCourseAttempt.score}% on ${dateFormatter(latestCourseAttempt.submittedAt)}`
                    : ", currently in progress"}
                  . Status:{" "}
                  {latestCourseAttempt.passed === true
                    ? "Approved for certificate"
                    : latestCourseAttempt.submittedAt
                      ? "Awaiting EIE review"
                      : "In progress"}
                  .
                </p>
              ) : null}
            </div>
            <Link
              href={`/dashboard/exams/${courseAssessment.id}`}
              className="inline-flex rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white"
            >
              {latestCourseAttempt ? "Take course assessment again" : "Start course assessment"}
            </Link>
          </div>
        </article>
      ) : null}
      <div className="grid gap-4">
        {course.modules.map((module) => (
          <article key={module.id} className="surface-card flex items-center justify-between gap-4 p-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{module.title}</h2>
              <p className="mt-2 text-sm text-slate-600">{module.description}</p>
            </div>
            <Link
              href={`/dashboard/modules/${module.slug}`}
              className="rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white"
            >
              Open module
            </Link>
          </article>
        ))}
      </div>
    </div>
  );
}
