import { afterEach, describe, expect, it, vi } from "vitest";
import { isTestCheckoutEnabled } from "./checkout";

describe("test checkout bypass", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is disabled by default in development", () => {
    vi.stubEnv("TEST_CHECKOUT_BYPASS", "");
    vi.stubEnv("NODE_ENV", "development");

    expect(isTestCheckoutEnabled()).toBe(false);
  });

  it("can be enabled explicitly outside production", () => {
    vi.stubEnv("TEST_CHECKOUT_BYPASS", "true");
    vi.stubEnv("NODE_ENV", "development");

    expect(isTestCheckoutEnabled()).toBe(true);
  });

  it("cannot be enabled in production", () => {
    vi.stubEnv("TEST_CHECKOUT_BYPASS", "true");
    vi.stubEnv("NODE_ENV", "production");

    expect(isTestCheckoutEnabled()).toBe(false);
  });
});
