import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import yaml from "js-yaml";
import { ERROR_STATUS, ApiError, errorResponse } from "./errors";
import { parseVersion, versionBelow } from "./config";
import { readCursor, signAccessToken, signCursor, verifyAccessToken } from "./jwt";
import { consume, resetLimits } from "./limits";

const setKeys = (current: string, previous?: string, kid = "k2") => {
  process.env.MOBILE_JWT_SECRET = current;
  process.env.MOBILE_JWT_KID = kid;
  if (previous) { process.env.MOBILE_JWT_SECRET_PREVIOUS = previous; process.env.MOBILE_JWT_KID_PREVIOUS = "k1"; }
  else { delete process.env.MOBILE_JWT_SECRET_PREVIOUS; delete process.env.MOBILE_JWT_KID_PREVIOUS; }
};
const A = "a".repeat(40);
const B = "b".repeat(40);

describe("mobile access tokens", () => {
  beforeEach(() => setKeys(A));

  it("round-trips the claims and expires", () => {
    const { token } = signAccessToken({ sub: "u1", did: "d1", av: 3 }, 900, 1_000_000);
    expect(verifyAccessToken(token, 1_000_000 + 899_000)).toMatchObject({ sub: "u1", did: "d1", av: 3 });
    expect(verifyAccessToken(token, 1_000_000 + 901_000)).toBeNull();
  });

  it("rejects a changed payload, a changed signature, the none algorithm and junk", () => {
    const { token } = signAccessToken({ sub: "u1", did: "d1", av: 0 }, 900);
    const [h, p, s] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "admin", did: "d1", av: 0, iat: 1, exp: 9_999_999_999 })).toString("base64url");
    expect(verifyAccessToken(`${h}.${forged}.${s}`)).toBeNull();
    expect(verifyAccessToken(`${h}.${p}.${s.slice(0, -2)}AA`)).toBeNull();
    expect(verifyAccessToken(`${Buffer.from(JSON.stringify({ alg: "none", kid: "k2" })).toString("base64url")}.${p}.`)).toBeNull();
    for (const junk of ["", "a.b", "a.b.c", "....", "x".repeat(3000)]) expect(verifyAccessToken(junk)).toBeNull();
  });

  it("keeps tokens working across a key rotation, then stops once the old key is dropped", () => {
    setKeys(A, undefined, "k1");
    const { token: signedWithOld } = signAccessToken({ sub: "u1", did: "d1", av: 0 }, 900);
    setKeys(B, A); // new key current, old key still accepted
    expect(verifyAccessToken(signedWithOld)).not.toBeNull();
    expect(verifyAccessToken(signAccessToken({ sub: "u1", did: "d1", av: 0 }, 900).token)).not.toBeNull();
    setKeys(B); // old key retired
    expect(verifyAccessToken(signedWithOld)).toBeNull();
  });

  it("refuses to sign anything when the secret is missing or too short", () => {
    process.env.MOBILE_JWT_SECRET = "short";
    expect(() => signAccessToken({ sub: "u", did: "d", av: 0 }, 60)).toThrow(ApiError);
    delete process.env.MOBILE_JWT_SECRET;
    expect(() => signAccessToken({ sub: "u", did: "d", av: 0 }, 60)).toThrow(ApiError);
  });
});

describe("cursors", () => {
  beforeEach(() => setKeys(A));
  it("are bound to their query and expire after a day", () => {
    const cursor = signCursor({ s: "query-a", o: 40 }, 5_000);
    expect(readCursor(cursor, "query-a", 5_000 + 3_600_000)).toBe(40);
    expect(readCursor(cursor, "query-b", 5_000)).toBeNull();
    expect(readCursor(cursor, "query-a", 5_000 + 25 * 3_600_000)).toBeNull();
    expect(readCursor("nonsense", "query-a")).toBeNull();
    expect(readCursor(`${cursor.split(".")[0]}.AAAA`, "query-a")).toBeNull();
  });
});

describe("error envelope", () => {
  const spec = yaml.load(readFileSync(path.resolve(__dirname, "../../../docs/mobile-api/spec/openapi_mobile_v1.yaml"), "utf8")) as {
    components: { schemas: { ErrorBody: { properties: { error: { properties: { code: { enum: string[] } } } } } } };
  };
  const codes = spec.components.schemas.ErrorBody.properties.error.properties.code.enum;

  it("has a status for every code the contract names", () => {
    for (const code of codes) expect(ERROR_STATUS, code).toHaveProperty(code);
    expect(Object.keys(ERROR_STATUS).sort()).toEqual([...codes].sort());
  });

  it("uses the statuses in spec/07", () => {
    expect(ERROR_STATUS).toMatchObject({ bad_request: 400, unauthorized: 401, invalid_credentials: 401, email_not_verified: 403, account_inactive: 403, invalid_token: 400, email_taken: 409, username_taken: 409, community_suspended: 403, downloads_not_permitted: 403, chapter_locked: 403, not_found: 404, conflict: 409, upgrade_required: 410, validation_failed: 422, rate_limited: 429, maintenance: 503, server_error: 500 });
  });

  it("always has the same four fields and sets Retry-After on a rate limit", async () => {
    for (const code of codes) {
      const response = errorResponse(new ApiError(code as keyof typeof ERROR_STATUS, undefined, code === "rate_limited" ? { retryAfterSeconds: 12 } : {}));
      const body = await response.json();
      expect(Object.keys(body)).toEqual(["error"]);
      expect(Object.keys(body.error)).toEqual(["code", "message", "retryAfterSeconds", "details"]);
      expect(response.status).toBe(ERROR_STATUS[code as keyof typeof ERROR_STATUS]);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(body.error.message.length).toBeGreaterThan(5);
    }
    const limited = errorResponse(new ApiError("rate_limited", undefined, { retryAfterSeconds: 12 }));
    expect(limited.headers.get("retry-after")).toBe("12");
  });
});

describe("version gate and limiter", () => {
  it("compares marketing versions and ignores the build number", () => {
    expect(parseVersion("1.0.0 (12)")).toEqual([1, 0, 0]);
    expect(parseVersion("2.10")).toEqual([2, 10, 0]);
    expect(parseVersion("junk")).toBeNull();
    expect(versionBelow([1, 0, 0], [1, 2, 0])).toBe(true);
    expect(versionBelow([1, 2, 0], [1, 2, 0])).toBe(false);
    expect(versionBelow([1, 10, 0], [1, 9, 9])).toBe(false);
    expect(versionBelow([0, 9, 9], [1, 0, 0])).toBe(true);
  });

  it("counts by cost inside a window and reports how long to wait", () => {
    resetLimits();
    expect(consume("k", 10, 1000, 6, 0).allowed).toBe(true);
    expect(consume("k", 10, 1000, 4, 100).allowed).toBe(true);
    const blocked = consume("k", 10, 1000, 1, 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(1);
    expect(consume("k", 10, 1000, 1, 1500).allowed).toBe(true);
    expect(consume("other", 10, 1000, 11, 0).allowed).toBe(false);
  });
});
