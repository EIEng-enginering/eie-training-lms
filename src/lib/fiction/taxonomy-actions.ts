"use server";

import { Role } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { cleanTerm, termKey } from "./taxonomy";
import { ensureTerms } from "./terms";

const back = (message: string) => redirect(`/admin/books/taxonomy?notice=${encodeURIComponent(message)}`);
const kindOf = (value: FormDataEntryValue | null) => (value === "GENRE" ? "GENRE" : "TAG") as "GENRE" | "TAG";
const idOf = (data: FormData) => { const id = data.get("id"); return typeof id === "string" && /^[a-z0-9]{10,40}$/i.test(id) ? id : ""; };
const textOf = (data: FormData, key: string) => { const value = data.get(key); return typeof value === "string" ? cleanTerm(value) : ""; };

/** Replace one spelling with another on every book. Tags keep their order and lose repeats; an extra genre equal to the main genre is dropped. */
async function rewriteBooks(tx: Pick<typeof prisma, "$executeRaw">, kind: "GENRE" | "TAG", from: string, to: string) {
  if (kind === "TAG") {
    return tx.$executeRaw`UPDATE "FictionBook" b SET tags = ARRAY(
      SELECT x FROM (SELECT CASE WHEN t = ${from} THEN ${to} ELSE t END AS x, ord FROM unnest(b.tags) WITH ORDINALITY AS u(t, ord)) s GROUP BY x ORDER BY MIN(ord)
    ) WHERE ${from} = ANY(b.tags)`;
  }
  const main = await tx.$executeRaw`UPDATE "FictionBook" SET genre = ${to} WHERE genre = ${from}`;
  const extra = await tx.$executeRaw`UPDATE "FictionBook" b SET genres = ARRAY(
    SELECT x FROM (SELECT CASE WHEN t = ${from} THEN ${to} ELSE t END AS x, ord FROM unnest(b.genres) WITH ORDINALITY AS u(t, ord)) s GROUP BY x ORDER BY MIN(ord)
  ) WHERE ${from} = ANY(b.genres)`;
  await tx.$executeRaw`UPDATE "FictionBook" SET genres = array_remove(genres, genre) WHERE genre = ANY(genres)`;
  return main + extra;
}

/** Add, rename, merge, approve, hide or remove a genre or tag. SUPER_ADMIN only, and every change is written to the audit log. */
export async function taxonomyAction(data: FormData) {
  const admin = await requireRole(Role.SUPER_ADMIN);
  await ensureTerms();
  const action = data.get("action");
  const kind = kindOf(data.get("kind"));
  let message = "";
  let metadata: Record<string, string | number> = {};

  if (action === "add") {
    const name = textOf(data, "name");
    const group = textOf(data, "group") || null;
    if (name.length < 2) return back("Type a name of at least 2 characters.");
    const key = termKey(name);
    const existing = await prisma.fictionTerm.findUnique({ where: { kind_key: { kind, key } } });
    if (existing) {
      if (existing.aliasOf || existing.status !== "ACTIVE") {
        await prisma.fictionTerm.update({ where: { id: existing.id }, data: { aliasOf: null, status: "ACTIVE", name, ...(group ? { group } : {}) } });
        message = `“${name}” is now an active ${kind.toLowerCase()}.`;
      } else message = `“${existing.name}” is already in the list.`;
    } else {
      await prisma.fictionTerm.create({ data: { kind, name, key, group, status: "ACTIVE" } });
      message = `Added ${kind.toLowerCase()} “${name}”.`;
    }
    metadata = { name };
  } else {
    const id = idOf(data);
    const term = id ? await prisma.fictionTerm.findUnique({ where: { id } }) : null;
    if (!term) return back("That entry no longer exists.");
    metadata = { name: term.name };
    if (action === "approve" || action === "hide" || action === "show") {
      const status = action === "hide" ? "HIDDEN" : "ACTIVE";
      await prisma.fictionTerm.update({ where: { id }, data: { status } });
      message = action === "hide" ? `“${term.name}” is hidden from lists and filters. Books keep it.` : `“${term.name}” is active.`;
    } else if (action === "rename" || action === "merge") {
      const target = textOf(data, "target");
      if (target.length < 2) return back("Type the new name.");
      if (termKey(target) === term.key && action === "merge") return back("Choose a different name to merge into.");
      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.fictionTerm.findUnique({ where: { kind_key: { kind: term.kind, key: termKey(target) } } });
        if (existing && existing.id === id && action === "rename") {
          // only the capitals or punctuation change: rename in place
          const changed = await rewriteBooks(tx, term.kind, term.name, target);
          await tx.fictionTerm.update({ where: { id }, data: { name: target } });
          return { standard: target, changed };
        }
        const standard = existing && !existing.aliasOf ? existing.name : existing?.aliasOf ?? target;
        const changed = await rewriteBooks(tx, term.kind, term.name, standard);
        if (!existing) await tx.fictionTerm.create({ data: { kind: term.kind, name: target, key: termKey(target), group: term.group, status: "ACTIVE" } });
        // the old spelling stays as an alias so anything typed later maps to the standard name
        if (termKey(standard) !== term.key) await tx.fictionTerm.update({ where: { id }, data: { aliasOf: standard, status: "ACTIVE" } });
        else await tx.fictionTerm.update({ where: { id }, data: { name: standard } });
        return { standard, changed };
      });
      message = `“${term.name}” is now “${result.standard}” on ${result.changed} book(s).`;
      metadata = { from: term.name, to: result.standard, books: result.changed };
    } else if (action === "delete") {
      const used = term.kind === "TAG"
        ? await prisma.fictionBook.count({ where: { tags: { has: term.name } } })
        : await prisma.fictionBook.count({ where: { OR: [{ genre: term.name }, { genres: { has: term.name } }] } });
      if (used) return back(`“${term.name}” is used by ${used} book(s). Merge it into another name instead.`);
      await prisma.fictionTerm.delete({ where: { id } });
      message = `Removed “${term.name}”.`;
    } else return back("Choose an action.");
  }

  await prisma.auditLog.create({ data: { actorUserId: admin.id, action: `FICTION_TERM_${String(action).toUpperCase()}`, entityType: `fiction-${kind.toLowerCase()}`, entityId: String(data.get("id") ?? metadata.name ?? ""), metadata } });
  revalidatePath("/books", "layout");
  revalidatePath("/admin/books/taxonomy");
  back(message);
}
