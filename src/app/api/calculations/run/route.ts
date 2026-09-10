import { NextResponse } from "next/server";
import { calculationActor, canAccessCalculationModule, getCalculationApiUser } from "@/lib/calculations/access";
import { CalculationNotFoundError, saveCalculationCaseRun } from "@/lib/calculations/case-db";
import { getCalculationModule } from "@/lib/calculations/catalog";
import { portalCatalogue } from "@/lib/calculations/portal-catalogue";
import { runCalculationPython } from "@/lib/calculations/runner";

export const dynamic = "force-dynamic";

function optionalId(value: unknown) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to signed-in users only." }, { status: 403 });
  }

  const body = (await request.json()) as {
    slug?: string;
    title?: string;
    inputs?: Record<string, unknown>;
    projectId?: number | string | null;
    caseId?: number | string | null;
  };
  const moduleDef = body.slug ? getCalculationModule(body.slug) : null;
  if (!moduleDef || !canAccessCalculationModule(user.role, moduleDef)) {
    return NextResponse.json({ error: "Unknown calculation module." }, { status: 404 });
  }

  const actor = calculationActor(user);
  const inputs = body.inputs && typeof body.inputs === "object" ? body.inputs : {};
  const catalogue = portalCatalogue.find((item) => item.slug === moduleDef.slug);

  let parsed: { ok?: boolean; error?: string; result?: Record<string, unknown>; warning?: string; version?: string };
  try {
    const raw = await runCalculationPython(
      ["run", moduleDef.key],
      JSON.stringify({ inputs, actor: actor.name }),
    );
    parsed = JSON.parse(raw);
  } catch (error) {
    console.error("Calculation engine failed.", {
      requestId,
      slug: moduleDef.slug,
      moduleKey: moduleDef.key,
      error,
    });
    return NextResponse.json(
      { error: "Calculation engine failed.", requestId },
      { status: 500 },
    );
  }

  if (!parsed.ok || !parsed.result) {
    console.error("Calculation returned an unsuccessful payload.", {
      requestId,
      slug: moduleDef.slug,
      moduleKey: moduleDef.key,
      error: parsed.error,
    });
    return NextResponse.json({ error: "Calculation did not complete.", requestId }, { status: 400 });
  }

  const logText = Array.isArray(parsed.result.log)
    ? parsed.result.log.map((line) => String(line)).join("\n")
    : typeof parsed.result.log === "string"
      ? parsed.result.log
      : "";

  try {
    const principal = calculationActor(user);
    const saved = await saveCalculationCaseRun({
      principal,
      projectId: optionalId(body.projectId),
      caseId: optionalId(body.caseId),
      title: body.title?.trim() || moduleDef.title,
      moduleKey: moduleDef.key,
      moduleSlug: moduleDef.slug,
      moduleName: moduleDef.title,
      moduleVersion: typeof parsed.version === "string" && parsed.version ? parsed.version : catalogue?.version || "unversioned",
      inputs,
      output: parsed.result,
      logText,
      status: "completed",
    });

    return NextResponse.json(
      {
        ok: true,
        runId: saved.publicId,
        caseId: saved.caseId,
        projectId: saved.projectId,
        href: saved.href,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const status = error instanceof CalculationNotFoundError ? 404 : 400;
    console.error("Calculation result persistence failed.", {
      requestId,
      slug: moduleDef.slug,
      moduleKey: moduleDef.key,
      status,
      error,
    });
    return NextResponse.json(
      {
        error: status === 404 ? "Calculation case or project was not found." : "Calculation result was not saved.",
        requestId,
      },
      { status },
    );
  }
}
