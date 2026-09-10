export const currentPricingOffer = {
  reductionPercent: 50,
  label: "Current 50% reduction",
  note: "Current online pricing includes a temporary 50% reduction.",
  onsiteNote:
    "On-site and in-house training pricing is indicative only. Contact sales to discuss requirements and a competitive quote.",
} as const;

export function applyCurrentPricingReduction(priceAud: number) {
  return Number((priceAud * (1 - currentPricingOffer.reductionPercent / 100)).toFixed(2));
}

export function hasCurrentPricingReduction() {
  return currentPricingOffer.reductionPercent > 0;
}
