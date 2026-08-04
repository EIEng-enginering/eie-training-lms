import { QuestionType } from "@prisma/client";

export const manualExamReviewNotice =
  "Automatic marking is used for published multiple-choice and true/false questions. Manual examination review may still be required by EIE before final competency decisions or certificate release.";

export function normaliseQuestionFields(input: {
  type: QuestionType;
  options: string[];
  correctAnswer: string[];
}) {
  const trimmedOptions = input.options.map((option) => option.trim()).filter(Boolean);
  const trimmedCorrectAnswers = input.correctAnswer
    .map((answer) => answer.trim())
    .filter(Boolean);

  if (input.type === QuestionType.TRUE_FALSE) {
    const correctAnswer = trimmedCorrectAnswers.map((answer) => {
      const normalised = answer.toLowerCase();

      if (normalised === "true") {
        return "True";
      }

      if (normalised === "false") {
        return "False";
      }

      return answer;
    });

    return {
      options: ["True", "False"],
      correctAnswer,
    };
  }

  return {
    options: trimmedOptions,
    correctAnswer: trimmedCorrectAnswers,
  };
}

export function linesFromJsonValue(input: unknown) {
  return Array.isArray(input)
    ? input
        .map((value) => (typeof value === "string" ? value.trim() : ""))
        .filter(Boolean)
        .join("\n")
    : "";
}

type ExamProgressAttempt = {
  examId: string;
  examTitle: string;
  userId: string;
  userName: string;
  userEmail: string;
  attemptNumber: number;
  score: number | null;
  passed: boolean | null;
  submittedAt: Date | null;
  startedAt: Date;
};

export type ExamProgressRow = {
  examId: string;
  examTitle: string;
  userId: string;
  userName: string;
  userEmail: string;
  totalAttempts: number;
  completedAttempts: number;
  passedAtLeastOnce: boolean;
  bestScore: number | null;
  latestScore: number | null;
  latestAttemptNumber: number;
  latestSubmittedAt: Date | null;
  latestStartedAt: Date;
};

export function buildExamProgressRows(attempts: ExamProgressAttempt[]) {
  const groupedRows = new Map<string, ExamProgressRow>();

  for (const attempt of attempts) {
    const key = `${attempt.examId}:${attempt.userId}`;
    const current = groupedRows.get(key);
    const latestAttemptDate = attempt.submittedAt ?? attempt.startedAt;

    if (!current) {
      groupedRows.set(key, {
        examId: attempt.examId,
        examTitle: attempt.examTitle,
        userId: attempt.userId,
        userName: attempt.userName,
        userEmail: attempt.userEmail,
        totalAttempts: 1,
        completedAttempts: attempt.submittedAt ? 1 : 0,
        passedAtLeastOnce: attempt.passed === true,
        bestScore: attempt.score,
        latestScore: attempt.score,
        latestAttemptNumber: attempt.attemptNumber,
        latestSubmittedAt: attempt.submittedAt,
        latestStartedAt: attempt.startedAt,
      });
      continue;
    }

    const currentLatestDate = current.latestSubmittedAt ?? current.latestStartedAt;
    const isNewerAttempt = latestAttemptDate >= currentLatestDate;

    current.totalAttempts += 1;

    if (attempt.submittedAt) {
      current.completedAttempts += 1;
    }

    if (attempt.passed) {
      current.passedAtLeastOnce = true;
    }

    if (typeof attempt.score === "number") {
      current.bestScore =
        current.bestScore === null ? attempt.score : Math.max(current.bestScore, attempt.score);
    }

    if (isNewerAttempt) {
      current.latestScore = attempt.score;
      current.latestAttemptNumber = attempt.attemptNumber;
      current.latestSubmittedAt = attempt.submittedAt;
      current.latestStartedAt = attempt.startedAt;
    }
  }

  return Array.from(groupedRows.values()).sort((left, right) => {
    const rightDate = right.latestSubmittedAt ?? right.latestStartedAt;
    const leftDate = left.latestSubmittedAt ?? left.latestStartedAt;

    return rightDate.getTime() - leftDate.getTime();
  });
}
