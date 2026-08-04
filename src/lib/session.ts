import { Role } from "@prisma/client";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { hasAnyRole } from "./permissions";
import { prisma } from "./prisma";

export async function getCurrentSession() {
  return auth();
}

export async function getActiveSessionUser() {
  const session = await auth();

  if (!session?.user) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      accountStatus: true,
      emailVerifiedAt: true,
      authVersion: true,
    },
  });

  if (!user || user.accountStatus !== "ACTIVE" || !user.emailVerifiedAt) {
    return null;
  }

  if ((session.user.authVersion ?? 0) !== user.authVersion) {
    return null;
  }

  return user;
}

export async function requireUser() {
  const user = await getActiveSessionUser();

  if (!user) {
    redirect("/login");
  }

  return user;
}

export async function requireRole(...roles: Role[]) {
  const user = await requireUser();

  if (!hasAnyRole(user.role, roles)) {
    redirect("/dashboard");
  }

  return user;
}
