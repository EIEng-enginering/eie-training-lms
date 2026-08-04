import { describe, expect, it } from "vitest";
import { buildCourseExamDashboard, buildCourseModuleOptionLabels, summariseExamCard } from "./exam-dashboard";

describe("exam dashboard helpers", () => {
  it("summarises a saved exam card", () => {
    const summary = summariseExamCard({
      id: "exam-1",
      title: "Module 1 Assessment",
      status: "PUBLISHED",
      retakeLimit: null,
      courseId: "course-1",
      moduleId: "module-1",
      course: {
        id: "course-1",
        title: "Process Safety Basics",
      },
      module: {
        id: "module-1",
        title: "Introduction",
        courseId: "course-1",
      },
      questions: [
        { id: "q-1", status: "PUBLISHED" },
        { id: "q-2", status: "DRAFT" },
      ],
      attempts: [
        {
          id: "attempt-2",
          userId: "user-1",
          score: 85,
          passed: true,
          submittedAt: new Date("2026-05-14T10:00:00Z"),
          startedAt: new Date("2026-05-14T09:55:00Z"),
        },
        {
          id: "attempt-1",
          userId: "user-2",
          score: 65,
          passed: false,
          submittedAt: new Date("2026-05-14T09:00:00Z"),
          startedAt: new Date("2026-05-14T08:55:00Z"),
        },
      ],
    });

    expect(summary).toMatchObject({
      publishedQuestionCount: 1,
      completedAttemptCount: 2,
      uniqueLearnerCount: 2,
      passCount: 1,
      averageScore: "75.0",
    });
    expect(summary.latestCompletedAttempt?.id).toBe("attempt-2");
  });

  it("groups course and module exams under each course", () => {
    const dashboard = buildCourseExamDashboard({
      courses: [
        {
          id: "course-1",
          title: "Process Safety Basics",
          slug: "process-safety-basics",
          modules: [
            {
              id: "module-1",
              title: "Introduction",
              slug: "introduction",
              sortOrder: 1,
              courseId: "course-1",
            },
          ],
        },
      ],
      exams: [
        {
          id: "exam-course",
          title: "Course Assessment",
          status: "DRAFT",
          retakeLimit: null,
          courseId: "course-1",
          moduleId: null,
          course: {
            id: "course-1",
            title: "Process Safety Basics",
          },
          module: null,
          questions: [],
          attempts: [],
        },
        {
          id: "exam-module",
          title: "Module Assessment",
          status: "DRAFT",
          retakeLimit: null,
          courseId: "course-1",
          moduleId: "module-1",
          course: {
            id: "course-1",
            title: "Process Safety Basics",
          },
          module: {
            id: "module-1",
            title: "Introduction",
            courseId: "course-1",
          },
          questions: [],
          attempts: [],
        },
      ],
    });

    expect(dashboard.courseSections).toHaveLength(1);
    expect(dashboard.courseSections[0]).toMatchObject({
      totalExamCount: 2,
    });
    expect(dashboard.courseSections[0].courseLevelExams.map((exam) => exam.id)).toEqual(["exam-course"]);
    expect(dashboard.courseSections[0].moduleSections[0].exams.map((exam) => exam.id)).toEqual([
      "exam-module",
    ]);
  });

  it("builds module option labels with the course title", () => {
    expect(
      buildCourseModuleOptionLabels([
        {
          id: "course-1",
          title: "QRA Basis",
          slug: "qra-basis",
          modules: [
            {
              id: "module-1",
              title: "Introduction",
              slug: "introduction",
              sortOrder: 1,
              courseId: "course-1",
            },
          ],
        },
      ]),
    ).toEqual([
      {
        id: "module-1",
        label: "QRA Basis / Introduction",
      },
    ]);
  });
});
