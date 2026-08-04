import { describe, expect, it } from "vitest";
import { EnrolmentStatus, Role } from "@prisma/client";
import { hasMinimumRole, isActiveEnrolment } from "./permissions";

describe("permissions", () => {
  it("recognises role hierarchy", () => {
    expect(hasMinimumRole(Role.SUPER_ADMIN, Role.ADMIN)).toBe(true);
    expect(hasMinimumRole(Role.TRAINER, Role.ADMIN)).toBe(false);
    expect(hasMinimumRole(Role.ADMIN, Role.STUDENT)).toBe(true);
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
