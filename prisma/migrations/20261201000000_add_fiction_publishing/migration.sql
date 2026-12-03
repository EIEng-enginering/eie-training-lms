-- CreateEnum
CREATE TYPE "FictionApproval" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "FictionStatus" AS ENUM ('ONGOING', 'COMPLETE', 'HIATUS');

-- CreateTable
CREATE TABLE "FictionAuthor" (
    "userId" TEXT NOT NULL,
    "penName" TEXT NOT NULL,
    "bio" TEXT NOT NULL,
    "approval" "FictionApproval" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionAuthor_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "FictionBook" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "blurb" TEXT NOT NULL,
    "genre" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "warnings" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "mature" BOOLEAN NOT NULL DEFAULT false,
    "ebook" BOOLEAN NOT NULL DEFAULT false,
    "serial" BOOLEAN NOT NULL DEFAULT true,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "approval" "FictionApproval" NOT NULL DEFAULT 'DRAFT',
    "status" "FictionStatus" NOT NULL DEFAULT 'ONGOING',
    "coverKey" TEXT,
    "art" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FictionBook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FictionChapter" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "releaseAt" TIMESTAMP(3),
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "wordCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FictionChapter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FictionChapterRevision" (
    "id" TEXT NOT NULL,
    "chapterId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionChapterRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FictionEdition" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,

    CONSTRAINT "FictionEdition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FictionShelf" (
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "following" BOOLEAN NOT NULL DEFAULT false,
    "followedAt" TIMESTAMP(3),
    "saved" BOOLEAN NOT NULL DEFAULT false,
    "lastPosition" INTEGER,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionShelf_pkey" PRIMARY KEY ("userId","bookId")
);

-- CreateTable
CREATE TABLE "FictionComment" (
    "id" TEXT NOT NULL,
    "chapterId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FictionReview" (
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "overall" INTEGER NOT NULL,
    "story" INTEGER NOT NULL,
    "style" INTEGER NOT NULL,
    "grammar" INTEGER NOT NULL,
    "characters" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionReview_pkey" PRIMARY KEY ("userId","bookId")
);

-- CreateTable
CREATE TABLE "FictionReport" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "commentId" TEXT,
    "chapterId" TEXT,
    "reviewUserId" TEXT,
    "reason" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FictionAuthor_approval_createdAt_idx" ON "FictionAuthor"("approval", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FictionBook_slug_key" ON "FictionBook"("slug");

-- CreateIndex
CREATE INDEX "FictionBook_approval_createdAt_idx" ON "FictionBook"("approval", "createdAt");

-- CreateIndex
CREATE INDEX "FictionBook_approval_genre_status_idx" ON "FictionBook"("approval", "genre", "status");

-- CreateIndex
CREATE INDEX "FictionChapter_bookId_hidden_releaseAt_idx" ON "FictionChapter"("bookId", "hidden", "releaseAt");

-- CreateIndex
CREATE UNIQUE INDEX "FictionChapter_bookId_position_key" ON "FictionChapter"("bookId", "position");

-- CreateIndex
CREATE INDEX "FictionChapterRevision_chapterId_createdAt_idx" ON "FictionChapterRevision"("chapterId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FictionEdition_bookId_format_key" ON "FictionEdition"("bookId", "format");

-- CreateIndex
CREATE INDEX "FictionShelf_userId_seenAt_idx" ON "FictionShelf"("userId", "seenAt");

-- CreateIndex
CREATE INDEX "FictionShelf_bookId_following_idx" ON "FictionShelf"("bookId", "following");

-- CreateIndex
CREATE INDEX "FictionComment_chapterId_hidden_createdAt_idx" ON "FictionComment"("chapterId", "hidden", "createdAt");

-- CreateIndex
CREATE INDEX "FictionReview_bookId_hidden_createdAt_idx" ON "FictionReview"("bookId", "hidden", "createdAt");

-- CreateIndex
CREATE INDEX "FictionReport_resolvedAt_createdAt_idx" ON "FictionReport"("resolvedAt", "createdAt");

-- AddForeignKey
ALTER TABLE "FictionAuthor" ADD CONSTRAINT "FictionAuthor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionBook" ADD CONSTRAINT "FictionBook_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "FictionAuthor"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionChapter" ADD CONSTRAINT "FictionChapter_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "FictionBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionChapterRevision" ADD CONSTRAINT "FictionChapterRevision_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "FictionChapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionEdition" ADD CONSTRAINT "FictionEdition_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "FictionBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionShelf" ADD CONSTRAINT "FictionShelf_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionShelf" ADD CONSTRAINT "FictionShelf_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "FictionBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionComment" ADD CONSTRAINT "FictionComment_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "FictionChapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionComment" ADD CONSTRAINT "FictionComment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionReview" ADD CONSTRAINT "FictionReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionReview" ADD CONSTRAINT "FictionReview_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "FictionBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionReport" ADD CONSTRAINT "FictionReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionReport" ADD CONSTRAINT "FictionReport_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "FictionBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
