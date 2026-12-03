import { siteConfig } from "@/lib/site";
import { ApiError } from "./errors";

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_DAYS = 60;

/** Everything the mobile API reads from the environment. Names only are documented; values are set in hosting config, never in the repository. */
export function mobileEnv() {
  return {
    minAppVersion: process.env.MOBILE_MIN_APP_VERSION?.trim() || "1.0.0",
    latestAppVersion: process.env.MOBILE_LATEST_APP_VERSION?.trim() || "1.0.0",
    maintenanceMessage: process.env.MOBILE_MAINTENANCE_MESSAGE?.trim() || null,
    lockedLink: process.env.MOBILE_LOCKED_LINK === "1",
    lockedLinkRegions: (process.env.MOBILE_LOCKED_LINK_REGIONS ?? "").split(",").map((r) => r.trim().toUpperCase()).filter(Boolean),
    requireIntegrity: process.env.MOBILE_REQUIRE_INTEGRITY === "1",
    registration: process.env.MOBILE_REGISTRATION !== "off",
    pushConfigured: Boolean(process.env.FCM_PROJECT_ID && process.env.FCM_SERVICE_ACCOUNT_JSON),
    offlineDownloads: process.env.MOBILE_OFFLINE_DOWNLOADS !== "off",
  };
}

/** Public origin used in links the app follows (covers). Production uses the configured site address; elsewhere the address the request arrived on. */
export function publicOrigin(req: Request) {
  if (process.env.NODE_ENV === "production") return siteConfig.url.replace(/\/$/, "");
  const forwardedHost = req.headers.get("x-forwarded-host");
  if (forwardedHost) return `${req.headers.get("x-forwarded-proto") ?? "https"}://${forwardedHost}`;
  return new URL(req.url).origin;
}

export type SigningKey = { kid: string; secret: string };

/** Current signing key first, then the previous one (kept while old tokens are still valid). Fails closed when not configured. */
export function signingKeys(): SigningKey[] {
  const current = process.env.MOBILE_JWT_SECRET?.trim();
  if (!current || current.length < 32) throw new ApiError("server_error", "Mobile sign-in is not configured.");
  const keys: SigningKey[] = [{ kid: process.env.MOBILE_JWT_KID?.trim() || "k1", secret: current }];
  const previous = process.env.MOBILE_JWT_SECRET_PREVIOUS?.trim();
  if (previous && previous.length >= 32) keys.push({ kid: process.env.MOBILE_JWT_KID_PREVIOUS?.trim() || "k0", secret: previous });
  return keys;
}

/** "1.0.0 (12)" -> [1, 0, 0] */
export function parseVersion(value: string | null | undefined): number[] | null {
  const match = /^\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(value ?? "");
  return match ? [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)] : null;
}

export function versionBelow(version: number[], minimum: number[]) {
  for (let i = 0; i < 3; i += 1) {
    if (version[i] !== minimum[i]) return version[i] < minimum[i];
  }
  return false;
}
