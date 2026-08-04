"use server";

import { PaymentMethod } from "@prisma/client";
import { redirect } from "next/navigation";
import { getPostPurchaseRedirectPath, isTestCheckoutEnabled } from "@/lib/checkout";
import { beginPayPalCheckout } from "@/lib/paypal";
import { createOrderForProduct, markOrderPaid } from "@/lib/orders";
import { prisma } from "@/lib/prisma";
import { submitExamAttempt } from "@/lib/exams";
import { requireUser } from "@/lib/session";

async function completeTestCheckout(userId: string, productId: string) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    include: {
      course: {
        select: {
          slug: true,
        },
      },
      module: {
        select: {
          slug: true,
        },
      },
    },
  });

  if (!product) {
    redirect("/courses?error=missing_product");
  }

  let order: Awaited<ReturnType<typeof createOrderForProduct>>;

  try {
    order = await createOrderForProduct({
      userId,
      productId,
      paymentMethod: PaymentMethod.MANUAL,
    });
  } catch {
    redirect("/pricing?error=checkout_unavailable");
  }

  await markOrderPaid({
    orderId: order.id,
    rawMetadata: {
      testCheckoutBypass: true,
      completedAt: new Date().toISOString(),
    },
  });

  redirect(getPostPurchaseRedirectPath(product));
}

export async function startBankTransferOrderAction(formData: FormData) {
  const user = await requireUser();
  const productId = String(formData.get("productId") || "");

  if (!productId) {
    redirect("/courses?error=missing_product");
  }

  if (isTestCheckoutEnabled()) {
    await completeTestCheckout(user.id, productId);
  }

  let order: Awaited<ReturnType<typeof createOrderForProduct>>;

  try {
    order = await createOrderForProduct({
      userId: user.id,
      productId,
      paymentMethod: PaymentMethod.BANK_TRANSFER,
    });
  } catch {
    redirect("/pricing?error=checkout_unavailable");
  }

  redirect(`/dashboard/purchases?bankTransfer=${order.id}`);
}

export async function startPayPalCheckoutAction(formData: FormData) {
  const user = await requireUser();
  const productId = String(formData.get("productId") || "");

  if (!productId) {
    redirect("/courses?error=missing_product");
  }

  if (isTestCheckoutEnabled()) {
    await completeTestCheckout(user.id, productId);
  }

  let checkout: Awaited<ReturnType<typeof beginPayPalCheckout>>;

  try {
    checkout = await beginPayPalCheckout({
      userId: user.id,
      productId,
    });
  } catch {
    redirect("/pricing?error=checkout_unavailable");
  }

  redirect(checkout.approveLink);
}

export async function updateProfileAction(formData: FormData) {
  const user = await requireUser();

  await prisma.user.update({
    where: { id: user.id },
    data: {
      firstName: String(formData.get("firstName") || user.firstName),
      lastName: String(formData.get("lastName") || user.lastName),
      profile: {
        upsert: {
          create: {
            phone: String(formData.get("phone") || ""),
            company: String(formData.get("company") || ""),
            jobTitle: String(formData.get("jobTitle") || ""),
            country: String(formData.get("country") || ""),
          },
          update: {
            phone: String(formData.get("phone") || ""),
            company: String(formData.get("company") || ""),
            jobTitle: String(formData.get("jobTitle") || ""),
            country: String(formData.get("country") || ""),
          },
        },
      },
    },
  });

  redirect("/dashboard/profile?updated=1");
}

export async function submitExamAttemptAction(formData: FormData) {
  const user = await requireUser();
  const attemptId = String(formData.get("attemptId") || "");
  const examId = String(formData.get("examId") || "");
  const answers = Object.fromEntries(
    Array.from(formData.entries())
      .filter(([key]) => key.startsWith("question_"))
      .map(([key, value]) => [key.replace("question_", ""), String(value)]),
  );

  if (!attemptId || !examId) {
    redirect("/dashboard?error=missing_attempt");
  }

  await submitExamAttempt({
    attemptId,
    userId: user.id,
    answers,
  });

  redirect(`/dashboard/exams/${examId}/result?attempt=${attemptId}`);
}
