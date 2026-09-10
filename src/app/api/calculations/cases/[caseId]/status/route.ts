import { NextResponse } from "next/server";
import { calculationActor, canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { CalculationNotFoundError, changeCaseStatus, getCaseDetail } from "@/lib/calculations/case-db";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ caseId: string }> }) {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to signed-in users only." }, { status: 403 });
  }
  const { caseId } = await context.params;
  const id = Number(caseId);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Case was not found." }, { status: 404 });
  }
  const body = (await request.json()) as { status?: string; note?: string };
  try {
    const principal = calculationActor(user);
    const existing = await getCaseDetail(principal, id);
    if (!existing || !canAccessCalculationModule(user.role, { slug: existing.moduleSlug, key: existing.moduleKey })) {
      return NextResponse.json({ error: "Case was not found." }, { status: 404 });
    }
    const detail = await changeCaseStatus(principal, id, body.status || "", body.note);
    return NextResponse.json({ case: detail }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof CalculationNotFoundError ? 404 : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Status was not changed." }, { status });
  }
}
