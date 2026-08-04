type DashboardExamAttempt = {
  id: string;
  userId: string;
  score: number | null;
  passed: boolean | null;
  submittedAt: Date | null;
  startedAt: Date;
};

type DashboardQuestion = {
  id: string;
  status: string;
};

type DashboardExam = {
  id: string;
  title: string;
  status: string;
  retakeLimit: number | null;
  courseId: string | null;
  moduleId: string | null;
  course: {
    id: string;
    title: string;
  } | null;
  module: {
    id: string;
    title: string;
    courseId: string;
  } | null;
  questions: DashboardQuestion[];
  attempts: DashboardExamAttempt[];
};

type DashboardModule = {
  id: string;
  title: string;
  slug: string;
  sortOrder: number;
  courseId: string;
};

type DashboardCourse = {
  id: string;
  title: string;
  slug: string;
  modules: DashboardModule[];
};

export function summariseExamCard(exam: DashboardExam) {
  const publishedQuestions = exam.questions.filter((question) => question.status === "PUBLISHED");
  const completedAttempts = exam.attempts.filter((attempt) => attempt.submittedAt);
  const uniqueLearners = new Set(exam.attempts.map((attempt) => attempt.userId)).size;
  const passCount = completedAttempts.filter((attempt) => attempt.passed).length;
  const averageScore = completedAttempts.length
    ? (
        completedAttempts.reduce(
          (sum, attempt) => sum + (typeof attempt.score === "number" ? attempt.score : 0),
          0,
        ) / completedAttempts.length
      ).toFixed(1)
    : null;

  return {
    publishedQuestionCount: publishedQuestions.length,
    completedAttemptCount: completedAttempts.length,
    uniqueLearnerCount: uniqueLearners,
    passCount,
    averageScore,
    latestCompletedAttempt: completedAttempts[0] ?? null,
  };
}

export function buildCourseExamDashboard(input: {
  courses: DashboardCourse[];
  exams: DashboardExam[];
}) {
  const examsByCourseId = new Map<string, DashboardExam[]>();
  const examsByModuleId = new Map<string, DashboardExam[]>();
  const standaloneExams: DashboardExam[] = [];

  for (const exam of input.exams) {
    if (exam.moduleId) {
      const currentModuleExams = examsByModuleId.get(exam.moduleId) ?? [];
      currentModuleExams.push(exam);
      examsByModuleId.set(exam.moduleId, currentModuleExams);
    }

    const resolvedCourseId = exam.courseId ?? exam.module?.courseId ?? null;

    if (resolvedCourseId) {
      const currentCourseExams = examsByCourseId.get(resolvedCourseId) ?? [];
      currentCourseExams.push(exam);
      examsByCourseId.set(resolvedCourseId, currentCourseExams);
    } else {
      standaloneExams.push(exam);
    }
  }

  const courseSections = input.courses.map((course) => {
    const linkedCourseExams = examsByCourseId.get(course.id) ?? [];
    const courseLevelExams = linkedCourseExams.filter((exam) => !exam.moduleId);
    const moduleSections = course.modules.map((moduleRecord) => ({
      module: moduleRecord,
      exams: examsByModuleId.get(moduleRecord.id) ?? [],
    }));

    return {
      course,
      courseLevelExams,
      moduleSections,
      totalExamCount:
        courseLevelExams.length + moduleSections.reduce((sum, section) => sum + section.exams.length, 0),
    };
  });

  return {
    courseSections,
    standaloneExams,
  };
}

export function buildCourseModuleOptionLabels(courses: DashboardCourse[]) {
  return courses.flatMap((course) =>
    course.modules.map((moduleRecord) => ({
      id: moduleRecord.id,
      label: `${course.title} / ${moduleRecord.title}`,
    })),
  );
}
