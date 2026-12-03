import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { findAuthorizedJob } from "@/lib/fds/repository";
import { getEngineeringAiProvider } from "@/lib/fds/aiProvider";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Optional AI-assisted interpretation of an already-COMPLETE job's
 * deterministic result summary (master prompt section 31). The AI never
 * recomputes or alters resultSummary -- it only receives it as read-only
 * context. The browser must render this output under a clearly separate
 * "AI-assisted interpretation" heading, never merged with the calculated
 * values (src/components/fds/AiResultInterpretation.tsx).
 */
export async function POST(request: Request) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as { jobId?: string } | null;
  if (!body?.jobId) {
    return NextResponse.json({ error: "jobId is required." }, { status: 400 });
  }
  const job = await findAuthorizedJob(user, body.jobId);
  if (!job) {
    return NextResponse.json({ error: "Job was not found." }, { status: 404 });
  }
  if (job.status !== "COMPLETE") {
    return NextResponse.json({ error: "Interpretation is only available for a COMPLETE job." }, { status: 409 });
  }

  try {
    const provider = getEngineeringAiProvider();
    const interpretation = await provider.interpretFdsResult({
      scenario: job.scenarioJson,
      resultSummary: job.resultSummary,
    });
    await prisma.fdsJobEvent.create({
      data: { jobId: job.id, type: "AI_INTERPRETATION_CREATED", actorUserId: user.userId },
    });
    return NextResponse.json(interpretation);
  } catch (error) {
    console.error("FDS AI result interpretation failed.", error);
    return NextResponse.json({ error: "The AI interpretation assistant is temporarily unavailable." }, { status: 502 });
  }
}
