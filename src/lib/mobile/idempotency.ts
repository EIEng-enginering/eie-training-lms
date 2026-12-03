import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "./errors";
import { json, noContent } from "./errors";

const KEY = /^[A-Za-z0-9_-]{1,100}$/;
const DAY = 24 * 3_600_000;

/**
 * A repeated write with the same Idempotency-Key and the same content returns the first answer; the same key with different content is refused.
 * Only successful answers are kept, so a failed attempt can be retried with the same key.
 */
export async function idempotent(req: Request, userId: string, bodyText: string, run: () => Promise<{ status: number; body: unknown }>): Promise<Response> {
  const key = req.headers.get("idempotency-key");
  const reply = (status: number, body: unknown) => (status === 204 ? noContent() : json(body, { status }));
  if (key === null) {
    const result = await run();
    return reply(result.status, result.body);
  }
  if (!KEY.test(key)) throw new ApiError("bad_request");
  const scope = `u:${userId}`;
  const url = new URL(req.url);
  const requestHash = createHash("sha256").update([req.method, url.pathname, bodyText, req.headers.get("x-eie-client-time") ?? ""].join("\n")).digest("hex");
  const existing = await prisma.mobileIdempotency.findUnique({ where: { scope_key: { scope, key } } });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestHash !== requestHash) throw new ApiError("idempotency_conflict");
    return reply(existing.status, existing.response);
  }
  const result = await run();
  if (Math.random() < 0.01) purgeExpiredIdempotency().catch(() => undefined);
  if (result.status >= 200 && result.status < 300) {
    const data = { scope, key, requestHash, status: result.status, response: (result.body ?? Prisma.JsonNull) as Prisma.InputJsonValue, expiresAt: new Date(Date.now() + DAY) };
    await prisma.mobileIdempotency.upsert({ where: { scope_key: { scope, key } }, create: data, update: data }).catch(() => undefined);
  }
  return reply(result.status, result.body);
}

/** Housekeeping: old idempotency answers and long-expired refresh tokens. Runs now and then, after a write, so no scheduler is needed. */
export async function purgeExpiredIdempotency() {
  await prisma.mobileIdempotency.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.mobileRefreshToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 7 * DAY) } } });
}
