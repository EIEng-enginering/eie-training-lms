import { notFound, redirect } from "next/navigation";
import { submitExamAttemptAction } from "@/actions/student-actions";
import { SubmitButton } from "@/components/submit-button";
import { canAccessExam } from "@/lib/access";
import { createExamAttemptSnapshot } from "@/lib/exams";
import { manualExamReviewNotice } from "@/lib/exam-management";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { dateFormatter } from "@/lib/utils";

export default async function DashboardExamPage({
  params,
  searchParams,
}: {
  params: Promise<{ examId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const { examId } = await params;
  const query = await searchParams;
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: {
      module: true,
      course: true,
      questions: {
        where: {
          status: "PUBLISHED",
        },
        select: {
          id: true,
        },
      },
    },
  });

  if (!exam) {
    notFound();
  }

  if (
    exam.status !== "PUBLISHED" ||
    exam.module?.status === "DRAFT" ||
    exam.module?.status === "ARCHIVED" ||
    exam.course?.status === "DRAFT" ||
    exam.course?.status === "ARCHIVED"
  ) {
    notFound();
  }

  if (!(await canAccessExam(user.id, exam.id))) {
    notFound();
  }

  const learnerAttempts = await prisma.examAttempt.findMany({
    where: {
      examId,
      userId: user.id,
    },
    orderBy: {
      attemptNumber: "desc",
    },
    select: {
      id: true,
      attemptNumber: true,
      score: true,
      passed: true,
      submittedAt: true,
      startedAt: true,
    },
    take: 10,
  });

  if (!exam.questions.length) {
    return (
      <div className="space-y-6">
        <div className="surface-card p-8">
          <h1 className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900">
            {exam.title}
          </h1>
          <p className="mt-3 text-sm leading-7 text-slate-600">
            This exam has been created, but it does not have any published questions
            yet. EIE will publish the assessment once the question set is ready.
          </p>
        </div>
      </div>
    );
  }

  const attemptId = query.attempt;

  if (!attemptId) {
    const attempt = await createExamAttemptSnapshot(user.id, examId);
    redirect(`/dashboard/exams/${examId}?attempt=${attempt.id}`);
  }

  const attempt = await prisma.examAttempt.findFirst({
    where: {
      id: attemptId,
      examId: exam.id,
      userId: user.id,
    },
  });

  if (!attempt) {
    notFound();
  }

  if (attempt.submittedAt) {
    redirect(`/dashboard/exams/${exam.id}/result?attempt=${attempt.id}`);
  }

  const snapshot = attempt.snapshotJson as {
    title: string;
    passMark: number;
    questions: Array<{
      questionId: string;
      text: string;
      type: string;
      options: string[];
    }>;
  };

  return (
    <div className="space-y-6">
      <div className="surface-card p-8">
        <h1 className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900">
          {snapshot.title}
        </h1>
        <div className="mt-4 grid gap-3 text-sm text-slate-600 md:grid-cols-2">
          <p>Assessment scope: {exam.module?.title || exam.course?.title || "Published assessment"}</p>
          <p>Questions: {snapshot.questions.length}</p>
          <p>Attempts recorded: {learnerAttempts.length}</p>
          <p>Current policy: Unlimited attempts and EIE review</p>
        </div>
        <div className="mt-6 rounded-3xl border border-amber-200 bg-amber-50 p-5 text-sm leading-7 text-amber-900">
          {manualExamReviewNotice}
        </div>
        <p className="mt-4 text-sm text-slate-600">
          Complete each question and submit when ready. Explanations are shown after
          submission, every attempt remains on your learner record, and EIE reviews
          the recorded mark before approving any certificate.
        </p>
      </div>

      <form action={submitExamAttemptAction} className="space-y-8">
        <input type="hidden" name="attemptId" value={attempt.id} />
        <input type="hidden" name="examId" value={exam.id} />
        {snapshot.questions.map((question, index) => (
          <fieldset
            key={question.questionId}
            className="rounded-3xl border border-[color:var(--border)] bg-slate-50 p-6"
          >
            <legend className="text-base font-semibold text-slate-900">
              {index + 1}. {question.text}
            </legend>
            <div className="mt-5 grid gap-3">
              {question.options.map((option) => (
                <label
                  key={option}
                  className="flex items-center gap-3 rounded-2xl border border-white bg-white px-4 py-3 text-sm text-slate-700"
                >
                  <input
                    type="radio"
                    name={`question_${question.questionId}`}
                    value={option}
                    required
                  />
                  <span>{option}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <SubmitButton label="Submit exam" pendingLabel="Submitting..." />
      </form>

      <div className="surface-card p-8">
        <h2 className="text-xl font-semibold text-slate-900">Your recent attempts</h2>
        <div className="mt-6 overflow-x-auto">
          <table className="min-w-full text-left text-sm text-slate-700">
            <thead>
              <tr className="border-b border-[color:var(--border)] text-slate-500">
                <th className="px-3 py-3 font-medium">Attempt</th>
                <th className="px-3 py-3 font-medium">Score</th>
                <th className="px-3 py-3 font-medium">Outcome</th>
                <th className="px-3 py-3 font-medium">Submitted</th>
              </tr>
            </thead>
            <tbody>
              {learnerAttempts.length ? (
                learnerAttempts.map((learnerAttempt) => (
                  <tr key={learnerAttempt.id} className="border-b border-slate-100">
                    <td className="px-3 py-3">Attempt {learnerAttempt.attemptNumber}</td>
                    <td className="px-3 py-3">
                      {typeof learnerAttempt.score === "number"
                        ? `${learnerAttempt.score}%`
                        : "In progress"}
                    </td>
                    <td className="px-3 py-3">
                      {learnerAttempt.passed === true
                        ? "Approved for certificate"
                        : learnerAttempt.passed === false
                          ? "Not approved"
                          : learnerAttempt.submittedAt
                            ? "Awaiting EIE review"
                            : "In progress"}
                    </td>
                    <td className="px-3 py-3">
                      {learnerAttempt.submittedAt
                        ? dateFormatter(learnerAttempt.submittedAt)
                        : "Not submitted"}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-slate-500">
                    No attempts have been recorded yet.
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
