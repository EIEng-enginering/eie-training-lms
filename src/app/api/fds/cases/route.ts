import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { createFdsCase, listFdsCases } from "@/lib/fds/caseSetup";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }
  const cases = await listFdsCases(user);
  return NextResponse.json({
    cases: cases.map((c) => ({
      id: c.id,
      title: c.title,
      projectId: c.projectId,
      projectName: c.project.name,
      workflowStatus: c.workflowStatus,
      jobCount: c._count.fdsJobs,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })),
  });
}

export async function POST(request: Request) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as { title?: string; projectId?: number };
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) {
    return NextResponse.json({ error: "title is required." }, { status: 400 });
  }
  try {
    const created = await createFdsCase(user, { projectId: body.projectId ?? null, title });
    return NextResponse.json({ id: created.id, title: created.title }, { status: 201 });
  } catch (error) {
    console.error("Failed to create FDS case.", error);
    return NextResponse.json({ error: "Project was not found or is not owned by this user." }, { status: 404 });
  }
}
