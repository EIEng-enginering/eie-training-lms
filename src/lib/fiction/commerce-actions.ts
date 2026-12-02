"use server";

import { GstMode, PaymentMethod, ProductType, Role } from "@prisma/client";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createOrderForProduct } from "@/lib/orders";
import { beginPayPalCheckout } from "@/lib/paypal";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireRole, requireUser } from "@/lib/session";
import { accessibleBook, adultConfirmed, publicBookUrl, releasedChapters } from "./access";
import { appendCredits, bookEntitlement, chapterPrice, creditPacks, fictionCapabilities, fictionCommerceId, fictionSettings, recordEarning } from "./commerce";

function checkLimit(userId: string, action: string, limit: number) {
  if (!checkRateLimit({ key: `fiction-commerce:${userId}:${action}`, limit, windowMs: 60_000 }).allowed) {
    throw new Error("Wait a minute before trying again.");
  }
}

export async function startFictionCheckout(productId: string, data: FormData) {
  const user = await requireUser();
  checkLimit(user.id, "checkout", 6);
  const product = await prisma.product.findUnique({
    where: { id: productId }, select: { type: true, fictionBook: { select: { slug: true } } },
  });
  if (product?.type === "FICTION_BOOK") {
    if (!product.fictionBook || !await accessibleBook(product.fictionBook.slug)) notFound();
  } else if (product?.type !== "FICTION_CREDITS") notFound();
  const failure = product.fictionBook ? publicBookUrl(product.fictionBook.slug) : "/books/credits";
  const allowMatureFiction = await adultConfirmed();
  const fictionCouponCode = typeof data.get("coupon") === "string" ? String(data.get("coupon")).trim() : undefined;
  let target: string;
  try {
    if (data.get("method") === "bank") {
      const order = await createOrderForProduct({ userId: user.id, productId, allowMatureFiction, fictionCouponCode, paymentMethod: PaymentMethod.BANK_TRANSFER });
      target = `/dashboard/purchases?bankTransfer=${order.id}`;
    } else {
      const checkout = await beginPayPalCheckout({ userId: user.id, productId, allowMatureFiction, fictionCouponCode });
      target = checkout.approveLink;
    }
  } catch {
    redirect(`${failure}?notice=payment`);
  }
  redirect(target);
}

export async function unlockChapter(slug: string, position: number) {
  const user = await requireUser();
  checkLimit(user.id, "unlock", 15);
  const book = await accessibleBook(slug);
  if (!book) notFound();
  const result = await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT id FROM "FictionBook" WHERE id = ${book.id} FOR UPDATE`;
    const current = await db.fictionBook.findUniqueOrThrow({ where: { id: book.id } });
    const settings = await fictionSettings(db);
    const chapter = await db.fictionChapter.findFirst({ where: { ...releasedChapters(), bookId: book.id, position } });
    if (!chapter || current.approval !== "APPROVED") notFound();
    const price = chapterPrice(current, position);
    if (!fictionCapabilities(settings).unlock || !price || await bookEntitlement(db, user.id, book.id)) return "free";
    const key = { userId: user.id, chapterId: chapter.id };
    const entryId = `unlock:${user.id}:${chapter.id}`;
    const debit = await appendCredits(db, user.id, entryId, -price);
    if (debit !== "applied") return debit;
    await db.fictionUnlock.create({ data: key });
    // All packs have the same GST-inclusive price per credit.
    await recordEarning(db, entryId, book.authorId, Math.round(price * 10 / 1.1));
    return "unlocked";
  });
  const url = publicBookUrl(slug, position);
  revalidatePath(url);
  redirect(result === "insufficient" ? `${url}?notice=credits` : url);
}

export async function saveFictionCommerce(data: FormData) {
  const admin = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const chapterLocksEnabled = data.has("chapterLocksEnabled");
  const creditSalesEnabled = data.has("creditSalesEnabled");
  const bookSalesEnabled = data.has("bookSalesEnabled");
  const payoutsEnabled = data.has("payoutsEnabled");
  // The master switch follows the individual paid capabilities.
  const salesEnabled = chapterLocksEnabled || creditSalesEnabled || bookSalesEnabled;
  if ((creditSalesEnabled || bookSalesEnabled) && process.env.ENABLE_FICTION_COMMERCE !== "true") {
    redirect("/admin/books?notice=environment#commerce");
  }
  const values = { salesEnabled, chapterLocksEnabled, creditSalesEnabled, bookSalesEnabled, payoutsEnabled };
  await prisma.$transaction(async (db) => {
    if (creditSalesEnabled) {
      for (const pack of creditPacks) {
        const values = { title: `${pack.credits} reading credits`, description: "EIE fiction reading credits", priceAud: pack.price,
          fictionCredits: pack.credits, type: ProductType.FICTION_CREDITS, gstMode: GstMode.INCLUSIVE, status: "ACTIVE" as const };
        await db.product.upsert({ where: { id: pack.id }, create: { ...values, id: pack.id }, update: values });
      }
    }
    await db.fictionCommerce.upsert({
      where: { id: fictionCommerceId }, create: { id: fictionCommerceId, ...values }, update: values,
    });
    await db.auditLog.create({ data: { actorUserId: admin.id, action: "FICTION_COMMERCE_SETTINGS", entityType: "fiction", metadata: values } });
  });
  revalidatePath("/admin/books");
  revalidatePath("/books", "layout");
}

export async function setTitlePricing(bookId: string, data: FormData) {
  const admin = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const chapter = Number(data.get("firstPaid"));
  const price = Number(data.get("chapterCredits"));
  const amount = String(data.get("bookPrice") ?? "").trim();
  if ((chapter || price) && (!Number.isInteger(chapter) || chapter < 2 || chapter > 5000 || !Number.isInteger(price) || price < 1 || price > 500)) {
    redirect(`/admin/books?inspect=${bookId}&notice=price#inspection`);
  }
  if (amount && (!/^\d{1,4}(?:\.\d{1,2})?$/.test(amount) || Number(amount) < 1)) {
    redirect(`/admin/books?inspect=${bookId}&notice=price#inspection`);
  }
  await prisma.$transaction(async (db) => {
    const book = await db.fictionBook.findUniqueOrThrow({ where: { id: bookId }, include: { product: true } });
    if (amount && !book.ebook) return;
    await db.fictionBook.update({ where: { id: bookId }, data: { firstPaidChapter: chapter || null, chapterCredits: price || null } });
    if (amount) {
      const values = { type: ProductType.FICTION_BOOK, title: book.title, description: book.blurb, priceAud: amount,
        gstMode: GstMode.INCLUSIVE, status: "ACTIVE" as const };
      await db.product.upsert({ where: { fictionBookId: bookId }, create: { ...values, fictionBookId: bookId }, update: values });
    } else if (book.product) {
      await db.product.update({ where: { id: book.product.id }, data: { status: "DRAFT" } });
    }
    await db.auditLog.create({ data: { actorUserId: admin.id, action: "FICTION_TITLE_PRICING", entityType: "book", entityId: bookId, metadata: { chapter, price, amount } } });
  });
  revalidatePath("/admin/books");
  revalidatePath("/books", "layout");
}

export async function requestFictionRefund(orderId: string, data: FormData) {
  const user = await requireUser();
  checkLimit(user.id, "refund", 4);
  const reason = String(data.get("reason") ?? "").trim();
  if (!reason || reason.length > 1200) return;
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId: user.id, status: "PAID", items: { some: { productTypeSnapshot: { in: ["FICTION_BOOK", "FICTION_CREDITS"] } } } },
    select: { id: true },
  });
  if (!order) notFound();
  await prisma.fictionRefundRequest.upsert({ where: { orderId }, create: { orderId, userId: user.id, reason }, update: {} });
  revalidatePath("/books/library");
  revalidatePath("/admin/books");
}

export async function resolveFictionRefund(orderId: string, data: FormData) {
  const admin = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const decision = data.get("decision");
  if (decision !== "refund" && decision !== "decline") return;
  const reference = String(data.get("reference") ?? "").trim();
  if (!reference || reference.length > 300) return;
  const result = await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const request = await db.fictionRefundRequest.findUnique({ where: { orderId } });
    if (!request || request.resolvedAt) return "resolved";
    if (decision === "refund") {
      const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, payment: true } });
      const item = order.items[0];
      if (!order.payment || order.status !== "PAID" || !item || order.items.length !== 1) return "unavailable";
      if (item.productTypeSnapshot === "FICTION_CREDITS" && item.fictionCreditsSnapshot) {
        const debit = await appendCredits(db, order.userId, `refund:${item.id}`, -item.fictionCreditsSnapshot);
        if (debit === "insufficient") return "spent";
      } else if (item.productTypeSnapshot === "FICTION_BOOK") {
        await db.fictionBookAccess.updateMany({ where: { sourceItemId: item.id }, data: { revokedAt: new Date() } });
        const earned = await db.fictionEarning.findUnique({ where: { id: `book:${item.id}` } });
        if (earned) await db.fictionEarning.upsert({
          where: { id: `refund:${item.id}` }, update: {},
          create: { id: `refund:${item.id}`, authorId: earned.authorId, cents: -earned.cents },
        });
      } else return "unavailable";
      await db.refund.create({ data: {
        paymentId: order.payment.id, amountAud: order.totalAud, reason: `${request.reason}\nReference: ${reference}`,
        processedByAdminId: admin.id, revokeAccess: true,
      } });
      await db.payment.update({ where: { id: order.payment.id }, data: { status: "REFUNDED" } });
      await db.order.update({ where: { id: order.id }, data: { status: "REFUNDED" } });
    }
    await db.fictionRefundRequest.update({ where: { orderId }, data: { resolvedAt: new Date(), decision: decision === "refund" ? "REFUNDED" : "DECLINED" } });
    await db.auditLog.create({ data: { actorUserId: admin.id, action: "FICTION_REFUND_REVIEW", entityType: "order", entityId: orderId, metadata: { decision, reference } } });
    return "resolved";
  });
  if (result !== "resolved") redirect(`/admin/books?notice=${result}#refunds`);
  revalidatePath("/admin/books");
  revalidatePath("/books", "layout");
}

export async function recordFictionPayout(authorId: string, data: FormData) {
  const admin = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const reference = String(data.get("reference") ?? "").trim();
  const month = new Date().toLocaleDateString("sv-SE", { timeZone: "Australia/Perth", year: "numeric", month: "2-digit" }).slice(0, 7);
  if (!reference || reference.length > 300) return;
  await prisma.$transaction(async (db) => {
    if (!(await fictionSettings(db))?.payoutsEnabled) return;
    await db.$queryRaw`SELECT "userId" FROM "FictionAuthor" WHERE "userId" = ${authorId} FOR UPDATE`;
    if (await db.fictionPayout.findUnique({ where: { authorId_month: { authorId, month } } })) return;
    const [earnings, payouts] = await Promise.all([
      db.fictionEarning.aggregate({ where: { authorId }, _sum: { cents: true } }),
      db.fictionPayout.aggregate({ where: { authorId }, _sum: { cents: true } }),
    ]);
    const cents = (earnings._sum.cents ?? 0) - (payouts._sum.cents ?? 0);
    if (cents < 5000) return;
    await db.fictionPayout.create({ data: { authorId, month, cents, reference } });
    await db.auditLog.create({ data: { actorUserId: admin.id, action: "FICTION_PAYOUT_RECORDED", entityType: "author", entityId: authorId, metadata: { month, cents } } });
  });
  revalidatePath("/admin/books");
  revalidatePath("/dashboard/author");
}

export async function createFictionCoupon(bookId: string, data: FormData) {
  const admin = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const code = String(data.get("code") ?? "").trim().toUpperCase();
  const type = data.get("type");
  const value = Number(data.get("value"));
  const usageLimit = Number(data.get("limit") || 0);
  const date = String(data.get("expires") ?? "");
  const expiresAt = date ? new Date(`${date}T23:59:59+08:00`) : undefined;
  const badInput = !/^[A-Z0-9_-]{3,50}$/.test(code) || (type !== "PERCENTAGE" && type !== "FIXED_AUD") ||
    !Number.isFinite(value) || value <= 0 || value > (type === "PERCENTAGE" ? 99 : 9999) ||
    !Number.isInteger(usageLimit) || usageLimit < 0 || (expiresAt && !Number.isFinite(expiresAt.getTime()));
  const location = `/admin/books?inspect=${bookId}`;
  if (badInput) redirect(`${location}&notice=coupon#inspection`);
  const product = await prisma.product.findUnique({ where: { fictionBookId: bookId }, select: { id: true } });
  if (!product) notFound();
  const result = await prisma.$transaction(async (db) => {
    const created = await db.coupon.createMany({
      data: { code, productId: product.id, type, value, usageLimit: usageLimit || null, expiresAt },
      skipDuplicates: true,
    });
    if (!created.count) return false;
    await db.auditLog.create({ data: { actorUserId: admin.id, action: "FICTION_COUPON_CREATED", entityType: "book", entityId: bookId, metadata: { code } } });
    return true;
  });
  redirect(`${location}&notice=${result ? "couponSaved" : "coupon"}#inspection`);
}
