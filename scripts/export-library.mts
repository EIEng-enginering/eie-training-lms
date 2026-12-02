// Exports the Books & Web Novels library from a LOCAL database to a folder, ready for import-library.mts.
//   node --import tsx scripts/export-library.mts <out-folder>
// Writes terms.json, books.ndjson (one book with all its chapters per line), covers/ (the cover images in use) and summary.json.
// Reader data (shelves, reviews, comments, reads, invitations, reports) and the four '-preview' sample books are never exported.
import fs from "node:fs";
import path from "node:path";
import * as prismaPkg from "@prisma/client";

const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const out = process.argv[2];
if (!out) throw new Error("Usage: export-library.mts <out-folder>");
const url = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("Refusing to export from a database that is not local.");
const privateDir = path.resolve(process.env.PRIVATE_UPLOAD_DIR ?? "./storage/private", "fiction");

async function main() {
  const prisma = new PrismaClient();
  fs.mkdirSync(path.join(out, "covers"), { recursive: true });
  const terms = await prisma.fictionTerm.findMany({ orderBy: [{ kind: "asc" }, { key: "asc" }] });
  fs.writeFileSync(path.join(out, "terms.json"), JSON.stringify(terms.map(({ kind, name, key, group, status, aliasOf }: any) => ({ kind, name, key, group, status, aliasOf })), null, 1));
  const books = await prisma.fictionBook.findMany({ where: { slug: { not: { endsWith: "-preview" } } }, orderBy: { createdAt: "asc" } });
  const lines: string[] = [];
  let chapters = 0, words = 0, covers = 0, missingCovers = 0;
  for (const book of books) {
    const rows = await prisma.fictionChapter.findMany({ where: { bookId: book.id }, orderBy: { position: "asc" }, select: { position: true, title: true, part: true, body: true, releaseAt: true, hidden: true, wordCount: true } });
    chapters += rows.length; words += rows.reduce((s: number, r: any) => s + r.wordCount, 0);
    const { id, authorId, ...fields } = book;
    if (book.coverKey) {
      const file = path.join(privateDir, book.coverKey);
      if (fs.existsSync(file)) { fs.copyFileSync(file, path.join(out, "covers", book.coverKey)); covers += 1; } else { missingCovers += 1; (fields as any).coverKey = null; }
    }
    lines.push(JSON.stringify({ ...fields, chapters: rows }));
  }
  fs.writeFileSync(path.join(out, "books.ndjson"), lines.join("\n") + "\n");
  const summary = { exportedAt: new Date().toISOString(), books: books.length, chapters, words, covers, missingCovers, hidden: books.filter((b: any) => b.visibility !== "PUBLIC").length, mature: books.filter((b: any) => b.mature).length, terms: terms.length };
  fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 1));
  console.log(summary);
  await prisma.$disconnect();
}
main();
