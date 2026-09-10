import { Role } from "@prisma/client";

/**
 * Single gate for calculation tools.
 * Students may enter the calculation portal, but module-level guards limit
 * them to the public demo model unless a role is elevated.
 */
export const CALCULATION_ALLOWED_ROLES = [Role.STUDENT, Role.TRAINER, Role.ADMIN, Role.SUPER_ADMIN] as const;
export const STUDENT_CALCULATION_SLUGS = ["jet-fire"] as const;
export const STUDENT_CALCULATION_KEYS = ["jet-fire-radiation"] as const;

export function canUseCalculationRole(role: Role) {
  return (CALCULATION_ALLOWED_ROLES as readonly Role[]).includes(role);
}

export function canAccessCalculationModuleForRole(
  role: Role,
  module: { slug?: string | null; key?: string | null },
) {
  if (role === Role.ADMIN || role === Role.SUPER_ADMIN || role === Role.TRAINER) {
    return true;
  }

  if (role !== Role.STUDENT) {
    return false;
  }

  return (
    (module.slug ? (STUDENT_CALCULATION_SLUGS as readonly string[]).includes(module.slug) : false) ||
    (module.key ? (STUDENT_CALCULATION_KEYS as readonly string[]).includes(module.key) : false)
  );
}
