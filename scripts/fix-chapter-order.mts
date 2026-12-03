// Applies chapter-clean.mts to the books already in a LOCAL _fiction database.
//   node --import tsx scripts/fix-chapter-order.mts            (dry run: lists what would change)
//   node --import tsx scripts/fix-chapter-order.mts --apply    (removes duplicates / stubs, retitles reference lists, renumbers positions)
import * as prismaPkg from "@prisma/client";
import { cleanDrafts } from "./chapter-clean.mts";

const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const apply = process.argv.includes("--apply");
const url = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.endsWith("_fiction")) throw new Error("Refusing to run: DATABASE_URL must be a local database whose name ends in _fiction.");
const prisma = new PrismaClient();

async function main() {
  const books = await prisma.fictionBook.findMany({ select: { id: true, slug: true } });
  let touched = 0, removed = 0, retitled = 0;
  for (const book of books.sort((a: any, b: any) => a.slug.localeCompare(b.slug))) {
    const rows = await prisma.fictionChapter.findMany({ where: { bookId: book.id }, orderBy: { position: "asc" }, select: { id: true, position: true, title: true, body: true, wordCount: true } });
    const tagged = rows.map((r: any) => ({ ...r }));
    const { drafts, changes } = cleanDrafts(tagged);
    if (!changes.length) continue;
    touched += 1;
    console.log(`\n${book.slug}: ${rows.length} -> ${drafts.length} chapters`);
    for (const c of changes.slice(0, 8)) console.log(`   ${c.kind}: ${c.title.slice(0, 60)} (${c.detail})`);
    if (changes.length > 8) console.log(`   ... and ${changes.length - 8} more`);
    removed += rows.length - drafts.length;
    retitled += changes.filter((c) => c.kind === "retitled").length;
    if (!apply) continue;
    const keep = new Set(drafts.map((d: any) => d.id));
    await prisma.$transaction(async (tx: any) => {
      await tx.fictionChapter.deleteMany({ where: { id: { in: rows.filter((r: any) => !keep.has(r.id)).map((r: any) => r.id) } } });
      await tx.fictionChapter.updateMany({ where: { bookId: book.id }, data: { position: { increment: 100000 } } });
      for (const [i, d] of drafts.entries()) await tx.fictionChapter.update({ where: { id: (d as any).id }, data: { position: i + 1, title: d.title.slice(0, 160), body: d.body, wordCount: d.wordCount ?? undefined } });
    }, { timeout: 60000 });
  }
  console.log(`\n${apply ? "APPLIED" : "Dry run"}: ${touched} books changed, ${removed} chapters removed, ${retitled} reference lists retitled.`);
  await prisma.$disconnect();
}
main();
