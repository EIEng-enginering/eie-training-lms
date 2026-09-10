import { NextResponse } from "next/server";
import { calculationActor, getCalculationApiUser } from "@/lib/calculations/access";
import { createProject, listProjects } from "@/lib/calculations/case-db";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to trainers and admins only." }, { status: 403 });
  }
  return NextResponse.json({ projects: await listProjects(calculationActor(user)) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to trainers and admins only." }, { status: 403 });
  }
  const body = (await request.json()) as { name?: string; reference?: string; description?: string };
  try {
    const project = await createProject(calculationActor(user), {
      name: body.name || "",
      reference: body.reference,
      description: body.description,
    });
    return NextResponse.json({ project }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Project was not saved." }, { status: 400 });
  }
}
