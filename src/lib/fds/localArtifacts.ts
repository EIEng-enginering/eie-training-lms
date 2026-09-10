import { resolve, sep } from "node:path";
import fs from "node:fs";
import type { FdsJob } from "@prisma/client";

const JOB_ID_RE = /^[A-Za-z0-9_-]+$/;

export class ArtifactAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArtifactAccessError";
  }
}

/** Resolve a job artifact key to an absolute filesystem path with no
 * traversal, mirroring calculations/fds/eie_fds/storage.py's
 * resolve_artifact_path. Callers must call this only after authorizing the
 * job AND checking the key against that job's own artifact manifest
 * (see resolveAuthorizedArtifact below) -- never on a raw client-supplied
 * path without that check (audit item 22.13). */
export function resolveLocalArtifactPath(jobId: string, artifactKey: string): string {
  const root = process.env.EIE_FDS_JOB_ROOT;
  if (!root) throw new ArtifactAccessError("EIE_FDS_JOB_ROOT is not configured");
  if (!JOB_ID_RE.test(jobId)) throw new ArtifactAccessError("Invalid job id");
  if (
    artifactKey.includes("\\") ||
    artifactKey.startsWith("/") ||
    artifactKey.split("/").some((part) => part === "" || part === "." || part === "..")
  ) {
    throw new ArtifactAccessError("Invalid artifact key");
  }
  const jobRoot = resolve(root, jobId);
  const target = resolve(jobRoot, artifactKey);
  if (target !== jobRoot && !target.startsWith(jobRoot + sep)) {
    throw new ArtifactAccessError("Artifact path escapes job root");
  }
  return target;
}

type ArtifactManifestEntry = { key: string; sizeBytes: number; sha256: string };

function readManifestEntries(job: Pick<FdsJob, "artifactManifest">): ArtifactManifestEntry[] {
  const manifest = job.artifactManifest as { artifacts?: unknown } | null;
  if (!manifest || !Array.isArray(manifest.artifacts)) return [];
  return manifest.artifacts.filter(
    (a): a is ArtifactManifestEntry =>
      !!a && typeof a === "object" && typeof (a as ArtifactManifestEntry).key === "string",
  );
}

/**
 * Authorize a requested artifact key against the job's own manifest (written
 * once by the worker after a successful run) before resolving a filesystem
 * path. This is the check that turns "the client asked for this string"
 * into "this exact file is something the worker actually produced for this
 * job" -- a client cannot request an arbitrary path even within the job
 * directory, only one of the manifest's own keys.
 */
export function resolveAuthorizedArtifact(job: Pick<FdsJob, "id" | "artifactManifest">, artifactKey: string) {
  const entries = readManifestEntries(job);
  const entry = entries.find((a) => a.key === artifactKey);
  if (!entry) {
    throw new ArtifactAccessError("Artifact key is not present in this job's manifest");
  }
  const path = resolveLocalArtifactPath(job.id, entry.key);
  const stat = fs.statSync(path);
  if (stat.size !== entry.sizeBytes) {
    throw new ArtifactAccessError("Artifact size no longer matches the recorded manifest entry");
  }
  return { path, entry };
}
