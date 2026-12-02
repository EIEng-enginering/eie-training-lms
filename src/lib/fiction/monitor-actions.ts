"use server";

import { Role } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";

const emailPattern = /^[^\s@,;<>"']{1,64}@[^\s@,;<>"']{1,190}\.[^\s@,;<>"']{2,}$/;

function parseEmails(raw: FormDataEntryValue | null) {
  const text = typeof raw === "string" ? raw : "";
  const found = text.split(/[\s,;]+/).map((item) => item.trim().toLowerCase()).filter(Boolean);
  const valid = [...new Set(found.filter((email) => emailPattern.test(email) && email.length <= 254))];
  return { valid: valid.slice(0, 100), rejected: found.length - valid.length };
}

/** Hide / show books and manage who is invited. SUPER_ADMIN only; every change is written to the audit log. */
export async function bulkBookAction(data: FormData) {
  const admin = await requireRole(Role.SUPER_ADMIN);
  const action = data.get("action");
  const ids = [...new Set(data.getAll("ids").filter((id): id is string => typeof id === "string" && /^[a-z0-9]{10,40}$/i.test(id)))].slice(0, 300);
  const back = typeof data.get("back") === "string" && String(data.get("back")).startsWith("/admin/books/monitor") ? String(data.get("back")).split("#")[0] : "/admin/books/monitor";
  const notice = (message: string) => redirect(`${back}${back.includes("?") ? "&" : "?"}notice=${encodeURIComponent(message)}#monitor-notice`);
  if (typeof action !== "string" || !["hide", "unhide", "invite", "revoke", "revoke-all"].includes(action)) return notice("Choose an action.");
  if (!ids.length) return notice("Tick at least one book first.");
  const books = await prisma.fictionBook.findMany({ where: { id: { in: ids } }, select: { id: true, title: true } });
  if (!books.length) return notice("Those books no longer exist.");
  const bookIds = books.map((book) => book.id);
  const emails = parseEmails(data.get("emails"));
  let message = "";

  await prisma.$transaction(async (tx) => {
    if (action === "hide" || action === "unhide") {
      await tx.fictionBook.updateMany({ where: { id: { in: bookIds } }, data: { visibility: action === "hide" ? "INVITE_ONLY" : "PUBLIC" } });
      message = action === "hide" ? `${books.length} book(s) hidden from the public. Only invited readers and administrators can open them.` : `${books.length} book(s) are public again.`;
    } else if (action === "invite") {
      if (!emails.valid.length) { message = "Enter at least one valid email address."; return; }
      for (const bookId of bookIds) for (const email of emails.valid) {
        await tx.fictionBookInvite.upsert({ where: { bookId_email: { bookId, email } }, update: { revokedAt: null, invitedById: admin.id }, create: { bookId, email, invitedById: admin.id } });
      }
      message = `${emails.valid.length} reader(s) invited to ${books.length} book(s).${emails.rejected ? ` ${emails.rejected} entr${emails.rejected === 1 ? "y was" : "ies were"} not valid emails and skipped.` : ""} They must sign in with a verified account on that email address.`;
    } else if (action === "revoke") {
      if (!emails.valid.length) { message = "Enter the email address(es) to remove."; return; }
      const result = await tx.fictionBookInvite.updateMany({ where: { bookId: { in: bookIds }, email: { in: emails.valid }, revokedAt: null }, data: { revokedAt: new Date() } });
      message = `${result.count} invitation(s) removed.`;
    } else {
      const result = await tx.fictionBookInvite.updateMany({ where: { bookId: { in: bookIds }, revokedAt: null }, data: { revokedAt: new Date() } });
      message = `${result.count} invitation(s) removed from ${books.length} book(s).`;
    }
    if (message && !/^(Enter|Choose|Tick)/.test(message)) {
      await tx.auditLog.createMany({ data: bookIds.map((entityId) => ({
        actorUserId: admin.id, action: `FICTION_VISIBILITY_${String(action).toUpperCase().replace("-", "_")}`, entityType: "book", entityId,
        ...(emails.valid.length && (action === "invite" || action === "revoke") ? { metadata: { emails: emails.valid } } : {}),
      })) });
    }
  });
  revalidatePath("/books", "layout");
  revalidatePath("/admin/books/monitor");
  notice(message);
}
