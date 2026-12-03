import { Role } from "@prisma/client";
import { redirect } from "next/navigation";
import { getActiveSessionUser, requireUser } from "@/lib/session";
import { type CalcPrincipal, calculationActor } from "@/lib/calculations/access";

/**
 * FDS CFD module authorization. Deliberately narrower than the general
 * calculation portal gate (src/lib/calculations/access.ts): per
 * docs/ENGINEERING_GOVERNANCE.md and AGENTS.md, students may see the FDS
 * module described in the catalogue but may not open or run it in V1 --
 * only Jet Fire is student-accessible. This module has no student allowance
 * at all, so there is no per-slug allowlist to check here.
 *
 * Fails closed: any role other than TRAINER/ADMIN/SUPER_ADMIN is denied.
 */
export const FDS_ALLOWED_ROLES: readonly Role[] = [Role.TRAINER, Role.ADMIN, Role.SUPER_ADMIN];

export function canUseFds(role: Role): boolean {
  return (FDS_ALLOWED_ROLES as Role[]).includes(role);
}

export function isFdsAdmin(principal: Pick<CalcPrincipal, "role">): boolean {
  return principal.role === Role.ADMIN || principal.role === Role.SUPER_ADMIN;
}

export async function requireFdsUser(): Promise<CalcPrincipal> {
  const user = await requireUser();
  if (!canUseFds(user.role)) {
    redirect("/calculations");
  }
  return calculationActor(user);
}

/** API-route variant: returns null instead of redirecting so the caller can
 * return a proper 401/403 JSON response (fail closed on missing session or
 * disallowed role, never fall through to "authorized"). */
export async function getFdsApiUser(): Promise<CalcPrincipal | null> {
  const user = await getActiveSessionUser();
  if (!user || !canUseFds(user.role)) {
    return null;
  }
  return calculationActor(user);
}

/**
 * Prisma `where` fragment restricting an FdsJob (or CalculationCase) query to
 * what this principal may see: everything for ADMIN/SUPER_ADMIN, only cases
 * in projects the principal owns for TRAINER. This mirrors
 * src/lib/calculations/case-db.ts's projectOwnerSql predicate -- kept as a
 * plain object here since FdsJob queries use Prisma's typed relation filters
 * rather than raw SQL.
 */
export function fdsCaseOwnershipWhere(principal: Pick<CalcPrincipal, "userId" | "role">) {
  if (isFdsAdmin(principal)) {
    return {};
  }
  return { case: { project: { ownerUserId: principal.userId } } };
}
