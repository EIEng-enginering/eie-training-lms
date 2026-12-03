import { ApiError } from "./errors";

type Bucket = { count: number; resetAt: number };
const globalForLimits = globalThis as typeof globalThis & { eieMobileLimits?: Map<string, Bucket> };
const buckets = globalForLimits.eieMobileLimits ?? new Map<string, Bucket>();
globalForLimits.eieMobileLimits = buckets;

/**
 * Fixed-window counter held in this process. With more than one App Service instance each instance counts separately, so the
 * effective limit is higher; move to a shared store (Redis or a table) before scaling out (see docs/mobile-api/MOBILE_API.md).
 */
export function consume(key: string, max: number, windowMs: number, cost = 1, now = Date.now()) {
  if (buckets.size > 20_000) for (const [name, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(name);
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: cost, resetAt: now + windowMs });
    return { allowed: cost <= max, retryAfterSeconds: Math.ceil(windowMs / 1000) };
  }
  if (bucket.count + cost > max) return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  bucket.count += cost;
  return { allowed: true, retryAfterSeconds: 0 };
}

export function limit(key: string, max: number, windowMs: number, cost = 1) {
  const result = consume(key, max, windowMs, cost);
  if (!result.allowed) throw new ApiError("rate_limited", undefined, { retryAfterSeconds: result.retryAfterSeconds });
}

/** Test helper. */
export function resetLimits() {
  buckets.clear();
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
