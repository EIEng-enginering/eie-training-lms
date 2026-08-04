CREATE TYPE "AccountStatus" AS ENUM ('PENDING_VERIFICATION', 'INVITED', 'ACTIVE', 'SUSPENDED', 'DISABLED');

ALTER TABLE "User"
  ADD COLUMN "accountStatus" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "lastLoginAt" TIMESTAMP(3);

ALTER TABLE "EmailVerificationToken"
  ADD COLUMN "consumedAt" TIMESTAMP(3);

ALTER TABLE "PasswordResetToken"
  ADD COLUMN "consumedAt" TIMESTAMP(3);

ALTER TABLE "Payment"
  ADD COLUMN "providerOrderId" TEXT;

CREATE UNIQUE INDEX "Payment_providerOrderId_key" ON "Payment"("providerOrderId");
CREATE UNIQUE INDEX "Payment_provider_providerPaymentId_key" ON "Payment"("provider", "providerPaymentId");
