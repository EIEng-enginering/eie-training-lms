import { NextResponse } from "next/server";
import { canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { getCalculationModule } from "@/lib/calculations/catalog";
import { QRA_AI_DESCRIPTION_MAX_CHARS, getQraAiProvider } from "@/lib/calculations/qraAiProvider";

export const dynamic = "force-dynamic";

/**
 * QRA Material Input Assistant (Integrated QRA programme, Phase 6 --
 * docs/consequence/INTEGRATED_QRA_PROGRAMME.md). Returns structured
 * material proposals/questions only -- never applied automatically. The
 * browser shows each proposal for explicit accept/reject
 * (QRAManualForm.tsx applies an accepted one through
 * buildAcceptedMaterialRow(), which enforces the field allowlist).
 * Modelled directly on src/app/api/fds/ai/case-draft/route.ts.
 */
export async function POST(request: Request) {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to signed-in users only." }, { status: 403 });
  }

  const moduleDef = getCalculationModule("qra");
  if (!moduleDef || !canAccessCalculationModule(user.role, moduleDef)) {
    return NextResponse.json({ error: "QRA is not available for this account." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as { description?: string; currentMaterials?: unknown } | null;
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  if (!description) {
    return NextResponse.json({ error: "description is required." }, { status: 400 });
  }
  if (description.length > QRA_AI_DESCRIPTION_MAX_CHARS) {
    return NextResponse.json({ error: `description is too long (max ${QRA_AI_DESCRIPTION_MAX_CHARS.toLocaleString("en-US")} characters).` }, { status: 400 });
  }

  try {
    const provider = getQraAiProvider();
    const draft = await provider.draftMaterial({ description, currentMaterials: body?.currentMaterials });
    return NextResponse.json(draft);
  } catch (error) {
    console.error("QRA AI material draft failed.", error);
    return NextResponse.json({ error: "The AI material assistant is temporarily unavailable." }, { status: 502 });
  }
}
