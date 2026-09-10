import { NextResponse } from "next/server";
import { calculationActor, canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { CalculationNotFoundError, getCaseDetail, updateCaseDetails } from "@/lib/calculations/case-db";

export const dynamic = "force-dynamic";

function caseIdFrom(value: string) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function GET(_request: Request, context: { params: Promise<{ caseId: string }> }) {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to signed-in users only." }, { status: 403 });
  }
  const { caseId } = await context.params;
  const id = caseIdFrom(caseId);
  const principal = calculationActor(user);
  const detail = id ? await getCaseDetail(principal, id) : null;
  if (!detail || !canAccessCalculationModule(user.role, { slug: detail.moduleSlug, key: detail.moduleKey })) {
    return NextResponse.json({ error: "Case was not found." }, { status: 404 });
  }
  return NextResponse.json({ case: detail }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request, context: { params: Promise<{ caseId: string }> }) {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to signed-in users only." }, { status: 403 });
  }
  const { caseId } = await context.params;
  const id = caseIdFrom(caseId);
  if (!id) {
    return NextResponse.json({ error: "Case was not found." }, { status: 404 });
  }
  const body = (await request.json()) as { title?: string; notes?: string | null; assumptions?: string | null };
  try {
    const existing = await getCaseDetail(calculationActor(user), id);
    if (!existing || !canAccessCalculationModule(user.role, { slug: existing.moduleSlug, key: existing.moduleKey })) {
      return NextResponse.json({ error: "Case was not found." }, { status: 404 });
    }
    const detail = await updateCaseDetails(calculationActor(user), id, body);
    return NextResponse.json({ case: detail }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof CalculationNotFoundError ? 404 : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Case was not updated." }, { status });
  }
}
