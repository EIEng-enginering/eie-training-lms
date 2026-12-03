import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { bookScopeFor, bylineOf, type FictionViewer, volumeAccess } from "@/lib/fiction/access";
import { chapterPrice } from "@/lib/fiction/commerce";
import { seriesAnchor } from "@/lib/fiction/series";
import { mobileEnv } from "./config";
import type { MobileContext } from "./context";

export type BookRow = Prisma.FictionBookGetPayload<{ include: { author: { select: { userId: true; penName: true; bio: true } } } }>;

export type BookSummary = {
  slug: string; title: string; byline: string; coverUrl: string | null; genre: string; genres: string[]; tags: string[]; status: string;
  format: { serial: boolean; ebook: boolean };
  series: { name: string; order: number | null; authorId: string; slug: string } | null;
  authorId: string; words: number; chapterCount: number; rating: { average: number | null; count: number };
  lastChapterAt: string | null; mature: boolean; blurbSnippet: string;
};
export const seriesSlug = (name: string) => seriesAnchor(name).slice("series-".length);

export function coverUrl(origin: string, book: { slug: string; coverKey: string | null }) {
  if (!book.coverKey) return null;
  const version = createHash("sha1").update(book.coverKey).digest("hex").slice(0, 8);
  return `${origin}/api/mobile/v1/books/${book.slug}/cover?v=${version}&w=300`;
}

function snippet(blurb: string) {
  const text = blurb.replace(/\s+/g, " ").trim();
  return text.length > 180 ? `${text.slice(0, 177).trimEnd()}…` : text;
}

/** One query each for chapter totals and ratings, however many books are listed. */
export async function bookSummaryMap(ids: string[], origin: string) {
  if (!ids.length) return new Map<string, BookSummary>();
  const [books, stats, ratings] = await Promise.all([
    prisma.fictionBook.findMany({ where: { id: { in: ids } }, include: { author: { select: { userId: true, penName: true, bio: true } } } }),
    prisma.$queryRaw<{ bookId: string; words: bigint; chapters: bigint; latest: Date | null }[]>`
      SELECT c."bookId", COALESCE(SUM(c."wordCount"), 0) AS words, COUNT(*) AS chapters, MAX(c."releaseAt") AS latest
      FROM "FictionChapter" c
      WHERE c."bookId" IN (${Prisma.join(ids)}) AND NOT c.hidden AND c."releaseAt" <= CURRENT_TIMESTAMP GROUP BY c."bookId"`,
    prisma.fictionReview.groupBy({ by: ["bookId"], where: { bookId: { in: ids }, hidden: false }, _avg: { overall: true }, _count: true }),
  ]);
  const byId = new Map(books.map((book) => [book.id, book]));
  const stat = new Map(stats.map((row) => [row.bookId, row]));
  const rating = new Map(ratings.map((row) => [row.bookId, row]));
  const out = new Map<string, BookSummary>();
  for (const id of ids) {
    const book = byId.get(id);
    if (!book) continue;
    const s = stat.get(id);
    const r = rating.get(id);
    out.set(id, {
      slug: book.slug,
      title: book.title,
      byline: bylineOf(book),
      coverUrl: coverUrl(origin, book),
      genre: book.genre,
      genres: book.genres,
      tags: book.tags,
      status: book.status,
      format: { serial: book.serial, ebook: book.ebook },
      series: book.seriesName ? { name: book.seriesName, order: book.seriesOrder, authorId: book.authorId, slug: seriesSlug(book.seriesName) } : null,
      authorId: book.authorId,
      words: Number(s?.words ?? 0),
      chapterCount: Number(s?.chapters ?? 0),
      rating: { average: r?._avg.overall != null ? Math.round(r._avg.overall * 10) / 10 : null, count: r?._count ?? 0 },
      lastChapterAt: s?.latest ? s.latest.toISOString() : null,
      mature: book.mature,
      blurbSnippet: snippet(book.blurb),
    });
  }
  return out;
}

/** Summaries in the order of the ids; ids that cannot be found are left out. */
export async function bookSummaries(ids: string[], origin: string) {
  const map = await bookSummaryMap(ids, origin);
  return ids.flatMap((id) => { const value = map.get(id); return value ? [value] : []; });
}

/** Which chapters of this book need payment the reader has not made. Everything is open unless the site's paid features are switched on. */
export async function lockedPositions(userId: string | undefined, book: BookRow, chapters: { id: string; position: number }[]) {
  const access = await volumeAccess(book, userId);
  const locked = new Set<number>();
  if (!access.locks || access.entitled || book.firstPaidChapter === null) return { access, locked };
  const paid = chapters.filter((chapter) => chapterPrice(book, chapter.position) > 0);
  if (!paid.length) return { access, locked };
  const unlocked = userId
    ? new Set((await prisma.fictionUnlock.findMany({ where: { userId, chapterId: { in: paid.map((chapter) => chapter.id) } }, select: { chapterId: true } })).map((row) => row.chapterId))
    : new Set<string>();
  for (const chapter of paid) if (!unlocked.has(chapter.id)) locked.add(chapter.position);
  return { access, locked };
}

export async function seriesBooks(viewer: FictionViewer, book: { authorId: string; seriesName: string | null }) {
  if (!book.seriesName) return [];
  const rows = await prisma.fictionBook.findMany({
    where: { ...bookScopeFor(viewer.user), authorId: book.authorId, seriesName: book.seriesName, ...(viewer.adult ? {} : { mature: false }) },
    orderBy: [{ seriesOrder: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    select: { slug: true, title: true, seriesOrder: true },
  });
  return rows.map((row) => ({ slug: row.slug, title: row.title, order: row.seriesOrder }));
}

export async function bookDetail(ctx: MobileContext, book: BookRow, origin: string) {
  const [summary] = await bookSummaries([book.id], origin);
  const userId = ctx.user?.id;
  const [{ access, locked }, shelf, series] = await Promise.all([
    prisma.fictionChapter.findMany({ where: { bookId: book.id, hidden: false, releaseAt: { lte: new Date() } }, select: { id: true, position: true }, orderBy: { position: "asc" } })
      .then((chapters) => lockedPositions(userId, book, chapters)),
    userId ? prisma.fictionShelf.findUnique({ where: { userId_bookId: { userId, bookId: book.id } } }) : null,
    seriesBooks(ctx.viewer, book),
  ]);
  const env = mobileEnv();
  const region = (ctx.req.headers.get("x-region") ?? "").toUpperCase();
  const webAccess = locked.size > 0 && env.lockedLink && env.lockedLinkRegions.includes(region)
    ? { url: `${origin}/books/${book.slug}`, label: "Get access on the EIE website" }
    : null;
  return {
    ...summary,
    blurb: book.blurb,
    warnings: book.warnings,
    tagsAll: book.tags,
    access: {
      entitled: access.entitled,
      hasLockedChapters: locked.size > 0,
      firstLockedPosition: locked.size ? Math.min(...locked) : null,
      invitationOnly: book.visibility === "INVITE_ONLY",
      webAccess,
    },
    myShelf: userId ? { following: Boolean(shelf?.following), saved: Boolean(shelf?.saved) } : null,
    myProgress: userId && shelf?.lastPosition != null ? { position: shelf.lastPosition, offset: shelf.lastOffset ?? 0, updatedAt: shelf.seenAt.toISOString() } : null,
    series: book.seriesName ? { name: book.seriesName, order: book.seriesOrder, authorId: book.authorId, slug: seriesSlug(book.seriesName), books: series } : null,
    updatedAt: book.updatedAt.toISOString(),
  };
}

export function chapterMeta(chapter: { position: number; title: string; part: string | null; wordCount: number; releaseAt: Date | null }, locked: boolean) {
  return { position: chapter.position, title: chapter.title, part: chapter.part, wordCount: chapter.wordCount, releaseAt: chapter.releaseAt?.toISOString() ?? null, locked };
}
