import { prisma } from "./prisma";

async function getUserRole(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, accountStatus: true, emailVerifiedAt: true },
  });

  if (!user || user.accountStatus !== "ACTIVE" || !user.emailVerifiedAt) {
    return null;
  }

  return user.role;
}

export async function canAccessCourse(userId: string, courseId: string) {
  const role = await getUserRole(userId);

  if (!role) {
    return false;
  }

  if (role === "ADMIN" || role === "SUPER_ADMIN") {
    return true;
  }

  const now = new Date();
  const enrolment = await prisma.enrolment.findFirst({
    where: {
      userId,
      courseId,
      moduleId: null,
      status: "ACTIVE",
      OR: [{ startsAt: null }, { startsAt: { lte: now } }],
      AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
    },
    select: { id: true },
  });

  if (enrolment) {
    return true;
  }

  if (role === "TRAINER") {
    const assignment = await prisma.trainerAssignment.findFirst({
      where: {
        userId,
        courseId,
      },
      select: { id: true },
    });

    return Boolean(assignment);
  }

  return false;
}

export async function canAccessModule(
  userId: string,
  moduleId: string,
  options: { allowPreview?: boolean } = {},
) {
  const role = await getUserRole(userId);

  if (!role) {
    return false;
  }

  if (role === "ADMIN" || role === "SUPER_ADMIN") {
    return true;
  }

  const moduleRecord = await prisma.module.findUnique({
    where: { id: moduleId },
    select: {
      courseId: true,
      isPreview: true,
      status: true,
      course: {
        select: {
          status: true,
        },
      },
    },
  });

  if (!moduleRecord || moduleRecord.status !== "PUBLISHED" || moduleRecord.course.status !== "PUBLISHED") {
    return false;
  }

  if (options.allowPreview !== false && moduleRecord.isPreview) {
    return true;
  }

  const now = new Date();
  const enrolment = await prisma.enrolment.findFirst({
    where: {
      userId,
      status: "ACTIVE",
      OR: [
        { moduleId },
        {
          courseId: moduleRecord.courseId,
          moduleId: null,
        },
      ],
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      ],
    },
    select: { id: true },
  });

  if (enrolment) {
    return true;
  }

  if (role === "TRAINER") {
    const assignment = await prisma.trainerAssignment.findFirst({
      where: {
        userId,
        OR: [{ moduleId }, { courseId: moduleRecord.courseId }],
      },
      select: { id: true },
    });

    return Boolean(assignment);
  }

  return false;
}

export async function canAccessExam(userId: string, examId: string) {
  const role = await getUserRole(userId);

  if (!role) {
    return false;
  }

  if (role === "ADMIN" || role === "SUPER_ADMIN") {
    return true;
  }

  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    select: {
      status: true,
      courseId: true,
      moduleId: true,
      course: { select: { status: true } },
      module: { select: { status: true, courseId: true, course: { select: { status: true } } } },
    },
  });

  if (!exam || exam.status !== "PUBLISHED") {
    return false;
  }

  if (exam.moduleId) {
    if (exam.module?.status !== "PUBLISHED" || exam.module.course.status !== "PUBLISHED") {
      return false;
    }

    return canAccessModule(userId, exam.moduleId, { allowPreview: false });
  }

  if (exam.courseId) {
    if (exam.course?.status !== "PUBLISHED") {
      return false;
    }

    return canAccessCourse(userId, exam.courseId);
  }

  if (role === "TRAINER") {
    return false;
  }

  return false;
}
