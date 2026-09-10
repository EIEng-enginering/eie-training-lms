CREATE TABLE "CalculationProject" (
  "id" SERIAL NOT NULL,
  "name" TEXT NOT NULL,
  "reference" TEXT,
  "description" TEXT,
  "ownerUserId" TEXT NOT NULL,
  "ownerEmail" TEXT,
  "ownerName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CalculationProject_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CalculationCase" (
  "id" SERIAL NOT NULL,
  "projectId" INTEGER NOT NULL,
  "moduleKey" TEXT NOT NULL,
  "moduleSlug" TEXT NOT NULL,
  "moduleName" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "createdByEmail" TEXT,
  "createdByName" TEXT,
  "clonedFromCaseId" INTEGER,
  "title" TEXT NOT NULL,
  "workflowStatus" TEXT NOT NULL DEFAULT 'Draft',
  "notes" TEXT,
  "assumptions" TEXT,
  "latestInputVersion" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CalculationCase_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CalculationInput" (
  "id" SERIAL NOT NULL,
  "caseId" INTEGER NOT NULL,
  "savedByUserId" TEXT NOT NULL,
  "savedByEmail" TEXT,
  "version" INTEGER NOT NULL,
  "inputMethod" TEXT NOT NULL DEFAULT 'manual',
  "payload" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CalculationInput_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CalculationRun" (
  "id" SERIAL NOT NULL,
  "publicId" TEXT NOT NULL,
  "caseId" INTEGER NOT NULL,
  "moduleVersion" TEXT NOT NULL,
  "triggeredByUserId" TEXT NOT NULL,
  "triggeredByEmail" TEXT,
  "triggeredByName" TEXT,
  "status" TEXT NOT NULL DEFAULT 'completed',
  "requestPayload" JSONB NOT NULL,
  "outputPayload" JSONB NOT NULL,
  "logText" TEXT NOT NULL,
  "inputVersion" INTEGER,
  "executedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CalculationRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CalculationResult" (
  "id" SERIAL NOT NULL,
  "caseId" INTEGER NOT NULL,
  "runId" INTEGER NOT NULL,
  "summary" JSONB NOT NULL,
  "chart" JSONB,
  "riskMatrix" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CalculationResult_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CalculationWorkflowEvent" (
  "id" SERIAL NOT NULL,
  "caseId" INTEGER NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "actorEmail" TEXT,
  "fromStatus" TEXT NOT NULL,
  "toStatus" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CalculationWorkflowEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CalculationUpload" (
  "id" SERIAL NOT NULL,
  "caseId" INTEGER NOT NULL,
  "uploadedByUserId" TEXT NOT NULL,
  "uploadedByEmail" TEXT,
  "originalName" TEXT NOT NULL,
  "storedName" TEXT NOT NULL,
  "contentType" TEXT,
  "storageKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CalculationUpload_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CalculationExport" (
  "id" SERIAL NOT NULL,
  "caseId" INTEGER NOT NULL,
  "runId" INTEGER,
  "resultId" INTEGER,
  "exportedByUserId" TEXT NOT NULL,
  "exportType" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CalculationExport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CalculationAuditEvent" (
  "id" SERIAL NOT NULL,
  "caseId" INTEGER,
  "actorUserId" TEXT,
  "actorEmail" TEXT,
  "actionType" TEXT NOT NULL,
  "objectType" TEXT NOT NULL,
  "objectId" TEXT,
  "message" TEXT,
  "previous" JSONB,
  "next" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CalculationAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CalculationInput_caseId_version_key" ON "CalculationInput"("caseId", "version");
CREATE UNIQUE INDEX "CalculationRun_publicId_key" ON "CalculationRun"("publicId");
CREATE UNIQUE INDEX "CalculationResult_runId_key" ON "CalculationResult"("runId");

CREATE INDEX "CalculationProject_ownerUserId_updatedAt_idx" ON "CalculationProject"("ownerUserId", "updatedAt");
CREATE INDEX "CalculationCase_projectId_updatedAt_idx" ON "CalculationCase"("projectId", "updatedAt");
CREATE INDEX "CalculationCase_moduleSlug_updatedAt_idx" ON "CalculationCase"("moduleSlug", "updatedAt");
CREATE INDEX "CalculationInput_caseId_createdAt_idx" ON "CalculationInput"("caseId", "createdAt");
CREATE INDEX "CalculationRun_caseId_executedAt_idx" ON "CalculationRun"("caseId", "executedAt");
CREATE INDEX "CalculationResult_caseId_createdAt_idx" ON "CalculationResult"("caseId", "createdAt");
CREATE INDEX "CalculationWorkflowEvent_caseId_createdAt_idx" ON "CalculationWorkflowEvent"("caseId", "createdAt");
CREATE INDEX "CalculationUpload_caseId_createdAt_idx" ON "CalculationUpload"("caseId", "createdAt");
CREATE INDEX "CalculationExport_caseId_createdAt_idx" ON "CalculationExport"("caseId", "createdAt");
CREATE INDEX "CalculationExport_runId_idx" ON "CalculationExport"("runId");
CREATE INDEX "CalculationExport_resultId_idx" ON "CalculationExport"("resultId");
CREATE INDEX "CalculationAuditEvent_caseId_createdAt_idx" ON "CalculationAuditEvent"("caseId", "createdAt");
CREATE INDEX "CalculationAuditEvent_objectType_objectId_idx" ON "CalculationAuditEvent"("objectType", "objectId");

ALTER TABLE "CalculationProject" ADD CONSTRAINT "CalculationProject_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculationCase" ADD CONSTRAINT "CalculationCase_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "CalculationProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CalculationCase" ADD CONSTRAINT "CalculationCase_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculationCase" ADD CONSTRAINT "CalculationCase_clonedFromCaseId_fkey" FOREIGN KEY ("clonedFromCaseId") REFERENCES "CalculationCase"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CalculationInput" ADD CONSTRAINT "CalculationInput_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CalculationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CalculationInput" ADD CONSTRAINT "CalculationInput_savedByUserId_fkey" FOREIGN KEY ("savedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculationRun" ADD CONSTRAINT "CalculationRun_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CalculationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CalculationRun" ADD CONSTRAINT "CalculationRun_triggeredByUserId_fkey" FOREIGN KEY ("triggeredByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculationResult" ADD CONSTRAINT "CalculationResult_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CalculationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CalculationResult" ADD CONSTRAINT "CalculationResult_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CalculationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CalculationWorkflowEvent" ADD CONSTRAINT "CalculationWorkflowEvent_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CalculationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CalculationWorkflowEvent" ADD CONSTRAINT "CalculationWorkflowEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculationUpload" ADD CONSTRAINT "CalculationUpload_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CalculationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CalculationUpload" ADD CONSTRAINT "CalculationUpload_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculationExport" ADD CONSTRAINT "CalculationExport_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CalculationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CalculationExport" ADD CONSTRAINT "CalculationExport_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CalculationRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CalculationExport" ADD CONSTRAINT "CalculationExport_resultId_fkey" FOREIGN KEY ("resultId") REFERENCES "CalculationResult"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CalculationExport" ADD CONSTRAINT "CalculationExport_exportedByUserId_fkey" FOREIGN KEY ("exportedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculationAuditEvent" ADD CONSTRAINT "CalculationAuditEvent_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CalculationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CalculationAuditEvent" ADD CONSTRAINT "CalculationAuditEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
