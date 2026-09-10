import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { FdsScenarioSchema } from "@/lib/fds/scenarioSchema";
import { getFdsPolicy } from "@/lib/fds/policy";
import { validateForQueue } from "@/lib/fds/serverValidation";
import { runFdsPython } from "@/lib/fds/pythonPreview";

export const dynamic = "force-dynamic";

// Contract: the request body IS the scenario object directly, not
// {"scenario": {...}} -- this is the exact mismatch flagged in audit item
// 22.1 against Rev A. /api/fds/preview uses the identical contract.
export async function POST(request: Request) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = FdsScenarioSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`), warnings: [], mesh: null },
      { status: 400 },
    );
  }

  const policy = getFdsPolicy();
  const jsResult = validateForQueue(parsed.data, policy);
  if (!jsResult.ok) {
    return NextResponse.json({ ok: false, errors: jsResult.errors, warnings: jsResult.warnings, mesh: jsResult.mesh }, { status: 200 });
  }

  try {
    const pythonResult = (await runFdsPython("validate", parsed.data)) as {
      ok: boolean;
      errors: string[];
      warnings: string[];
      mesh: unknown;
    };
    return NextResponse.json(pythonResult);
  } catch (error) {
    console.error("FDS Python validate failed.", error);
    return NextResponse.json(
      { ok: false, errors: ["The deterministic validator could not be reached. Try again shortly."], warnings: [], mesh: jsResult.mesh },
      { status: 502 },
    );
  }
}
