import { NextResponse } from "next/server";
import { calculationActor, canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { CalculationNotFoundError, addCaseUpload, getCaseDetail } from "@/lib/calculations/case-db";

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
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json({ error: "Choose a file to attach." }, { status: 400 });
  }
  if (file.size > 20 * 1024 * 1024) {
    return NextResponse.json({ error: "Attachments are limited to 20 MB." }, { status: 400 });
  }
  try {
    const principal = calculationActor(user);
    const existing = await getCaseDetail(principal, id);
    if (!existing || !canAccessCalculationModule(user.role, { slug: existing.moduleSlug, key: existing.moduleKey })) {
      return NextResponse.json({ error: "Case was not found." }, { status: 404 });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const upload = await addCaseUpload(principal, id, {
      originalName: file.name,
      contentType: file.type,
      bytes,
    });
    return NextResponse.json({ upload }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof CalculationNotFoundError ? 404 : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "File was not attached." }, { status });
  }
}
