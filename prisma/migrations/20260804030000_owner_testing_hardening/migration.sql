-- Owner functional testing hardening:
-- purchase idempotency, bank-transfer review, provider events, invitations, and exam uniqueness.

CREATE TYPE "BankTransferReviewStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "ProviderEventProcessingStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED');

CREATE TABLE "UserInvitationToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserInvitationToken_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "UserInvitationToken"
ADD CONSTRAINT "UserInvitationToken_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "UserInvitationToken_token_key" ON "UserInvitationToken"("token");

ALTER TABLE "Order"
ADD COLUMN "orderReference" TEXT,
ADD COLUMN "activePurchaseKey" TEXT,
ADD COLUMN "expiresAt" TIMESTAMP(3);

UPDATE "Order"
SET "orderReference" = 'EIE-' || upper(substr(md5("id"), 1, 10))
WHERE "orderReference" IS NULL;

ALTER TABLE "Order" ALTER COLUMN "orderReference" SET NOT NULL;

CREATE UNIQUE INDEX "Order_orderReference_key" ON "Order"("orderReference");
CREATE UNIQUE INDEX "Order_activePurchaseKey_key" ON "Order"("activePurchaseKey");

ALTER TABLE "Payment"
ADD COLUMN "bankReference" TEXT,
ADD COLUMN "customerBankReference" TEXT,
ADD COLUMN "amountExpectedAud" DECIMAL(10,2),
ADD COLUMN "amountReceivedAud" DECIMAL(10,2),
ADD COLUMN "paymentDate" TIMESTAMP(3),
ADD COLUMN "submittedAt" TIMESTAMP(3),
ADD COLUMN "receiptPrivatePath" TEXT,
ADD COLUMN "reviewStatus" "BankTransferReviewStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
ADD COLUMN "reviewedByAdminId" TEXT,
ADD COLUMN "reviewedAt" TIMESTAMP(3),
ADD COLUMN "rejectionReason" TEXT,
ADD COLUMN "adminNote" TEXT;

UPDATE "Payment" AS payment
SET
  "bankReference" = orders."orderReference",
  "amountExpectedAud" = orders."totalAud",
  "reviewStatus" = CASE
    WHEN orders."paymentMethod" = 'BANK_TRANSFER' AND payment."status" = 'PENDING' THEN 'PENDING'::"BankTransferReviewStatus"
    WHEN orders."paymentMethod" = 'BANK_TRANSFER' AND payment."status" = 'PAID' THEN 'APPROVED'::"BankTransferReviewStatus"
    WHEN orders."paymentMethod" = 'BANK_TRANSFER' AND payment."status" = 'FAILED' THEN 'REJECTED'::"BankTransferReviewStatus"
    ELSE 'NOT_REQUIRED'::"BankTransferReviewStatus"
  END
FROM "Order" AS orders
WHERE payment."orderId" = orders."id";

CREATE UNIQUE INDEX "Payment_bankReference_key" ON "Payment"("bankReference");

CREATE TABLE "ProviderEvent" (
    "id" TEXT NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "providerEventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "processingStatus" "ProviderEventProcessingStatus" NOT NULL DEFAULT 'RECEIVED',
    "orderId" TEXT,
    "sanitizedMetadata" JSONB,

    CONSTRAINT "ProviderEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProviderEvent_provider_providerEventId_key" ON "ProviderEvent"("provider", "providerEventId");
CREATE INDEX "ProviderEvent_orderId_idx" ON "ProviderEvent"("orderId");

CREATE UNIQUE INDEX "ExamAttempt_examId_userId_attemptNumber_key" ON "ExamAttempt"("examId", "userId", "attemptNumber");
CREATE UNIQUE INDEX "ExamAnswer_attemptId_questionId_key" ON "ExamAnswer"("attemptId", "questionId");
