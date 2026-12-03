import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { bookScopeFor } from "@/lib/fiction/access";
import { alertExists, chapterAlerts, unreadAlertCount } from "@/lib/fiction/alerts";
import { removeFromShelf, setShelfState, writeProgress } from "@/lib/fiction/core";
import { bookSummaryMap, coverUrl } from "./books";
import { publicOrigin } from "./config";
import type { MobileContext } from "./context";
import { ApiError } from "./errors";
import { readCursor, signCursor } from "./jwt";
import { MINUTE, limit } from "./limits";
import { openBook } from "./reader";

const LIBRARY_PAGE = 50;

/** The reader's own clock, used so the newest write wins when an offline queue is replayed. Never trusted more than a day ahead. */
export function clientTime(req: Request, fallback?: unknown): Date | undefined {
  const raw = req.headers.get("x-eie-client-time") ?? (typeof fallback === "string" ? fallback : null);
  if (!raw) return undefined;
  const at = new Date(raw);
  if (Number.isNaN(at.getTime()) || at.getTime() > Date.now() + 86_400_000) throw new ApiError("validation_failed", undefined, { details: { clientTime: "Use an ISO 8601 time that is not in the future." } });
  return at;
}

async function unreadCounts(userId: string, bookIds: string[]) {
  if (!bookIds.length) return new Map<string, number>();
  const rows = await prisma.$queryRaw<{ bookId: string; unread: bigint }[]>`
    SELECT s."bookId", COUNT(c.id) AS unread
    FROM "FictionShelf" s
    JOIN "FictionChapter" c ON c."bookId" = s."bookId" AND NOT c.hidden AND c."releaseAt" <= CURRENT_TIMESTAMP
      AND (CASE WHEN s."lastPosition" IS NOT NULL THEN c.position > s."lastPosition"
                WHEN s.following AND s."followedAt" IS NOT NULL THEN c."releaseAt" >= s."followedAt"
                ELSE false END)
    WHERE s."userId" = ${userId} AND s."bookId" IN (${Prisma.join(bookIds)})
    GROUP BY s."bookId"`;
  return new Map(rows.map((row) => [row.bookId, Number(row.unread)]));
}

async function libraryRows(ctx: MobileContext, tab: "reading" | "following" | "saved", skip: number, take: number) {
  const userId = ctx.user!.id;
  const where: Prisma.FictionShelfWhereInput = {
    userId,
    ...(tab === "reading" ? { lastPosition: { not: null } } : tab === "following" ? { following: true } : { saved: true }),
    book: { ...bookScopeFor(ctx.viewer.user), ...(ctx.viewer.adult ? {} : { mature: false }) },
  };
  const rows = await prisma.fictionShelf.findMany({ where, orderBy: [{ seenAt: "desc" }, { bookId: "asc" }], skip, take, select: { bookId: true, following: true, saved: true, lastPosition: true, lastOffset: true, seenAt: true } });
  const summaries = await bookSummaryMap(rows.map((row) => row.bookId), publicOrigin(ctx.req));
  const unread = await unreadCounts(userId, rows.map((row) => row.bookId));
  return rows.flatMap((row) => {
    const book = summaries.get(row.bookId);
    if (!book) return [];
    return [{
      book, following: row.following, saved: row.saved,
      progress: row.lastPosition != null ? { position: row.lastPosition, offset: row.lastOffset ?? 0, updatedAt: row.seenAt.toISOString() } : null,
      unreadChapters: unread.get(row.bookId) ?? 0, lastChapterAt: book.lastChapterAt,
    }];
  });
}

export async function libraryPage(ctx: MobileContext) {
  const user = ctx.user!;
  const tab = ctx.url.searchParams.get("tab") ?? "reading";
  if (tab !== "reading" && tab !== "following" && tab !== "saved") throw new ApiError("bad_request");
  const scope = `library:${tab}:${user.id}:${ctx.viewer.adult}`;
  const cursor = ctx.url.searchParams.get("cursor");
  let skip = 0;
  if (cursor) {
    const value = readCursor(cursor, scope);
    if (value === null) throw new ApiError("bad_request");
    skip = value;
  }
  const items = await libraryRows(ctx, tab, skip, LIBRARY_PAGE + 1);
  const page = items.slice(0, LIBRARY_PAGE);
  return { items: page, nextCursor: items.length > LIBRARY_PAGE ? signCursor({ s: scope, o: skip + LIBRARY_PAGE }) : null };
}

/** The signed-in parts of the Home screen. */
export async function homeLibrary(ctx: MobileContext) {
  const reading = await libraryRows(ctx, "reading", 0, 12);
  const following = await libraryRows(ctx, "following", 0, 40);
  const updates = following.filter((row) => row.unreadChapters > 0).sort((a, b) => (b.lastChapterAt ?? "").localeCompare(a.lastChapterAt ?? "")).slice(0, 12).map((row) => row.book);
  return { reading, updates };
}

const shelfSchema = z.object({ following: z.boolean().optional(), saved: z.boolean().optional() }).strict()
  .refine((value) => value.following !== undefined || value.saved !== undefined, { message: "Send following, saved or both." });
export const shelfBody = shelfSchema;

export async function putShelf(ctx: MobileContext, slug: string, body: z.infer<typeof shelfSchema>) {
  const user = ctx.user!;
  limit(`fiction:shelf:${user.id}`, 30, MINUTE);
  const at = clientTime(ctx.req);
  const book = await openBook(ctx, slug);
  return setShelfState(user.id, book.id, body, at);
}

export async function deleteShelf(ctx: MobileContext, slug: string) {
  const user = ctx.user!;
  limit(`fiction:shelf:${user.id}`, 30, MINUTE);
  const at = clientTime(ctx.req);
  const book = await openBook(ctx, slug);
  await removeFromShelf(user.id, book.id, at);
}

export const progressBody = z.object({ position: z.number().int().min(1), offset: z.number().int(), clientTime: z.string() }).strict();

export async function putProgress(ctx: MobileContext, slug: string, body: z.infer<typeof progressBody>) {
  const user = ctx.user!;
  limit(`fiction:progress:${user.id}`, 45, MINUTE);
  const at = clientTime(ctx.req, body.clientTime);
  const book = await openBook(ctx, slug);
  const stored = await writeProgress(user.id, book, body.position, body.offset, at);
  return { position: stored.position, offset: stored.offset, updatedAt: stored.updatedAt.toISOString() };
}

export const batchBody = z.object({ items: z.array(progressBody.extend({ slug: z.string().min(1).max(200) })).min(1).max(50) }).strict();

/** Offline catch-up. Each item is saved on its own; one that is refused is left out of the answer instead of failing the whole batch. */
export async function batchProgress(ctx: MobileContext, body: z.infer<typeof batchBody>) {
  const user = ctx.user!;
  limit(`fiction:progress-batch:${user.id}`, 20, MINUTE);
  const items: { slug: string; position: number; offset: number; updatedAt: string }[] = [];
  for (const item of body.items) {
    try {
      const at = clientTime(ctx.req, item.clientTime);
      const book = await openBook(ctx, item.slug);
      const stored = await writeProgress(user.id, book, item.position, item.offset, at);
      items.push({ slug: item.slug, position: stored.position, offset: stored.offset, updatedAt: stored.updatedAt.toISOString() });
    } catch (error) {
      if (!(error instanceof ApiError) && !(error instanceof Error && error.name === "Error")) throw error;
      if (error instanceof ApiError && error.code === "rate_limited") throw error;
    }
  }
  return { items };
}

export async function updatesPage(ctx: MobileContext) {
  const user = ctx.user!;
  const size = Math.min(50, Math.max(1, Number(ctx.url.searchParams.get("limit") ?? 20) || 20));
  const scope = `updates:${user.id}:${ctx.mature}:${size}`;
  const cursor = ctx.url.searchParams.get("cursor");
  let page = 1;
  if (cursor) {
    const value = readCursor(cursor, scope);
    if (value === null || value < 1) throw new ApiError("bad_request");
    page = value;
  }
  const rows = await chapterAlerts(user.id, ctx.mature, page, size);
  const origin = publicOrigin(ctx.req);
  const items = rows.slice(0, size).map((row) => ({
    chapterId: row.id, bookSlug: row.slug, bookTitle: row.bookTitle, coverUrl: coverUrl(origin, { slug: row.slug, coverKey: row.coverKey ?? null }),
    position: row.position, chapterTitle: row.title, releaseAt: row.releaseAt.toISOString(), unread: row.unread,
  }));
  return { items, nextCursor: rows.length > size ? signCursor({ s: scope, o: page + 1 }) : null, unreadCount: await unreadAlertCount(user.id, ctx.mature) };
}

export async function markAllUpdatesRead(ctx: MobileContext) {
  const user = ctx.user!;
  limit(`fiction:alerts:${user.id}`, 20, MINUTE);
  await prisma.fictionShelf.updateMany({ where: { userId: user.id, following: true }, data: { alertsReadAt: new Date() } });
}

export const readOneBody = z.object({ chapterId: z.string().min(1).max(100) }).strict();

export async function markUpdateRead(ctx: MobileContext, chapterId: string) {
  const user = ctx.user!;
  limit(`fiction:alerts:${user.id}`, 60, MINUTE);
  if (!await alertExists(user.id, ctx.mature, chapterId)) throw new ApiError("not_found");
  await prisma.mobileAlertRead.upsert({ where: { userId_chapterId: { userId: user.id, chapterId } }, create: { userId: user.id, chapterId }, update: {} });
}

export const deviceBody = z.object({
  fcmToken: z.string().min(20).max(4096).optional(),
  appVersion: z.string().max(40).optional(),
  locale: z.string().max(20).optional(),
  timezone: z.string().max(60).optional(),
  pushEnabled: z.boolean().optional(),
}).strict();

export async function registerDevice(ctx: MobileContext, body: z.infer<typeof deviceBody>) {
  const user = ctx.user!;
  if (!ctx.deviceId) throw new ApiError("bad_request", "A device id is required.");
  limit(`mobile:device:${user.id}`, 30, MINUTE);
  await prisma.$transaction(async (tx) => {
    // a push token belongs to one device: if it was on another row (a reinstall, another account), take it away from there
    if (body.fcmToken) await tx.mobileDevice.updateMany({ where: { fcmToken: body.fcmToken, NOT: { userId: user.id, deviceId: ctx.deviceId! } }, data: { fcmToken: null } });
    await tx.mobileDevice.update({
      where: { userId_deviceId: { userId: user.id, deviceId: ctx.deviceId! } },
      data: { ...(body.fcmToken !== undefined ? { fcmToken: body.fcmToken } : {}), ...(body.appVersion ? { appVersion: body.appVersion } : {}), ...(body.locale ? { locale: body.locale } : {}), ...(body.timezone ? { timezone: body.timezone } : {}), ...(body.pushEnabled !== undefined ? { pushEnabled: body.pushEnabled } : {}), lastSeenAt: new Date() },
    });
  });
}

export async function unregisterDevice(ctx: MobileContext) {
  const user = ctx.user!;
  if (!ctx.deviceId) throw new ApiError("bad_request", "A device id is required.");
  await prisma.mobileDevice.updateMany({ where: { userId: user.id, deviceId: ctx.deviceId }, data: { fcmToken: null } });
}
