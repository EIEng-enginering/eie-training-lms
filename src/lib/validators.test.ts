import { describe, expect, it } from "vitest";
import { registerSchema } from "./validators";

describe("registration validation", () => {
  it("normalizes email and trims names", () => {
    const parsed = registerSchema.parse({
      firstName: "  Martin  ",
      lastName: "  Bardsley  ",
      email: "  CUSTOMER@Example.COM  ",
      password: "StrongPassword123",
      confirmPassword: "StrongPassword123",
      termsAccepted: true,
    });

    expect(parsed.firstName).toBe("Martin");
    expect(parsed.lastName).toBe("Bardsley");
    expect(parsed.email).toBe("customer@example.com");
  });

  it("rejects missing terms acceptance", () => {
    const parsed = registerSchema.safeParse({
      firstName: "Martin",
      lastName: "Bardsley",
      email: "customer@example.com",
      password: "StrongPassword123",
      confirmPassword: "StrongPassword123",
      termsAccepted: false,
    });

    expect(parsed.success).toBe(false);
  });

  it("rejects a password matching the email address", () => {
    const parsed = registerSchema.safeParse({
      firstName: "Martin",
      lastName: "Bardsley",
      email: "strongpassword123@example.com",
      password: "strongpassword123@example.com",
      confirmPassword: "strongpassword123@example.com",
      termsAccepted: true,
    });

    expect(parsed.success).toBe(false);
  });
});
