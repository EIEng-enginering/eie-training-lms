import fs from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
import { siteConfig } from "./site";

type MailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

function getDevMailboxDir() {
  return path.join(
    /* turbopackIgnore: true */ process.cwd(),
    process.env.DEV_EMAIL_OUTPUT_DIR || path.join("storage", "dev-emails"),
  );
}

async function sendToDevMailbox(input: MailInput) {
  const directory = getDevMailboxDir();
  await fs.mkdir(directory, { recursive: true });
  const filePath = path.join(directory, `${Date.now()}-${input.to.replace(/[^a-z0-9]/gi, "_")}.json`);
  await fs.writeFile(filePath, JSON.stringify(input, null, 2), "utf8");
}

function getTransport() {
  const host = process.env.SMTP_HOST || process.env.EMAIL_SERVER_HOST;
  const port = Number(process.env.SMTP_PORT || process.env.EMAIL_SERVER_PORT || "0");
  const user = process.env.SMTP_USER || process.env.EMAIL_SERVER_USER;
  const pass = process.env.SMTP_PASSWORD || process.env.EMAIL_SERVER_PASSWORD;

  if (!host || !port || !user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: {
      user,
      pass,
    },
  });
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function sendEmail(input: MailInput) {
  const transport = getTransport();

  if (!transport) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("SMTP is not configured.");
    }

    await sendToDevMailbox(input);
    return;
  }

  await transport.sendMail({
    from: process.env.SMTP_FROM || process.env.EMAIL_FROM || `${siteConfig.name} <no-reply@localhost>`,
    ...input,
  });
}

export async function sendVerificationEmail(recipient: string, token: string) {
  const url = `${siteConfig.url}/register/verify?token=${token}`;

  await sendEmail({
    to: recipient,
    subject: `${siteConfig.name}: Verify your email`,
    text: `Welcome to ${siteConfig.name}. Verify your email by visiting ${url}`,
    html: `<p>Welcome to <strong>${siteConfig.name}</strong>.</p><p>Please verify your email by using the secure link below:</p><p><a href="${url}">${url}</a></p>`,
  });
}

export async function sendPasswordResetEmail(recipient: string, token: string) {
  const url = `${siteConfig.url}/reset-password?token=${token}`;

  await sendEmail({
    to: recipient,
    subject: `${siteConfig.name}: Reset your password`,
    text: `Reset your password by visiting ${url}`,
    html: `<p>A password reset was requested for your ${siteConfig.name} account.</p><p>Use the secure link below to choose a new password:</p><p><a href="${url}">${url}</a></p>`,
  });
}

export async function sendPurchaseEmail(recipient: string, orderId: string) {
  const url = `${siteConfig.url}/dashboard/purchases`;

  await sendEmail({
    to: recipient,
    subject: `${siteConfig.name}: Purchase confirmation`,
    text: `Your order ${orderId} has been recorded. Review your purchases at ${url}.`,
    html: `<p>Your order <strong>${orderId}</strong> has been recorded.</p><p>You can review purchases and invoices at <a href="${url}">${url}</a>.</p>`,
  });
}

export async function sendBankTransferApprovedEmail(recipient: string, orderId: string) {
  await sendEmail({
    to: recipient,
    subject: `${siteConfig.name}: Bank transfer approved`,
    text: `Your bank transfer for order ${orderId} has been approved and access has been granted.`,
    html: `<p>Your bank transfer for order <strong>${orderId}</strong> has been approved and access has been granted.</p>`,
  });
}

export async function sendAnnouncementEmail(recipient: string, title: string, body: string) {
  const safeTitle = escapeHtml(title);
  const safeBody = escapeHtml(body).replace(/\n/g, "<br />");

  await sendEmail({
    to: recipient,
    subject: `${siteConfig.name}: ${title}`,
    text: body,
    html: `<h1>${safeTitle}</h1><p>${safeBody}</p>`,
  });
}
