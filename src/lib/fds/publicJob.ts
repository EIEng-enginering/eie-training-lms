import type { FdsJob } from "@prisma/client";
import type { FdsJobPublic } from "./contracts";

/**
 * Convert a raw FdsJob row into the shape served to the browser. Strips
 * internal-only fields (workerId, lease timestamps, scenarioCanonicalJson,
 * the full scenarioJson) and stringifies BigInt/Date so the response is
 * plain JSON-serializable.
 */
export function toPublicJob(job: FdsJob): FdsJobPublic {
  return {
    id: job.id,
    caseId: job.caseId,
    title: job.title,
    status: job.status,
    createdAt: job.createdAt.toISOString(),
    approvedAt: job.approvedAt ? job.approvedAt.toISOString() : null,
    queuedAt: job.queuedAt ? job.queuedAt.toISOString() : null,
    startedAt: job.startedAt ? job.startedAt.toISOString() : null,
    completedAt: job.completedAt ? job.completedAt.toISOString() : null,
    progressSimulationS: job.progressSimulationS,
    progressFraction: job.progressFraction,
    simulationTimeS: job.simulationTimeS,
    totalCells: job.totalCells.toString(),
    mesh: {
      i: job.meshI,
      j: job.meshJ,
      k: job.meshK,
      dxM: job.actualDxM,
      dyM: job.actualDyM,
      dzM: job.actualDzM,
    },
    fdsVersion: job.fdsVersion,
    fdsExecutableSha256: job.fdsExecutableSha256,
    fdsInputSha256: job.fdsInputSha256,
    resultSummary: job.resultSummary ?? undefined,
    artifactManifest: job.artifactManifest ?? undefined,
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
  };
}
