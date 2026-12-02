-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ProductType" ADD VALUE 'FICTION_BOOK';
ALTER TYPE "ProductType" ADD VALUE 'FICTION_CREDITS';

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "fictionBookId" TEXT,
ADD COLUMN     "fictionCredits" INTEGER;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "fictionBookIdSnapshot" TEXT,
ADD COLUMN     "fictionCreditsSnapshot" INTEGER;

-- AlterTable
ALTER TABLE "FictionBook" ADD COLUMN     "chapterCredits" INTEGER,
ADD COLUMN     "firstPaidChapter" INTEGER;

-- CreateTable
CREATE TABLE "FictionCommerce" (
    "id" TEXT NOT NULL,
    "salesEnabled" BOOLEAN NOT NULL DEFAULT false,
    "payoutsEnabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "FictionCommerce_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FictionWallet" (
    "userId" TEXT NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FictionWallet_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "FictionCreditEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionCreditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FictionBookAccess" (
    "sourceItemId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "FictionBookAccess_pkey" PRIMARY KEY ("sourceItemId")
);

-- CreateTable
CREATE TABLE "FictionUnlock" (
    "userId" TEXT NOT NULL,
    "chapterId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionUnlock_pkey" PRIMARY KEY ("userId","chapterId")
);

-- CreateTable
CREATE TABLE "FictionEarning" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "cents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionEarning_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FictionPayout" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "cents" INTEGER NOT NULL,
    "month" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionPayout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FictionRefundRequest" (
    "orderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "decision" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "FictionRefundRequest_pkey" PRIMARY KEY ("orderId")
);

-- CreateIndex
CREATE INDEX "FictionCreditEntry_userId_createdAt_idx" ON "FictionCreditEntry"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "FictionBookAccess_userId_bookId_revokedAt_idx" ON "FictionBookAccess"("userId", "bookId", "revokedAt");

-- CreateIndex
CREATE INDEX "FictionEarning_authorId_createdAt_idx" ON "FictionEarning"("authorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FictionPayout_authorId_month_key" ON "FictionPayout"("authorId", "month");

-- CreateIndex
CREATE INDEX "FictionRefundRequest_resolvedAt_createdAt_idx" ON "FictionRefundRequest"("resolvedAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Product_fictionBookId_key" ON "Product"("fictionBookId");

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_fictionBookId_fkey" FOREIGN KEY ("fictionBookId") REFERENCES "FictionBook"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionWallet" ADD CONSTRAINT "FictionWallet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionCreditEntry" ADD CONSTRAINT "FictionCreditEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "FictionWallet"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionBookAccess" ADD CONSTRAINT "FictionBookAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionBookAccess" ADD CONSTRAINT "FictionBookAccess_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "FictionBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionUnlock" ADD CONSTRAINT "FictionUnlock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionUnlock" ADD CONSTRAINT "FictionUnlock_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "FictionChapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionEarning" ADD CONSTRAINT "FictionEarning_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "FictionAuthor"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionPayout" ADD CONSTRAINT "FictionPayout_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "FictionAuthor"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FictionRefundRequest" ADD CONSTRAINT "FictionRefundRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "FictionWallet" ADD CONSTRAINT "FictionWallet_balance_nonnegative" CHECK ("balance" >= 0);
ALTER TABLE "FictionBook" ADD CONSTRAINT "FictionBook_paid_boundary_valid" CHECK (
  ("firstPaidChapter" IS NULL AND "chapterCredits" IS NULL)
  OR ("firstPaidChapter" >= 2 AND "chapterCredits" > 0 AND "firstPaidChapter" IS NOT NULL AND "chapterCredits" IS NOT NULL)
);
