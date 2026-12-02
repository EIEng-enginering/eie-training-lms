-- Rev B: additive columns only. No existing data is removed or rewritten except
-- the capability backfill below, which preserves the Rev A single sales switch.

-- AlterTable
ALTER TABLE "FictionAuthor" ADD COLUMN "reviewNote" TEXT;

-- AlterTable
ALTER TABLE "FictionBook" ADD COLUMN "seriesName" TEXT,
ADD COLUMN "seriesOrder" INTEGER,
ADD COLUMN "reviewNote" TEXT;

-- AlterTable
ALTER TABLE "FictionChapter" ADD COLUMN "part" TEXT;

-- AlterTable
ALTER TABLE "FictionShelf" ADD COLUMN "lastOffset" INTEGER,
ADD COLUMN "alertsReadAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "FictionCommerce" ADD COLUMN "chapterLocksEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "creditSalesEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "bookSalesEnabled" BOOLEAN NOT NULL DEFAULT false;

-- Preserve Rev A behaviour: an installation that already enabled the single
-- sales switch keeps chapter locks, credit sales and book sales active.
UPDATE "FictionCommerce" SET "chapterLocksEnabled" = true, "creditSalesEnabled" = true, "bookSalesEnabled" = true
WHERE "salesEnabled" = true;

-- CreateTable
CREATE TABLE "FictionImport" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "drafts" JSONB NOT NULL,
    "notices" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionImport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FictionImport_bookId_userId_createdAt_idx" ON "FictionImport"("bookId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX "FictionBook_authorId_seriesName_idx" ON "FictionBook"("authorId", "seriesName");

-- AddForeignKey
ALTER TABLE "FictionImport" ADD CONSTRAINT "FictionImport_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "FictionBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity rules
ALTER TABLE "FictionBook" ADD CONSTRAINT "FictionBook_series_order_valid" CHECK ("seriesOrder" IS NULL OR ("seriesOrder" BETWEEN 1 AND 999));
ALTER TABLE "FictionShelf" ADD CONSTRAINT "FictionShelf_last_offset_valid" CHECK ("lastOffset" IS NULL OR ("lastOffset" BETWEEN 0 AND 1000));
