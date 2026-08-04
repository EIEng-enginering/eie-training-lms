import { PaymentMethod } from "@prisma/client";
import { siteConfig } from "./site";
import { createOrderForProduct, markOrderFailed, markOrderPaid, recordProviderOrderId } from "./orders";
import { prisma } from "./prisma";
import { decimalToNumber } from "./utils";

function getPayPalBaseUrl() {
  return process.env.PAYPAL_ENV === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
}

async function getPayPalAccessToken() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error("PayPal credentials are not configured.");
  }

  const response = await fetch(`${getPayPalBaseUrl()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!response.ok) {
    throw new Error("Unable to authenticate with PayPal.");
  }

  const payload = (await response.json()) as { access_token: string };
  return payload.access_token;
}

export async function beginPayPalCheckout(input: { userId: string; productId: string }) {
  const order = await createOrderForProduct({
    userId: input.userId,
    productId: input.productId,
    paymentMethod: PaymentMethod.PAYPAL,
  });

  try {
    const accessToken = await getPayPalAccessToken();
    const total = decimalToNumber(order.totalAud);
    const response = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "PayPal-Request-Id": `create-${order.id}`,
      },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [
          {
            reference_id: order.id,
            custom_id: order.id,
            invoice_id: order.id,
            amount: {
              currency_code: "AUD",
              value: total.toFixed(2),
            },
            description: `${siteConfig.name} order ${order.id}`,
          },
        ],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: siteConfig.name,
              shipping_preference: "NO_SHIPPING",
              user_action: "PAY_NOW",
              return_url: `${siteConfig.url}/dashboard/purchases/paypal/success?orderId=${order.id}`,
              cancel_url: `${siteConfig.url}/dashboard/purchases/paypal/cancel?orderId=${order.id}`,
            },
          },
        },
      }),
    });

    if (!response.ok) {
      throw new Error("Unable to create PayPal checkout session.");
    }

    const payload = (await response.json()) as {
      id: string;
      links?: Array<{ href: string; rel: string }>;
    };

    const approveLink = payload.links?.find((link) => link.rel === "payer-action")?.href;

    if (!approveLink) {
      throw new Error("PayPal approval link was not returned.");
    }

    await recordProviderOrderId({
      orderId: order.id,
      providerOrderId: payload.id,
    });

    return {
      localOrderId: order.id,
      payPalOrderId: payload.id,
      approveLink,
    };
  } catch (error) {
    await markOrderFailed({
      orderId: order.id,
      reason: error instanceof Error ? error.message : "Unable to create PayPal checkout session.",
    });

    throw error;
  }
}

type PayPalCapturePayload = {
  id: string;
  status: string;
  payer?: { email_address?: string };
  purchase_units?: Array<{
    reference_id?: string;
    custom_id?: string;
    payee?: {
      merchant_id?: string;
      email_address?: string;
    };
    amount?: {
      currency_code?: string;
      value?: string;
    };
    payments?: {
      captures?: Array<{
        id?: string;
        status?: string;
        payee?: {
          merchant_id?: string;
          email_address?: string;
        };
        amount?: {
          currency_code?: string;
          value?: string;
        };
        seller_receivable_breakdown?: {
          gross_amount?: {
            currency_code?: string;
            value?: string;
          };
        };
      }>;
    };
  }>;
};

function assertPayPalCaptureMatchesLocalOrder(payload: PayPalCapturePayload, expected: {
  localOrderId: string;
  payPalOrderId: string;
  totalAud: number;
}) {
  if (payload.id !== expected.payPalOrderId || payload.status !== "COMPLETED") {
    throw new Error("PayPal payment was not completed.");
  }

  const unit = payload.purchase_units?.find(
    (item) => item.reference_id === expected.localOrderId || item.custom_id === expected.localOrderId,
  );
  const capture = unit?.payments?.captures?.find((item) => item.status === "COMPLETED");
  const amount = capture?.amount ?? unit?.amount;

  if (!unit || !capture?.id || !amount) {
    throw new Error("PayPal capture details were incomplete.");
  }

  const actualTotal = Number(amount.value);

  if (amount.currency_code !== "AUD" || !Number.isFinite(actualTotal)) {
    throw new Error("PayPal currency was not valid.");
  }

  if (actualTotal.toFixed(2) !== expected.totalAud.toFixed(2)) {
    throw new Error("PayPal amount did not match the local order.");
  }

  const expectedMerchantId = process.env.PAYPAL_MERCHANT_ID;
  const actualMerchantId = capture.payee?.merchant_id ?? unit.payee?.merchant_id;

  if (expectedMerchantId && actualMerchantId !== expectedMerchantId) {
    throw new Error("PayPal merchant did not match the configured merchant.");
  }

  return {
    captureId: capture.id,
    merchantId: actualMerchantId ?? null,
    currency: amount.currency_code,
    amount: actualTotal.toFixed(2),
  };
}

export async function capturePayPalCheckout(input: {
  payPalOrderId: string;
  localOrderId: string;
  userId: string;
}) {
  const localOrder = await prisma.order.findUnique({
    where: { id: input.localOrderId },
    include: { payment: true },
  });

  if (!localOrder || localOrder.userId !== input.userId || !localOrder.payment) {
    throw new Error("PayPal order was not found for this user.");
  }

  if (localOrder.payment.providerOrderId !== input.payPalOrderId) {
    throw new Error("PayPal order did not match the local payment record.");
  }

  if (localOrder.status === "PAID" && localOrder.payment.status === "PAID") {
    return { id: input.payPalOrderId, status: "COMPLETED" };
  }

  const accessToken = await getPayPalAccessToken();
  const response = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders/${input.payPalOrderId}/capture`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "PayPal-Request-Id": `capture-${input.localOrderId}`,
    },
  });

  if (!response.ok) {
    throw new Error("Unable to capture PayPal payment.");
  }

  const payload = (await response.json()) as PayPalCapturePayload;
  const verified = assertPayPalCaptureMatchesLocalOrder(payload, {
    localOrderId: input.localOrderId,
    payPalOrderId: input.payPalOrderId,
    totalAud: decimalToNumber(localOrder.totalAud),
  });

  await markOrderPaid({
    orderId: input.localOrderId,
    providerOrderId: input.payPalOrderId,
    providerPaymentId: verified.captureId,
    payerEmail: payload.payer?.email_address ?? null,
    rawMetadata: {
      provider: "PAYPAL",
      providerOrderId: input.payPalOrderId,
      captureId: verified.captureId,
      merchantId: verified.merchantId,
      currency: verified.currency,
      amount: verified.amount,
      capturedAt: new Date().toISOString(),
      payerEmailPresent: Boolean(payload.payer?.email_address),
    },
  });

  return payload;
}
