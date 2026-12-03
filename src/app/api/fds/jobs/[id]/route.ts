import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { findAuthorizedJob } from "@/lib/fds/repository";
import { toPublicJob } from "@/lib/fds/publicJob";

export const dynamic = "force-dynamic";

// Fail-closed on unauthorized access: an unauthorized or nonexistent job id
// both return 404, never a distinguishable 403 (audit item 22.4) -- so a
// client cannot use this endpoint to probe which job ids exist.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }
  const { id } = await context.params;
  const job = await findAuthorizedJob(user, id);
  if (!job) {
    return NextResponse.json({ error: "Job was not found." }, { status: 404 });
  }
  return NextResponse.json(toPublicJob(job), { headers: { "Cache-Control": "no-store" } });
}
