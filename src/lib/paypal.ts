import { PaymentMethod, PaymentProvider, Prisma, ProviderEventProcessingStatus } from "@prisma/client";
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

export async function beginPayPalCheckout(input: { userId: string; productId: string; allowMatureFiction?: boolean; fictionCouponCode?: string }) {
  const order = await createOrderForProduct({
    userId: input.userId,
    productId: input.productId,
    paymentMethod: PaymentMethod.PAYPAL,
    allowMatureFiction: input.allowMatureFiction,
    fictionCouponCode: input.fictionCouponCode,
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

export function assertPayPalCaptureMatchesLocalOrder(payload: PayPalCapturePayload, expected: {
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

type PayPalWebhookHeaders = {
  transmissionId: string | null;
  transmissionTime: string | null;
  certUrl: string | null;
  authAlgo: string | null;
  transmissionSig: string | null;
};

type PayPalWebhookEvent = {
  id?: string;
  event_type?: string;
  create_time?: string;
  resource?: {
    id?: string;
    status?: string;
    invoice_id?: string;
    custom_id?: string;
    amount?: {
      currency_code?: string;
      value?: string;
    };
    payee?: {
      merchant_id?: string;
      email_address?: string;
    };
    supplementary_data?: {
      related_ids?: {
        order_id?: string;
      };
    };
  };
};

async function verifyPayPalWebhookSignature(bodyText: string, headers: PayPalWebhookHeaders) {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;

  if (!webhookId) {
    throw new Error("PayPal webhook ID is not configured.");
  }

  if (process.env.NODE_ENV !== "production" && process.env.PAYPAL_WEBHOOK_VERIFICATION_BYPASS === "true") {
    return;
  }

  if (
    !headers.transmissionId ||
    !headers.transmissionTime ||
    !headers.certUrl ||
    !headers.authAlgo ||
    !headers.transmissionSig
  ) {
    throw new Error("PayPal webhook signature headers are incomplete.");
  }

  const accessToken = await getPayPalAccessToken();
  const response = await fetch(`${getPayPalBaseUrl()}/v1/notifications/verify-webhook-signature`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      auth_algo: headers.authAlgo,
      cert_url: headers.certUrl,
      transmission_id: headers.transmissionId,
      transmission_sig: headers.transmissionSig,
      transmission_time: headers.transmissionTime,
      webhook_id: webhookId,
      webhook_event: JSON.parse(bodyText),
    }),
  });

  if (!response.ok) {
    throw new Error("Unable to verify PayPal webhook signature.");
  }

  const payload = (await response.json()) as { verification_status?: string };

  if (payload.verification_status !== "SUCCESS") {
    throw new Error("PayPal webhook signature was invalid.");
  }
}

function sanitizeWebhookMetadata(event: PayPalWebhookEvent) {
  return {
    providerEventId: event.id ?? null,
    eventType: event.event_type ?? null,
    providerOrderId: event.resource?.supplementary_data?.related_ids?.order_id ?? null,
    captureId: event.resource?.id ?? null,
    status: event.resource?.status ?? null,
    amount: event.resource?.amount?.value ?? null,
    currency: event.resource?.amount?.currency_code ?? null,
    merchantId: event.resource?.payee?.merchant_id ?? null,
    providerTimestamp: event.create_time ?? null,
  };
}

function getWebhookLocalOrderId(event: PayPalWebhookEvent) {
  return event.resource?.invoice_id || event.resource?.custom_id || null;
}

export async function processPayPalWebhook(input: {
  bodyText: string;
  headers: PayPalWebhookHeaders;
}) {
  await verifyPayPalWebhookSignature(input.bodyText, input.headers);

  const event = JSON.parse(input.bodyText) as PayPalWebhookEvent;
  const providerEventId = event.id;
  const eventType = event.event_type;

  if (!providerEventId || !eventType) {
    throw new Error("PayPal webhook event was missing required identifiers.");
  }

  const existingProviderEvent = await prisma.providerEvent.findUnique({
    where: {
      provider_providerEventId: {
        provider: PaymentProvider.PAYPAL,
        providerEventId,
      },
    },
    select: { id: true },
  });

  if (existingProviderEvent) {
    return { duplicate: true, processed: false };
  }

  try {
    await prisma.providerEvent.create({
      data: {
        provider: PaymentProvider.PAYPAL,
        providerEventId,
        eventType,
        sanitizedMetadata: sanitizeWebhookMetadata(event),
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { duplicate: true, processed: false };
    }

    throw error;
  }

  const markEvent = async (
    processingStatus: ProviderEventProcessingStatus,
    orderId?: string | null,
    metadata?: Record<string, unknown>,
  ) =>
    prisma.providerEvent.update({
      where: {
        provider_providerEventId: {
          provider: PaymentProvider.PAYPAL,
          providerEventId,
        },
      },
      data: {
        orderId: orderId ?? undefined,
        processedAt: new Date(),
        processingStatus,
        sanitizedMetadata: {
          ...sanitizeWebhookMetadata(event),
          ...metadata,
        },
      },
    });

  if (eventType === "CHECKOUT.ORDER.APPROVED") {
    await markEvent(ProviderEventProcessingStatus.IGNORED, getWebhookLocalOrderId(event), {
      ignoredReason: "Order approval is not a completed capture.",
    });
    return { duplicate: false, processed: false };
  }

  if (eventType !== "PAYMENT.CAPTURE.COMPLETED") {
    await markEvent(ProviderEventProcessingStatus.IGNORED, getWebhookLocalOrderId(event), {
      ignoredReason: "Event type does not grant access.",
    });
    return { duplicate: false, processed: false };
  }

  const localOrderId = getWebhookLocalOrderId(event);
  const providerOrderId = event.resource?.supplementary_data?.related_ids?.order_id;
  const captureId = event.resource?.id;

  if (!localOrderId || !providerOrderId || !captureId) {
    await markEvent(ProviderEventProcessingStatus.FAILED, localOrderId, {
      failureReason: "Capture event did not include local order, provider order, and capture identifiers.",
    });
    return { duplicate: false, processed: false };
  }

  const localOrder = await prisma.order.findUnique({
    where: { id: localOrderId },
    include: { payment: true },
  });

  if (!localOrder?.payment) {
    await markEvent(ProviderEventProcessingStatus.FAILED, localOrderId, {
      failureReason: "Local order was not found.",
    });
    return { duplicate: false, processed: false };
  }

  if (localOrder.payment.providerOrderId !== providerOrderId) {
    await markEvent(ProviderEventProcessingStatus.FAILED, localOrder.id, {
      failureReason: "Provider order did not match local payment record.",
    });
    return { duplicate: false, processed: false };
  }

  const payload: PayPalCapturePayload = {
    id: providerOrderId,
    status: "COMPLETED",
    purchase_units: [
      {
        reference_id: localOrder.id,
        custom_id: localOrder.id,
        amount: event.resource?.amount,
        payee: event.resource?.payee,
        payments: {
          captures: [
            {
              id: captureId,
              status: event.resource?.status,
              amount: event.resource?.amount,
              payee: event.resource?.payee,
            },
          ],
        },
      },
    ],
  };

  try {
    const verified = assertPayPalCaptureMatchesLocalOrder(payload, {
      localOrderId: localOrder.id,
      payPalOrderId: providerOrderId,
      totalAud: decimalToNumber(localOrder.totalAud),
    });

    await markOrderPaid({
      orderId: localOrder.id,
      providerOrderId,
      providerPaymentId: verified.captureId,
      rawMetadata: {
        provider: "PAYPAL",
        providerOrderId,
        captureId: verified.captureId,
        merchantId: verified.merchantId,
        currency: verified.currency,
        amount: verified.amount,
        capturedByWebhookAt: new Date().toISOString(),
      },
    });

    await markEvent(ProviderEventProcessingStatus.PROCESSED, localOrder.id);
    return { duplicate: false, processed: true };
  } catch (error) {
    await markEvent(ProviderEventProcessingStatus.FAILED, localOrder.id, {
      failureReason: error instanceof Error ? error.message : "PayPal capture verification failed.",
    });
    return { duplicate: false, processed: false };
  }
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
