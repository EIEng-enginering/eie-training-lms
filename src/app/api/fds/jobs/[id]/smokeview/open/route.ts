import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { findAuthorizedJob } from "@/lib/fds/repository";
import { resolveLocalArtifactPath } from "@/lib/fds/localArtifacts";
import { openSmokeviewInteractive, safeChid, SMOKEVIEW_ELIGIBLE_STATUSES, SmokeviewNotConfiguredError } from "@/lib/fds/smokeview";

export const dynamic = "force-dynamic";

/**
 * Opens the official NIST Smokeview application, interactively, against
 * this job's real local output files. Local-only by design -- see the
 * header comment in src/lib/fds/smokeview.ts: there is no server-side GUI
 * on a real (Azure) deployment, so this only does anything useful when the
 * Next.js server and the browser are on the same machine.
 */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }
  const { id } = await context.params;
  const job = await findAuthorizedJob(user, id);
  if (!job) {
    return NextResponse.json({ error: "Job was not found." }, { status: 404 });
  }
  if (!SMOKEVIEW_ELIGIBLE_STATUSES.has(job.status)) {
    return NextResponse.json(
      { error: "Smokeview is only available once FDS has actually started running for this job." },
      { status: 409 },
    );
  }

  try {
    const outputDir = resolveLocalArtifactPath(job.id, "output");
    openSmokeviewInteractive({ outputDir, chid: safeChid(job.id) });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof SmokeviewNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 501 });
    }
    console.error("Failed to open Smokeview.", error);
    return NextResponse.json({ error: "Could not launch Smokeview." }, { status: 500 });
  }
}
