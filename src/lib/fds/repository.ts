import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { CalcPrincipal } from "@/lib/calculations/access";
import { fdsCaseOwnershipWhere } from "./access";
import type { FdsPolicy } from "./resourceEstimate";
import type { FdsScenario, MeshEstimate } from "./contracts";

const CANCELLABLE_RUNNING_STATUSES = ["VALIDATING", "RUNNING", "POSTPROCESSING"] as const;
const ACTIVE_RUNNING_STATUSES = ["VALIDATING", "RUNNING", "POSTPROCESSING"] as const;

export class FdsQuotaExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FdsQuotaExceededError";
  }
}

export async function findIdempotentJob(userId: string, idempotencyKey?: string | null) {
  if (!idempotencyKey) return null;
  return prisma.fdsJob.findUnique({
    where: { createdByUserId_idempotencyKey: { createdByUserId: userId, idempotencyKey } },
  });
}

/**
 * Create and immediately queue an approved job. Audit item 22.6 (idempotency):
 * a duplicate submission with the same idempotencyKey must not create a
 * second job, including under a concurrent double-click race -- handled here
 * by catching the unique-constraint violation (Prisma error P2002) and
 * returning the row that won the race instead of the one this call almost
 * created.
 */
export async function createQueuedJob(args: {
  actor: CalcPrincipal;
  caseId: number;
  scenario: FdsScenario;
  canonicalJson: string;
  hash: string;
  idempotencyKey?: string | null;
  mesh: MeshEstimate;
  /** Null for RAW_FDS_TEXT scenarios: a raw scenario may have several
   * &MESH blocks with different implied cell sizes, so there's no single
   * "requested" scalar the way the structured scenario has one. */
  requestedCellSizeM: number | null;
  simulationTimeS: number;
  policy: FdsPolicy;
}) {
  const now = new Date();
  try {
    return await prisma.$transaction(async (tx) => {
      // Audit item 24 (race-free quotas): a Postgres session-scoped advisory
      // lock keyed on the user id serializes concurrent submissions from the
      // same user for the duration of this transaction, so the count-then-
      // insert below cannot race with another submission from the same
      // user. Different users lock independently and are unaffected.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${args.actor.userId}))`;

      const [queuedCount, runningCount] = await Promise.all([
        tx.fdsJob.count({ where: { createdByUserId: args.actor.userId, status: "QUEUED" } }),
        tx.fdsJob.count({
          where: { createdByUserId: args.actor.userId, status: { in: [...ACTIVE_RUNNING_STATUSES] } },
        }),
      ]);
      if (queuedCount >= args.policy.maxQueuedJobsPerUser) {
        throw new FdsQuotaExceededError(
          `You already have ${queuedCount} queued FDS job(s); the limit is ${args.policy.maxQueuedJobsPerUser}.`,
        );
      }
      if (runningCount >= args.policy.maxRunningJobsPerUser) {
        throw new FdsQuotaExceededError(
          `You already have ${runningCount} FDS job(s) running; the limit is ${args.policy.maxRunningJobsPerUser}.`,
        );
      }

      return tx.fdsJob.create({
      data: {
        caseId: args.caseId,
        status: "QUEUED",
        title: args.scenario.title,
        schemaVersion: args.scenario.schemaVersion,
        scenarioJson: args.scenario as unknown as Prisma.InputJsonValue,
        scenarioCanonicalJson: args.canonicalJson,
        scenarioHash: args.hash,
        approvedScenarioHash: args.hash,
        approvedAt: now,
        approvedByUserId: args.actor.userId,
        createdByUserId: args.actor.userId,
        idempotencyKey: args.idempotencyKey || null,
        requestedCellSizeM: args.requestedCellSizeM,
        meshI: args.mesh.i,
        meshJ: args.mesh.j,
        meshK: args.mesh.k,
        totalCells: BigInt(args.mesh.totalCells),
        actualDxM: args.mesh.dxM,
        actualDyM: args.mesh.dyM,
        actualDzM: args.mesh.dzM,
        simulationTimeS: args.simulationTimeS,
        queuedAt: now,
        events: {
          create: [
            { type: "CREATED", actorUserId: args.actor.userId, message: "FDS job created" },
            { type: "APPROVED", actorUserId: args.actor.userId, message: "Canonical scenario approved" },
            { type: "QUEUED", actorUserId: args.actor.userId, message: "FDS job queued" },
          ],
        },
      },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && args.idempotencyKey) {
      const existing = await findIdempotentJob(args.actor.userId, args.idempotencyKey);
      if (existing) return existing;
    }
    throw error;
  }
}

/** Fail-closed: returns null (never throws a distinguishable "forbidden" the
 * client could use to probe existence) for a job outside this principal's
 * project ownership. Callers must treat null as 404, per audit item 22.4. */
export async function findAuthorizedJob(principal: CalcPrincipal, jobId: string) {
  return prisma.fdsJob.findFirst({
    where: { id: jobId, ...fdsCaseOwnershipWhere(principal) },
  });
}

export async function listJobsForCase(principal: CalcPrincipal, caseId: number) {
  return prisma.fdsJob.findMany({
    where: { caseId, ...fdsCaseOwnershipWhere(principal) },
    orderBy: { createdAt: "desc" },
  });
}

export type CancelOutcome = "CANCELLED_BEFORE_CLAIM" | "CANCELLATION_REQUESTED" | "NOT_CANCELLABLE" | "NOT_FOUND";

/**
 * Conditional, race-free cancellation (audit items 22.5 and 22.7). A job
 * still QUEUED is cancelled directly since no worker has claimed it yet; a
 * job already claimed gets cancellationRequestedAt set for the worker's
 * cancel_check() to observe. Both writes are WHERE-clause-conditional on the
 * status seen, so a concurrent claim or completion loses the race safely
 * instead of silently overwriting a terminal state.
 */
export async function requestCancellation(principal: CalcPrincipal, jobId: string): Promise<CancelOutcome> {
  const job = await findAuthorizedJob(principal, jobId);
  if (!job) return "NOT_FOUND";

  const queuedResult = await prisma.fdsJob.updateMany({
    where: { id: jobId, status: "QUEUED" },
    data: {
      status: "CANCELLED",
      cancellationRequestedAt: new Date(),
      cancellationRequestedByUserId: principal.userId,
      completedAt: new Date(),
      errorCode: "USER_CANCELLED",
      errorMessage: "Cancelled before a worker claimed the job",
    },
  });
  if (queuedResult.count > 0) {
    await prisma.fdsJobEvent.create({
      data: { jobId, type: "CANCELLED", actorUserId: principal.userId, message: "Cancelled before claim" },
    });
    return "CANCELLED_BEFORE_CLAIM";
  }

  const runningResult = await prisma.fdsJob.updateMany({
    where: { id: jobId, status: { in: [...CANCELLABLE_RUNNING_STATUSES] } },
    data: { cancellationRequestedAt: new Date(), cancellationRequestedByUserId: principal.userId },
  });
  if (runningResult.count > 0) {
    await prisma.fdsJobEvent.create({
      data: { jobId, type: "CANCELLATION_REQUESTED", actorUserId: principal.userId, message: "Cancellation requested" },
    });
    return "CANCELLATION_REQUESTED";
  }

  return "NOT_CANCELLABLE";
}
