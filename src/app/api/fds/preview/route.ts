import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { FdsScenarioSchema } from "@/lib/fds/scenarioSchema";
import { getFdsPolicy } from "@/lib/fds/policy";
import { validateForQueue } from "@/lib/fds/serverValidation";
import { runFdsPython } from "@/lib/fds/pythonPreview";

export const dynamic = "force-dynamic";

// Same request contract as /api/fds/validate: the body is the scenario
// object directly (audit item 22.1). This is the request-time preview path
// only -- it never touches the database or launches FDS.
export async function POST(request: Request) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = FdsScenarioSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) },
      { status: 400 },
    );
  }

  const policy = getFdsPolicy();
  const jsResult = validateForQueue(parsed.data, policy);
  if (!jsResult.ok) {
    return NextResponse.json({ ok: false, errors: jsResult.errors, warnings: jsResult.warnings }, { status: 200 });
  }

  try {
    const pythonResult = await runFdsPython("preview", parsed.data);
    return NextResponse.json(pythonResult);
  } catch (error) {
    console.error("FDS Python preview failed.", error);
    return NextResponse.json({ ok: false, errors: ["The .fds preview generator could not be reached. Try again shortly."] }, { status: 502 });
  }
}
