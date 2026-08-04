import { ProductType } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { getPostPurchaseRedirectPath } from "./checkout";

describe("checkout helpers", () => {
  it("routes course and module purchases to the unlocked content", () => {
    expect(
      getPostPurchaseRedirectPath({
        type: ProductType.COURSE,
        course: { slug: "process-safety-engineering" },
      }),
    ).toBe("/dashboard/courses/process-safety-engineering?purchased=1");

    expect(
      getPostPurchaseRedirectPath({
        type: ProductType.MODULE,
        module: { slug: "hazard-identification" },
      }),
    ).toBe("/dashboard/modules/hazard-identification?purchased=1");
  });

  it("routes bundle-style purchases to the course dashboard", () => {
    expect(
      getPostPurchaseRedirectPath({
        type: ProductType.BUNDLE,
      }),
    ).toBe("/dashboard/courses?purchased=1");
  });
});
