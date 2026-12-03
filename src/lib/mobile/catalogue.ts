import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { bookScopeFor } from "@/lib/fiction/access";
import { rankCatalogue, SORTS, type FictionFilter } from "@/lib/fiction/catalogue";
import { browseFacets, pickerLists } from "@/lib/fiction/terms";
import { CONTENT_WARNINGS } from "@/lib/fiction/taxonomy";
import { bookSummaries, seriesSlug } from "./books";
import { publicOrigin } from "./config";
import type { MobileContext } from "./context";
import { ApiError } from "./errors";
import { readCursor, signCursor } from "./jwt";
import { pageSize } from "./handler";

const STATUSES = ["ONGOING", "COMPLETE", "HIATUS"];
const FORMATS = ["serial", "ebook"];
const SERIES = ["first", "standalone", "series"];
const SORT_VALUES: string[] = SORTS.map((sort) => (sort.value === "" ? "popular" : sort.value));

type Cached<T> = { at: number; value: T };
const cache = new Map<string, Cached<unknown>>();
/** Short server-side cache (60 seconds) for the lists that every guest asks for, to spare the database. */
export async function cached<T>(key: string, load: () => Promise<T>, ttlMs = 60_000): Promise<T> {
  const hit = cache.get(key) as Cached<T> | undefined;
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}
export function clearCatalogueCache() {
  cache.clear();
}

export async function taxonomyPayload() {
  return cached("taxonomy", async () => {
    const lists = await pickerLists();
    const body = {
      genres: lists.genres.map((group) => ({ group: group.name, items: group.items })),
      tags: lists.tags.map((group) => ({ group: group.name, items: group.items })),
      contentWarnings: [...CONTENT_WARNINGS],
      sorts: SORTS.map((sort) => ({ value: sort.value === "" ? "popular" : sort.value, label: sort.label })),
    };
    const version = createHash("sha1").update(JSON.stringify(body)).digest("hex").slice(0, 12);
    return { version, ...body };
  });
}

function numberParam(url: URL, name: string, min: number, max: number) {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === "") return 0;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) throw new ApiError("bad_request");
  return value;
}

/** The same filters as the website's browse page, validated strictly. */
export function parseBookFilter(ctx: MobileContext): { filter: FictionFilter; scope: string } {
  const { url } = ctx;
  const q = (url.searchParams.get("q") ?? "").trim();
  if (q.length > 100) throw new ApiError("bad_request");
  const status = url.searchParams.get("status") ?? "";
  const format = url.searchParams.get("format") ?? "";
  const series = url.searchParams.get("series") ?? "";
  const sortRaw = url.searchParams.get("sort") ?? "popular";
  if ((status && !STATUSES.includes(status)) || (format && !FORMATS.includes(format)) || (series && !SERIES.includes(series)) || !SORT_VALUES.includes(sortRaw)) throw new ApiError("bad_request");
  const list = (name: string) => [...new Set(url.searchParams.getAll(name).map((value) => value.trim()).filter(Boolean))].slice(0, 12);
  const filter: FictionFilter = {
    keywords: q, genre: "", tag: "", format, status, excludedWarning: "",
    minWords: numberParam(url, "minWords", 0, 10_000_000), minRating: numberParam(url, "minRating", 0, 5),
    sort: sortRaw === "popular" ? "" : sortRaw, mature: ctx.mature,
    genres: list("genre"), tags: list("tag"), excludeTags: list("xtag"), series: series || undefined,
  };
  const scope = createHash("sha1").update(JSON.stringify({ ...filter, limit: url.searchParams.get("limit") ?? "" })).digest("hex");
  return { filter, scope };
}

export async function listBooks(ctx: MobileContext) {
  const size = pageSize(ctx.url);
  const { filter, scope } = parseBookFilter(ctx);
  const cursor = ctx.url.searchParams.get("cursor");
  let page = 1;
  if (cursor) {
    const next = readCursor(cursor, scope);
    if (next === null || next < 1) throw new ApiError("bad_request");
    page = next;
  }
  const { ids, total } = await rankCatalogue(filter, page, size);
  const items = await bookSummaries(ids, publicOrigin(ctx.req));
  return { items, nextCursor: page * size < total ? signCursor({ s: scope, o: page + 1 }) : null, total };
}

export async function facets(ctx: MobileContext) {
  const wantsMature = ctx.url.searchParams.get("mature") !== "0";
  const mature = ctx.mature && wantsMature;
  return cached(`facets:${mature}`, () => browseFacets(mature));
}

export async function home(ctx: MobileContext, library: (ctx: MobileContext) => Promise<{ reading: unknown[]; updates: unknown[] }>) {
  const origin = publicOrigin(ctx.req);
  const shelves = await cached(`home:${ctx.mature}:${origin}`, async () => {
    const pick = async (sort: string) => bookSummaries((await rankCatalogue({ keywords: "", genre: "", tag: "", format: "", status: "", excludedWarning: "", minWords: 0, minRating: 0, sort, mature: ctx.mature }, 1, 12)).ids, origin);
    const [popular, newReleases, topRated, genres] = await Promise.all([pick(""), pick("new"), pick("top"), browseFacets(ctx.mature)]);
    return { popular, newReleases, topRated, genres: genres.genres.slice(0, 20) };
  });
  const mine = ctx.user ? await library(ctx) : { reading: [], updates: [] };
  return { continueReading: mine.reading, newUpdates: mine.updates, ...shelves };
}

export async function seriesPage(ctx: MobileContext, authorId: string, slug: string) {
  const rows = await prisma.fictionBook.findMany({
    where: { ...bookScopeFor(ctx.viewer.user), authorId, seriesName: { not: null }, ...(ctx.viewer.adult ? {} : { mature: false }) },
    orderBy: [{ seriesOrder: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    select: { id: true, seriesName: true, seriesOrder: true, genre: true, genres: true, author: { select: { penName: true } } },
  });
  const books = rows.filter((row) => row.seriesName && seriesSlug(row.seriesName) === slug);
  if (!books.length) throw new ApiError("not_found");
  const items = await bookSummaries(books.map((row) => row.id), publicOrigin(ctx.req));
  const orders = books.map((row) => row.seriesOrder).filter((value): value is number => value !== null);
  const missing: number[] = [];
  for (let n = 1; n <= (orders.length ? Math.max(...orders) : 0); n += 1) if (!orders.includes(n)) missing.push(n);
  return {
    name: books[0].seriesName,
    authorPenName: books[0].author.penName,
    totalWords: items.reduce((sum, item) => sum + item.words, 0),
    totalChapters: items.reduce((sum, item) => sum + item.chapterCount, 0),
    genres: [...new Set(books.flatMap((row) => [row.genre, ...row.genres]))],
    books: items,
    missingNumbers: missing,
  };
}

export async function authorPage(ctx: MobileContext, authorId: string) {
  const author = await prisma.fictionAuthor.findFirst({ where: { userId: authorId, approval: "APPROVED", user: { accountStatus: "ACTIVE" } }, select: { penName: true, bio: true } });
  if (!author) throw new ApiError("not_found");
  const rows = await prisma.fictionBook.findMany({
    where: { ...bookScopeFor(ctx.viewer.user), authorId, ...(ctx.viewer.adult ? {} : { mature: false }) },
    orderBy: [{ createdAt: "desc" }], select: { id: true }, take: 200,
  });
  return { penName: author.penName, bio: author.bio, books: await bookSummaries(rows.map((row) => row.id), publicOrigin(ctx.req)) };
}
