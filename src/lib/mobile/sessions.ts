import { randomBytes } from "node:crypto";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/tokens";
import { ACCESS_TTL_SECONDS, REFRESH_TTL_DAYS } from "./config";
import { ApiError } from "./errors";
import { signAccessToken } from "./jwt";

export type DeviceInfo = { id: string; name?: string; platform?: string; appVersion?: string };

type SessionUser = Pick<User, "id" | "email" | "username" | "firstName" | "lastName" | "emailVerifiedAt" | "adultConfirmedAt" | "fictionCommunitySuspended" | "authVersion">;

export function userDto(user: SessionUser) {
  return {
    id: user.id,
    displayName: `${user.firstName} ${user.lastName}`.trim(),
    username: user.username,
    email: user.email,
    emailVerified: Boolean(user.emailVerifiedAt),
    adultConfirmed: Boolean(user.adultConfirmedAt),
    communityRestricted: user.fictionCommunitySuspended,
  };
}

const newRefreshToken = () => `r1.${randomBytes(32).toString("base64url")}`;
const refreshExpiry = () => new Date(Date.now() + REFRESH_TTL_DAYS * 86_400_000);

async function sessionFor(user: SessionUser, deviceId: string, refreshToken: string, refreshExpiresAt: Date) {
  const access = signAccessToken({ sub: user.id, did: deviceId, av: user.authVersion }, ACCESS_TTL_SECONDS);
  return {
    accessToken: access.token,
    accessExpiresAt: access.expiresAt.toISOString(),
    refreshToken,
    refreshExpiresAt: refreshExpiresAt.toISOString(),
    user: userDto(user),
  };
}

/** Starts a session for a device after a successful sign-in or registration. A new refresh-token family begins here. */
export async function startSession(user: SessionUser, device: DeviceInfo) {
  const row = await prisma.mobileDevice.upsert({
    where: { userId_deviceId: { userId: user.id, deviceId: device.id } },
    create: { userId: user.id, deviceId: device.id, name: device.name?.slice(0, 80), platform: device.platform ?? "android", appVersion: device.appVersion?.slice(0, 40) },
    update: { revokedAt: null, name: device.name?.slice(0, 80), appVersion: device.appVersion?.slice(0, 40), lastSeenAt: new Date() },
  });
  const token = newRefreshToken();
  const expiresAt = refreshExpiry();
  await prisma.mobileRefreshToken.create({ data: { deviceRowId: row.id, familyId: randomBytes(12).toString("hex"), tokenHash: hashToken(token), expiresAt } });
  return sessionFor(user, device.id, token, expiresAt);
}

/**
 * Exchanges a refresh token for a new pair. The old token stops working. Presenting a token that was already used means it may have been
 * copied, so every session in that family is revoked and the caller gets 401.
 */
export async function rotateSession(refreshToken: string, deviceId: string) {
  const row = await prisma.mobileRefreshToken.findUnique({ where: { tokenHash: hashToken(refreshToken) }, include: { device: { include: { user: true } } } });
  if (!row) throw new ApiError("unauthorized");
  const revokeFamily = () => prisma.mobileRefreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (row.device.deviceId !== deviceId) {
    await revokeFamily();
    throw new ApiError("unauthorized");
  }
  if (row.usedAt || row.revokedAt) {
    await revokeFamily();
    throw new ApiError("unauthorized");
  }
  const user = row.device.user;
  if (row.expiresAt <= new Date() || row.device.revokedAt || user.accountStatus !== "ACTIVE") throw new ApiError("unauthorized");
  const claimed = await prisma.mobileRefreshToken.updateMany({ where: { id: row.id, usedAt: null, revokedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count !== 1) {
    await revokeFamily();
    throw new ApiError("unauthorized");
  }
  const token = newRefreshToken();
  const expiresAt = refreshExpiry();
  await prisma.mobileRefreshToken.create({ data: { deviceRowId: row.deviceRowId, familyId: row.familyId, tokenHash: hashToken(token), expiresAt } });
  await prisma.mobileDevice.update({ where: { id: row.deviceRowId }, data: { lastSeenAt: new Date() } });
  return sessionFor(user, deviceId, token, expiresAt);
}

/** Sign out this device's session. Unknown tokens are ignored so logout can always be repeated. */
export async function endSession(refreshToken: string) {
  const row = await prisma.mobileRefreshToken.findUnique({ where: { tokenHash: hashToken(refreshToken) } });
  if (!row) return;
  await prisma.$transaction([
    prisma.mobileRefreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.mobileDevice.update({ where: { id: row.deviceRowId }, data: { revokedAt: new Date(), fcmToken: null } }),
  ]);
}

/** Every device signs out at once: the account version goes up (so every access token fails) and every refresh token is revoked. */
export async function endAllSessions(userId: string) {
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { authVersion: { increment: 1 } } }),
    prisma.mobileRefreshToken.updateMany({ where: { device: { userId }, revokedAt: null }, data: { revokedAt: now } }),
    prisma.mobileDevice.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now, fcmToken: null } }),
  ]);
}

export async function endDevice(userId: string, deviceId: string) {
  const device = await prisma.mobileDevice.findUnique({ where: { userId_deviceId: { userId, deviceId } } });
  if (!device) throw new ApiError("not_found");
  const now = new Date();
  await prisma.$transaction([
    prisma.mobileRefreshToken.updateMany({ where: { deviceRowId: device.id, revokedAt: null }, data: { revokedAt: now } }),
    prisma.mobileDevice.update({ where: { id: device.id }, data: { revokedAt: now, fcmToken: null } }),
  ]);
}
