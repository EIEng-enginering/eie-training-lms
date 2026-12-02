import type { Prisma } from "@prisma/client";

export const fictionCommerceId = "fiction";
export const creditPacks = [
  { id: "fiction-credits-50", credits: 50, price: 5 },
  { id: "fiction-credits-150", credits: 150, price: 15 },
  { id: "fiction-credits-300", credits: 300, price: 30 },
] as const;

export function authorShareCents(netCents: number) {
  return Math.round(netCents * 0.7);
}

export function chapterPrice(book: { firstPaidChapter: number | null; chapterCredits: number | null }, position: number) {
  return book.firstPaidChapter !== null && position >= book.firstPaidChapter ? book.chapterCredits ?? 0 : 0;
}

type CommerceSettings = {
  salesEnabled: boolean; chapterLocksEnabled?: boolean; creditSalesEnabled?: boolean; bookSalesEnabled?: boolean; payoutsEnabled?: boolean;
} | null;

// Master switch plus the deployment kill switch. Kept for the shared checkout code.
export function fictionSalesEnabled(settings: { salesEnabled: boolean } | null) {
  return process.env.ENABLE_FICTION_COMMERCE === "true" && settings?.salesEnabled === true;
}

// Each paid capability is off by default and is activated separately by an administrator.
// Chapter locks only need the stored switches, so paid text stays protected even if the
// deployment disables payments. Anything that takes money also needs ENABLE_FICTION_COMMERCE.
export function fictionCapabilities(settings: CommerceSettings) {
  const payments = fictionSalesEnabled(settings);
  const master = settings?.salesEnabled === true;
  const locks = master && settings?.chapterLocksEnabled === true;
  return {
    locks,
    unlock: payments && locks,
    credits: payments && settings?.creditSalesEnabled === true,
    bookOffers: master && settings?.bookSalesEnabled === true,
    books: payments && settings?.bookSalesEnabled === true,
    payouts: settings?.payoutsEnabled === true,
  };
}

export function fictionProductPurchasable(settings: CommerceSettings, type: string) {
  const capabilities = fictionCapabilities(settings);
  return type === "FICTION_BOOK" ? capabilities.books : type === "FICTION_CREDITS" ? capabilities.credits : false;
}

export async function fictionSettings(db: Prisma.TransactionClient) {
  return db.fictionCommerce.findUnique({ where: { id: fictionCommerceId } });
}

export async function appendCredits(db: Prisma.TransactionClient, userId: string, id: string, delta: number) {
  await db.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
  await db.fictionWallet.upsert({ where: { userId }, create: { userId }, update: {} });
  await db.$queryRaw`SELECT "userId" FROM "FictionWallet" WHERE "userId" = ${userId} FOR UPDATE`;
  if (await db.fictionCreditEntry.findUnique({ where: { id } })) return "duplicate" as const;
  const result = await db.fictionWallet.updateMany({
    where: { userId, ...(delta < 0 ? { balance: { gte: -delta } } : {}) },
    data: { balance: { increment: delta } },
  });
  if (!result.count) return "insufficient" as const;
  await db.fictionCreditEntry.create({ data: { id, userId, delta } });
  return "applied" as const;
}

export async function recordEarning(db: Prisma.TransactionClient, id: string, authorId: string, netCents: number) {
  if (!(await fictionSettings(db))?.payoutsEnabled) return;
  await db.fictionEarning.upsert({ where: { id }, update: {}, create: { id, authorId, cents: authorShareCents(netCents) } });
}

export async function bookEntitlement(db: Prisma.TransactionClient, userId: string, bookId: string) {
  return db.fictionBookAccess.findFirst({ where: { userId, bookId, revokedAt: null }, select: { sourceItemId: true } });
}
