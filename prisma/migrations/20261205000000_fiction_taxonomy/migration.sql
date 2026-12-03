-- Genre and tag lists for Books & Web Novels, plus up to two extra genres per book.
CREATE TYPE "FictionTermKind" AS ENUM ('GENRE', 'TAG');
CREATE TYPE "FictionTermStatus" AS ENUM ('ACTIVE', 'PENDING', 'HIDDEN');

ALTER TABLE "FictionBook" ADD COLUMN "genres" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "FictionTerm" (
  "id" TEXT NOT NULL,
  "kind" "FictionTermKind" NOT NULL,
  "name" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "group" TEXT,
  "status" "FictionTermStatus" NOT NULL DEFAULT 'ACTIVE',
  "aliasOf" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FictionTerm_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FictionTerm_kind_key_key" ON "FictionTerm"("kind", "key");
CREATE INDEX "FictionTerm_kind_status_idx" ON "FictionTerm"("kind", "status");
CREATE INDEX "FictionBook_genres_idx" ON "FictionBook" USING GIN ("genres");
CREATE INDEX "FictionBook_tags_idx" ON "FictionBook" USING GIN ("tags");
