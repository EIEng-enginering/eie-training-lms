import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type FictionFilter = {
  keywords: string; genre: string; tag: string; format: string; status: string;
  excludedWarning: string; minWords: number; minRating: number; sort: string; mature: boolean;
  /** any of these genres (main or extra) */
  genres?: string[];
  /** books must have every one of these tags */
  tags?: string[];
  /** books must have none of these tags */
  excludeTags?: string[];
  /** "first" = standalone books and the first book of each series, "standalone", or "series" */
  series?: string;
};

export const SORTS = [
  { value: "", label: "Popular this week" },
  { value: "latest", label: "Latest updates" },
  { value: "new", label: "New releases" },
  { value: "top", label: "Best rated" },
  { value: "followed", label: "Most followed" },
  { value: "reads", label: "Most reads" },
  { value: "words", label: "Longest" },
  { value: "title", label: "Title A to Z" },
] as const;
export const MIN_RATINGS_TO_RANK = 3;

export async function rankCatalogue(filter: FictionFilter, page: number, pageSize: number) {
  const where = [
    Prisma.sql`b.approval = 'APPROVED' AND b.visibility = 'PUBLIC' AND a.approval = 'APPROVED' AND u."accountStatus" = 'ACTIVE'`,
  ];
  if (!filter.mature) where.push(Prisma.sql`NOT b.mature`);
  if (filter.keywords) where.push(Prisma.sql`
    (strpos(lower(b.title), lower(${filter.keywords})) > 0
    OR strpos(lower(b.blurb), lower(${filter.keywords})) > 0
    OR strpos(lower(a."penName"), lower(${filter.keywords})) > 0
    OR strpos(lower(coalesce(b.byline, '')), lower(${filter.keywords})) > 0
    OR strpos(lower(coalesce(b."seriesName", '')), lower(${filter.keywords})) > 0)`);
  const genres = [...new Set([...(filter.genres ?? []), ...(filter.genre ? [filter.genre] : [])])].slice(0, 12);
  if (genres.length) where.push(Prisma.sql`(b.genre = ANY(${genres}::text[]) OR b.genres && ${genres}::text[])`);
  const tags = [...new Set([...(filter.tags ?? []), ...(filter.tag ? [filter.tag] : [])])].slice(0, 12);
  if (tags.length) where.push(Prisma.sql`b.tags @> ${tags}::text[]`);
  const excludeTags = (filter.excludeTags ?? []).slice(0, 20);
  if (excludeTags.length) where.push(Prisma.sql`NOT (b.tags && ${excludeTags}::text[])`);
  if (filter.excludedWarning) where.push(Prisma.sql`NOT (${filter.excludedWarning} = ANY(b.warnings))`);
  if (filter.format === "ebook") where.push(Prisma.sql`b.ebook`);
  if (filter.format === "serial") where.push(Prisma.sql`b.serial`);
  if (["ONGOING", "COMPLETE", "HIATUS"].includes(filter.status)) where.push(Prisma.sql`b.status = CAST(${filter.status} AS "FictionStatus")`);
  if (filter.series === "standalone") where.push(Prisma.sql`b."seriesName" IS NULL`);
  if (filter.series === "series") where.push(Prisma.sql`b."seriesName" IS NOT NULL`);
  if (filter.series === "first") where.push(Prisma.sql`(b."seriesName" IS NULL OR b."seriesOrder" IS NULL OR b."seriesOrder" = (
    SELECT MIN(s."seriesOrder") FROM "FictionBook" s WHERE s."authorId" = b."authorId" AND s."seriesName" = b."seriesName" AND s.approval = 'APPROVED' AND s.visibility = 'PUBLIC'))`);
  const sort = filter.sort;
  const popular = sort === "" || sort === "popular";
  const chapterStats = filter.minWords || sort === "latest" || sort === "words";
  const reviewStats = filter.minRating || sort === "top";
  const followStats = sort === "trending" || sort === "rising" || sort === "followed";
  const readStats = popular || sort === "reads";
  const since = new Date(Date.now() - (sort === "rising" ? 7 : 30) * 86_400_000);
  const readSince = new Date(Date.now() - 7 * 86_400_000);
  const rank =
    sort === "latest" ? Prisma.sql`latest DESC NULLS LAST,` :
    sort === "top" ? Prisma.sql`rating DESC NULLS LAST, review_count DESC NULLS LAST,` :
    sort === "words" ? Prisma.sql`words DESC NULLS LAST,` :
    sort === "title" ? Prisma.sql`lower(title) ASC,` :
    sort === "followed" || sort === "trending" || sort === "rising" ? Prisma.sql`followers DESC NULLS LAST,` :
    sort === "reads" ? Prisma.sql`reads_total DESC NULLS LAST,` :
    popular ? Prisma.sql`reads_week DESC NULLS LAST, followers_total DESC NULLS LAST,` : Prisma.empty;
  const rows = await prisma.$queryRaw<{ id: string | null; total: bigint }[]>`
    WITH matches AS (
      SELECT b.id, b."createdAt", b.title
        ${chapterStats ? Prisma.sql`, chapter.words, chapter.latest` : Prisma.empty}
        ${reviewStats ? Prisma.sql`, review.rating, review.review_count` : Prisma.empty}
        ${followStats ? Prisma.sql`, follow.followers` : Prisma.empty}
        ${readStats ? Prisma.sql`, reads.reads_week, reads.reads_total, library.followers_total` : Prisma.empty}
      FROM "FictionBook" b
      JOIN "FictionAuthor" a ON a."userId" = b."authorId"
      JOIN "User" u ON u.id = a."userId"
      ${chapterStats ? Prisma.sql`LEFT JOIN LATERAL (
        SELECT SUM(c."wordCount") AS words, MAX(c."releaseAt") AS latest
        FROM "FictionChapter" c WHERE c."bookId" = b.id AND NOT c.hidden AND c."releaseAt" <= CURRENT_TIMESTAMP
      ) chapter ON true` : Prisma.empty}
      ${reviewStats ? Prisma.sql`LEFT JOIN LATERAL (
        SELECT AVG(r.overall) AS rating, COUNT(*) AS review_count
        FROM "FictionReview" r WHERE r."bookId" = b.id AND NOT r.hidden
      ) review ON true` : Prisma.empty}
      ${followStats ? Prisma.sql`LEFT JOIN LATERAL (
        SELECT COUNT(*) AS followers FROM "FictionShelf" f
        WHERE f."bookId" = b.id AND f.following AND f."followedAt" >= ${since}
      ) follow ON true` : Prisma.empty}
      ${readStats ? Prisma.sql`LEFT JOIN LATERAL (
        SELECT COUNT(*) FILTER (WHERE r.day >= ${readSince}::date) AS reads_week, COUNT(*) AS reads_total
        FROM "FictionRead" r WHERE r."bookId" = b.id
      ) reads ON true
      LEFT JOIN LATERAL (
        SELECT COUNT(*) AS followers_total FROM "FictionShelf" f WHERE f."bookId" = b.id AND f.following
      ) library ON true` : Prisma.empty}
      WHERE ${Prisma.join(where, " AND ")}
        ${filter.minWords ? Prisma.sql`AND chapter.words >= ${filter.minWords}` : Prisma.empty}
        ${filter.minRating ? Prisma.sql`AND review.rating >= ${filter.minRating}` : Prisma.empty}
        ${sort === "top" ? Prisma.sql`AND review.review_count >= ${MIN_RATINGS_TO_RANK}` : Prisma.empty}
    ), selected AS (
      SELECT id, ROW_NUMBER() OVER (ORDER BY ${rank} "createdAt" DESC, id ASC) AS position FROM matches
      ORDER BY position LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    )
    SELECT s.id, totals.total FROM (SELECT COUNT(*) AS total FROM matches) totals
    LEFT JOIN selected s ON true ORDER BY s.position ASC
  `;
  return { ids: rows.flatMap(({ id }) => id ? [id] : []), total: Number(rows[0]?.total ?? 0) };
}
