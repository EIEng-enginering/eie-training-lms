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
  return prisma.course.findUnique({
    where: { slug },
    include: {
      exams: {
        where: { status: ExamStatus.PUBLISHED },
        include: {
          questions: {
            where: { status: "PUBLISHED" },
            take: 3,
          },
        },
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
            include: {
              questions: {
                where: { status: "PUBLISHED" },
                take: 3,
              },
            },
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

export async function getPreviewModules() {
  return prisma.module.findMany({
    where: {
      isPreview: true,
      status: "PUBLISHED",
    },
    include: {
      course: true,
      lessonAssets: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
      exams: {
        where: { status: ExamStatus.PUBLISHED },
        include: {
          questions: {
            where: { status: "PUBLISHED" },
            take: 3,
          },
        },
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
