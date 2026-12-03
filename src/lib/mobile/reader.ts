import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { accessibleBookFor, releasedChapters } from "@/lib/fiction/access";
import { displayName, readableChapter } from "@/lib/fiction/core";
import { chapterMeta, lockedPositions, type BookRow } from "./books";
import { mobileEnv } from "./config";
import type { MobileContext } from "./context";
import { ApiError } from "./errors";
import { readCursor, signCursor } from "./jwt";
import { consume, HOUR } from "./limits";

/** The book as this reader sees it, or a 404 that never says why (hidden, unapproved, 18+, invitation-only all look the same). */
export async function openBook(ctx: MobileContext, slug: string): Promise<BookRow> {
  const book = await accessibleBookFor(ctx.viewer, slug);
  if (!book) throw await withdrawalOrNotFound(ctx, slug);
  return book;
}

/**
 * A device that really downloaded something from a book that has since been taken down is told so explicitly (book_withdrawn / chapter_withdrawn),
 * which is the only thing that lets the app delete its retained copy. Everyone else gets a plain 404.
 */
async function withdrawalOrNotFound(ctx: MobileContext, slug: string, position?: number): Promise<ApiError> {
  if (!ctx.deviceId) return new ApiError("not_found");
  const book = await prisma.fictionBook.findUnique({ where: { slug }, select: { id: true, approval: true } });
  if (!book) return new ApiError("not_found");
  const acquired = await prisma.mobileDownload.findFirst({ where: { deviceId: ctx.deviceId, bookId: book.id, ...(position ? { position } : {}) }, select: { chapterId: true } });
  if (!acquired) return new ApiError("not_found");
  if (book.approval === "SUSPENDED" || book.approval === "REJECTED") return new ApiError("book_withdrawn");
  return new ApiError("not_found");
}

export async function listChapters(ctx: MobileContext, slug: string) {
  const book = await openBook(ctx, slug);
  const limit = Number(ctx.url.searchParams.get("limit") ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new ApiError("bad_request");
  const order = ctx.url.searchParams.get("order") ?? "asc";
  if (order !== "asc" && order !== "desc") throw new ApiError("bad_request");
  const scope = `chapters:${book.id}:${order}:${limit}:${ctx.user?.id ?? "guest"}`;
  const cursor = ctx.url.searchParams.get("cursor");
  let skip = 0;
  if (cursor) {
    const value = readCursor(cursor, scope);
    if (value === null) throw new ApiError("bad_request");
    skip = value;
  }
  const where = { ...releasedChapters(), bookId: book.id };
  const [rows, total, all] = await Promise.all([
    prisma.fictionChapter.findMany({ where, orderBy: { position: order }, skip, take: limit, select: { id: true, position: true, title: true, part: true, wordCount: true, releaseAt: true } }),
    prisma.fictionChapter.count({ where }),
    book.firstPaidChapter === null ? Promise.resolve([]) : prisma.fictionChapter.findMany({ where: { ...where, position: { gte: book.firstPaidChapter } }, select: { id: true, position: true } }),
  ]);
  const { locked } = await lockedPositions(ctx.user?.id, book, all);
  return { items: rows.map((row) => chapterMeta(row, locked.has(row.position))), nextCursor: skip + rows.length < total ? signCursor({ s: scope, o: skip + rows.length }) : null, total };
}

async function neighbours(bookId: string, position: number, book: BookRow, userId: string | undefined) {
  const where = { ...releasedChapters(), bookId };
  const [prev, next] = await Promise.all([
    prisma.fictionChapter.findFirst({ where: { ...where, position: { lt: position } }, orderBy: { position: "desc" }, select: { id: true, position: true, title: true } }),
    prisma.fictionChapter.findFirst({ where: { ...where, position: { gt: position } }, orderBy: { position: "asc" }, select: { id: true, position: true, title: true } }),
  ]);
  const { locked } = await lockedPositions(userId, book, next ? [next] : []);
  return {
    prev: prev ? { position: prev.position, title: prev.title } : null,
    next: next ? { position: next.position, title: next.title, locked: locked.has(next.position) } : null,
  };
}

export async function getChapter(ctx: MobileContext, slug: string, position: number) {
  const book = await openBook(ctx, slug);
  const chapter = await prisma.fictionChapter.findFirst({ where: { bookId: book.id, position } });
  if (!chapter || chapter.hidden || !chapter.releaseAt || chapter.releaseAt > new Date()) {
    if (ctx.deviceId && chapter?.hidden) {
      const had = await prisma.mobileDownload.findUnique({ where: { deviceId_chapterId: { deviceId: ctx.deviceId, chapterId: chapter.id } } });
      if (had) throw new ApiError("chapter_withdrawn");
    }
    throw new ApiError("not_found");
  }
  await readableChapter(ctx.user?.id, book, position); // throws chapter_locked with no text
  const { prev, next } = await neighbours(book.id, position, book, ctx.user?.id);
  return {
    chapter,
    body: {
      bookSlug: book.slug, position: chapter.position, title: chapter.title, part: chapter.part, body: chapter.body, wordCount: chapter.wordCount,
      releaseAt: chapter.releaseAt.toISOString(), updatedAt: chapter.updatedAt.toISOString(), prev, next,
    },
  };
}

/** Counts one read per reader, chapter and day. Guests are counted by a salted daily hash of the device id, never by address. */
export async function recordMobileRead(ctx: MobileContext, bookId: string, position: number) {
  const day = new Date().toISOString().slice(0, 10);
  const salt = process.env.MOBILE_JWT_SECRET ?? "eie-mobile";
  const visitor = ctx.user?.id ?? `app-${createHash("sha256").update(`${salt}|${day}|${ctx.deviceId ?? ctx.ip}`).digest("hex").slice(0, 24)}`;
  await prisma.fictionRead.createMany({ data: [{ bookId, position, visitor, userId: ctx.user?.id ?? null, day: new Date(`${day}T00:00:00.000Z`) }], skipDuplicates: true }).catch(() => undefined);
}

export async function bulkChapters(ctx: MobileContext, slug: string) {
  if (!ctx.prefetch) throw new ApiError("bad_request", "Bulk downloads must be sent as background requests.");
  if (!ctx.deviceId) throw new ApiError("bad_request", "A device id is required.");
  if (!mobileEnv().offlineDownloads) throw new ApiError("downloads_not_permitted");
  const from = Number(ctx.url.searchParams.get("from"));
  const to = Number(ctx.url.searchParams.get("to"));
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to - from >= 50) throw new ApiError("bad_request");
  const book = await openBook(ctx, slug);
  const rows = await prisma.fictionChapter.findMany({ where: { ...releasedChapters(), bookId: book.id, position: { gte: from, lte: to } }, orderBy: { position: "asc" } });
  const budget = consume(`mobile:bulk:${ctx.deviceId}`, 300, HOUR, rows.length);
  if (!budget.allowed) throw new ApiError("rate_limited", undefined, { retryAfterSeconds: budget.retryAfterSeconds });
  const { locked } = await lockedPositions(ctx.user?.id, book, rows);
  const open = rows.filter((row) => !locked.has(row.position));
  if (open.length) {
    await prisma.mobileDownload.createMany({ data: open.map((row) => ({ deviceId: ctx.deviceId!, chapterId: row.id, bookId: book.id, position: row.position, userId: ctx.user?.id ?? null })), skipDuplicates: true });
  }
  const neighbourMap = await Promise.all(open.map((row) => neighbours(book.id, row.position, book, ctx.user?.id)));
  return {
    items: open.map((chapter, index) => ({
      bookSlug: book.slug, position: chapter.position, title: chapter.title, part: chapter.part, body: chapter.body, wordCount: chapter.wordCount,
      releaseAt: chapter.releaseAt!.toISOString(), updatedAt: chapter.updatedAt.toISOString(), prev: neighbourMap[index].prev, next: neighbourMap[index].next,
    })),
    skippedLocked: [...locked].sort((a, b) => a - b),
  };
}

/**
 * Which of these downloaded chapters have been explicitly withdrawn. Only a device that really downloaded the chapter can learn anything
 * about it, and only a takedown counts: a suspended or rejected book, a hidden or removed chapter. Refunds, lost access and ordinary 404s never do.
 */
export async function downloadStatus(ctx: MobileContext, items: { slug: string; position: number }[]) {
  if (!ctx.deviceId) throw new ApiError("bad_request", "A device id is required.");
  const slugs = [...new Set(items.map((item) => item.slug))];
  const books = await prisma.fictionBook.findMany({ where: { slug: { in: slugs } }, select: { id: true, slug: true, approval: true } });
  const bySlug = new Map(books.map((book) => [book.slug, book]));
  const acquired = await prisma.mobileDownload.findMany({ where: { deviceId: ctx.deviceId, bookId: { in: books.map((book) => book.id) } }, select: { chapterId: true, bookId: true, position: true } });
  const chapters = await prisma.fictionChapter.findMany({ where: { id: { in: acquired.map((row) => row.chapterId) } }, select: { id: true, hidden: true } });
  const hidden = new Set(chapters.filter((chapter) => chapter.hidden).map((chapter) => chapter.id));
  const have = new Map(acquired.map((row) => [`${row.bookId}:${row.position}`, row]));
  const missing = new Set(acquired.filter((row) => !chapters.some((chapter) => chapter.id === row.chapterId)).map((row) => row.chapterId));
  const withdrawn = items.filter((item) => {
    const book = bySlug.get(item.slug);
    const row = book ? have.get(`${book.id}:${item.position}`) : undefined;
    if (!book || !row) return false;
    return book.approval === "SUSPENDED" || book.approval === "REJECTED" || hidden.has(row.chapterId) || missing.has(row.chapterId);
  });
  return { withdrawn };
}

export async function listComments(ctx: MobileContext, slug: string, position: number) {
  const book = await openBook(ctx, slug);
  const chapter = await readableChapter(ctx.user?.id, book, position);
  const limit = Number(ctx.url.searchParams.get("limit") ?? 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new ApiError("bad_request");
  const scope = `comments:${chapter.id}:${limit}`;
  const cursor = ctx.url.searchParams.get("cursor");
  let skip = 0;
  if (cursor) {
    const value = readCursor(cursor, scope);
    if (value === null) throw new ApiError("bad_request");
    skip = value;
  }
  const rows = await prisma.fictionComment.findMany({
    where: { chapterId: chapter.id, hidden: false }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip, take: limit + 1,
    include: { user: { select: { firstName: true, lastName: true } } },
  });
  const page = rows.slice(0, limit);
  return {
    items: page.map((row) => ({ id: row.id, displayName: displayName(row.user), body: row.body, createdAt: row.createdAt.toISOString() })),
    nextCursor: rows.length > limit ? signCursor({ s: scope, o: skip + limit }) : null,
  };
}
