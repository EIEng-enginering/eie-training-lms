import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type ChapterAlert = {
  id: string; title: string; position: number; releaseAt: Date; slug: string; bookTitle: string; unread: boolean;
};

// In-site chapter alerts: chapters released, after the reader followed the title, on titles
// that are still publicly visible. Unread means released after the reader last cleared alerts.
function alertQuery(userId: string, mature: boolean) {
  return Prisma.sql`
    FROM "FictionShelf" s
    JOIN "FictionBook" b ON b.id = s."bookId"
    JOIN "FictionAuthor" a ON a."userId" = b."authorId"
    JOIN "User" u ON u.id = a."userId"
    JOIN "FictionChapter" c ON c."bookId" = b.id
    WHERE s."userId" = ${userId} AND s.following AND s."followedAt" IS NOT NULL
      AND b.approval = 'APPROVED' AND b.visibility = 'PUBLIC' AND a.approval = 'APPROVED' AND u."accountStatus" = 'ACTIVE'
      ${mature ? Prisma.empty : Prisma.sql`AND NOT b.mature`}
      AND NOT c.hidden AND c."releaseAt" <= CURRENT_TIMESTAMP AND c."releaseAt" >= s."followedAt"`;
}

export async function chapterAlerts(userId: string, mature: boolean, page: number, pageSize: number) {
  return prisma.$queryRaw<ChapterAlert[]>`
    SELECT c.id, c.title, c.position, c."releaseAt", b.slug, b.title AS "bookTitle",
      (c."releaseAt" > COALESCE(s."alertsReadAt", s."followedAt")) AS unread
    ${alertQuery(userId, mature)}
    ORDER BY c."releaseAt" DESC, c.id ASC
    LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}`;
}

export async function unreadAlertCount(userId: string, mature: boolean) {
  const [row] = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*) AS count ${alertQuery(userId, mature)} AND c."releaseAt" > COALESCE(s."alertsReadAt", s."followedAt")`;
  return Number(row?.count ?? 0);
}
