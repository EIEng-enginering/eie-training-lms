import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArtifactAccessError, resolveAuthorizedArtifact, resolveLocalArtifactPath } from "./localArtifacts";
import type { FdsJob } from "@prisma/client";

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "eie-fds-artifacts-"));
  vi.stubEnv("EIE_FDS_JOB_ROOT", root);
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("resolveLocalArtifactPath", () => {
  it("resolves a valid nested key inside the job root", () => {
    const resolved = resolveLocalArtifactPath("job1", "output/case_hrr.csv");
    expect(resolved.startsWith(path.resolve(root, "job1"))).toBe(true);
  });

  it("rejects a traversal attempt", () => {
    expect(() => resolveLocalArtifactPath("job1", "../job2/secret.fds")).toThrow(ArtifactAccessError);
  });

  it("rejects a leading-slash key", () => {
    expect(() => resolveLocalArtifactPath("job1", "/etc/passwd")).toThrow(ArtifactAccessError);
  });

  it("rejects an invalid job id", () => {
    expect(() => resolveLocalArtifactPath("../escape", "case.fds")).toThrow(ArtifactAccessError);
  });
});

describe("resolveAuthorizedArtifact", () => {
  it("only allows a key present in the job's own manifest", () => {
    const jobDir = path.join(root, "job1", "output");
    mkdirSync(jobDir, { recursive: true });
    const filePath = path.join(jobDir, "case_hrr.csv");
    writeFileSync(filePath, "hello");

    const job = {
      id: "job1",
      artifactManifest: { artifacts: [{ key: "output/case_hrr.csv", sizeBytes: 5, sha256: "x" }] },
    } as unknown as Pick<FdsJob, "id" | "artifactManifest">;

    const { path: resolved } = resolveAuthorizedArtifact(job, "output/case_hrr.csv");
    expect(resolved).toBe(filePath);
  });

  it("rejects a key not present in the manifest even if the file exists on disk", () => {
    const jobDir = path.join(root, "job1", "output");
    mkdirSync(jobDir, { recursive: true });
    writeFileSync(path.join(jobDir, "not_in_manifest.fds"), "secret");

    const job = {
      id: "job1",
      artifactManifest: { artifacts: [] },
    } as unknown as Pick<FdsJob, "id" | "artifactManifest">;

    expect(() => resolveAuthorizedArtifact(job, "output/not_in_manifest.fds")).toThrow(ArtifactAccessError);
  });
});
