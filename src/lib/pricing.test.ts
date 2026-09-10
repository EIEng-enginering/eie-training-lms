import { describe, expect, it } from "vitest";
import { applyCurrentPricingReduction, currentPricingOffer, hasCurrentPricingReduction } from "./pricing";

describe("current pricing reduction", () => {
  it("applies the current 50 percent reduction to displayed and charged pricing", () => {
    expect(currentPricingOffer.reductionPercent).toBe(50);
    expect(hasCurrentPricingReduction()).toBe(true);
    expect(applyCurrentPricingReduction(495)).toBe(247.5);
    expect(applyCurrentPricingReduction(3495)).toBe(1747.5);
  });

  it("rounds reduced prices to cents", () => {
    expect(applyCurrentPricingReduction(999.99)).toBe(500);
  });
});
