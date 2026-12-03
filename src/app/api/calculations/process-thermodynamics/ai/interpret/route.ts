import { NextResponse } from "next/server";
import { canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { getCalculationModule } from "@/lib/calculations/catalog";
import {
  PROCESS_THERMO_AI_REPORT_PACKAGE_MAX_CHARS,
  getProcessThermodynamicsAiProvider,
} from "@/lib/calculations/processThermodynamicsAiProvider";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getCalculationApiUser();
  if (!user) return NextResponse.json({ error: "Calculations are available to signed-in users only." }, { status: 403 });

  const moduleDef = getCalculationModule("process-thermodynamics");
  if (!moduleDef || !canAccessCalculationModule(user.role, moduleDef)) {
    return NextResponse.json({ error: "Process & Thermodynamics is not available for this account." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as { reportPackage?: unknown } | null;
  if (!body || body.reportPackage === undefined || body.reportPackage === null) {
    return NextResponse.json({ error: "reportPackage is required." }, { status: 400 });
  }
  const serialized = JSON.stringify(body.reportPackage);
  if (serialized.length > PROCESS_THERMO_AI_REPORT_PACKAGE_MAX_CHARS) {
    return NextResponse.json({ error: "reportPackage is too large for AI interpretation." }, { status: 400 });
  }

  try {
    const interpretation = await getProcessThermodynamicsAiProvider().interpretRun({ reportPackage: body.reportPackage });
    return NextResponse.json(interpretation);
  } catch (error) {
    console.error("Process & Thermodynamics AI interpretation failed.", error);
    return NextResponse.json({ error: "The AI results assistant is temporarily unavailable." }, { status: 502 });
  }
}
