import { Role } from "@prisma/client";
import { redirect } from "next/navigation";
import { hasAnyRole } from "@/lib/permissions";
import { getActiveSessionUser, requireUser } from "@/lib/session";
import {
  CALCULATION_ALLOWED_ROLES,
  STUDENT_CALCULATION_KEYS,
  STUDENT_CALCULATION_SLUGS,
  canAccessCalculationModuleForRole,
  canUseCalculationRole,
} from "@/lib/calculations/roles";

export { CALCULATION_ALLOWED_ROLES, STUDENT_CALCULATION_KEYS, STUDENT_CALCULATION_SLUGS };

export function canUseCalculations(role: Role) {
  return hasAnyRole(role, [...CALCULATION_ALLOWED_ROLES]) && canUseCalculationRole(role);
}

export function canAccessCalculationModule(
  role: Role,
  module: { slug?: string | null; key?: string | null },
) {
  return canAccessCalculationModuleForRole(role, module);
}

export async function requireCalculationUser() {
  const user = await requireUser();

  if (!canUseCalculations(user.role)) {
    redirect("/dashboard");
  }

  return user;
}
export async function getCalculationApiUser() {
  const user = await getActiveSessionUser();
  if (!user || !canUseCalculations(user.role)) {
    return null;
  }
  return user;
}

export type CalcPrincipal = {
  userId: string;
  email: string;
  name: string;
  role: Role;
};

export function isCalculationAdmin(principal: Pick<CalcPrincipal, "role">) {
  return principal.role === "ADMIN" || principal.role === "SUPER_ADMIN";
}

export function calculationActor(user: { id: string; email: string; firstName: string; lastName: string; role: Role }): CalcPrincipal {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.email;
  return { userId: user.id, email: user.email, name, role: user.role };
}
