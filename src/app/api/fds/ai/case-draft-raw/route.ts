import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { getEngineeringAiProvider } from "@/lib/fds/aiProvider";
import { getFdsPolicy } from "@/lib/fds/policy";

export const dynamic = "force-dynamic";

/**
 * AI Case Assistant for the RAW_FDS_TEXT scenario mode: drafts a full FDS
 * input body (not a per-field proposal list -- there's no fixed field list
 * for freeform namelist text). The response is never applied to the
 * scenario automatically; FdsCaseWorkspace.tsx loads it into the editor for
 * a human to read and explicitly mark reviewed, and it is independently
 * parsed/validated against calculations/fds/eie_fds/raw_validation.py's
 * allowlists before it can ever be queued.
 */
export async function POST(request: Request) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as
    | { description?: string; currentRawFdsText?: string }
    | null;
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  if (!description) {
    return NextResponse.json({ error: "description is required." }, { status: 400 });
  }
  if (description.length > 8000) {
    return NextResponse.json({ error: "description is too long (max 8000 characters)." }, { status: 400 });
  }

  try {
    const policy = getFdsPolicy();
    const provider = getEngineeringAiProvider();
    const draft = await provider.draftRawFdsCase({
      description,
      currentRawFdsText: typeof body?.currentRawFdsText === "string" ? body.currentRawFdsText : undefined,
      allowedNamelistGroups: policy.rawFds.allowedNamelistGroups,
      allowedQuantities: policy.rawFds.allowedQuantities,
    });
    return NextResponse.json(draft);
  } catch (error) {
    console.error("FDS AI raw case draft failed.", error);
    return NextResponse.json({ error: "The AI case assistant is temporarily unavailable." }, { status: 502 });
  }
}
