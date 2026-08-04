import { describe, expect, it } from "vitest";
import { Role } from "@prisma/client";
import { getDefaultRedirectForRole } from "./auth-redirects";

describe("auth redirects", () => {
  it("routes super-admins and admins to the admin dashboard", () => {
    expect(getDefaultRedirectForRole(Role.SUPER_ADMIN)).toBe("/admin");
    expect(getDefaultRedirectForRole(Role.ADMIN)).toBe("/admin");
  });

  it("routes trainers and students to their correct dashboards", () => {
    expect(getDefaultRedirectForRole(Role.TRAINER)).toBe("/trainer");
    expect(getDefaultRedirectForRole(Role.STUDENT)).toBe("/dashboard");
  });
});
