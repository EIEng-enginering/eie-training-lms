import { CourseStatus, ExamStatus, OrderStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "./prisma";

export async function getPublishedCourses() {
  return prisma.course.findMany({
    where: { status: CourseStatus.PUBLISHED },
    include: {
      modules: {
        where: { status: "PUBLISHED" },
        orderBy: { sortOrder: "asc" },
      },
      products: {
        where: { status: "ACTIVE" },
      },
    },
    orderBy: {
      title: "asc",
    },
  });
}

export async function getCourseBySlug(slug: string) {
  return prisma.course.findFirst({
    where: { slug, status: CourseStatus.PUBLISHED },
    include: {
      courseBookSource: {
        select: {
          status: true,
          originalFileName: true,
          pdfGeneratedAt: true,
          pdfPrivatePath: true,
        },
      },
      exams: {
        where: { status: ExamStatus.PUBLISHED },
        select: { id: true, title: true, passMark: true, timeLimitMinutes: true },
      },
      modules: {
        where: { status: "PUBLISHED" },
        include: {
          products: {
            where: { status: "ACTIVE" },
          },
          lessonAssets: {
            orderBy: { createdAt: "desc" },
            take: 1,
          },
          exams: {
            where: { status: ExamStatus.PUBLISHED },
            select: { id: true, title: true, passMark: true, timeLimitMinutes: true },
          },
        },
        orderBy: { sortOrder: "asc" },
      },
      products: {
        where: { status: "ACTIVE" },
      },
    },
  });
}

const dashboardCourseInclude = {
  courseBookSource: {
    select: {
      status: true,
      originalFileName: true,
      pdfGeneratedAt: true,
      pdfPrivatePath: true,
      uploadedAt: true,
    },
  },
  exams: {
    where: { status: ExamStatus.PUBLISHED },
    select: { id: true, title: true, passMark: true, timeLimitMinutes: true },
  },
  modules: {
    include: {
      products: {
        where: { status: "ACTIVE" },
      },
      lessonAssets: {
        orderBy: { createdAt: "desc" as Prisma.SortOrder },
        take: 1,
      },
      exams: {
        where: { status: ExamStatus.PUBLISHED },
        select: { id: true, title: true, passMark: true, timeLimitMinutes: true },
      },
    },
    orderBy: { sortOrder: "asc" as Prisma.SortOrder },
  },
  products: {
    where: { status: "ACTIVE" },
  },
} satisfies Prisma.CourseInclude;

export async function getDashboardCourseBySlug(slug: string, options: { includeAllStatuses?: boolean } = {}) {
  return prisma.course.findFirst({
    where: options.includeAllStatuses ? { slug } : { slug, status: CourseStatus.PUBLISHED },
    include: options.includeAllStatuses
      ? dashboardCourseInclude
      : {
          courseBookSource: dashboardCourseInclude.courseBookSource,
          exams: {
            where: { status: ExamStatus.PUBLISHED },
            select: { id: true, title: true, passMark: true, timeLimitMinutes: true },
          },
          modules: {
            where: { status: "PUBLISHED" },
            include: dashboardCourseInclude.modules.include,
            orderBy: { sortOrder: "asc" },
          },
          products: dashboardCourseInclude.products,
        },
  });
}

export async function getAdminDashboardCourses() {
  return prisma.course.findMany({
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          title: true,
          slug: true,
          status: true,
        },
      },
    },
    orderBy: [{ status: "asc" }, { title: "asc" }],
  });
}

export async function getPreviewModules() {
  return prisma.module.findMany({
    where: {
      isPreview: true,
      status: "PUBLISHED",
      course: {
        status: CourseStatus.PUBLISHED,
      },
    },
    include: {
      course: true,
      lessonAssets: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
      exams: {
        where: { status: ExamStatus.PUBLISHED },
        select: { id: true, title: true, passMark: true, timeLimitMinutes: true },
      },
    },
    orderBy: { sortOrder: "asc" },
  });
}

export async function getAdminOverviewMetrics() {
  const [students, paidOrders, bankTransfers, certificates, courses] = await Promise.all([
    prisma.user.count({
      where: {
        role: Role.STUDENT,
      },
    }),
    prisma.order.findMany({
      where: {
        status: OrderStatus.PAID,
      },
      select: {
        totalAud: true,
      },
    }),
    prisma.order.count({
      where: { status: OrderStatus.PENDING_BANK_TRANSFER },
    }),
    prisma.certificate.count(),
    prisma.course.count(),
  ]);

  const revenue = paidOrders.reduce((sum, order) => sum + Number(order.totalAud), 0);

  return {
    students,
    revenue,
    bankTransfers,
    certificates,
    courses,
  };
}

export async function getStudentDashboard(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    include: {
      enrolments: {
        where: {
          status: "ACTIVE",
        },
        include: {
          course: true,
          module: {
            include: {
              lessonAssets: {
                orderBy: { createdAt: "desc" },
                take: 1,
              },
              exams: {
                where: {
                  status: "PUBLISHED",
                },
              },
            },
          },
        },
      },
      moduleProgress: {
        include: {
          module: true,
        },
      },
      certificates: {
        where: {
          revokedAt: null,
        },
        include: {
          course: true,
          module: true,
        },
      },
      examAttempts: {
        include: {
          exam: {
            include: {
              course: true,
              module: true,
            },
          },
        },
        orderBy: {
          startedAt: "desc",
        },
        take: 10,
      },
      orders: {
        include: {
          items: true,
          payment: true,
        },
        orderBy: {
          createdAt: "desc",
        },
      },
      profile: true,
    },
  });
}

export async function getTrainerDashboard(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    include: {
      trainerAssignments: {
        include: {
          course: {
            include: {
              modules: true,
            },
          },
          module: true,
        },
      },
    },
  });
}

export const adminCourseInclude = {
  modules: {
    include: {
      lessonAssets: {
        orderBy: {
          createdAt: "desc",
        },
      },
      products: true,
      exams: {
        include: {
          questions: true,
        },
      },
    },
    orderBy: {
      sortOrder: "asc" as Prisma.SortOrder,
    },
  },
  products: true,
} satisfies Prisma.CourseInclude;
