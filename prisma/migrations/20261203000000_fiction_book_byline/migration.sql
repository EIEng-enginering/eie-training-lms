-- AlterTable
ALTER TABLE "FictionBook" ADD COLUMN "byline" TEXT;

-- Integrity rules
ALTER TABLE "FictionBook" ADD CONSTRAINT "FictionBook_byline_valid" CHECK ("byline" IS NULL OR char_length("byline") BETWEEN 1 AND 80);
