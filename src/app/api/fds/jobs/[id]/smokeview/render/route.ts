import fs from "node:fs";
import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { findAuthorizedJob } from "@/lib/fds/repository";
import { resolveLocalArtifactPath } from "@/lib/fds/localArtifacts";
import { getEngineeringAiProvider } from "@/lib/fds/aiProvider";
import {
  renderSmokeviewSnapshot,
  safeChid,
  SMOKEVIEW_ELIGIBLE_STATUSES,
  SmokeviewNotConfiguredError,
  type SmokeviewViewSpec,
} from "@/lib/fds/smokeview";
import type { FdsScenario } from "@/lib/fds/contracts";

export const dynamic = "force-dynamic";

/**
 * AI-directed Smokeview rendering: the engineer describes what they want to
 * see, the AI picks which of the job's own requested slices (and what
 * simulated time) best matches that description, and the server -- never
 * the AI -- fills in the actual slice quantity/plane from the job's real
 * scenario and runs a scripted, bounded Smokeview render. Returns the PNG
 * directly; nothing here is saved as a permanent job artifact.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }
  const { id } = await context.params;
  const job = await findAuthorizedJob(user, id);
  if (!job) {
    return NextResponse.json({ error: "Job was not found." }, { status: 404 });
  }
  if (!SMOKEVIEW_ELIGIBLE_STATUSES.has(job.status)) {
    return NextResponse.json(
      { error: "Smokeview rendering is only available once FDS has actually started running for this job." },
      { status: 409 },
    );
  }

  const body = (await request.json().catch(() => null)) as { description?: string } | null;
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  if (!description) {
    return NextResponse.json({ error: "description is required." }, { status: 400 });
  }

  const scenario = job.scenarioJson as unknown as FdsScenario;
  if (scenario.scenarioType === "RAW_FDS_TEXT") {
    return NextResponse.json(
      {
        error:
          "AI-directed Smokeview rendering isn't available for raw-FDS-text jobs yet -- it relies on the " +
          "structured scenario's declared slice list. Use \"Open in Smokeview\" instead.",
      },
      { status: 422 },
    );
  }
  const availableSlices = (scenario.slices ?? []).map((s) => ({
    id: s.id,
    quantity: s.quantity,
    planeAxis: s.planeAxis,
    planeValue: s.planeValue,
  }));
  if (!availableSlices.length) {
    return NextResponse.json({ error: "This job did not request any slices to visualize." }, { status: 422 });
  }

  try {
    const provider = getEngineeringAiProvider();
    const proposal = await provider.proposeSmokeviewView({
      description,
      availableSlices,
      simulationTimeS: scenario.simulation.tEndS,
    });

    // The AI only ever chose a sliceId and a time -- every other field of
    // the spec (quantity, plane, vector) is read back from the job's own
    // real scenario, not accepted from the AI's response.
    const chosen = scenario.slices.find((s) => s.id === proposal.sliceId);
    if (!chosen) {
      return NextResponse.json({ error: "AI proposed an unknown slice; try rephrasing your description." }, { status: 502 });
    }
    const spec: SmokeviewViewSpec = {
      sliceId: chosen.id,
      quantity: chosen.quantity,
      planeAxis: chosen.planeAxis,
      planeValue: chosen.planeValue,
      vector: Boolean(chosen.vector),
      timeS: proposal.timeS,
    };

    const outputDir = resolveLocalArtifactPath(job.id, "output");
    const { pngPath } = await renderSmokeviewSnapshot({ outputDir, chid: safeChid(job.id), jobId: job.id, spec });
    const bytes = fs.readFileSync(pngPath);
    fs.unlink(pngPath, () => undefined);

    return new NextResponse(bytes, {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
        "X-Smokeview-Rationale": encodeURIComponent(proposal.rationale),
        "X-Smokeview-Slice-Id": encodeURIComponent(chosen.id),
        "X-Smokeview-Time-S": String(spec.timeS),
      },
    });
  } catch (error) {
    if (error instanceof SmokeviewNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 501 });
    }
    console.error("Failed to render Smokeview view.", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not render the requested Smokeview view." },
      { status: 500 },
    );
  }
}
