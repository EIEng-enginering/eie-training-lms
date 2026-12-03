import { NextResponse } from "next/server";
import { calculationActor, canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { getSavedRun } from "@/lib/calculations/case-db";
import { buildQraReport } from "@/lib/calculations/qraReport";

export const dynamic = "force-dynamic";

/**
 * Integrated QRA report (Integrated QRA programme, Phase 9 --
 * docs/consequence/INTEGRATED_QRA_PROGRAMME.md,
 * REPORTING_AND_EXPORT_SPEC.md section 1). Assembles an already-completed
 * run's stored, deterministic output (plus the case's own workflow-status
 * record) into a structured report -- never recalculates anything. Same
 * project-ownership authorization as runs/[runId]/route.ts.
 */
export async function GET(_request: Request, context: { params: Promise<{ runId: string }> }) {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to signed-in users only." }, { status: 403 });
  }

  const { runId } = await context.params;
  const principal = calculationActor(user);
  const saved = await getSavedRun(principal, runId);
  if (!saved || !canAccessCalculationModule(user.role, { slug: saved.moduleSlug, key: saved.moduleKey })) {
    return NextResponse.json({ error: "Run was not found." }, { status: 404 });
  }
  if (saved.moduleKey !== "qra") {
    return NextResponse.json({ error: "This report is only available for QRA runs." }, { status: 400 });
  }

  const report = buildQraReport({
    runId: saved.publicId,
    output: saved.output,
    caseWorkflowStatus: saved.workflowStatus,
  });
  return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } });
}
