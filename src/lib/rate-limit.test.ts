import { beforeEach, describe, expect, it } from "vitest";
import { checkRateLimit, resetRateLimitForTests } from "./rate-limit";

describe("rate limiting", () => {
  beforeEach(() => {
    resetRateLimitForTests();
  });

  it("allows requests up to the limit and blocks the next request in the window", () => {
    expect(checkRateLimit({ key: "login:test@example.com", limit: 2, windowMs: 60_000 })).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
    expect(checkRateLimit({ key: "login:test@example.com", limit: 2, windowMs: 60_000 })).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });

    const blocked = checkRateLimit({ key: "login:test@example.com", limit: 2, windowMs: 60_000 });

    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });
});
