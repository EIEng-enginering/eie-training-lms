import { Role } from "@prisma/client";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { hasAnyRole } from "./permissions";

export async function getCurrentSession() {
  return auth();
}

export async function requireUser() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  return session.user;
}

export async function requireRole(...roles: Role[]) {
  const user = await requireUser();

  if (!hasAnyRole(user.role, roles)) {
    redirect("/dashboard");
  }

  return user;
}
