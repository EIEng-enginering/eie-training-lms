import { NextResponse } from "next/server";
import { canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { getCalculationModule } from "@/lib/calculations/catalog";
import { QRA_AI_DESCRIPTION_MAX_CHARS, getQraAiProvider } from "@/lib/calculations/qraAiProvider";

export const dynamic = "force-dynamic";

/**
 * QRA whole-project draft assistant. Extends the Phase 6 material
 * assistant to propose a starting draft across materials/systems/
 * inventories/weather/population from a single plant description.
 * Deliberately never proposes event-tree branches, scenario definitions
 * or leak-frequency parts-count rows -- see
 * QRA_PROJECT_DRAFT_SYSTEM_RULES for why. Returns structured proposals
 * only -- never applied automatically. Modelled directly on
 * src/app/api/calculations/qra/ai/material-draft/route.ts.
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

  const body = (await request.json().catch(() => null)) as { description?: string } | null;
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  if (!description) {
    return NextResponse.json({ error: "description is required." }, { status: 400 });
  }
  if (description.length > QRA_AI_DESCRIPTION_MAX_CHARS) {
    return NextResponse.json({ error: `description is too long (max ${QRA_AI_DESCRIPTION_MAX_CHARS.toLocaleString("en-US")} characters).` }, { status: 400 });
  }

  try {
    const provider = getQraAiProvider();
    const draft = await provider.draftProject({ description });
    return NextResponse.json(draft);
  } catch (error) {
    console.error("QRA AI project draft failed.", error);
    return NextResponse.json({ error: "The AI project assistant is temporarily unavailable." }, { status: 502 });
  }
}
