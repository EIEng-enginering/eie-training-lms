import { PaymentMethod } from "@prisma/client";
import { siteConfig } from "./site";
import { createOrderForProduct, markOrderPaid } from "./orders";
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

  const accessToken = await getPayPalAccessToken();
  const total = decimalToNumber(order.totalAud);
  const response = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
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

  return {
    localOrderId: order.id,
    payPalOrderId: payload.id,
    approveLink,
  };
}

export async function capturePayPalCheckout(input: { payPalOrderId: string; localOrderId: string }) {
  const accessToken = await getPayPalAccessToken();
  const response = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders/${input.payPalOrderId}/capture`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    throw new Error("Unable to capture PayPal payment.");
  }

  const payload = (await response.json()) as {
    id: string;
    status: string;
    payer?: { email_address?: string };
  };

  if (payload.status !== "COMPLETED") {
    throw new Error(`Unexpected PayPal status: ${payload.status}`);
  }

  await markOrderPaid({
    orderId: input.localOrderId,
    providerPaymentId: payload.id,
    payerEmail: payload.payer?.email_address ?? null,
    rawMetadata: payload,
  });

  return payload;
}
