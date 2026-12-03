-- CreateEnum
CREATE TYPE "FictionVisibility" AS ENUM ('PUBLIC', 'INVITE_ONLY');

-- AlterTable
ALTER TABLE "FictionBook" ADD COLUMN "visibility" "FictionVisibility" NOT NULL DEFAULT 'PUBLIC';

-- CreateTable
CREATE TABLE "FictionBookInvite" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "invitedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "FictionBookInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FictionRead" (
    "bookId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "visitor" TEXT NOT NULL,
    "userId" TEXT,
    "day" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FictionRead_pkey" PRIMARY KEY ("bookId","position","visitor","day")
);

-- CreateIndex
CREATE INDEX "FictionBook_visibility_approval_idx" ON "FictionBook"("visibility", "approval");
CREATE INDEX "FictionBookInvite_email_revokedAt_idx" ON "FictionBookInvite"("email", "revokedAt");
CREATE UNIQUE INDEX "FictionBookInvite_bookId_email_key" ON "FictionBookInvite"("bookId", "email");
CREATE INDEX "FictionRead_bookId_day_idx" ON "FictionRead"("bookId", "day");
CREATE INDEX "FictionRead_day_idx" ON "FictionRead"("day");

-- AddForeignKey
ALTER TABLE "FictionBookInvite" ADD CONSTRAINT "FictionBookInvite_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "FictionBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FictionRead" ADD CONSTRAINT "FictionRead_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "FictionBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity rules
ALTER TABLE "FictionBookInvite" ADD CONSTRAINT "FictionBookInvite_email_valid" CHECK ("email" = lower("email") AND char_length("email") BETWEEN 3 AND 254);
ALTER TABLE "FictionRead" ADD CONSTRAINT "FictionRead_position_valid" CHECK ("position" >= 0);
