import { NextResponse } from "next/server";
import { processPayPalWebhook } from "@/lib/paypal";

export async function POST(request: Request) {
  const bodyText = await request.text();

  try {
    const result = await processPayPalWebhook({
      bodyText,
      headers: {
        transmissionId: request.headers.get("paypal-transmission-id"),
        transmissionTime: request.headers.get("paypal-transmission-time"),
        certUrl: request.headers.get("paypal-cert-url"),
        authAlgo: request.headers.get("paypal-auth-algo"),
        transmissionSig: request.headers.get("paypal-transmission-sig"),
      },
    });

    return NextResponse.json({ ok: true, ...result });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
