"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { sendPasswordResetEmail, sendVerificationEmail } from "@/lib/email";
import { hashPassword } from "@/lib/passwords";
import { checkRateLimit } from "@/lib/rate-limit";
import { createSecureToken, hashToken } from "@/lib/tokens";
import { safeRedirect } from "@/lib/utils";
import {
  forgotPasswordSchema,
  invitationAcceptSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from "@/lib/validators";
import { signIn } from "@/auth";

function enforceActionRateLimit(
  key: string,
  redirectPath: string,
  limit = 5,
  windowMs = 15 * 60 * 1000,
) {
  const result = checkRateLimit({ key, limit, windowMs });

  if (!result.allowed) {
    const separator = redirectPath.includes("?") ? "&" : "?";
    redirect(`${redirectPath}${separator}error=rate_limited&retryAfter=${result.retryAfterSeconds}`);
  }
}

export async function loginAction(formData: FormData) {
  const parsed = loginSchema.safeParse({
    identifier: formData.get("identifier") ?? formData.get("email"),
    password: formData.get("password"),
    redirectTo: formData.get("redirectTo"),
  });

  if (!parsed.success) {
    redirect("/login?error=invalid_input");
  }

  const identifier = parsed.data.identifier;
  const requested = safeRedirect(parsed.data.redirectTo, "/");
  const returnTo = /^\/(?:books(?:\/|\?|$)|dashboard\/author(?:\?|$)|admin\/books(?:\?|$))/.test(requested)
    ? requested : "/";

  enforceActionRateLimit(`login:${identifier}`, "/login");

  const user = await prisma.user.findFirst({
    where: {
      OR: [{ email: identifier }, { username: identifier }],
    },
    select: {
      email: true,
      accountStatus: true,
    },
  });

  if (user && user.accountStatus === "PENDING_VERIFICATION") {
    redirect(`/login?error=email_not_verified&email=${encodeURIComponent(user.email)}`);
  }

  if (user && user.accountStatus !== "ACTIVE") {
    redirect("/login?error=account_inactive");
  }

  try {
    await signIn("credentials", {
      identifier,
      password: parsed.data.password,
      redirectTo: returnTo,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect("/login?error=invalid_credentials");
    }

    throw error;
  }
}

export async function registerAction(formData: FormData) {
  const parsed = registerSchema.safeParse({
    firstName: formData.get("firstName"),
    lastName: formData.get("lastName"),
    email: formData.get("email"),
    username: formData.get("username"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
    termsAccepted: formData.get("termsAccepted") === "on",
  });

  if (!parsed.success) {
    redirect("/register?error=invalid_input");
  }

  const email = parsed.data.email.toLowerCase();
  const username = parsed.data.username.toLowerCase();

  enforceActionRateLimit(`register:${email}`, "/register", 3, 60 * 60 * 1000);
  enforceActionRateLimit(`register-username:${username}`, "/register", 3, 60 * 60 * 1000);

  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ email }, { username }],
    },
  });

  if (existing) {
    if (existing.username === username && existing.email.toLowerCase() !== email) {
      redirect("/register?error=username_exists");
    }

    if (
      existing.accountStatus === "PENDING_VERIFICATION" &&
      !existing.emailVerifiedAt
    ) {
      const passwordHash = await hashPassword(parsed.data.password);

      await prisma.user.update({
        where: { id: existing.id },
        data: {
          email,
          username,
          passwordHash,
          firstName: parsed.data.firstName,
          lastName: parsed.data.lastName,
          accountStatus: "ACTIVE",
          emailVerifiedAt: new Date(),
          authVersion: { increment: 1 },
          profile: {
            upsert: {
              create: {},
              update: {},
            },
          },
        },
      });

      await prisma.emailVerificationToken.deleteMany({
        where: { userId: existing.id },
      });

      redirect("/login?registered=1");
    }

    redirect("/register?error=email_exists");
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const user = await prisma.user.create({
    data: {
      email,
      username,
      passwordHash,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      role: "STUDENT",
      accountStatus: "ACTIVE",
      emailVerifiedAt: new Date(),
      profile: {
        create: {},
      },
    },
  });

  await prisma.emailVerificationToken.deleteMany({ where: { userId: user.id } });
  redirect("/login?registered=1");
}

export async function resendVerificationAction(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();

  if (!email) {
    redirect("/login?error=missing_email");
  }

  enforceActionRateLimit(`verify-resend:${email}`, "/login", 3, 60 * 60 * 1000);

  const user = await prisma.user.findUnique({
    where: { email },
  });

  if (!user || user.emailVerifiedAt || user.accountStatus !== "PENDING_VERIFICATION") {
    redirect("/login?verification_sent=1");
  }

  await prisma.emailVerificationToken.deleteMany({
    where: { userId: user.id },
  });

  const token = createSecureToken();

  await prisma.emailVerificationToken.create({
    data: {
      userId: user.id,
      token: hashToken(token),
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
    },
  });

  await sendVerificationEmail(user.email, token);

  redirect("/login?verification_sent=1");
}

export async function requestPasswordResetAction(formData: FormData) {
  const parsed = forgotPasswordSchema.safeParse({
    email: formData.get("email"),
  });

  if (!parsed.success) {
    redirect("/forgot-password?error=invalid_email");
  }

  enforceActionRateLimit(
    `forgot-password:${parsed.data.email.toLowerCase()}`,
    "/forgot-password",
    3,
    60 * 60 * 1000,
  );

  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
  });

  if (user) {
    await prisma.passwordResetToken.deleteMany({
      where: { userId: user.id },
    });

    const token = createSecureToken();

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        token: hashToken(token),
        expiresAt: new Date(Date.now() + 1000 * 60 * 60),
      },
    });

    await sendPasswordResetEmail(user.email, token);
  }

  redirect("/forgot-password?sent=1");
}

export async function resetPasswordAction(formData: FormData) {
  const parsed = resetPasswordSchema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    redirect(`/reset-password?token=${encodeURIComponent(String(formData.get("token") || ""))}&error=invalid_input`);
  }

  enforceActionRateLimit(
    `reset-password:${hashToken(parsed.data.token)}`,
    `/reset-password?token=${encodeURIComponent(parsed.data.token)}`,
    5,
    60 * 60 * 1000,
  );

  const tokenRecord = await prisma.passwordResetToken.findUnique({
    where: { token: hashToken(parsed.data.token) },
    include: { user: true },
  });

  if (!tokenRecord) {
    redirect("/forgot-password?error=expired_token");
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const now = new Date();

  const reset = await prisma.$transaction(async (tx) => {
    const consumed = await tx.passwordResetToken.updateMany({
      where: {
        id: tokenRecord.id,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });

    if (consumed.count !== 1) {
      return false;
    }

    await tx.user.update({
      where: { id: tokenRecord.userId },
      data: {
        passwordHash,
        authVersion: { increment: 1 },
        accountStatus:
          tokenRecord.user.accountStatus === "INVITED" ? "ACTIVE" : tokenRecord.user.accountStatus,
      },
    });

    await tx.passwordResetToken.updateMany({
      where: {
        userId: tokenRecord.userId,
        id: { not: tokenRecord.id },
        consumedAt: null,
      },
      data: { consumedAt: now },
    });

    return true;
  });

  if (!reset) {
    redirect("/forgot-password?error=expired_token");
  }

  redirect("/login?reset=1");
}

export async function acceptInvitationAction(formData: FormData) {
  const parsed = invitationAcceptSchema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    redirect(`/invite/accept?token=${encodeURIComponent(String(formData.get("token") || ""))}&error=invalid_input`);
  }

  enforceActionRateLimit(
    `invite-accept:${hashToken(parsed.data.token)}`,
    `/invite/accept?token=${encodeURIComponent(parsed.data.token)}`,
    5,
    60 * 60 * 1000,
  );

  const tokenHash = hashToken(parsed.data.token);
  const tokenRecord = await prisma.userInvitationToken.findUnique({
    where: { token: tokenHash },
    include: { user: true },
  });

  if (!tokenRecord) {
    redirect("/login?error=expired_invitation");
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const now = new Date();

  const accepted = await prisma.$transaction(async (tx) => {
    const consumed = await tx.userInvitationToken.updateMany({
      where: {
        id: tokenRecord.id,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });

    if (consumed.count !== 1) {
      return false;
    }

    await tx.user.update({
      where: { id: tokenRecord.userId },
      data: {
        passwordHash,
        accountStatus: "ACTIVE",
        emailVerifiedAt: now,
        authVersion: { increment: 1 },
      },
    });

    await tx.userInvitationToken.updateMany({
      where: {
        userId: tokenRecord.userId,
        id: { not: tokenRecord.id },
        consumedAt: null,
      },
      data: { consumedAt: now },
    });

    return true;
  });

  if (!accepted) {
    redirect("/login?error=expired_invitation");
  }

  redirect("/login?invitation_accepted=1");
}
