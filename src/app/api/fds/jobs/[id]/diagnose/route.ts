import fs from "node:fs";
import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { findAuthorizedJob } from "@/lib/fds/repository";
import { resolveAuthorizedArtifact } from "@/lib/fds/localArtifacts";
import { getEngineeringAiProvider } from "@/lib/fds/aiProvider";
import { getFdsPolicy } from "@/lib/fds/policy";
import type { FdsScenario } from "@/lib/fds/contracts";

export const dynamic = "force-dynamic";

const DIAGNOSABLE_STATUSES = new Set(["FAILED_VALIDATION", "FAILED_EXECUTION", "FAILED_POSTPROCESSING", "TIMED_OUT"]);
const LOG_EXCERPT_MAX_CHARS = 4000;
const NOTE_MAX_CHARS = 4000;

/** Prefer FDS's own detailed run log (<CHID>.out) over the raw captured
 * stdout/stderr streams -- that's where FDS actually writes most of its
 * diagnostic "ERROR:"/"WARNING:" text, confirmed against real FDS 6.11.1
 * runs earlier in this project. Falls back to stderr, then stdout. */
function pickLogArtifactKey(manifest: unknown): string | null {
  const entries = manifest && typeof manifest === "object" ? (manifest as { artifacts?: unknown }).artifacts : null;
  if (!Array.isArray(entries)) return null;
  const keys = entries
    .map((e) => (e && typeof e === "object" ? (e as { key?: unknown }).key : null))
    .filter((k): k is string => typeof k === "string");
  return (
    keys.find((k) => k.startsWith("output/") && k.endsWith(".out")) ??
    keys.find((k) => k === "output/fds.stderr.log") ??
    keys.find((k) => k === "output/fds.stdout.log") ??
    null
  );
}

/**
 * AI-assisted "diagnose and fix" for a job that failed to run to completion
 * (master prompt: closing the loop when a real FDS run fails, not just a
 * pre-run validation error). Reuses the SAME two AI provider methods and
 * response shapes the case-drafting assistants already use --
 * draftRawFdsCase for RAW_FDS_TEXT (returns a corrected full draft) and
 * draftFdsCase for PRESCRIBED_SURFACE_FIRE (returns field proposals) -- so
 * the browser can show the result in the exact same review/accept UI
 * already built for those, rather than a new one-off mechanism.
 *
 * The failed job's own scenario is returned alongside the draft so the
 * workspace can load it back into the editor: a terminal job's scenario
 * isn't otherwise recoverable from the browser (FdsJobPublic deliberately
 * omits scenarioJson).
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }
  const { id } = await context.params;
  const job = await findAuthorizedJob(user, id);
  if (!job) {
    return NextResponse.json({ error: "Job was not found." }, { status: 404 });
  }
  if (!DIAGNOSABLE_STATUSES.has(job.status)) {
    return NextResponse.json(
      { error: "This job did not fail -- there is nothing to diagnose." },
      { status: 409 },
    );
  }

  const body = (await request.json().catch(() => null)) as { note?: string } | null;
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, NOTE_MAX_CHARS) : "";

  const problems: string[] = [];
  if (job.errorCode || job.errorMessage) {
    problems.push(`${job.errorCode ?? "ERROR"}: ${job.errorMessage ?? "(no message recorded)"}`);
  }
  const logKey = pickLogArtifactKey(job.artifactManifest);
  if (logKey) {
    try {
      const { path } = resolveAuthorizedArtifact(job, logKey);
      const text = fs.readFileSync(path, "utf8");
      const excerpt = text.length > LOG_EXCERPT_MAX_CHARS ? text.slice(-LOG_EXCERPT_MAX_CHARS) : text;
      if (excerpt.trim()) {
        problems.push(`Tail of ${logKey}:\n${excerpt}`);
      }
    } catch {
      // Best-effort only -- the errorCode/errorMessage above is still useful without it.
    }
  }

  if (!problems.length) {
    return NextResponse.json({ error: "This job has no recorded error to diagnose." }, { status: 409 });
  }

  const scenario = job.scenarioJson as unknown as FdsScenario;

  try {
    const provider = getEngineeringAiProvider();
    if (scenario.scenarioType === "RAW_FDS_TEXT") {
      const policy = getFdsPolicy();
      const draft = await provider.draftRawFdsCase({
        description: note,
        currentRawFdsText: scenario.rawFdsText,
        validationErrors: problems,
        allowedNamelistGroups: policy.rawFds.allowedNamelistGroups,
        allowedQuantities: policy.rawFds.allowedQuantities,
      });
      return NextResponse.json({ scenarioType: "RAW_FDS_TEXT", originalScenario: scenario, draft });
    }

    const draft = await provider.draftFdsCase({
      description: [
        note,
        "This scenario was queued and actually run, but the run failed. Diagnose why and propose field fixes.",
        ...problems,
      ]
        .filter(Boolean)
        .join("\n\n"),
      currentScenario: scenario,
    });
    return NextResponse.json({ scenarioType: "PRESCRIBED_SURFACE_FIRE", originalScenario: scenario, draft });
  } catch (error) {
    console.error("FDS AI failure diagnosis failed.", error);
    return NextResponse.json({ error: "The AI diagnosis assistant is temporarily unavailable." }, { status: 502 });
  }
}
