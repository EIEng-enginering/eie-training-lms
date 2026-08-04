ALTER TABLE "User"
  ADD COLUMN "authVersion" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "TeamLicence"
  ADD COLUMN "sourceOrderId" TEXT;

CREATE UNIQUE INDEX "TeamLicence_sourceOrderId_key" ON "TeamLicence"("sourceOrderId");

UPDATE "Enrolment"
SET "courseId" = NULL
WHERE "accessType" = 'MODULE'
  AND "moduleId" IS NOT NULL;

CREATE UNIQUE INDEX "Enrolment_active_course_scope_key"
ON "Enrolment"("userId", "courseId", "accessType")
WHERE "status" = 'ACTIVE'
  AND "courseId" IS NOT NULL
  AND "moduleId" IS NULL;

CREATE UNIQUE INDEX "Enrolment_active_module_scope_key"
ON "Enrolment"("userId", "moduleId", "accessType")
WHERE "status" = 'ACTIVE'
  AND "moduleId" IS NOT NULL
  AND "courseId" IS NULL;
