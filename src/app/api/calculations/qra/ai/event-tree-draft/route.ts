import { NextResponse } from "next/server";
import { canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { getCalculationModule } from "@/lib/calculations/catalog";
import { QRA_AI_DESCRIPTION_MAX_CHARS, getQraAiProvider } from "@/lib/calculations/qraAiProvider";

export const dynamic = "force-dynamic";

/**
 * QRA event-tree/scenario *structure* assistant. Proposes branch and
 * scenario skeletons (names/groupings only) from the project's already-
 * defined materials/systems/weather -- never a probability, frequency or
 * occupancy value. See QRA_EVENT_TREE_STRUCTURE_SYSTEM_RULES for the full
 * rules and qraEventTreeStructureProposal.ts for how an accepted proposal
 * is written into the form with probability/occupancy fields left blank.
 * Modelled directly on src/app/api/calculations/qra/ai/project-draft/route.ts.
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

  const body = (await request.json().catch(() => null)) as { description?: string; currentProject?: unknown } | null;
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  if (description.length > QRA_AI_DESCRIPTION_MAX_CHARS) {
    return NextResponse.json({ error: `description is too long (max ${QRA_AI_DESCRIPTION_MAX_CHARS.toLocaleString("en-US")} characters).` }, { status: 400 });
  }
  if (!body || typeof body !== "object" || body.currentProject === undefined) {
    return NextResponse.json({ error: "currentProject is required (materials/systems/weather already defined in this project)." }, { status: 400 });
  }

  try {
    const provider = getQraAiProvider();
    const draft = await provider.draftEventTreeStructure({ description, currentProject: body.currentProject });
    return NextResponse.json(draft);
  } catch (error) {
    console.error("QRA AI event-tree structure draft failed.", error);
    return NextResponse.json({ error: "The AI event-tree assistant is temporarily unavailable." }, { status: 502 });
  }
}
