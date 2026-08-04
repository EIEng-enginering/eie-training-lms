import Link from "next/link";
import { saveExamAction } from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { buildCourseExamDashboard, buildCourseModuleOptionLabels, summariseExamCard } from "@/lib/exam-dashboard";
import { manualExamReviewNotice } from "@/lib/exam-management";
import { prisma } from "@/lib/prisma";
import { dateFormatter, toSentenceCase } from "@/lib/utils";

function ExamSummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-3xl border border-[color:var(--border)] bg-white/90 p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">{label}</p>
      <p className="mt-3 text-2xl font-semibold text-slate-900">{value}</p>
    </div>
  );
}

function ExamCard({
  exam,
  scopeLabel,
}: {
  exam: Parameters<typeof summariseExamCard>[0];
  scopeLabel: string;
}) {
  const summary = summariseExamCard(exam);

  return (
    <article className="rounded-3xl border border-[color:var(--border)] bg-white/90 p-5 shadow-sm">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="space-y-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">{exam.title}</h3>
            <p className="mt-2 text-sm text-slate-600">
              {scopeLabel} - {toSentenceCase(exam.status)}
            </p>
          </div>
          <div className="grid gap-2 text-sm text-slate-600 sm:grid-cols-2 xl:grid-cols-3">
            <p>{summary.publishedQuestionCount} published questions</p>
            <p>{summary.completedAttemptCount} completed attempts</p>
            <p>{summary.uniqueLearnerCount} learners</p>
            <p>{summary.passCount} passes recorded</p>
            <p>Avg. score: {summary.averageScore ? `${summary.averageScore}%` : "No completed attempts yet"}</p>
            <p>
              Latest completion:{" "}
              {summary.latestCompletedAttempt?.submittedAt
                ? dateFormatter(summary.latestCompletedAttempt.submittedAt)
                : "No submissions yet"}
            </p>
            <p>
              Attempts: {exam.retakeLimit ? `${exam.retakeLimit} max` : "Unlimited in current learner flow"}
            </p>
          </div>
        </div>
        <Link
          href={`/admin/exams/${exam.id}`}
          className="inline-flex rounded-full border border-[color:var(--border)] px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
        >
          Manage exam
        </Link>
      </div>
    </article>
  );
}

export default async function AdminExamsPage() {
  const [courses, exams] = await Promise.all([
    prisma.course.findMany({
      where: {
        status: {
          not: "ARCHIVED",
        },
      },
      select: {
        id: true,
        title: true,
        slug: true,
        modules: {
          where: {
            status: {
              not: "ARCHIVED",
            },
          },
          select: {
            id: true,
            title: true,
            slug: true,
            sortOrder: true,
            courseId: true,
          },
          orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
        },
      },
      orderBy: { title: "asc" },
    }),
    prisma.exam.findMany({
      include: {
        module: {
          select: {
            id: true,
            title: true,
            courseId: true,
          },
        },
        course: {
          select: {
            id: true,
            title: true,
          },
        },
        questions: {
          select: {
            id: true,
            status: true,
          },
        },
        attempts: {
          select: {
            id: true,
            userId: true,
            score: true,
            passed: true,
            submittedAt: true,
            startedAt: true,
          },
          orderBy: {
            startedAt: "desc",
          },
        },
      },
      orderBy: [{ createdAt: "desc" }],
    }),
  ]);

  const moduleOptions = buildCourseModuleOptionLabels(courses);
  const dashboard = buildCourseExamDashboard({ courses, exams });
  const coursesWithExams = dashboard.courseSections.filter((section) => section.totalExamCount > 0).length;
  const totalCourseExams = dashboard.courseSections.reduce(
    (sum, section) => sum + section.courseLevelExams.length,
    0,
  );
  const totalModuleExams = dashboard.courseSections.reduce(
    (sum, section) => sum + section.moduleSections.reduce((moduleSum, moduleSection) => moduleSum + moduleSection.exams.length, 0),
    0,
  );

  return (
    <div className="space-y-8">
      <SectionHeading
        eyebrow="Exams"
        title="Exam management"
        description="Create saved exams, see every exam under its course and module, and review learner attempts and scoring history."
      />

      <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5 text-sm leading-7 text-amber-900">
        {manualExamReviewNotice}
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <ExamSummaryCard label="Courses with exams" value={`${coursesWithExams}`} />
        <ExamSummaryCard label="Total exams" value={`${exams.length}`} />
        <ExamSummaryCard label="Course assessments" value={`${totalCourseExams}`} />
        <ExamSummaryCard label="Module assessments" value={`${totalModuleExams}`} />
      </div>

      <div className="space-y-6">
        {dashboard.courseSections.map((section) => (
          <section key={section.course.id} className="surface-card p-6">
            <div className="flex flex-col gap-3 border-b border-[color:var(--border)] pb-5 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
                  {section.course.title}
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  {section.totalExamCount} saved exams linked to this course across course-level and module-level assessments.
                </p>
              </div>
              <Link
                href={`/admin/courses/${section.course.id}`}
                className="inline-flex rounded-full border border-[color:var(--border)] px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
              >
                Open course
              </Link>
            </div>

            <div className="mt-6 space-y-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold uppercase tracking-[0.22em] text-slate-500">
                    Course assessments
                  </h3>
                  <p className="text-sm text-slate-500">{section.courseLevelExams.length} linked exams</p>
                </div>
                {section.courseLevelExams.length ? (
                  <div className="grid gap-4">
                    {section.courseLevelExams.map((exam) => (
                      <ExamCard key={exam.id} exam={exam} scopeLabel={section.course.title} />
                    ))}
                  </div>
                ) : (
                  <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
                    No course-level exam has been created for this course yet.
                  </p>
                )}
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold uppercase tracking-[0.22em] text-slate-500">
                    Module assessments
                  </h3>
                  <p className="text-sm text-slate-500">
                    {section.moduleSections.reduce((sum, moduleSection) => sum + moduleSection.exams.length, 0)} linked exams
                  </p>
                </div>
                <div className="grid gap-4">
                  {section.moduleSections.map((moduleSection) => (
                    <div
                      key={moduleSection.module.id}
                      className="rounded-3xl border border-[color:var(--border)] bg-slate-50/80 p-5"
                    >
                      <div className="flex flex-col gap-2 border-b border-[color:var(--border)] pb-4 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                          <h4 className="text-base font-semibold text-slate-900">{moduleSection.module.title}</h4>
                          <p className="mt-1 text-sm text-slate-600">
                            {moduleSection.exams.length} exam{moduleSection.exams.length === 1 ? "" : "s"} linked to this module
                          </p>
                        </div>
                        <Link
                          href={`/admin/modules/${moduleSection.module.id}`}
                          className="inline-flex rounded-full border border-[color:var(--border)] px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
                        >
                          Open module
                        </Link>
                      </div>
                      {moduleSection.exams.length ? (
                        <div className="mt-4 grid gap-4">
                          {moduleSection.exams.map((exam) => (
                            <ExamCard
                              key={exam.id}
                              exam={exam}
                              scopeLabel={`${section.course.title} / ${moduleSection.module.title}`}
                            />
                          ))}
                        </div>
                      ) : (
                        <p className="mt-4 rounded-2xl bg-white px-4 py-3 text-sm text-slate-600">
                          No module exam has been created for this module yet.
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        ))}
      </div>

      {dashboard.standaloneExams.length ? (
        <section className="surface-card p-6">
          <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
            Standalone exams
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            These saved exams are not linked to a course or module yet. You can open each one and relink it if needed.
          </p>
          <div className="mt-6 grid gap-4">
            {dashboard.standaloneExams.map((exam) => (
              <ExamCard key={exam.id} exam={exam} scopeLabel="Standalone exam" />
            ))}
          </div>
        </section>
      ) : null}

      <div className="surface-card p-8">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
          Create a saved exam
        </h2>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          New exams are saved immediately. If you choose a module, the exam is automatically linked back to that module&apos;s parent course as well.
        </p>
        <form action={saveExamAction} className="mt-8 grid gap-4 md:grid-cols-2">
          <input
            name="title"
            placeholder="Exam title"
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <select name="moduleId" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="">Optional module</option>
            {moduleOptions.map((moduleOption) => (
              <option key={moduleOption.id} value={moduleOption.id}>
                {moduleOption.label}
              </option>
            ))}
          </select>
          <select name="courseId" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="">Optional course</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </select>
          <input
            name="passMark"
            placeholder="Pass mark"
            defaultValue="80"
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <input
            name="timeLimitMinutes"
            placeholder="Time limit minutes (optional)"
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <textarea
            name="instructions"
            defaultValue={`Answer each question carefully. Automatic marking applies to published multiple-choice and true/false questions.\n\n${manualExamReviewNotice}`}
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3 md:col-span-2"
          />
          <select name="status" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          <label className="flex items-center gap-3 text-sm text-slate-700">
            <input type="checkbox" name="randomizeQuestionOrder" defaultChecked />
            Randomise question order
          </label>
          <label className="flex items-center gap-3 text-sm text-slate-700 md:col-span-2">
            <input type="checkbox" name="randomizeAnswerOrder" />
            Randomise answer order
          </label>
          <div className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-600 md:col-span-2">
            Unlimited learner retakes are enabled in the current exam flow, and all attempts remain recorded for reporting.
          </div>
          <div className="md:col-span-2">
            <SubmitButton label="Create exam" pendingLabel="Saving..." />
          </div>
        </form>
      </div>
    </div>
  );
}
