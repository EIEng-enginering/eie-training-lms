import { EnrolmentStatus, type Enrolment, type Role } from "@prisma/client";

const roleRank: Record<Role, number> = {
  STUDENT: 1,
  TRAINER: 2,
  ADMIN: 3,
  SUPER_ADMIN: 4,
};

export function hasMinimumRole(currentRole: Role, requiredRole: Role) {
  return roleRank[currentRole] >= roleRank[requiredRole];
}

export function hasAnyRole(currentRole: Role, allowedRoles: Role[]) {
  return allowedRoles.some((role) => role === currentRole);
}

export function isAdminRole(currentRole: Role) {
  return currentRole === "ADMIN" || currentRole === "SUPER_ADMIN";
}

export function isActiveEnrolment(enrolment: Pick<Enrolment, "status" | "startsAt" | "endsAt">) {
  if (enrolment.status !== EnrolmentStatus.ACTIVE) {
    return false;
  }

  const now = new Date();

  if (enrolment.startsAt && enrolment.startsAt > now) {
    return false;
  }

  if (enrolment.endsAt && enrolment.endsAt < now) {
    return false;
  }

  return true;
}
