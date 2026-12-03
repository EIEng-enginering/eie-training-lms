// Imports a library exported by export-library.mts into a database, under ONE existing SUPER_ADMIN account. Dry run unless --apply.
//   node --import tsx scripts/import-library.mts <folder> --owner-email <email> [--apply] [--allow-remote]
// Safe to run again: books whose slug already exists are skipped, terms are added only when missing.
// It never creates a user, never changes a password, and never touches any table except FictionAuthor (one profile),
// FictionTerm, FictionBook and FictionChapter.
import fs from "node:fs";
import path from "node:path";
import * as prismaPkg from "@prisma/client";

const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const argv = process.argv.slice(2);
const folder = argv.find((a) => !a.startsWith("--") && argv[argv.indexOf(a) - 1] !== "--owner-email");
const ownerAt = argv.indexOf("--owner-email");
const ownerEmail = ownerAt >= 0 ? argv[ownerAt + 1]?.trim().toLowerCase() : "";
const apply = argv.includes("--apply");
if (!folder || !ownerEmail) throw new Error("Usage: import-library.mts <folder> --owner-email <email> [--apply] [--allow-remote]");
const host = new URL(process.env.DATABASE_URL ?? "").hostname;
const local = ["localhost", "127.0.0.1"].includes(host);
if (!local && !argv.includes("--allow-remote")) throw new Error(`DATABASE_URL points at ${host}. Re-run with --allow-remote if that is intended.`);
console.log(`Target: ${host}   Mode: ${apply ? "APPLY" : "dry run (no changes)"}`);

async function main() {
  const prisma = new PrismaClient();
  const owner = await prisma.user.findUnique({ where: { email: ownerEmail }, select: { id: true, role: true, accountStatus: true } });
  if (!owner) throw new Error("No user with that email exists in the target database. Nothing was changed.");
  if (owner.role !== "SUPER_ADMIN" || owner.accountStatus !== "ACTIVE") throw new Error("The owner must be an ACTIVE SUPER_ADMIN. Nothing was changed.");
  const profile = await prisma.fictionAuthor.findUnique({ where: { userId: owner.id } });
  const existing = new Set<string>((await prisma.fictionBook.findMany({ select: { slug: true } })).map((b: any) => b.slug));
  const terms = JSON.parse(fs.readFileSync(path.join(folder, "terms.json"), "utf8"));
  // Split only on "\n": readline also splits on U+2028/U+2029, which can legitimately appear inside a chapter.
  const books: any[] = [];
  let pending = "";
  for await (const chunk of fs.createReadStream(path.join(folder, "books.ndjson"), { encoding: "utf8", highWaterMark: 1 << 20 })) {
    pending += chunk;
    let at = pending.indexOf("\n");
    while (at >= 0) {
      const line = pending.slice(0, at);
      pending = pending.slice(at + 1);
      if (line.trim()) books.push(JSON.parse(line));
      at = pending.indexOf("\n");
    }
  }
  if (pending.trim()) books.push(JSON.parse(pending));
  const fresh = books.filter((b) => !existing.has(b.slug));
  const missingCovers = fresh.filter((b) => b.coverKey && !fs.existsSync(path.join(folder, "covers", b.coverKey))).length;
  console.log(`Books in file: ${books.length}; already in the target: ${books.length - fresh.length}; to import: ${fresh.length}; chapters to import: ${fresh.reduce((s, b) => s + b.chapters.length, 0)}; cover files missing from the folder: ${missingCovers}`);
  console.log(`Owner profile: ${profile ? `exists (${profile.approval})` : "will be created as 'EIE Publishing'"}; terms in file: ${terms.length}`);
  if (!apply) { console.log("Dry run only. Re-run with --apply to import."); await prisma.$disconnect(); return; }

  if (!profile) await prisma.fictionAuthor.create({ data: { userId: owner.id, penName: "EIE Publishing", bio: "Managed publishing account for the EIE book library. Individual titles carry their own pen names.", approval: "APPROVED" } });
  else if (profile.approval !== "APPROVED") throw new Error("The owner's publishing profile exists but is not APPROVED. Approve it first. Nothing else was changed.");
  await prisma.fictionTerm.createMany({ data: terms, skipDuplicates: true });

  let done = 0, chapters = 0;
  const failed: { slug: string; error: string }[] = [];
  for (const b of fresh) {
    const { chapters: rows, createdAt, updatedAt, ...fields } = b;
    try {
      await prisma.$transaction(async (tx: any) => {
        const book = await tx.fictionBook.create({ data: { ...fields, authorId: owner.id, createdAt: new Date(createdAt) } });
        for (let at = 0; at < rows.length; at += 40) {
          await tx.fictionChapter.createMany({ data: rows.slice(at, at + 40).map((r: any) => ({ ...r, bookId: book.id, releaseAt: r.releaseAt ? new Date(r.releaseAt) : null })) });
        }
      }, { timeout: 120_000, maxWait: 30_000 });
      done += 1; chapters += rows.length;
      if (done % 25 === 0) console.log(`${done} books, ${chapters} chapters`);
    } catch (error) {
      failed.push({ slug: b.slug, error: error instanceof Error ? error.message.slice(0, 300) : String(error) });
      console.log("FAILED", b.slug);
    }
  }
  fs.writeFileSync(path.join(folder, "import_result.json"), JSON.stringify({ at: new Date().toISOString(), imported: done, chapters, failed }, null, 1));
  console.log(`Imported ${done} books and ${chapters} chapters; ${failed.length} failed (see import_result.json).`);
  await prisma.$disconnect();
}
main();
