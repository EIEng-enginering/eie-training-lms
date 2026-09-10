import { NextResponse } from "next/server";
import { canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { getCalculationModule, getCalculationModuleByKey } from "@/lib/calculations/catalog";
import { runCalculationPython } from "@/lib/calculations/runner";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = crypto.randomUUID();
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to signed-in users only." }, { status: 403 });
  }

  const url = new URL(request.url);
  const moduleKey = url.searchParams.get("module") || "";
  const slug = url.searchParams.get("slug") || "";
  const moduleDef = slug ? getCalculationModule(slug) : null;
  const resolvedModule = moduleDef ?? (moduleKey ? getCalculationModuleByKey(moduleKey) : null);
  const key = moduleKey || resolvedModule?.key;
  if (!key || !resolvedModule || !canAccessCalculationModule(user.role, resolvedModule)) {
    return NextResponse.json({ error: "Unknown calculation module." }, { status: 404 });
  }

  try {
    const raw = await runCalculationPython(["schema", key]);
    const payload = JSON.parse(raw) as Record<string, unknown>;
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Calculation schema failed.", { requestId, moduleKey: key, error });
    return NextResponse.json(
      { error: "Could not load the calculation schema.", requestId },
      { status: 500 },
    );
  }
}
