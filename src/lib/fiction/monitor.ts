import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const botPattern = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|monitor/i;

/**
 * Counts one read per reader, chapter and day. Signed-in readers are recorded by account id; anonymous readers by a
 * salted daily hash (no IP address is stored). Never throws: monitoring must not break reading.
 */
export async function recordRead(bookId: string, position: number, userId: string | undefined) {
  try {
    const list = await headers();
    const agent = list.get("user-agent") ?? "";
    if (botPattern.test(agent) || list.get("next-router-prefetch") || list.get("purpose") === "prefetch" || list.get("sec-purpose")?.includes("prefetch")) return;
    const day = new Date().toISOString().slice(0, 10);
    const address = (list.get("x-forwarded-for") ?? "").split(",")[0]?.trim() ?? "";
    const salt = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET ?? "eie-fiction";
    const visitor = userId ?? `anon-${createHash("sha256").update(`${salt}|${day}|${address}|${agent}`).digest("hex").slice(0, 24)}`;
    await prisma.fictionRead.createMany({ data: [{ bookId, position, visitor, userId: userId ?? null, day: new Date(`${day}T00:00:00.000Z`) }], skipDuplicates: true });
  } catch {
    // monitoring is best-effort
  }
}

export type MonitorFilter = { q: string; vis: "all" | "public" | "hidden"; sort: string };
export const monitorSorts = ["title", "reads7", "reads30", "readers30", "library", "followers", "rating", "series"] as const;

export type MonitorRow = {
  id: string; slug: string; title: string; byline: string; series: string; seriesOrder: number | null; genre: string;
  hidden: boolean; approval: string; coverKey: string | null; art: string | null; mature: boolean;
  reads7: number; reads30: number; readsAll: number; readers30: number; readersAll: number;
  library: number; followers: number; rating: number | null; reviews: number; invited: string[]; chapters: number;
};

export function parseMonitorFilter(raw: { q?: string; vis?: string; sort?: string }): MonitorFilter {
  const q = (raw.q ?? "").trim().slice(0, 80);
  const vis = raw.vis === "public" || raw.vis === "hidden" ? raw.vis : "all";
  const sort = (monitorSorts as readonly string[]).includes(raw.sort ?? "") ? (raw.sort as string) : "reads30";
  return { q, vis, sort };
}

export async function monitorRows(filter: MonitorFilter): Promise<MonitorRow[]> {
  const where: Prisma.FictionBookWhereInput = {
    ...(filter.vis === "public" ? { visibility: "PUBLIC" } : filter.vis === "hidden" ? { visibility: "INVITE_ONLY" } : {}),
    ...(filter.q ? { OR: [
      { title: { contains: filter.q, mode: "insensitive" } }, { seriesName: { contains: filter.q, mode: "insensitive" } },
      { byline: { contains: filter.q, mode: "insensitive" } }, { genre: { contains: filter.q, mode: "insensitive" } },
    ] } : {}),
  };
  const books = await prisma.fictionBook.findMany({
    where, orderBy: [{ title: "asc" }],
    select: { id: true, slug: true, title: true, byline: true, seriesName: true, seriesOrder: true, genre: true, visibility: true, approval: true, coverKey: true, art: true, mature: true, author: { select: { penName: true } }, _count: { select: { chapters: true } } },
  });
  const ids = books.map((book) => book.id);
  if (!ids.length) return [];
  const [reads, shelves, reviews, invites] = await Promise.all([
    prisma.$queryRaw<{ bookId: string; reads7: bigint; reads30: bigint; readsAll: bigint; readers30: bigint; readersAll: bigint }[]>`
      SELECT "bookId",
        COUNT(*) FILTER (WHERE day >= CURRENT_DATE - 6) AS "reads7",
        COUNT(*) FILTER (WHERE day >= CURRENT_DATE - 29) AS "reads30",
        COUNT(*) AS "readsAll",
        COUNT(DISTINCT visitor) FILTER (WHERE day >= CURRENT_DATE - 29) AS "readers30",
        COUNT(DISTINCT visitor) AS "readersAll"
      FROM "FictionRead" WHERE "bookId" IN (${Prisma.join(ids)}) GROUP BY "bookId"`,
    prisma.$queryRaw<{ bookId: string; library: bigint; followers: bigint }[]>`
      SELECT "bookId", COUNT(*) FILTER (WHERE saved OR "lastPosition" IS NOT NULL) AS "library", COUNT(*) FILTER (WHERE following) AS "followers"
      FROM "FictionShelf" WHERE "bookId" IN (${Prisma.join(ids)}) GROUP BY "bookId"`,
    prisma.fictionReview.groupBy({ by: ["bookId"], where: { bookId: { in: ids }, hidden: false }, _avg: { overall: true }, _count: true }),
    prisma.fictionBookInvite.findMany({ where: { bookId: { in: ids }, revokedAt: null }, select: { bookId: true, email: true }, orderBy: { email: "asc" } }),
  ]);
  const read = new Map(reads.map((row) => [row.bookId, row]));
  const shelf = new Map(shelves.map((row) => [row.bookId, row]));
  const review = new Map(reviews.map((row) => [row.bookId, row]));
  const rows: MonitorRow[] = books.map((book) => ({
    id: book.id, slug: book.slug, title: book.title, byline: book.byline ?? book.author.penName, series: book.seriesName ?? "", seriesOrder: book.seriesOrder, genre: book.genre,
    hidden: book.visibility === "INVITE_ONLY", approval: book.approval, coverKey: book.coverKey, art: book.art, mature: book.mature, chapters: book._count.chapters,
    reads7: Number(read.get(book.id)?.reads7 ?? 0), reads30: Number(read.get(book.id)?.reads30 ?? 0), readsAll: Number(read.get(book.id)?.readsAll ?? 0),
    readers30: Number(read.get(book.id)?.readers30 ?? 0), readersAll: Number(read.get(book.id)?.readersAll ?? 0),
    library: Number(shelf.get(book.id)?.library ?? 0), followers: Number(shelf.get(book.id)?.followers ?? 0),
    rating: review.get(book.id)?._avg.overall ?? null, reviews: review.get(book.id)?._count ?? 0,
    invited: invites.filter((invite) => invite.bookId === book.id).map((invite) => invite.email),
  }));
  const by: Record<string, (a: MonitorRow, b: MonitorRow) => number> = {
    title: (a, b) => a.title.localeCompare(b.title),
    series: (a, b) => (a.series || "￿").localeCompare(b.series || "￿") || (a.seriesOrder ?? 0) - (b.seriesOrder ?? 0),
    reads7: (a, b) => b.reads7 - a.reads7, reads30: (a, b) => b.reads30 - a.reads30, readers30: (a, b) => b.readers30 - a.readers30,
    library: (a, b) => b.library - a.library, followers: (a, b) => b.followers - a.followers, rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1),
  };
  return rows.sort((a, b) => by[filter.sort](a, b) || a.title.localeCompare(b.title));
}

export function monitorCsv(rows: MonitorRow[]) {
  const cell = (value: unknown) => {
    const text = String(value ?? "");
    // spreadsheet formula guard
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const head = ["Title", "Pen name", "Series", "Book number", "Genre", "Visibility", "Invited emails", "Chapters", "Reads last 7 days", "Reads last 30 days", "Reads all time", "Readers last 30 days", "Readers all time", "In a library", "Followers", "Average rating", "Reviews"];
  return [head.map(cell).join(","), ...rows.map((row) => [
    row.title, row.byline, row.series, row.seriesOrder ?? "", row.genre, row.hidden ? "Invitation only" : "Public", row.invited.join("; "), row.chapters,
    row.reads7, row.reads30, row.readsAll, row.readers30, row.readersAll, row.library, row.followers, row.rating === null ? "" : row.rating.toFixed(2), row.reviews,
  ].map(cell).join(","))].join("\r\n");
}
