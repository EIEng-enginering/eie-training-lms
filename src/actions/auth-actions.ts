"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getDefaultRedirectForRole } from "@/lib/auth-redirects";
import { sendPasswordResetEmail, sendVerificationEmail } from "@/lib/email";
import { hashPassword } from "@/lib/passwords";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from "@/lib/validators";
import { createToken, safeRedirect } from "@/lib/utils";
import { signIn } from "@/auth";

export async function loginAction(formData: FormData) {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    redirectTo: formData.get("redirectTo"),
  });

  if (!parsed.success) {
    redirect("/login?error=invalid_input");
  }

  const user = await prisma.user.findUnique({
    where: {
      email: parsed.data.email.toLowerCase(),
    },
    select: {
      emailVerifiedAt: true,
      role: true,
    },
  });

  if (user && !user.emailVerifiedAt) {
    redirect(`/login?error=email_not_verified&email=${encodeURIComponent(parsed.data.email)}`);
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: safeRedirect(
        parsed.data.redirectTo,
        user ? getDefaultRedirectForRole(user.role) : "/dashboard",
      ),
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
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    redirect("/register?error=invalid_input");
  }

  const existing = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
  });

  if (existing) {
    redirect("/register?error=email_exists");
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const user = await prisma.user.create({
    data: {
      email: parsed.data.email.toLowerCase(),
      passwordHash,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      profile: {
        create: {},
      },
    },
  });

  await prisma.emailVerificationToken.deleteMany({
    where: { userId: user.id },
  });

  const token = createToken();

  await prisma.emailVerificationToken.create({
    data: {
      userId: user.id,
      token,
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
    },
  });

  await sendVerificationEmail(user.email, token);

  redirect("/login?registered=1");
}

export async function resendVerificationAction(formData: FormData) {
  const email = String(formData.get("email") || "").toLowerCase();

  if (!email) {
    redirect("/login?error=missing_email");
  }

  const user = await prisma.user.findUnique({
    where: { email },
  });

  if (!user || user.emailVerifiedAt) {
    redirect("/login?message=verification_not_needed");
  }

  await prisma.emailVerificationToken.deleteMany({
    where: { userId: user.id },
  });

  const token = createToken();

  await prisma.emailVerificationToken.create({
    data: {
      userId: user.id,
      token,
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
    },
  });

  await sendVerificationEmail(user.email, token);

  redirect(`/login?verification_sent=1&email=${encodeURIComponent(email)}`);
}

export async function requestPasswordResetAction(formData: FormData) {
  const parsed = forgotPasswordSchema.safeParse({
    email: formData.get("email"),
  });

  if (!parsed.success) {
    redirect("/forgot-password?error=invalid_email");
  }

  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
  });

  if (user) {
    await prisma.passwordResetToken.deleteMany({
      where: { userId: user.id },
    });

    const token = createToken();

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        token,
        expiresAt: new Date(Date.now() + 1000 * 60 * 30),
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

  const tokenRecord = await prisma.passwordResetToken.findUnique({
    where: { token: parsed.data.token },
    include: { user: true },
  });

  if (!tokenRecord || tokenRecord.expiresAt < new Date()) {
    redirect("/forgot-password?error=expired_token");
  }

  const passwordHash = await hashPassword(parsed.data.password);

  await prisma.user.update({
    where: { id: tokenRecord.userId },
    data: { passwordHash },
  });

  await prisma.passwordResetToken.delete({
    where: { id: tokenRecord.id },
  });

  redirect("/login?reset=1");
}
