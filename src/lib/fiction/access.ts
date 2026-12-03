import { cookies } from "next/headers";
import type { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getActiveSessionUser } from "@/lib/session";
import { bookEntitlement, chapterPrice, fictionCapabilities, fictionSettings } from "./commerce";

export const matureCookie = "eie-fiction-adult";
/** Books everyone can see. Invitation-only books are never in this filter. */
export const publicBook = {
  approval: "APPROVED",
  visibility: "PUBLIC",
  author: { approval: "APPROVED", user: { accountStatus: "ACTIVE" } },
} satisfies Prisma.FictionBookWhereInput;

const baseApproved = {
  approval: "APPROVED",
  author: { approval: "APPROVED", user: { accountStatus: "ACTIVE" } },
} satisfies Prisma.FictionBookWhereInput;

/** The reader as the server sees them: an account (or none) and whether 18+ titles may be shown. Cookie sessions and mobile bearer tokens both resolve to this. */
export type FictionViewer = {
  user: { id: string; role: Role; email: string; emailVerifiedAt: Date | null } | null;
  adult: boolean;
};

/** The books a given reader may open. Pure: no cookies, no headers. */
export function bookScopeFor(user: FictionViewer["user"]): Prisma.FictionBookWhereInput {
  if (user && (user.role === "ADMIN" || user.role === "SUPER_ADMIN")) return baseApproved;
  if (user?.emailVerifiedAt) {
    return { ...baseApproved, AND: [{ OR: [{ visibility: "PUBLIC" }, { invites: { some: { email: user.email.trim().toLowerCase(), revokedAt: null } } }] }] };
  }
  return publicBook;
}

/**
 * The books THIS reader may open: every public book, plus invitation-only books they were invited to
 * (matched on their verified email address), plus everything for administrators. Decided on the server.
 */
export async function viewerBookScope(): Promise<Prisma.FictionBookWhereInput> {
  return bookScopeFor(await getActiveSessionUser());
}

export function releasedChapters(now = new Date()) {
  return { hidden: false, releaseAt: { lte: now } } satisfies Prisma.FictionChapterWhereInput;
}

export async function adultConfirmed() {
  if ((await cookies()).get(matureCookie)?.value === "confirmed") return true;
  // an account that confirmed 18+ in the app has the same standing on the website
  const user = await getActiveSessionUser();
  if (!user) return false;
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { adultConfirmedAt: true } });
  return Boolean(row?.adultConfirmedAt);
}

const bookInclude = { author: { select: { userId: true, penName: true, bio: true } }, editions: { select: { format: true } } } as const;

/** The one place that decides whether a viewer can open a book. The website and the mobile API both call it. */
export async function accessibleBookFor(viewer: FictionViewer, slug: string) {
  return prisma.fictionBook.findFirst({
    where: { ...bookScopeFor(viewer.user), slug, ...(viewer.adult ? {} : { mature: false }) },
    include: bookInclude,
  });
}

export async function accessibleBook(slug: string) {
  return prisma.fictionBook.findFirst({
    where: { ...(await viewerBookScope()), slug, ...(await adultConfirmed() ? {} : { mature: false }) },
    include: bookInclude,
  });
}

export function authorUrl(authorId: string) {
  return `/books/authors/${authorId}`;
}

/** A book may carry its own public byline (a pen name) that overrides the author profile's pen name. */
export function bylineOf(book: { byline?: string | null; author: { penName: string } }) {
  return book.byline?.trim() || book.author.penName;
}

export function bylineHref(book: { byline?: string | null; author: { userId: string } }) {
  return book.byline?.trim() ? `/books/browse?q=${encodeURIComponent(book.byline.trim())}` : authorUrl(book.author.userId);
}

export function publicBookUrl(slug: string, position?: number) {
  return position === undefined ? `/books/${slug}` : `/books/${slug}/read/${position}`;
}

type PricedBook = { id: string; firstPaidChapter: number | null; chapterCredits: number | null };

// Every paid-content decision for one reader and one volume, evaluated on the server.
export async function volumeAccess(book: PricedBook, userId: string | undefined) {
  const [settings, product, entitlement] = await Promise.all([
    fictionSettings(prisma),
    prisma.product.findUnique({ where: { fictionBookId: book.id }, select: { id: true, status: true, priceAud: true } }),
    userId ? bookEntitlement(prisma, userId, book.id) : null,
  ]);
  const capabilities = fictionCapabilities(settings);
  const offer = capabilities.bookOffers && product?.status === "ACTIVE" ? product : null;
  const entitled = Boolean(entitlement);
  const paidChapters = capabilities.locks && book.firstPaidChapter !== null && (book.chapterCredits ?? 0) > 0;
  return {
    locks: capabilities.locks,
    canUnlock: capabilities.unlock,
    credits: capabilities.credits,
    canPurchase: capabilities.books,
    offer,
    entitled,
    // A downloadable edition contains every chapter, so it is restricted whenever any
    // chapter is paid or the whole volume is on sale, unless the reader owns the volume.
    downloadsRestricted: !entitled && (Boolean(offer) || paidChapters),
  };
}

export async function canReadChapter(userId: string, book: PricedBook, chapter: { id: string; position: number }) {
  const access = await volumeAccess(book, userId);
  if (!access.locks || !chapterPrice(book, chapter.position) || access.entitled) return true;
  return Boolean(await prisma.fictionUnlock.findUnique({
    where: { userId_chapterId: { userId, chapterId: chapter.id } }, select: { userId: true },
  }));
}
