import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { FdsScenarioSchema } from "@/lib/fds/scenarioSchema";
import { getFdsPolicy } from "@/lib/fds/policy";
import { validateForQueue } from "@/lib/fds/serverValidation";
import { runFdsPython } from "@/lib/fds/pythonPreview";
import { stableJsonStringify, sha256Utf8 } from "@/lib/fds/canonical";
import { createQueuedJob, FdsQuotaExceededError, listJobsForCase } from "@/lib/fds/repository";
import { getAuthorizedFdsCase } from "@/lib/fds/caseSetup";
import { toPublicJob } from "@/lib/fds/publicJob";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }
  const caseId = Number(new URL(request.url).searchParams.get("caseId"));
  if (!Number.isInteger(caseId) || caseId <= 0) {
    return NextResponse.json({ error: "caseId query parameter is required." }, { status: 400 });
  }
  const caseRow = await getAuthorizedFdsCase(user, caseId);
  if (!caseRow) {
    return NextResponse.json({ error: "Case was not found." }, { status: 404 });
  }
  const jobs = await listJobsForCase(user, caseId);
  return NextResponse.json({ jobs: jobs.map(toPublicJob) });
}

/**
 * The engineer's explicit approval-and-submit action: this is where a
 * scenario becomes an immutable, hashed, queued job (master prompt section
 * 11). Body: { caseId, scenario, idempotencyKey? }. The scenario IS the
 * object directly (same contract as /api/fds/validate and /api/fds/preview
 * -- audit item 22.1), not wrapped in {"scenario": ...}.
 */
export async function POST(request: Request) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as { caseId?: number; scenario?: unknown; idempotencyKey?: string } | null;
  if (!body || !Number.isInteger(body.caseId)) {
    return NextResponse.json({ error: "caseId is required." }, { status: 400 });
  }
  const caseRow = await getAuthorizedFdsCase(user, body.caseId as number);
  if (!caseRow) {
    return NextResponse.json({ error: "Case was not found." }, { status: 404 });
  }

  const parsed = FdsScenarioSchema.safeParse(body.scenario);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Scenario failed schema validation.", errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) },
      { status: 422 },
    );
  }

  const policy = getFdsPolicy();
  const jsResult = validateForQueue(parsed.data, policy);
  if (!jsResult.ok) {
    return NextResponse.json({ error: "Scenario failed resource/policy validation.", errors: jsResult.errors }, { status: 422 });
  }

  // Re-validate with the same Python module the worker will use before
  // committing to a queued job -- catches anything the JS-side check might
  // miss (e.g. the fire/open-boundary overlap check) before it becomes a
  // persisted, user-visible job.
  let pythonResult: {
    ok: boolean;
    errors: string[];
    warnings: string[];
    mesh: { i: number; j: number; k: number; totalCells: number; dxM: number; dyM: number; dzM: number } | null;
    simulationTimeS: number | null;
  };
  try {
    pythonResult = (await runFdsPython("validate", parsed.data)) as typeof pythonResult;
  } catch (error) {
    console.error("FDS Python validate failed during submit.", error);
    return NextResponse.json({ error: "The deterministic validator could not be reached. Try again shortly." }, { status: 502 });
  }
  if (!pythonResult.ok || !pythonResult.mesh || pythonResult.simulationTimeS == null) {
    return NextResponse.json({ error: "Scenario failed deterministic validation.", errors: pythonResult.errors }, { status: 422 });
  }

  const canonicalJson = stableJsonStringify(parsed.data);
  const hash = sha256Utf8(canonicalJson);

  try {
    const job = await createQueuedJob({
      actor: user,
      caseId: caseRow.id,
      scenario: parsed.data,
      canonicalJson,
      hash,
      idempotencyKey: body.idempotencyKey ?? null,
      mesh: pythonResult.mesh,
      requestedCellSizeM: parsed.data.scenarioType === "PRESCRIBED_SURFACE_FIRE" ? parsed.data.mesh.requestedCellSizeM : null,
      simulationTimeS: pythonResult.simulationTimeS,
      policy,
    });
    return NextResponse.json(toPublicJob(job), { status: 201 });
  } catch (error) {
    if (error instanceof FdsQuotaExceededError) {
      return NextResponse.json({ error: error.message }, { status: 429 });
    }
    console.error("Failed to queue FDS job.", error);
    return NextResponse.json({ error: "Failed to queue the FDS job." }, { status: 500 });
  }
}
