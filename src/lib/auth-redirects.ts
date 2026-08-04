import { Role } from "@prisma/client";

export function getDefaultRedirectForRole(role: Role) {
  switch (role) {
    case Role.SUPER_ADMIN:
    case Role.ADMIN:
      return "/admin";
    case Role.TRAINER:
      return "/trainer";
    case Role.STUDENT:
    default:
      return "/dashboard";
  }
}
