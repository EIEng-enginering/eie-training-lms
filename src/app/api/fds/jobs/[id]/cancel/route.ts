import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { requestCancellation } from "@/lib/fds/repository";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }
  const { id } = await context.params;
  const outcome = await requestCancellation(user, id);

  switch (outcome) {
    case "NOT_FOUND":
      return NextResponse.json({ error: "Job was not found." }, { status: 404 });
    case "NOT_CANCELLABLE":
      return NextResponse.json({ error: "Job is not in a cancellable state." }, { status: 409 });
    case "CANCELLED_BEFORE_CLAIM":
      return NextResponse.json({ ok: true, status: "CANCELLED" });
    case "CANCELLATION_REQUESTED":
      return NextResponse.json({ ok: true, status: "CANCELLATION_REQUESTED" });
  }
}
