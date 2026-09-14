import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { getEngineeringAiProvider } from "@/lib/fds/aiProvider";
import { getFdsPolicy } from "@/lib/fds/policy";

export const dynamic = "force-dynamic";

const MAX_VALIDATION_ERRORS = 100;

/**
 * AI Case Assistant for the RAW_FDS_TEXT scenario mode: drafts a full FDS
 * input body (not a per-field proposal list -- there's no fixed field list
 * for freeform namelist text). The response is never applied to the
 * scenario automatically; FdsCaseWorkspace.tsx loads it into the editor for
 * a human to read and explicitly mark reviewed, and it is independently
 * parsed/validated against calculations/fds/eie_fds/raw_validation.py's
 * allowlists before it can ever be queued.
 *
 * Also doubles as the "fix errors" entry point: when the browser passes
 * `validationErrors` (from a prior failed Validate call on
 * `currentRawFdsText`), the assistant's job shifts from drafting fresh to
 * fixing exactly those errors. `description` is then optional -- it becomes
 * the free-text space the engineer can use to steer the fix, not a
 * requirement, since "just fix it" is a valid request on its own.
 */
export async function POST(request: Request) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as
    | { description?: string; currentRawFdsText?: string; validationErrors?: unknown }
    | null;
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const validationErrors = Array.isArray(body?.validationErrors)
    ? body.validationErrors.filter((e): e is string => typeof e === "string").slice(0, MAX_VALIDATION_ERRORS)
    : [];

  if (!description && !validationErrors.length) {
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
      validationErrors: validationErrors.length ? validationErrors : undefined,
      allowedNamelistGroups: policy.rawFds.allowedNamelistGroups,
      allowedQuantities: policy.rawFds.allowedQuantities,
    });
    return NextResponse.json(draft);
  } catch (error) {
    console.error("FDS AI raw case draft failed.", error);
    return NextResponse.json({ error: "The AI case assistant is temporarily unavailable." }, { status: 502 });
  }
}
