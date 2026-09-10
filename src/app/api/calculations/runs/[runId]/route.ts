import { NextResponse } from "next/server";
import { calculationActor, canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { getSavedRun } from "@/lib/calculations/case-db";

export const dynamic = "force-dynamic";

function savedToCaseRecord(saved: NonNullable<Awaited<ReturnType<typeof getSavedRun>>>) {
  const numericId = Number(saved.publicId);
  const result = saved.output;
  return {
    id: Number.isFinite(numericId) ? numericId : saved.runId,
    title: saved.title,
    workflowStatus: saved.workflowStatus,
    notes: saved.notes,
    assumptions: saved.assumptions,
    createdAt: saved.createdAt,
    updatedAt: saved.executedAt,
    module: { id: 0, name: saved.moduleName, key: saved.moduleKey, version: saved.moduleVersion },
    project: {
      id: saved.projectId,
      name: saved.projectName,
      organisation: { id: 0, name: "Enhance Integration Engineering", code: "EIE", isActive: true },
    },
    inputs: saved.inputs,
    inputVersion: saved.inputVersion ?? 1,
    latestRun: {
      id: saved.runId,
      status: saved.status,
      executedAt: saved.executedAt,
      inputVersion: saved.inputVersion,
      logLines: saved.logText ? saved.logText.split(/\r?\n/) : [],
    },
    result: {
      id: saved.runId,
      summary: result,
      chart: result.chart ?? { series: [] },
      riskMatrix: result.risk_matrix ?? null,
      createdAt: saved.executedAt,
    },
    uploads: [],
    workflowEvents: [],
    canEdit: saved.workflowStatus !== "Issued",
    clonedFromCaseId: null,
  };
}

export async function GET(_request: Request, context: { params: Promise<{ runId: string }> }) {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to signed-in users only." }, { status: 403 });
  }

  const { runId } = await context.params;
  const principal = calculationActor(user);
  const saved = await getSavedRun(principal, runId);
  if (saved && canAccessCalculationModule(user.role, { slug: saved.moduleSlug, key: saved.moduleKey })) {
    return NextResponse.json(
      {
        run: saved,
        caseRecord: savedToCaseRecord(saved),
        savedCase: { id: saved.caseId, href: `/calculations/cases/${saved.caseId}` },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json({ error: "Calculation run was not found." }, { status: 404 });
}
