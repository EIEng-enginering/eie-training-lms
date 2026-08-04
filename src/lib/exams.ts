import { QuestionType } from "@prisma/client";
import { canAccessExam } from "./access";
import { prisma } from "./prisma";

type QuestionSnapshot = {
  questionId: string;
  text: string;
  type: QuestionType;
  options: string[];
  correctAnswer: string[];
  explanation: string;
  sourceReference: string | null;
  difficulty: string;
};

type AttemptSnapshot = {
  examId: string;
  title: string;
  passMark: number;
  questions: QuestionSnapshot[];
};

function shuffleArray<T>(items: T[]) {
  const clone = [...items];

  for (let index = clone.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [clone[index], clone[swapIndex]] = [clone[swapIndex], clone[index]];
  }

  return clone;
}

export async function createExamAttemptSnapshot(userId: string, examId: string) {
  if (!(await canAccessExam(userId, examId))) {
    throw new Error("You do not have access to this exam.");
  }

  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: {
      questions: {
        where: {
          status: "PUBLISHED",
        },
      },
    },
  });

  if (!exam) {
    throw new Error("Exam not found.");
  }

  if (!exam.questions.length) {
    throw new Error("This exam does not have any published questions yet.");
  }

  const previousAttempts = await prisma.examAttempt.count({
    where: {
      examId,
      userId,
    },
  });

  let questions = exam.questions.map((question) => {
    const options = Array.isArray(question.optionsJson) ? (question.optionsJson as string[]) : [];

    return {
      questionId: question.id,
      text: question.text,
      type: question.type,
      options: exam.randomizeAnswerOrder ? shuffleArray(options) : options,
      correctAnswer: Array.isArray(question.correctAnswerJson)
        ? (question.correctAnswerJson as string[])
        : [],
      explanation: question.explanation,
      sourceReference: question.sourceReference,
      difficulty: question.difficulty,
    } satisfies QuestionSnapshot;
  });

  if (exam.randomizeQuestionOrder) {
    questions = shuffleArray(questions);
  }

  const snapshot: AttemptSnapshot = {
    examId: exam.id,
    title: exam.title,
    passMark: exam.passMark,
    questions,
  };

  return prisma.examAttempt.create({
    data: {
      examId,
      userId,
      attemptNumber: previousAttempts + 1,
      snapshotJson: snapshot,
    },
  });
}

export async function submitExamAttempt(input: {
  attemptId: string;
  userId: string;
  answers: Record<string, string>;
}) {
  const attempt = await prisma.examAttempt.findUnique({
    where: { id: input.attemptId },
    include: {
      exam: true,
    },
  });

  if (!attempt || attempt.userId !== input.userId) {
    throw new Error("Exam attempt not found.");
  }

  if (!(await canAccessExam(input.userId, attempt.examId))) {
    throw new Error("You do not have access to this exam.");
  }

  if (attempt.submittedAt) {
    return attempt;
  }

  const snapshot = attempt.snapshotJson as AttemptSnapshot | null;

  if (!snapshot) {
    throw new Error("Exam snapshot is missing.");
  }

  const answersToCreate = snapshot.questions.map((question) => {
    const submittedValue = input.answers[question.questionId];
    const selected = submittedValue ? [submittedValue] : [];
    const isCorrect = question.correctAnswer.join("||") === selected.join("||");

    return {
      questionId: question.questionId,
      userId: input.userId,
      answerJson: selected,
      isCorrect,
    };
  });

  if (!snapshot.questions.length) {
    throw new Error("This exam does not have any published questions yet.");
  }

  const score = Number(
    ((answersToCreate.filter((answer) => answer.isCorrect).length / snapshot.questions.length) * 100).toFixed(2),
  );

  await prisma.examAnswer.createMany({
    data: answersToCreate.map((answer) => ({
      attemptId: attempt.id,
      ...answer,
    })),
  });

  const updatedAttempt = await prisma.examAttempt.update({
    where: { id: attempt.id },
    data: {
      submittedAt: new Date(),
      score,
      passed: null,
      resultJson: {
        score,
        passed: null,
        awaitingAdminReview: true,
        answers: answersToCreate,
      },
    },
  });

  return updatedAttempt;
}
