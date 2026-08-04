import { describe, expect, it } from "vitest";
import { GstMode, PaymentMethod, PaymentProvider } from "@prisma/client";
import { calculateProductTotals, getInitialOrderState } from "./orders";

describe("order totals", () => {
  it("calculates GST-inclusive totals", () => {
    expect(calculateProductTotals(110, GstMode.INCLUSIVE)).toEqual({
      subtotal: 100,
      gst: 10,
      total: 110,
    });
  });

  it("calculates GST-exclusive totals", () => {
    expect(calculateProductTotals(100, GstMode.EXCLUSIVE)).toEqual({
      subtotal: 100,
      gst: 10,
      total: 110,
    });
  });

  it("keeps GST-exempt totals unchanged", () => {
    expect(calculateProductTotals(100, GstMode.EXEMPT)).toEqual({
      subtotal: 100,
      gst: 0,
      total: 100,
    });
  });

  it("maps payment methods to the correct initial order state", () => {
    expect(getInitialOrderState(PaymentMethod.PAYPAL)).toEqual({
      orderStatus: "PENDING_PAYMENT",
      provider: PaymentProvider.PAYPAL,
    });
    expect(getInitialOrderState(PaymentMethod.BANK_TRANSFER)).toEqual({
      orderStatus: "PENDING_BANK_TRANSFER",
      provider: PaymentProvider.BANK_TRANSFER,
    });
    expect(getInitialOrderState(PaymentMethod.MANUAL)).toEqual({
      orderStatus: "PENDING_PAYMENT",
      provider: PaymentProvider.MANUAL,
    });
  });
});
