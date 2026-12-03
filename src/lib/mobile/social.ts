import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createComment, createReport, displayName, upsertReview } from "@/lib/fiction/core";
import { accessibleBookFor } from "@/lib/fiction/access";
import type { MobileContext } from "./context";
import { ApiError } from "./errors";
import { readCursor, signCursor } from "./jwt";
import { MINUTE, limit } from "./limits";
import { openBook } from "./reader";

const score = z.number().int().min(1).max(5);
export const reviewBody = z.object({ overall: score, story: score, style: score, grammar: score, characters: score, body: z.string().max(3000).optional() }).strict();
export const commentBody = z.object({ body: z.string().trim().min(1).max(2000) }).strict();
export const reportBody = z.object({
  slug: z.string().min(1).max(200),
  target: z.enum(["book", "chapter", "comment", "review"]),
  id: z.string().min(1).max(100).optional(),
  reason: z.string().trim().min(1).max(1200),
}).strict();

const reviewDto = (row: { userId: string; overall: number; story: number; style: number; grammar: number; characters: number; body: string; createdAt: Date; user: { firstName: string; lastName: string } }) => ({
  userId: row.userId, displayName: displayName(row.user), overall: row.overall, story: row.story, style: row.style, grammar: row.grammar, characters: row.characters, body: row.body, createdAt: row.createdAt.toISOString(),
});

export async function listReviews(ctx: MobileContext, slug: string) {
  const book = await openBook(ctx, slug);
  const limitSize = Number(ctx.url.searchParams.get("limit") ?? 20);
  if (!Number.isInteger(limitSize) || limitSize < 1 || limitSize > 50) throw new ApiError("bad_request");
  const scope = `reviews:${book.id}:${limitSize}`;
  const cursor = ctx.url.searchParams.get("cursor");
  let skip = 0;
  if (cursor) {
    const value = readCursor(cursor, scope);
    if (value === null) throw new ApiError("bad_request");
    skip = value;
  }
  const where = { bookId: book.id, hidden: false };
  const [aggregate, groups, rows, mine] = await Promise.all([
    prisma.fictionReview.aggregate({ where, _count: true, _avg: { overall: true, story: true, style: true, grammar: true, characters: true } }),
    prisma.fictionReview.groupBy({ by: ["overall"], where, _count: true }),
    prisma.fictionReview.findMany({ where, orderBy: [{ createdAt: "desc" }, { userId: "asc" }], skip, take: limitSize + 1, include: { user: { select: { firstName: true, lastName: true } } } }),
    ctx.user ? prisma.fictionReview.findUnique({ where: { userId_bookId: { userId: ctx.user.id, bookId: book.id } }, include: { user: { select: { firstName: true, lastName: true } } } }) : null,
  ]);
  const avg = (value: number | null) => (value === null ? null : Math.round(value * 10) / 10);
  const distribution: Record<string, number> = { "5": 0, "4": 0, "3": 0, "2": 0, "1": 0 };
  for (const group of groups) distribution[String(group.overall)] = group._count;
  return {
    summary: {
      count: aggregate._count,
      // scores a book has not earned yet are left out (not null), which is what the app's number map expects
      average: Object.fromEntries(Object.entries({ overall: avg(aggregate._avg.overall), story: avg(aggregate._avg.story), style: avg(aggregate._avg.style), grammar: avg(aggregate._avg.grammar), characters: avg(aggregate._avg.characters) }).filter(([, value]) => value !== null)),
      distribution,
    },
    items: rows.slice(0, limitSize).map(reviewDto),
    nextCursor: rows.length > limitSize ? signCursor({ s: scope, o: skip + limitSize }) : null,
    mine: mine && !mine.hidden ? reviewDto(mine) : null,
  };
}

export async function postReview(ctx: MobileContext, slug: string, body: z.infer<typeof reviewBody>) {
  const user = ctx.user!;
  limit(`fiction:review:${user.id}`, 4, MINUTE);
  const book = await openBook(ctx, slug);
  const row = await upsertReview(user.id, book.id, { ...body, body: body.body ?? "" });
  return reviewDto(row);
}

export async function postComment(ctx: MobileContext, slug: string, position: number, body: z.infer<typeof commentBody>) {
  const user = ctx.user!;
  limit(`fiction:comment:${user.id}`, 8, MINUTE);
  const book = await openBook(ctx, slug);
  const row = await createComment(user.id, book, position, body.body);
  return { id: row.id, displayName: displayName(row.user), body: row.body, createdAt: row.createdAt.toISOString() };
}

export async function report(ctx: MobileContext, body: z.infer<typeof reportBody>) {
  const user = ctx.user!;
  limit(`fiction:report:${user.id}`, 5, MINUTE);
  const book = await accessibleBookFor(ctx.viewer, body.slug);
  if (!book) throw new ApiError("not_found");
  if (body.target !== "book" && !body.id) throw new ApiError("validation_failed", undefined, { details: { id: "Say which item you are reporting." } });
  await createReport(user.id, book.id, body.target, body.id ?? book.id, body.reason);
}
