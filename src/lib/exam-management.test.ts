import { QuestionType } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { buildExamProgressRows, linesFromJsonValue, normaliseQuestionFields } from "./exam-management";

describe("exam management helpers", () => {
  it("normalises true/false questions to built-in options", () => {
    expect(
      normaliseQuestionFields({
        type: QuestionType.TRUE_FALSE,
        options: [],
        correctAnswer: ["true"],
      }),
    ).toEqual({
      options: ["True", "False"],
      correctAnswer: ["True"],
    });
  });

  it("preserves multiple-choice options after trimming", () => {
    expect(
      normaliseQuestionFields({
        type: QuestionType.MULTIPLE_CHOICE,
        options: [" Option A ", "", "Option B"],
        correctAnswer: [" Option B "],
      }),
    ).toEqual({
      options: ["Option A", "Option B"],
      correctAnswer: ["Option B"],
    });
  });

  it("serialises JSON-backed option lists for form editing", () => {
    expect(linesFromJsonValue(["A", "B", "C"])).toBe("A\nB\nC");
    expect(linesFromJsonValue(null)).toBe("");
  });

  it("groups learner exam progress by learner and exam", () => {
    const rows = buildExamProgressRows([
      {
        examId: "exam-1",
        examTitle: "Module 1 Exam",
        userId: "user-1",
        userName: "Alex Learner",
        userEmail: "alex@example.com",
        attemptNumber: 1,
        score: 45,
        passed: false,
        submittedAt: new Date("2026-05-14T09:00:00Z"),
        startedAt: new Date("2026-05-14T08:55:00Z"),
      },
      {
        examId: "exam-1",
        examTitle: "Module 1 Exam",
        userId: "user-1",
        userName: "Alex Learner",
        userEmail: "alex@example.com",
        attemptNumber: 2,
        score: 80,
        passed: true,
        submittedAt: new Date("2026-05-14T10:00:00Z"),
        startedAt: new Date("2026-05-14T09:50:00Z"),
      },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      examId: "exam-1",
      userId: "user-1",
      totalAttempts: 2,
      completedAttempts: 2,
      passedAtLeastOnce: true,
      bestScore: 80,
      latestScore: 80,
      latestAttemptNumber: 2,
    });
  });
});
