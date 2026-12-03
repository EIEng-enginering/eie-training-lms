import { describe, expect, it } from "vitest";
import type { FdsJob } from "@prisma/client";
import { toPublicJob } from "./publicJob";

function fakeJob(overrides: Partial<FdsJob> = {}): FdsJob {
  const base = {
    id: "job_1",
    caseId: 7,
    status: "COMPLETE",
    title: "Test case",
    schemaVersion: "1.0",
    scenarioJson: {},
    scenarioCanonicalJson: "{}",
    scenarioHash: "abc",
    approvedScenarioHash: "abc",
    approvedAt: new Date("2026-01-01T00:00:00Z"),
    createdByUserId: "user_1",
    approvedByUserId: "user_1",
    cancellationRequestedByUserId: null,
    idempotencyKey: null,
    requestedCellSizeM: 0.2,
    meshI: 25,
    meshJ: 25,
    meshK: 13,
    totalCells: BigInt(25 * 25 * 13),
    actualDxM: 0.2,
    actualDyM: 0.2,
    actualDzM: 0.192,
    simulationTimeS: 60,
    progressSimulationS: 60,
    progressFraction: 1,
    workerId: null,
    leaseAcquiredAt: null,
    leaseExpiresAt: null,
    lastHeartbeatAt: null,
    attemptCount: 1,
    cancellationRequestedAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:05:00Z"),
    queuedAt: new Date("2026-01-01T00:00:01Z"),
    startedAt: new Date("2026-01-01T00:00:02Z"),
    completedAt: new Date("2026-01-01T00:05:00Z"),
    generatorVersion: "eie-fds-generator-0.1.0",
    postprocessorVersion: "eie-fds-postprocessor-0.1.0",
    fdsVersion: "6.11.1",
    fdsExecutableSha256: "deadbeef",
    fdsInputSha256: "cafef00d",
    exitCode: 0,
    elapsedWallSeconds: 120,
    resultSummary: { hrr: { peakHrr: 500 } },
    artifactManifest: { artifacts: [] },
    errorCode: null,
    errorMessage: null,
  } as unknown as FdsJob;
  return { ...base, ...overrides };
}

describe("toPublicJob", () => {
  it("stringifies BigInt totalCells so the response is JSON-serializable", () => {
    const publicJob = toPublicJob(fakeJob());
    expect(publicJob.totalCells).toBe(String(25 * 25 * 13));
    expect(() => JSON.stringify(publicJob)).not.toThrow();
  });

  it("never includes the internal scenarioJson or scenarioCanonicalJson fields", () => {
    const publicJob = toPublicJob(fakeJob());
    expect(publicJob).not.toHaveProperty("scenarioJson");
    expect(publicJob).not.toHaveProperty("scenarioCanonicalJson");
    expect(publicJob).not.toHaveProperty("workerId");
  });

  it("formats null timestamps as null, not throwing", () => {
    const publicJob = toPublicJob(fakeJob({ startedAt: null, completedAt: null }));
    expect(publicJob.startedAt).toBeNull();
    expect(publicJob.completedAt).toBeNull();
  });
});
