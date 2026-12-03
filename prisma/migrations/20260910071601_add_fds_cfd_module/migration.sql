-- CreateEnum
CREATE TYPE "FdsJobStatus" AS ENUM ('DRAFT', 'AWAITING_APPROVAL', 'QUEUED', 'VALIDATING', 'RUNNING', 'POSTPROCESSING', 'COMPLETE', 'FAILED_VALIDATION', 'FAILED_EXECUTION', 'FAILED_POSTPROCESSING', 'CANCELLED', 'TIMED_OUT');

-- CreateEnum
CREATE TYPE "FdsJobEventType" AS ENUM ('CREATED', 'AI_DRAFT_CREATED', 'SCENARIO_UPDATED', 'APPROVED', 'QUEUED', 'CLAIMED', 'VALIDATION_STARTED', 'VALIDATION_FAILED', 'EXECUTION_STARTED', 'PROGRESS', 'CANCELLATION_REQUESTED', 'CANCELLED', 'TIMED_OUT', 'EXECUTION_FAILED', 'POSTPROCESSING_STARTED', 'POSTPROCESSING_FAILED', 'COMPLETED', 'ARTIFACT_DOWNLOADED', 'AI_INTERPRETATION_CREATED');

-- CreateTable
CREATE TABLE "FdsJob" (
    "id" TEXT NOT NULL,
    "caseId" INTEGER NOT NULL,
    "status" "FdsJobStatus" NOT NULL DEFAULT 'DRAFT',
    "title" TEXT NOT NULL,
    "schemaVersion" TEXT NOT NULL,
    "scenarioJson" JSONB NOT NULL,
    "scenarioCanonicalJson" TEXT NOT NULL,
    "scenarioHash" TEXT NOT NULL,
    "approvedScenarioHash" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "approvedByUserId" TEXT,
    "cancellationRequestedByUserId" TEXT,
    "idempotencyKey" TEXT,
    "requestedCellSizeM" DOUBLE PRECISION NOT NULL,
    "meshI" INTEGER NOT NULL,
    "meshJ" INTEGER NOT NULL,
    "meshK" INTEGER NOT NULL,
    "totalCells" BIGINT NOT NULL,
    "actualDxM" DOUBLE PRECISION NOT NULL,
    "actualDyM" DOUBLE PRECISION NOT NULL,
    "actualDzM" DOUBLE PRECISION NOT NULL,
    "simulationTimeS" DOUBLE PRECISION NOT NULL,
    "progressSimulationS" DOUBLE PRECISION,
    "progressFraction" DOUBLE PRECISION,
    "workerId" TEXT,
    "leaseAcquiredAt" TIMESTAMP(3),
    "leaseExpiresAt" TIMESTAMP(3),
    "lastHeartbeatAt" TIMESTAMP(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "cancellationRequestedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "queuedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "generatorVersion" TEXT,
    "postprocessorVersion" TEXT,
    "fdsVersion" TEXT,
    "fdsExecutableSha256" TEXT,
    "fdsInputSha256" TEXT,
    "exitCode" INTEGER,
    "elapsedWallSeconds" DOUBLE PRECISION,
    "resultSummary" JSONB,
    "artifactManifest" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,

    CONSTRAINT "FdsJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FdsJobEvent" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "type" "FdsJobEventType" NOT NULL,
    "actorUserId" TEXT,
    "message" TEXT,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FdsJobEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FdsJob_status_queuedAt_idx" ON "FdsJob"("status", "queuedAt");

-- CreateIndex
CREATE INDEX "FdsJob_status_leaseExpiresAt_idx" ON "FdsJob"("status", "leaseExpiresAt");

-- CreateIndex
CREATE INDEX "FdsJob_caseId_createdAt_idx" ON "FdsJob"("caseId", "createdAt");

-- CreateIndex
CREATE INDEX "FdsJob_createdByUserId_createdAt_idx" ON "FdsJob"("createdByUserId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FdsJob_createdByUserId_idempotencyKey_key" ON "FdsJob"("createdByUserId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "FdsJobEvent_jobId_createdAt_idx" ON "FdsJobEvent"("jobId", "createdAt");

-- AddForeignKey
ALTER TABLE "FdsJob" ADD CONSTRAINT "FdsJob_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CalculationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FdsJob" ADD CONSTRAINT "FdsJob_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FdsJob" ADD CONSTRAINT "FdsJob_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FdsJob" ADD CONSTRAINT "FdsJob_cancellationRequestedByUserId_fkey" FOREIGN KEY ("cancellationRequestedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FdsJobEvent" ADD CONSTRAINT "FdsJobEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "FdsJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FdsJobEvent" ADD CONSTRAINT "FdsJobEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

