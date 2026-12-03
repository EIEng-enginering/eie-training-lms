import { createHash } from "node:crypto";

/**
 * Stable JSON serializer used to create an exact canonical text blob. The
 * Python worker re-hashes this exact stored text byte-for-byte (see
 * calculations/fds/eie_fds/worker.py canonical_text_sha256) rather than
 * trying to reproduce JavaScript number serialization independently. Do not
 * change this function's output format without also updating the worker.
 */
export function stableJsonStringify(value: unknown): string {
  return JSON.stringify(sortRecursively(value));
}

export function sha256Utf8(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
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
