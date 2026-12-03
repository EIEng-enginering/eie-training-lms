import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sendPasswordResetEmail, sendVerificationEmail } from "@/lib/email";
import { hashPassword, verifyPassword } from "@/lib/passwords";
import { createSecureToken, hashToken } from "@/lib/tokens";
import { normalizedEmail, normalizedUsername, strongPassword, trimmedName } from "@/lib/validators";
import { mobileEnv } from "./config";
import { ApiError } from "./errors";
import { HOUR, limit } from "./limits";
import { startSession } from "./sessions";

export const deviceSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  name: z.string().max(80).optional(),
  platform: z.string().max(20).optional(),
  appVersion: z.string().max(40).optional(),
});

/** The website's registration rules, field for field (password, username, names, terms). */
export const registerSchema = z.object({
  firstName: trimmedName,
  lastName: trimmedName,
  email: normalizedEmail,
  username: normalizedUsername,
  password: strongPassword,
  termsAccepted: z.literal(true, { error: "Terms and privacy policy acceptance is required." }),
  integrityToken: z.string().max(8000).optional(),
  device: deviceSchema,
}).superRefine((value, ctx) => {
  if (value.password.toLowerCase() === value.email) ctx.addIssue({ code: "custom", path: ["password"], message: "Password cannot match the email address." });
  if (value.password.toLowerCase() === value.username) ctx.addIssue({ code: "custom", path: ["password"], message: "Password cannot match the username." });
});

export const loginSchema = z.object({
  identifier: z.string().trim().toLowerCase().min(3).max(254),
  password: z.string().min(8).max(200),
  device: deviceSchema,
});

export const emailSchema = z.object({ email: normalizedEmail, integrityToken: z.string().max(8000).optional() });
export const verifySchema = z.object({ token: z.string().min(10).max(200) });
export const resetSchema = z.object({ token: z.string().min(10).max(200), password: strongPassword });

/** A fixed hash to compare against when the account does not exist, so a wrong user and a wrong password take about the same time. */
let dummyHash: Promise<string> | undefined;

/**
 * Play Integrity is optional (MOBILE_REQUIRE_INTEGRITY). The check itself needs a Google Cloud project linked in Play Console, so until one is
 * configured a site that turns the flag on refuses the call rather than accepting an unchecked token.
 */
export async function checkIntegrity(token: string | undefined) {
  if (!mobileEnv().requireIntegrity) return;
  if (!token) throw new ApiError("bad_request", "An app integrity token is required.");
  throw new ApiError("server_error", "App integrity checking is switched on but not configured.");
}

export async function login(input: z.infer<typeof loginSchema>, ip: string) {
  limit(`mobile:login:id:${input.identifier}`, 10, 10 * 60_000);
  limit(`mobile:login:dev:${input.device.id}`, 10, 10 * 60_000);
  limit(`mobile:login:ip:${ip}`, 60, 10 * 60_000);
  const user = await prisma.user.findFirst({ where: { OR: [{ email: input.identifier }, { username: input.identifier }] } });
  dummyHash ??= hashPassword("not-a-real-password-for-timing");
  const valid = await verifyPassword(input.password, user?.passwordHash ?? await dummyHash);
  if (!user || !valid) throw new ApiError("invalid_credentials");
  if (user.accountStatus === "PENDING_VERIFICATION") throw new ApiError("email_not_verified");
  if (user.accountStatus !== "ACTIVE") throw new ApiError("account_inactive");
  prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }).catch(() => undefined);
  return startSession(user, input.device);
}

/** Mirrors the website: the account is active at once unless email verification has been switched on. */
export async function register(input: z.infer<typeof registerSchema>, ip: string) {
  if (!mobileEnv().registration) throw new ApiError("bad_request", "Registration is closed.");
  await checkIntegrity(input.integrityToken);
  const { email, username } = input;
  limit(`register:${email}`, 3, HOUR);
  limit(`register-username:${username}`, 3, HOUR);
  limit(`mobile:register:dev:${input.device.id}`, 5, HOUR);
  limit(`mobile:register:ip:${ip}`, 20, HOUR);
  const existing = await prisma.user.findFirst({ where: { OR: [{ email }, { username }] } });
  if (existing) {
    if (existing.username === username && existing.email.toLowerCase() !== email) throw new ApiError("username_taken");
    throw new ApiError("email_taken");
  }
  const passwordHash = await hashPassword(input.password);
  // The website activates new accounts at once today; MOBILE_REQUIRE_EMAIL_VERIFICATION=1 switches the app to the 202 flow.
  const required = process.env.MOBILE_REQUIRE_EMAIL_VERIFICATION === "1";
  const user = await prisma.user.create({
    data: {
      email, username, passwordHash, firstName: input.firstName, lastName: input.lastName, role: "STUDENT",
      accountStatus: required ? "PENDING_VERIFICATION" : "ACTIVE", emailVerifiedAt: required ? null : new Date(),
      profile: { create: {} },
    },
  });
  if (required) {
    const token = createSecureToken();
    await prisma.emailVerificationToken.create({ data: { userId: user.id, token: hashToken(token), expiresAt: new Date(Date.now() + 24 * HOUR) } });
    await sendVerificationEmail(user.email, token);
    const [name, domain] = user.email.split("@");
    return { status: 202 as const, body: { status: "verification_required", emailHint: `${name[0]}***@${domain}` } };
  }
  return { status: 201 as const, body: { status: "active", session: await startSession(user, input.device) } };
}

export async function verifyEmail(token: string) {
  const record = await prisma.emailVerificationToken.findUnique({ where: { token: hashToken(token) } });
  if (!record) throw new ApiError("invalid_token");
  const now = new Date();
  const done = await prisma.$transaction(async (tx) => {
    const consumed = await tx.emailVerificationToken.updateMany({ where: { id: record.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
    if (consumed.count !== 1) return false;
    await tx.user.update({ where: { id: record.userId }, data: { accountStatus: "ACTIVE", emailVerifiedAt: now } });
    await tx.emailVerificationToken.updateMany({ where: { userId: record.userId, id: { not: record.id }, consumedAt: null }, data: { consumedAt: now } });
    return true;
  });
  if (!done) throw new ApiError("invalid_token");
}

/** Always succeeds from the caller's point of view; whether the address exists is never revealed. */
export async function resendVerification(email: string, ip: string, deviceId: string | null) {
  limit(`verify-resend:${email}`, 3, HOUR);
  limit(`mobile:resend:ip:${ip}`, 20, HOUR);
  if (deviceId) limit(`mobile:resend:dev:${deviceId}`, 10, HOUR);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.emailVerifiedAt || user.accountStatus !== "PENDING_VERIFICATION") return;
  await prisma.emailVerificationToken.deleteMany({ where: { userId: user.id } });
  const token = createSecureToken();
  await prisma.emailVerificationToken.create({ data: { userId: user.id, token: hashToken(token), expiresAt: new Date(Date.now() + 24 * HOUR) } });
  await sendVerificationEmail(user.email, token);
}

export async function forgotPassword(email: string, integrityToken: string | undefined, ip: string, deviceId: string | null) {
  await checkIntegrity(integrityToken);
  limit(`forgot-password:${email}`, 3, HOUR);
  limit(`mobile:forgot:ip:${ip}`, 20, HOUR);
  if (deviceId) limit(`mobile:forgot:dev:${deviceId}`, 10, HOUR);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return;
  await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
  const token = createSecureToken();
  await prisma.passwordResetToken.create({ data: { userId: user.id, token: hashToken(token), expiresAt: new Date(Date.now() + HOUR) } });
  await sendPasswordResetEmail(user.email, token);
}

/** Single-use token. A successful reset signs every device out (account version up, mobile refresh tokens revoked). */
export async function resetPassword(token: string, password: string) {
  limit(`reset-password:${hashToken(token)}`, 5, HOUR);
  const record = await prisma.passwordResetToken.findUnique({ where: { token: hashToken(token) }, include: { user: true } });
  if (!record) throw new ApiError("invalid_token");
  const passwordHash = await hashPassword(password);
  const now = new Date();
  const done = await prisma.$transaction(async (tx) => {
    const consumed = await tx.passwordResetToken.updateMany({ where: { id: record.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
    if (consumed.count !== 1) return false;
    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash, authVersion: { increment: 1 }, accountStatus: record.user.accountStatus === "INVITED" ? "ACTIVE" : record.user.accountStatus },
    });
    await tx.passwordResetToken.updateMany({ where: { userId: record.userId, id: { not: record.id }, consumedAt: null }, data: { consumedAt: now } });
    await tx.mobileRefreshToken.updateMany({ where: { device: { userId: record.userId }, revokedAt: null }, data: { revokedAt: now } });
    await tx.mobileDevice.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: now, fcmToken: null } });
    return true;
  });
  if (!done) throw new ApiError("invalid_token");
}
