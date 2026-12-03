// Plain functions (no cookies, no redirects) holding the rules for shelves, progress, reviews, comments and reports.
// The website's server actions and the mobile API both call these, so a reader gets identical behaviour on both.
import { prisma } from "@/lib/prisma";
import { canReadChapter, releasedChapters, volumeAccess } from "./access";
import { chapterPrice } from "./commerce";

export type CoreCode = "not_found" | "chapter_locked" | "validation_failed" | "community_suspended" | "progress_removed";

export class CoreError extends Error {
  constructor(public code: CoreCode, message: string, public details?: Record<string, string>) {
    super(message);
  }
}

type Book = { id: string; firstPaidChapter: number | null; chapterCredits: number | null };

/** Paid-chapter rule for a reader who may be signed out. */
export async function mayRead(userId: string | undefined, book: Book, chapter: { id: string; position: number }) {
  if (userId) return canReadChapter(userId, book, chapter);
  const access = await volumeAccess(book, undefined);
  return !(access.locks && chapterPrice(book, chapter.position));
}

/** A released, visible chapter the reader may read now. Locked is reported separately so the app can show the lock. */
export async function readableChapter(userId: string | undefined, book: Book, position: number) {
  const chapter = await prisma.fictionChapter.findFirst({ where: { ...releasedChapters(), bookId: book.id, position } });
  if (!chapter) throw new CoreError("not_found", "Not found");
  if (!await mayRead(userId, book, chapter)) throw new CoreError("chapter_locked", "This chapter is not available to you.");
  return chapter;
}

export type ShelfPatch = { following?: boolean; saved?: boolean };

/** Sets follow and save to the given values (not a toggle). `at` is the reader's own clock; an older write than the stored one is ignored. */
export async function setShelfState(userId: string, bookId: string, patch: ShelfPatch, at: Date = new Date()) {
  const key = { userId, bookId };
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const current = await tx.fictionShelf.findUnique({ where: { userId_bookId: key } });
    if (current?.shelfAt && at < current.shelfAt) return { following: current.following, saved: current.saved };
    const values: { following?: boolean; followedAt?: Date | null; saved?: boolean; shelfAt: Date; removedAt?: null } = { shelfAt: at };
    if (typeof patch.following === "boolean") {
      values.following = patch.following;
      if (patch.following && !current?.following) values.followedAt = new Date();
      if (!patch.following) values.followedAt = null;
    }
    if (typeof patch.saved === "boolean") values.saved = patch.saved;
    const row = await tx.fictionShelf.upsert({ where: { userId_bookId: key }, create: { ...key, ...values }, update: values });
    return { following: row.following, saved: row.saved };
  });
}

/** Website toggle, kept for the existing buttons. */
export async function toggleShelfState(userId: string, bookId: string, kind: "following" | "saved") {
  const key = { userId, bookId };
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const current = await tx.fictionShelf.findUnique({ where: { userId_bookId: key } });
    const values = kind === "following"
      ? { following: !current?.following, followedAt: current?.following ? null : new Date() }
      : { saved: !current?.saved };
    await tx.fictionShelf.upsert({ where: { userId_bookId: key }, create: { ...key, ...values }, update: values });
  });
}

/** Clears follow, save and progress. A tombstone is kept so a queued older progress write cannot bring the book back. */
export async function removeFromShelf(userId: string, bookId: string, at: Date = new Date()) {
  const key = { userId, bookId };
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const current = await tx.fictionShelf.findUnique({ where: { userId_bookId: key } });
    if (current?.shelfAt && at < current.shelfAt) return;
    const values = { following: false, followedAt: null, saved: false, lastPosition: null, lastOffset: null, shelfAt: at, removedAt: at };
    await tx.fictionShelf.upsert({ where: { userId_bookId: key }, create: { ...key, ...values }, update: values });
  });
}

export type StoredProgress = { position: number; offset: number; updatedAt: Date };

export function clampOffset(offset: unknown) {
  return typeof offset === "number" && Number.isFinite(offset) ? Math.max(0, Math.min(1000, Math.round(offset))) : 0;
}

/**
 * Saves where a reader is up to. The chapter must be one they may read now. With `clientTime` (mobile) the newest write wins and a write
 * that is not newer than the book's removal is refused; without it (website) the write is simply the latest.
 */
export async function writeProgress(userId: string, book: Book, position: number, offset: unknown, clientTime?: Date): Promise<StoredProgress> {
  await readableChapter(userId, book, position);
  const key = { userId, bookId: book.id };
  const lastOffset = clampOffset(offset);
  const current = await prisma.fictionShelf.findUnique({ where: { userId_bookId: key } });
  if (clientTime) {
    if (current?.removedAt && clientTime <= current.removedAt) throw new CoreError("progress_removed", "This book was removed from the library.");
    if (current?.lastPosition != null && clientTime <= current.seenAt) {
      return { position: current.lastPosition, offset: current.lastOffset ?? 0, updatedAt: current.seenAt };
    }
  }
  const seenAt = clientTime ?? new Date();
  const progress = { lastPosition: position, lastOffset, seenAt, ...(clientTime ? {} : { removedAt: null }) };
  await prisma.fictionShelf.upsert({ where: { userId_bookId: key }, create: { ...key, ...progress }, update: progress });
  return { position, offset: lastOffset, updatedAt: seenAt };
}

export async function communityAllowed(userId: string) {
  const permissions = await prisma.user.findUnique({ where: { id: userId }, select: { fictionCommunitySuspended: true } });
  if (!permissions || permissions.fictionCommunitySuspended) throw new CoreError("community_suspended", "Posting is not available on this account.");
}

export async function createComment(userId: string, book: Book, position: number, body: string) {
  await communityAllowed(userId);
  const chapter = await readableChapter(userId, book, position);
  const text = body.trim();
  if (!text || text.length > 2000) throw new CoreError("validation_failed", "Check the comment field.", { body: "Write 1 to 2000 characters." });
  return prisma.fictionComment.create({ data: { chapterId: chapter.id, userId, body: text }, include: { user: { select: { firstName: true, lastName: true } } } });
}

export type ReviewInput = { overall: number; story: number; style: number; grammar: number; characters: number; body: string };

export async function upsertReview(userId: string, bookId: string, input: ReviewInput) {
  await communityAllowed(userId);
  const key = { userId, bookId };
  const review = { ...input, body: input.body.trim() };
  if (review.body.length > 3000) throw new CoreError("validation_failed", "Check the review field.", { body: "Use at most 3000 characters." });
  return prisma.fictionReview.upsert({ where: { userId_bookId: key }, create: { ...key, ...review }, update: review, include: { user: { select: { firstName: true, lastName: true } } } });
}

export type ReportTarget = "book" | "chapter" | "comment" | "review";

export async function createReport(userId: string, bookId: string, target: ReportTarget, id: string, reason: string) {
  const text = reason.trim();
  if (!text || text.length > 1200) throw new CoreError("validation_failed", "Check the reason field.", { reason: "Write 1 to 1200 characters." });
  const visibleChapter = { ...releasedChapters(), bookId };
  if (target === "chapter" && !await prisma.fictionChapter.findFirst({ where: { ...visibleChapter, id }, select: { id: true } })) throw new CoreError("not_found", "Not found");
  if (target === "comment" && !await prisma.fictionComment.findFirst({ where: { id, hidden: false, chapter: visibleChapter }, select: { id: true } })) throw new CoreError("not_found", "Not found");
  if (target === "review" && !await prisma.fictionReview.findFirst({ where: { userId: id, bookId, hidden: false }, select: { userId: true } })) throw new CoreError("not_found", "Not found");
  await prisma.fictionReport.create({ data: {
    userId, bookId, reason: text, commentId: target === "comment" ? id : null,
    chapterId: target === "chapter" ? id : null, reviewUserId: target === "review" ? id : null,
  } });
}

/** "Sam Reader" is shown as "Sam R."; never an email address. */
export function displayName(user: { firstName: string; lastName: string }) {
  const last = user.lastName.trim();
  return `${user.firstName.trim()}${last ? ` ${last[0].toUpperCase()}.` : ""}`.trim();
}
