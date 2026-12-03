import { createHmac, timingSafeEqual } from "node:crypto";
import { signingKeys } from "./config";

export type AccessClaims = { sub: string; did: string; av: number; iat: number; exp: number };

const b64 = (value: Buffer | string) => Buffer.from(value).toString("base64url");

function signature(secret: string, data: string) {
  return createHmac("sha256", secret).update(data).digest();
}

/** HS256 JWT signed with the dedicated mobile secret. The header carries a key id so keys can be rotated. */
export function signAccessToken(claims: Omit<AccessClaims, "iat" | "exp">, ttlSeconds: number, now = Date.now()) {
  const [key] = signingKeys();
  const iat = Math.floor(now / 1000);
  const body: AccessClaims = { ...claims, iat, exp: iat + ttlSeconds };
  const data = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT", kid: key.kid }))}.${b64(JSON.stringify(body))}`;
  return { token: `${data}.${b64(signature(key.secret, data))}`, expiresAt: new Date(body.exp * 1000) };
}

/** Returns the claims, or null for anything wrong: bad shape, wrong algorithm, unknown key, bad signature, expired. */
export function verifyAccessToken(token: string, now = Date.now()): AccessClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as { alg?: string; kid?: string };
    if (header.alg !== "HS256") return null;
    const keys = signingKeys();
    const key = keys.find((candidate) => candidate.kid === header.kid);
    if (!key) return null;
    const expected = signature(key.secret, `${parts[0]}.${parts[1]}`);
    const given = Buffer.from(parts[2], "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Partial<AccessClaims>;
    if (typeof claims.sub !== "string" || typeof claims.did !== "string" || typeof claims.av !== "number" || typeof claims.exp !== "number" || typeof claims.iat !== "number") return null;
    if (claims.exp * 1000 <= now) return null;
    return claims as AccessClaims;
  } catch {
    return null;
  }
}

/** Opaque signed cursors: bound to the query that produced them and valid for 24 hours. */
export function signCursor(payload: { s: string; o: number }, now = Date.now()) {
  const [key] = signingKeys();
  const data = b64(JSON.stringify({ ...payload, e: now + 24 * 3_600_000 }));
  return `${data}.${b64(signature(key.secret + ":cursor", data))}`;
}

export function readCursor(token: string, scope: string, now = Date.now()): number | null {
  const [data, sig] = token.split(".");
  if (!data || !sig) return null;
  try {
    const [key] = signingKeys();
    const expected = signature(key.secret + ":cursor", data);
    const given = Buffer.from(sig, "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const value = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as { s?: string; o?: number; e?: number };
    if (value.s !== scope || typeof value.o !== "number" || typeof value.e !== "number" || value.e < now || value.o < 0) return null;
    return value.o;
  } catch {
    return null;
  }
}
