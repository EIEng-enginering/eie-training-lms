import { notFound } from "next/navigation";
import {
  approveExamAttemptAction,
  publishExamAction,
  regenerateExamQuestionsAction,
  saveExamAction,
  saveQuestionAction,
} from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import {
  buildExamProgressRows,
  linesFromJsonValue,
  manualExamReviewNotice,
} from "@/lib/exam-management";
import { prisma } from "@/lib/prisma";
import { dateFormatter, toSentenceCase } from "@/lib/utils";

export default async function AdminExamDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ error?: string; attemptApproved?: string }>;
}) {
  const { id } = await params;
  const query = (await searchParams) ?? {};
  const exam = await prisma.exam.findUnique({
    where: { id },
    include: {
      course: true,
      module: true,
      questions: {
        orderBy: { createdAt: "asc" },
      },
      attempts: {
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          },
        },
        orderBy: [{ submittedAt: "desc" }, { startedAt: "desc" }],
      },
    },
  });

  if (!exam) {
    notFound();
  }

  const learnerProgressRows = buildExamProgressRows(
    exam.attempts.map((attempt) => ({
      examId: exam.id,
      examTitle: exam.title,
      userId: attempt.user.id,
      userName: `${attempt.user.firstName} ${attempt.user.lastName}`.trim(),
      userEmail: attempt.user.email,
      attemptNumber: attempt.attemptNumber,
      score: typeof attempt.score === "number" ? attempt.score : null,
      passed: attempt.passed,
      submittedAt: attempt.submittedAt,
      startedAt: attempt.startedAt,
    })),
  );
  const completedAttempts = exam.attempts.filter((attempt) => attempt.submittedAt);
  const attemptedUserIds = Array.from(new Set(exam.attempts.map((attempt) => attempt.user.id)));
  const certificates = attemptedUserIds.length
    ? await prisma.certificate.findMany({
        where: {
          userId: { in: attemptedUserIds },
          courseId: exam.courseId ?? null,
          moduleId: exam.moduleId ?? null,
          revokedAt: null,
        },
        select: {
          userId: true,
        },
      })
    : [];
  const certificateUserIds = new Set(certificates.map((certificate) => certificate.userId));

  return (
    <div className="space-y-8">
      <SectionHeading
        eyebrow="Exam Detail"
        title={exam.title}
        description="Review settings, maintain saved questions, and inspect learner attempt history and progress."
      />

      <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5 text-sm leading-7 text-amber-900">
        {manualExamReviewNotice}
      </div>

      {query.attemptApproved ? (
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5 text-sm font-medium text-emerald-900">
          Attempt approved and certificate issued.
        </div>
      ) : null}

      {query.error === "certificate_requirements" ? (
        <div className="rounded-3xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-900">
          Certificate could not be issued. Confirm the learner has active access and has completed the required module lessons.
        </div>
      ) : null}

      <div className="surface-card p-8">
        <form action={saveExamAction} className="grid gap-4 md:grid-cols-2">
          <input type="hidden" name="id" value={exam.id} />
          <input type="hidden" name="courseId" value={exam.courseId || ""} />
          <input type="hidden" name="moduleId" value={exam.moduleId || ""} />
          <input
            name="title"
            defaultValue={exam.title}
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <input
            name="passMark"
            defaultValue={exam.passMark}
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <input
            name="timeLimitMinutes"
            defaultValue={exam.timeLimitMinutes || ""}
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <div className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
            Learner retakes: Unlimited in the current exam flow
          </div>
          <textarea
            name="instructions"
            defaultValue={exam.instructions}
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3 md:col-span-2"
          />
          <select
            name="status"
            defaultValue={exam.status}
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          >
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          <label className="flex items-center gap-3 text-sm text-slate-700">
            <input
              type="checkbox"
              name="randomizeQuestionOrder"
              defaultChecked={exam.randomizeQuestionOrder}
            />
            Randomise question order
          </label>
          <label className="flex items-center gap-3 text-sm text-slate-700 md:col-span-2">
            <input
              type="checkbox"
              name="randomizeAnswerOrder"
              defaultChecked={exam.randomizeAnswerOrder}
            />
            Randomise answer order
          </label>
          <div className="grid gap-2 text-sm text-slate-600 md:col-span-2 md:grid-cols-3">
            <p>Saved questions: {exam.questions.length}</p>
            <p>Completed attempts: {completedAttempts.length}</p>
            <p>Linked to: {exam.module?.title || exam.course?.title || "Standalone exam"}</p>
          </div>
          <div className="md:col-span-2 flex flex-wrap gap-3">
            <SubmitButton label="Save exam" pendingLabel="Saving..." />
          </div>
        </form>
        <form action={publishExamAction} className="mt-4">
          <input type="hidden" name="examId" value={exam.id} />
          <SubmitButton
            label="Publish exam"
            pendingLabel="Publishing..."
            className="bg-[color:var(--accent)] hover:brightness-95"
          />
        </form>
        <form action={regenerateExamQuestionsAction} className="mt-4">
          <input type="hidden" name="examId" value={exam.id} />
          <SubmitButton
            label="Regenerate published questions"
            pendingLabel="Regenerating..."
            className="bg-slate-900 hover:brightness-95"
          />
        </form>
      </div>

      <div className="surface-card p-8">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
          Saved questions
        </h2>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          Multiple-choice questions must keep their correct answer aligned with one
          of the listed options. True/false questions automatically use the built-in
          True and False options.
        </p>
        <div className="mt-6 grid gap-6">
          {exam.questions.map((question, index) => (
            <article
              key={question.id}
              className="rounded-3xl border border-[color:var(--border)] bg-slate-50 p-6"
            >
              <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-slate-500">
                <span>Question {index + 1}</span>
                <span>-</span>
                <span>{toSentenceCase(question.type)}</span>
                <span>-</span>
                <span>{toSentenceCase(question.status)}</span>
              </div>
              <form action={saveQuestionAction} className="grid gap-4">
                <input type="hidden" name="id" value={question.id} />
                <input type="hidden" name="examId" value={exam.id} />
                <textarea
                  name="text"
                  defaultValue={question.text}
                  className="rounded-2xl border border-[color:var(--border)] bg-white px-4 py-3"
                />
                <select
                  name="type"
                  defaultValue={question.type}
                  className="rounded-2xl border border-[color:var(--border)] bg-white px-4 py-3"
                >
                  <option value="MULTIPLE_CHOICE">Multiple choice</option>
                  <option value="TRUE_FALSE">True / False</option>
                </select>
                <textarea
                  name="options"
                  defaultValue={linesFromJsonValue(question.optionsJson)}
                  placeholder="Options, one per line"
                  className="rounded-2xl border border-[color:var(--border)] bg-white px-4 py-3"
                />
                <textarea
                  name="correctAnswer"
                  defaultValue={linesFromJsonValue(question.correctAnswerJson)}
                  placeholder="Correct answer, one per line"
                  className="rounded-2xl border border-[color:var(--border)] bg-white px-4 py-3"
                />
                <textarea
                  name="explanation"
                  defaultValue={question.explanation}
                  placeholder="Explanation shown after submission"
                  className="rounded-2xl border border-[color:var(--border)] bg-white px-4 py-3"
                />
                <input
                  name="sourceReference"
                  defaultValue={question.sourceReference || ""}
                  placeholder="Source slide reference"
                  className="rounded-2xl border border-[color:var(--border)] bg-white px-4 py-3"
                />
                <div className="grid gap-4 md:grid-cols-2">
                  <select
                    name="difficulty"
                    defaultValue={question.difficulty}
                    className="rounded-2xl border border-[color:var(--border)] bg-white px-4 py-3"
                  >
                    <option value="FOUNDATION">Foundation</option>
                    <option value="INTERMEDIATE">Intermediate</option>
                    <option value="ADVANCED">Advanced</option>
                  </select>
                  <select
                    name="status"
                    defaultValue={question.status}
                    className="rounded-2xl border border-[color:var(--border)] bg-white px-4 py-3"
                  >
                    <option value="DRAFT">Draft</option>
                    <option value="PUBLISHED">Published</option>
                    <option value="ARCHIVED">Archived</option>
                  </select>
                </div>
                <SubmitButton label="Save question" pendingLabel="Saving..." />
              </form>
            </article>
          ))}
        </div>

        <form action={saveQuestionAction} className="mt-8 grid gap-4">
          <input type="hidden" name="examId" value={exam.id} />
          <textarea
            name="text"
            placeholder="Question text"
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <select name="type" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="MULTIPLE_CHOICE">Multiple choice</option>
            <option value="TRUE_FALSE">True / False</option>
          </select>
          <textarea
            name="options"
            placeholder="Options, one per line"
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <textarea
            name="correctAnswer"
            placeholder="Correct answer, one per line"
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <textarea
            name="explanation"
            placeholder="Explanation shown after submission"
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <input
            name="sourceReference"
            placeholder="Source slide reference"
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          />
          <select
            name="difficulty"
            className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
          >
            <option value="FOUNDATION">Foundation</option>
            <option value="INTERMEDIATE">Intermediate</option>
            <option value="ADVANCED">Advanced</option>
          </select>
          <select name="status" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          <SubmitButton label="Add question" pendingLabel="Saving..." />
        </form>
      </div>

      <div className="surface-card p-8">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
          Learner exam progress
        </h2>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          Every attempt is retained. Use this view to see who has taken this exam,
          how many times they have attempted it, and whether EIE has approved the
          result for certification.
        </p>
        <div className="mt-6 overflow-x-auto">
          <table className="min-w-full text-left text-sm text-slate-700">
            <thead>
              <tr className="border-b border-[color:var(--border)] text-slate-500">
                <th className="px-3 py-3 font-medium">Learner</th>
                <th className="px-3 py-3 font-medium">Attempts</th>
                <th className="px-3 py-3 font-medium">Completed</th>
                <th className="px-3 py-3 font-medium">Best score</th>
                <th className="px-3 py-3 font-medium">Latest score</th>
                <th className="px-3 py-3 font-medium">Approval</th>
                <th className="px-3 py-3 font-medium">Latest activity</th>
              </tr>
            </thead>
            <tbody>
              {learnerProgressRows.length ? (
                learnerProgressRows.map((row) => (
                  <tr key={`${row.examId}-${row.userId}`} className="border-b border-slate-100">
                    <td className="px-3 py-3">
                      <div className="font-medium text-slate-900">{row.userName}</div>
                      <div className="text-xs text-slate-500">{row.userEmail}</div>
                    </td>
                    <td className="px-3 py-3">{row.totalAttempts}</td>
                    <td className="px-3 py-3">{row.completedAttempts}</td>
                    <td className="px-3 py-3">
                      {typeof row.bestScore === "number" ? `${row.bestScore}%` : "Not marked"}
                    </td>
                    <td className="px-3 py-3">
                      {typeof row.latestScore === "number" ? `${row.latestScore}%` : "In progress"}
                    </td>
                    <td className="px-3 py-3">
                      {row.passedAtLeastOnce ? "Approved for certificate" : "Awaiting approval"}
                    </td>
                    <td className="px-3 py-3">
                      {row.latestSubmittedAt
                        ? dateFormatter(row.latestSubmittedAt)
                        : `Started ${dateFormatter(row.latestStartedAt)}`}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-slate-500">
                    No learner attempts have been recorded for this exam yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="surface-card p-8">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
          Full attempt history
        </h2>
        <div className="mt-6 overflow-x-auto">
          <table className="min-w-full text-left text-sm text-slate-700">
            <thead>
              <tr className="border-b border-[color:var(--border)] text-slate-500">
                <th className="px-3 py-3 font-medium">Learner</th>
                <th className="px-3 py-3 font-medium">Attempt</th>
                <th className="px-3 py-3 font-medium">Score</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 font-medium">Submitted</th>
                <th className="px-3 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {exam.attempts.length ? (
                exam.attempts.map((attempt) => {
                  const certificateIssued = certificateUserIds.has(attempt.user.id);
                  const canIssueCertificate = Boolean(
                    attempt.submittedAt && (attempt.passed !== true || !certificateIssued),
                  );

                  return (
                    <tr key={attempt.id} className="border-b border-slate-100">
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-900">
                          {attempt.user.firstName} {attempt.user.lastName}
                        </div>
                        <div className="text-xs text-slate-500">{attempt.user.email}</div>
                      </td>
                      <td className="px-3 py-3">Attempt {attempt.attemptNumber}</td>
                      <td className="px-3 py-3">
                        {typeof attempt.score === "number" ? `${attempt.score}%` : "In progress"}
                      </td>
                      <td className="px-3 py-3">
                        {attempt.passed === null
                          ? attempt.submittedAt
                            ? "Awaiting EIE review"
                            : "In progress"
                          : attempt.passed
                            ? certificateIssued
                              ? "Approved for certificate"
                              : "Certificate pending"
                            : "Not approved"}
                      </td>
                      <td className="px-3 py-3">
                        {attempt.submittedAt ? dateFormatter(attempt.submittedAt) : "Not submitted"}
                      </td>
                      <td className="px-3 py-3">
                        {canIssueCertificate ? (
                          <form action={approveExamAttemptAction}>
                            <input type="hidden" name="attemptId" value={attempt.id} />
                            <input type="hidden" name="examId" value={exam.id} />
                            <SubmitButton
                              label={attempt.passed ? "Issue certificate" : "Approve"}
                              pendingLabel={attempt.passed ? "Issuing..." : "Approving..."}
                            />
                          </form>
                        ) : (
                          <span className="text-xs text-slate-500">
                            {attempt.submittedAt && attempt.passed && certificateIssued
                              ? "Certificate issued"
                              : "No action available"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-slate-500">
                    No attempt records have been created for this exam yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
