import { prisma } from "./prisma";

async function getUserRole(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });

  return user?.role;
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

export async function canAccessModule(userId: string, moduleId: string) {
  const role = await getUserRole(userId);

  if (!role) {
    return false;
  }

  if (role === "ADMIN" || role === "SUPER_ADMIN") {
    return true;
  }

  const moduleRecord = await prisma.module.findUnique({
    where: { id: moduleId },
    select: { courseId: true, isPreview: true },
  });

  if (!moduleRecord) {
    return false;
  }

  if (moduleRecord.isPreview) {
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
