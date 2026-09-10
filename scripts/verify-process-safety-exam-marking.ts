import { Role } from "@prisma/client";
import { createExamAttemptSnapshot, submitExamAttempt } from "../src/lib/exams";
import { prisma } from "../src/lib/prisma";

async function main() {
  const admin = await prisma.user.findFirst({
    where: {
      role: {
        in: [Role.SUPER_ADMIN, Role.ADMIN],
      },
      accountStatus: "ACTIVE",
      emailVerifiedAt: {
        not: null,
      },
    },
    select: {
      id: true,
      email: true,
      role: true,
    },
  });
  const exam = await prisma.exam.findFirst({
    where: {
      module: {
        slug: "introduction-to-process-safety",
      },
      status: "PUBLISHED",
    },
    select: {
      id: true,
      title: true,
    },
  });

  if (!admin) {
    throw new Error("No active admin user is available for the marking check.");
  }

  if (!exam) {
    throw new Error("No published Process Safety module exam is available for the marking check.");
  }

  const attempt = await createExamAttemptSnapshot(admin.id, exam.id);
  const snapshot = attempt.snapshotJson as {
    questions: Array<{
      questionId: string;
      correctAnswer: string[];
    }>;
  };
  const answers = Object.fromEntries(
    snapshot.questions.map((question) => [question.questionId, question.correctAnswer[0] ?? ""]),
  );
  const submitted = await submitExamAttempt({
    attemptId: attempt.id,
    userId: admin.id,
    answers,
  });

  console.log(
    JSON.stringify(
      {
        admin: {
          email: admin.email,
          role: admin.role,
        },
        exam: {
          id: exam.id,
          title: exam.title,
        },
        attempt: {
          id: submitted.id,
          score: submitted.score,
          submittedAt: submitted.submittedAt?.toISOString() ?? null,
          passed: submitted.passed,
        },
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
