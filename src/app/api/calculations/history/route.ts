import { NextResponse } from "next/server";
import { calculationActor, canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { listModuleHistory } from "@/lib/calculations/case-db";
import { getCalculationModule } from "@/lib/calculations/catalog";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to signed-in users only." }, { status: 403 });
  }

  const slug = new URL(request.url).searchParams.get("slug")?.trim() ?? "";
  const moduleDef = getCalculationModule(slug);
  if (!slug || slug.length > 80 || !moduleDef || !canAccessCalculationModule(user.role, moduleDef)) {
    return NextResponse.json({ error: "A calculation module is required." }, { status: 400 });
  }

  return NextResponse.json(
    { cases: await listModuleHistory(calculationActor(user), slug) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
