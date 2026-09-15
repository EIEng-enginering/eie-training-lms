import { NextResponse } from "next/server";
import { calculationActor, canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { getSavedRun } from "@/lib/calculations/case-db";
import { getQraAiProvider } from "@/lib/calculations/qraAiProvider";
import { buildQraRunSummaryForAi } from "@/lib/calculations/qraRunSummary";

export const dynamic = "force-dynamic";

/**
 * QRA Output Analyst (Integrated QRA programme, Phase 7 --
 * docs/consequence/INTEGRATED_QRA_PROGRAMME.md). Interprets an
 * already-COMPLETE QRA run's stored, deterministic output -- the AI never
 * recomputes or alters it, only receives a bounded summary
 * (qraRunSummary.ts) as read-only context. Modelled directly on
 * src/app/api/fds/ai/result-interpretation/route.ts. The browser must
 * render this output under a clearly separate "AI-assisted
 * interpretation" heading, never merged with the calculated values
 * (QRAResultWorkspace.tsx).
 */
export async function POST(request: Request) {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to signed-in users only." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as { runId?: string | number } | null;
  const runId = body?.runId !== undefined && body.runId !== null ? String(body.runId) : "";
  if (!runId) {
    return NextResponse.json({ error: "runId is required." }, { status: 400 });
  }

  const principal = calculationActor(user);
  const saved = await getSavedRun(principal, runId);
  if (!saved || !canAccessCalculationModule(user.role, { slug: saved.moduleSlug, key: saved.moduleKey })) {
    return NextResponse.json({ error: "Run was not found." }, { status: 404 });
  }
  if (saved.moduleKey !== "qra") {
    return NextResponse.json({ error: "This assistant only interprets QRA runs." }, { status: 400 });
  }
  if (saved.status !== "completed") {
    return NextResponse.json({ error: "Interpretation is only available for a completed run." }, { status: 409 });
  }

  try {
    const runSummary = buildQraRunSummaryForAi(saved.output);
    const provider = getQraAiProvider();
    const interpretation = await provider.interpretRun({ runSummary });
    return NextResponse.json(interpretation);
  } catch (error) {
    console.error("QRA AI run interpretation failed.", error);
    return NextResponse.json({ error: "The AI interpretation assistant is temporarily unavailable." }, { status: 502 });
  }
}
