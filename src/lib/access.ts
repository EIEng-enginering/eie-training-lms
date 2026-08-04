import { prisma } from "./prisma";

async function getUserRole(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });

  return user?.role;
}

export async function canAccessCourse(userId: string, _courseId: string) {
  void _courseId;
  const role = await getUserRole(userId);

  if (!role) {
    return false;
  }

  // Training access is currently open to any signed-in account so assessment
  // attempts remain attributable while public release is being trialled.
  return true;
}

export async function canAccessModule(userId: string, _moduleId: string) {
  void _moduleId;
  const role = await getUserRole(userId);

  if (!role) {
    return false;
  }

  // Training access is currently open to any signed-in account so assessment
  // attempts remain attributable while public release is being trialled.
  return true;
}
