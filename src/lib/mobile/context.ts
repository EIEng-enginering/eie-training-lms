import { prisma } from "@/lib/prisma";
import type { FictionViewer } from "@/lib/fiction/access";
import { ApiError } from "./errors";
import { verifyAccessToken } from "./jwt";

export type MobileUser = NonNullable<FictionViewer["user"]> & {
  username: string | null;
  firstName: string;
  lastName: string;
  fictionCommunitySuspended: boolean;
  adultConfirmedAt: Date | null;
  emailVerifiedAt: Date | null;
};

export type MobileContext = {
  req: Request;
  /** The browsing identity every fiction rule is evaluated for. */
  viewer: FictionViewer;
  user: MobileUser | null;
  deviceId: string | null;
  appVersion: string | null;
  /** Reader's own switch for showing 18+ titles on top of the confirmation (X-EIE-Show-Adult: 0 hides them). */
  mature: boolean;
  prefetch: boolean;
  ip: string;
  url: URL;
};

const DEVICE_ID = /^[A-Za-z0-9-]{8,64}$/;

export function clientAddress(req: Request) {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown";
}

/**
 * Works out who is calling. No Authorization header means a guest. A header that does not check out (bad signature, expired, wrong account
 * version, suspended account, revoked device) is always 401, so the app refreshes or signs out instead of silently browsing as a guest.
 */
export async function resolveContext(req: Request, authenticate = true): Promise<MobileContext> {
  const url = new URL(req.url);
  const rawDevice = req.headers.get("x-device-id")?.trim() ?? "";
  const deviceId = DEVICE_ID.test(rawDevice) ? rawDevice : null;
  const authorization = req.headers.get("authorization");
  let user: MobileUser | null = null;
  if (authenticate && authorization !== null) {
    const match = /^Bearer\s+(\S+)$/i.exec(authorization);
    const claims = match ? verifyAccessToken(match[1]) : null;
    if (!claims) throw new ApiError("unauthorized");
    const found = await prisma.user.findUnique({
      where: { id: claims.sub },
      select: { id: true, email: true, username: true, firstName: true, lastName: true, role: true, accountStatus: true, authVersion: true, emailVerifiedAt: true, adultConfirmedAt: true, fictionCommunitySuspended: true },
    });
    if (!found || found.accountStatus !== "ACTIVE" || found.authVersion !== claims.av) throw new ApiError("unauthorized");
    const device = await prisma.mobileDevice.findUnique({ where: { userId_deviceId: { userId: found.id, deviceId: claims.did } }, select: { id: true, revokedAt: true, lastSeenAt: true } });
    if (!device || device.revokedAt) throw new ApiError("unauthorized");
    if (Date.now() - device.lastSeenAt.getTime() > 5 * 60_000) {
      prisma.mobileDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
    }
    user = found;
  }
  const confirmed = user ? Boolean(user.adultConfirmedAt) : req.headers.get("x-adult-confirmed") === "1";
  const show = req.headers.get("x-eie-show-adult") !== "0";
  return {
    req, url, user, deviceId,
    appVersion: req.headers.get("x-app-version"),
    viewer: { user, adult: confirmed && show },
    mature: confirmed && show,
    prefetch: req.headers.get("x-prefetch") === "1",
    ip: clientAddress(req),
  };
}

export function requireUser(ctx: MobileContext): MobileUser {
  if (!ctx.user) throw new ApiError("unauthorized");
  return ctx.user;
}
