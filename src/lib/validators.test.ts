import { describe, expect, it } from "vitest";
import { ProductType } from "@prisma/client";
import { productSchema, registerSchema } from "./validators";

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

describe("product validation", () => {
  const baseProduct = {
    title: "Process Safety Course",
    description: "Full course access for the Process Safety Engineering training program.",
    priceAud: "2495.00",
    gstMode: "INCLUSIVE",
  };

  it("allows an active course product with only a course target", () => {
    const parsed = productSchema.safeParse({
      ...baseProduct,
      type: ProductType.COURSE,
      status: "ACTIVE",
      courseId: "course-1",
    });

    expect(parsed.success).toBe(true);
  });

  it("rejects an active subscription product until that workflow is complete", () => {
    const parsed = productSchema.safeParse({
      ...baseProduct,
      type: ProductType.SUBSCRIPTION,
      status: "ACTIVE",
      subscriptionPlanId: "subscription-1",
    });

    expect(parsed.success).toBe(false);
  });

  it("rejects module products that also carry a course target", () => {
    const parsed = productSchema.safeParse({
      ...baseProduct,
      type: ProductType.MODULE,
      status: "ACTIVE",
      courseId: "course-1",
      moduleId: "module-1",
    });

    expect(parsed.success).toBe(false);
  });
});
