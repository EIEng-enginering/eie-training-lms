import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { getEngineeringAiProvider } from "@/lib/fds/aiProvider";

export const dynamic = "force-dynamic";

/**
 * AI Case Assistant (master prompt section 13). Returns structured
 * proposals/questions only -- the response is never applied to a scenario
 * automatically. The browser shows each proposal for explicit accept/reject
 * (src/components/fds/AiProposalReview.tsx applies accepted ones through
 * applyAcceptedScalarProposal, which enforces the path allowlist and
 * demotes any AI-claimed CONTROLLED_DATABASE/CALCULATED status).
 */
export async function POST(request: Request) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as
    | { description?: string; currentScenario?: unknown }
    | null;
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  if (!description) {
    return NextResponse.json({ error: "description is required." }, { status: 400 });
  }
  if (description.length > 8000) {
    return NextResponse.json({ error: "description is too long (max 8000 characters)." }, { status: 400 });
  }

  try {
    const provider = getEngineeringAiProvider();
    const draft = await provider.draftFdsCase({ description, currentScenario: body?.currentScenario });
    return NextResponse.json(draft);
  } catch (error) {
    console.error("FDS AI case draft failed.", error);
    return NextResponse.json({ error: "The AI case assistant is temporarily unavailable." }, { status: 502 });
  }
}
