import { describe, expect, it } from "vitest";
import { EnrolmentStatus, Role } from "@prisma/client";
import { hasMinimumRole, isActiveEnrolment, isAdminRole } from "./permissions";

describe("permissions", () => {
  it("recognises role hierarchy", () => {
    expect(hasMinimumRole(Role.SUPER_ADMIN, Role.ADMIN)).toBe(true);
    expect(hasMinimumRole(Role.TRAINER, Role.ADMIN)).toBe(false);
    expect(hasMinimumRole(Role.ADMIN, Role.STUDENT)).toBe(true);
  });

  it("recognises admin read-access roles", () => {
    expect(isAdminRole(Role.SUPER_ADMIN)).toBe(true);
    expect(isAdminRole(Role.ADMIN)).toBe(true);
    expect(isAdminRole(Role.TRAINER)).toBe(false);
    expect(isAdminRole(Role.STUDENT)).toBe(false);
  });

  it("treats only current active enrolments as valid", () => {
    expect(
      isActiveEnrolment({
        status: EnrolmentStatus.ACTIVE,
        startsAt: new Date(Date.now() - 1_000),
        endsAt: new Date(Date.now() + 1_000),
      }),
    ).toBe(true);

    expect(
      isActiveEnrolment({
        status: EnrolmentStatus.PENDING,
        startsAt: null,
        endsAt: null,
      }),
    ).toBe(false);
  });
});
