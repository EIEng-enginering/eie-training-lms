import { createHash } from "node:crypto";

/**
 * Deterministic input fingerprinting (Integrated QRA programme, Phase 8
 * -- docs/consequence/INTEGRATED_QRA_PROGRAMME.md,
 * PHASED_IMPLEMENTATION_PLAN.md's "deterministic fingerprints" task).
 *
 * Mirrors src/lib/fds/canonical.ts's stableJsonStringify()/sha256Utf8()
 * exactly (object keys sorted recursively before stringifying, so two
 * JS objects with the same data in a different key order hash
 * identically). Duplicated rather than imported from src/lib/fds/ --
 * that module is FDS-specific infrastructure, and importing it from the
 * shared calculations layer would be a backwards dependency (a specific
 * module importing from a specific module). This is small enough
 * (~15 lines) that duplicating it is less risky than restructuring a
 * working, tested FDS import for an unrelated consumer.
 *
 * A hash built from this is a reusable fingerprint for any calculation
 * module's input payload -- ready for result caching/deduplication, an
 * explicit next step this phase deliberately does not wire into the
 * shared run-persistence path yet (see docs/consequence/
 * INTEGRATED_QRA_PROGRAMME.md Phase 8's decision record).
 */
export function stableJsonStringify(value: unknown): string {
  return JSON.stringify(sortRecursively(value));
}

export function sha256Utf8(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function canonicalInputFingerprint(value: unknown): string {
  return sha256Utf8(stableJsonStringify(value));
}

function sortRecursively(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortRecursively);
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(source)
        .sort()
        .map((key) => [key, sortRecursively(source[key])]),
    );
  }
  return value;
}
