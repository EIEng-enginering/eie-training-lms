import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getFdsApiUser } from "@/lib/fds/access";
import { findAuthorizedJob } from "@/lib/fds/repository";
import { ArtifactAccessError, resolveAuthorizedArtifact } from "@/lib/fds/localArtifacts";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const CONTENT_TYPES: Record<string, string> = {
  ".fds": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".out": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".smv": "text/plain; charset=utf-8",
};

// Never expose the original PowerPoint course material publicly (AGENTS.md);
// unrelated to this route, but the same "never trust a raw client path"
// principle applies here -- the requested key is checked against this job's
// own artifact manifest (audit item 22.13), not resolved directly from the
// query string.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getFdsApiUser();
  if (!user) {
    return NextResponse.json({ error: "FDS CFD is available to authorized trainers and admins only." }, { status: 403 });
  }
  const { id } = await context.params;
  const job = await findAuthorizedJob(user, id);
  if (!job) {
    return NextResponse.json({ error: "Job was not found." }, { status: 404 });
  }

  const key = new URL(request.url).searchParams.get("key");
  if (!key) {
    return NextResponse.json({ error: "key query parameter is required." }, { status: 400 });
  }

  try {
    const { path: filePath, entry } = resolveAuthorizedArtifact(job, key);
    const bytes = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();

    await prisma.fdsJobEvent.create({
      data: { jobId: job.id, type: "ARTIFACT_DOWNLOADED", actorUserId: user.userId, message: key },
    });

    return new NextResponse(bytes, {
      headers: {
        "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
        "Content-Disposition": `attachment; filename="${path.basename(entry.key).replace(/"/g, "")}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof ArtifactAccessError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error("Failed to serve FDS artifact.", error);
    return NextResponse.json({ error: "Artifact could not be read." }, { status: 500 });
  }
}
