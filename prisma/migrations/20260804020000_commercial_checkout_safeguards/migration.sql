ALTER TABLE "OrderItem"
  ADD COLUMN "productTypeSnapshot" "ProductType",
  ADD COLUMN "gstModeSnapshot" "GstMode",
  ADD COLUMN "courseIdSnapshot" TEXT,
  ADD COLUMN "moduleIdSnapshot" TEXT,
  ADD COLUMN "bundleIdSnapshot" TEXT,
  ADD COLUMN "subscriptionPlanIdSnapshot" TEXT,
  ADD COLUMN "accessDurationDaysSnapshot" INTEGER,
  ADD COLUMN "seatCountSnapshot" INTEGER;

UPDATE "Product"
SET "courseId" = NULL
WHERE "type" = 'MODULE'
  AND "moduleId" IS NOT NULL;

UPDATE "OrderItem" AS oi
SET
  "productTypeSnapshot" = p."type",
  "gstModeSnapshot" = p."gstMode",
  "courseIdSnapshot" = p."courseId",
  "moduleIdSnapshot" = p."moduleId",
  "bundleIdSnapshot" = p."bundleId",
  "subscriptionPlanIdSnapshot" = p."subscriptionPlanId",
  "accessDurationDaysSnapshot" = p."accessDurationDays",
  "seatCountSnapshot" = p."seatCount"
FROM "Product" AS p
WHERE oi."productId" = p."id";

ALTER TABLE "OrderItem"
  ALTER COLUMN "productTypeSnapshot" SET NOT NULL,
  ALTER COLUMN "gstModeSnapshot" SET NOT NULL;

UPDATE "Product"
SET "status" = 'ARCHIVED'
WHERE "status" = 'ACTIVE'
  AND "type" NOT IN ('COURSE', 'MODULE');

CREATE UNIQUE INDEX "Certificate_active_course_user_key"
ON "Certificate"("userId", "courseId")
WHERE "revokedAt" IS NULL
  AND "courseId" IS NOT NULL
  AND "moduleId" IS NULL;

CREATE UNIQUE INDEX "Certificate_active_module_user_key"
ON "Certificate"("userId", "moduleId")
WHERE "revokedAt" IS NULL
  AND "moduleId" IS NOT NULL;
