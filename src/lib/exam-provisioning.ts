import { CourseStatus, ModuleStatus } from "@prisma/client";
import { manualExamReviewNotice } from "./exam-management";
import { prisma } from "./prisma";

export function buildCourseExamTitle(courseTitle: string) {
  return `${courseTitle} Course Assessment`;
}

export function buildModuleExamTitle(moduleTitle: string) {
  return `${moduleTitle} Module Assessment`;
}

export function buildDefaultExamInstructions(scopeTitle: string) {
  return [
    `Complete the ${scopeTitle} assessment carefully. Automatic marking applies to published multiple-choice and true/false questions.`,
    manualExamReviewNotice,
  ].join("\n\n");
}

export async function ensureCourseExamForCourse(courseId: string) {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      title: true,
      status: true,
    },
  });

  if (!course || course.status === CourseStatus.ARCHIVED) {
    return null;
  }

  const existingCourseExam = await prisma.exam.findFirst({
    where: {
      courseId: course.id,
      moduleId: null,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  if (existingCourseExam) {
    return existingCourseExam;
  }

  return prisma.exam.create({
    data: {
      courseId: course.id,
      title: buildCourseExamTitle(course.title),
      instructions: buildDefaultExamInstructions(course.title),
      passMark: 80,
      status: "DRAFT",
      randomizeQuestionOrder: true,
      randomizeAnswerOrder: false,
    },
  });
}

export async function ensureModuleExamForModule(moduleId: string) {
  const moduleRecord = await prisma.module.findUnique({
    where: { id: moduleId },
    select: {
      id: true,
      title: true,
      status: true,
      courseId: true,
      course: {
        select: {
          title: true,
        },
      },
    },
  });

  if (!moduleRecord || moduleRecord.status === ModuleStatus.ARCHIVED) {
    return null;
  }

  const existingModuleExam = await prisma.exam.findFirst({
    where: {
      moduleId: moduleRecord.id,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  if (existingModuleExam) {
    if (existingModuleExam.courseId !== moduleRecord.courseId) {
      return prisma.exam.update({
        where: { id: existingModuleExam.id },
        data: {
          courseId: moduleRecord.courseId,
        },
      });
    }

    return existingModuleExam;
  }

  return prisma.exam.create({
    data: {
      courseId: moduleRecord.courseId,
      moduleId: moduleRecord.id,
      title: buildModuleExamTitle(moduleRecord.title),
      instructions: buildDefaultExamInstructions(moduleRecord.title),
      passMark: 80,
      status: "DRAFT",
      randomizeQuestionOrder: true,
      randomizeAnswerOrder: false,
    },
  });
}

export async function ensureExamsForCourseAndModules(courseId: string) {
  const modules = await prisma.module.findMany({
    where: {
      courseId,
      status: {
        not: ModuleStatus.ARCHIVED,
      },
    },
    select: {
      id: true,
    },
  });

  const [courseExam, moduleExams] = await Promise.all([
    ensureCourseExamForCourse(courseId),
    Promise.all(modules.map((moduleRecord) => ensureModuleExamForModule(moduleRecord.id))),
  ]);

  return {
    courseExam,
    moduleExams: moduleExams.filter(Boolean),
  };
}

export async function syncProvisionedExams() {
  const courses = await prisma.course.findMany({
    where: {
      status: {
        not: CourseStatus.ARCHIVED,
      },
    },
    select: {
      id: true,
      title: true,
    },
    orderBy: {
      title: "asc",
    },
  });

  const summary = [];

  for (const course of courses) {
    const beforeCourseExamCount = await prisma.exam.count({
      where: {
        courseId: course.id,
        moduleId: null,
      },
    });
    const beforeModuleExamCount = await prisma.exam.count({
      where: {
        courseId: course.id,
        moduleId: {
          not: null,
        },
      },
    });

    await ensureExamsForCourseAndModules(course.id);

    const afterCourseExamCount = await prisma.exam.count({
      where: {
        courseId: course.id,
        moduleId: null,
      },
    });
    const afterModuleExamCount = await prisma.exam.count({
      where: {
        courseId: course.id,
        moduleId: {
          not: null,
        },
      },
    });

    summary.push({
      courseId: course.id,
      courseTitle: course.title,
      createdCourseExam: afterCourseExamCount > beforeCourseExamCount,
      moduleExamsCreated: Math.max(0, afterModuleExamCount - beforeModuleExamCount),
      courseExamCount: afterCourseExamCount,
      moduleExamCount: afterModuleExamCount,
    });
  }

  return summary;
}
