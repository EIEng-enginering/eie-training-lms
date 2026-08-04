import Link from "next/link";
import { notFound } from "next/navigation";
import { canAccessExam } from "@/lib/access";
import { linesFromJsonValue, manualExamReviewNotice } from "@/lib/exam-management";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { dateFormatter } from "@/lib/utils";

export default async function DashboardExamResultPage({
  params,
  searchParams,
}: {
  params: Promise<{ examId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const { examId } = await params;
  const query = await searchParams;
  const attemptId = query.attempt;

  if (!attemptId) {
    notFound();
  }

  const attempt = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    include: {
      exam: true,
      answers: {
        include: {
          question: true,
        },
      },
    },
  });

  if (!attempt || attempt.userId !== user.id || attempt.examId !== examId) {
    notFound();
  }

  if (!(await canAccessExam(user.id, attempt.examId))) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <div className="surface-card p-8">
        <p className="eyebrow">Exam Result</p>
        <h1 className="mt-5 font-[family-name:var(--font-display)] text-4xl font-bold text-slate-900">
          {attempt.passed === true
            ? "Approved for certificate"
            : attempt.passed === false
              ? "Not approved yet"
              : "Awaiting EIE review"}
        </h1>
        <div className="mt-4 grid gap-3 text-sm text-slate-600 md:grid-cols-2">
          <p>Attempt {attempt.attemptNumber}</p>
          <p>
            Score: {typeof attempt.score === "number" ? `${attempt.score}%` : "Not marked"}
          </p>
          <p>Submitted {dateFormatter(attempt.submittedAt)}</p>
          <p>
            Review status:{" "}
            {attempt.passed === true
              ? "Approved by EIE"
              : attempt.passed === false
                ? "Not approved"
                : "Pending EIE review"}
          </p>
        </div>
        <div className="mt-6 rounded-3xl border border-amber-200 bg-amber-50 p-5 text-sm leading-7 text-amber-900">
          {manualExamReviewNotice}
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href={`/dashboard/exams/${attempt.examId}`}
            className="inline-flex rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white"
          >
            Take exam again
          </Link>
          <Link
            href="/dashboard/certificates"
            className="inline-flex rounded-full border border-[color:var(--border)] px-5 py-3 text-sm font-semibold text-slate-700"
          >
            View certificates
          </Link>
        </div>
      </div>
      <div className="grid gap-4">
        {attempt.answers.map((answer) => {
          const learnerAnswer = linesFromJsonValue(answer.answerJson);
          const correctAnswer = linesFromJsonValue(answer.question.correctAnswerJson);

          return (
            <article key={answer.id} className="surface-card p-6">
              <h2 className="text-base font-semibold text-slate-900">{answer.question.text}</h2>
              <div className="mt-3 grid gap-2 text-sm text-slate-600">
                <p>{answer.isCorrect ? "Correct" : "Incorrect"}</p>
                <p>Your answer: {learnerAnswer || "No answer recorded"}</p>
                <p>Correct answer: {correctAnswer}</p>
                <p>Explanation: {answer.question.explanation}</p>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
