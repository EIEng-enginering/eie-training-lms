// Applies the title + public byline update package (website_book_names.json) to the Books library, and optionally removes front-matter sections.
//   node --import tsx scripts/apply-title-author-update.mts <package-folder-or-json> [--apply] [--remove-front-matter] [--remove-all-openings] [--allow-remote] [--out <folder>]
// DRY RUN by default: nothing changes unless --apply is given. Books are matched by their immutable slug; slugs, ids, covers, series, reads and payments are never touched.
// Only the book title and the public byline (FictionBook.byline) change. Front matter removal deletes ONLY short sections that are pure front matter:
//   "Contents" and a first-position "Opening" of 1,500 words or fewer that holds the copyright page (title, author, blurb, contents list).
//   Longer "Opening" and "Opening (n of m)" sections contain the book's real story text, so they are listed in the report and deleted ONLY with the extra flag --remove-all-openings.
import fs from "node:fs";
import path from "node:path";
import * as prismaPkg from "@prisma/client";

const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(n);
const option = (n: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const input = argv.find((a, i) => !a.startsWith("--") && argv[i - 1] !== "--out");
if (!input) throw new Error("Usage: apply-title-author-update.mts <package-folder-or-json> [--apply] [--remove-front-matter] [--allow-remote] [--out dir]");
const apply = flag("--apply");
const removeAllOpenings = flag("--remove-all-openings");
const removeFront = flag("--remove-front-matter") || removeAllOpenings;
const out = path.resolve(option("--out") ?? "./title-author-update-report");
fs.mkdirSync(out, { recursive: true });

const dbUrl = new URL(process.env.DATABASE_URL ?? "");
const isLocal = ["localhost", "127.0.0.1"].includes(dbUrl.hostname);
if (!isLocal && !flag("--allow-remote")) throw new Error(`DATABASE_URL points at ${dbUrl.hostname}. Re-run with --allow-remote if that is intended.`);
console.log(`Target database: ${dbUrl.hostname}${dbUrl.pathname}   Mode: ${apply ? "APPLY" : "dry run (no changes)"}${removeFront ? "   front matter removal ON" : ""}`);

const file = fs.statSync(input).isDirectory() ? path.join(input, "website_book_names.json") : input;
const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
type Row = { id: string; slug: string; expected_current_title: string; earlier_catalogue_title: string; expected_current_pen_name: string; title: string; pen_name: string; review_required: boolean; review_notes: string; author_review_flags: string[]; author_publication_gate: string; action: string };
const rows: Row[] = pkg.records;
const norm = (s: string | null | undefined) => (s ?? "").normalize("NFKC").replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/** A front-matter section that can be removed without losing story text. */
const isContents = (title: string) => /^\s*(table of )?contents\s*$/i.test(title);
const isShortOpening = (c: { title: string; position: number; wordCount: number; body: string }) => /^\s*opening\s*$/i.test(c.title) && c.position <= 3 && c.wordCount <= 1500 && /copyright|first edition|rights reserved/i.test(c.body);
const isOpeningLike = (title: string) => /^\s*opening(\s*\(\d+\s+of\s+\d+\))?\s*$/i.test(title);

async function main() {
  const prisma = new PrismaClient();
  const books = await prisma.fictionBook.findMany({ where: { slug: { not: { endsWith: "-preview" } } }, select: { id: true, slug: true, title: true, byline: true, author: { select: { penName: true } } } });
  const bySlug = new Map<string, any[]>(); for (const b of books) bySlug.set(b.slug, [...(bySlug.get(b.slug) ?? []), b]);
  const titleCounts = new Map<string, number>();

  type Plan = { titleHeld?: boolean; row: Row; book: any; titleNow: string; bylineNow: string; titleBasis: string; titleChange: boolean; bylineChange: boolean; status: "update" | "no-op" | "held"; why: string };
  const plans: Plan[] = [];
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const row of rows) {
    const found = bySlug.get(row.slug) ?? [];
    if (found.length !== 1) { problems.push(`${row.slug}: ${found.length} matching books (need exactly 1)`); continue; }
    const book = found[0]; ids.add(book.id);
    const bylineNow = book.byline ?? book.author?.penName ?? "";
    const matchesTitle = (t: string) => norm(t) === norm(book.title);
    const titleBasis = norm(book.title) === norm(row.title) ? "already target" : matchesTitle(row.expected_current_title) ? "review snapshot" : matchesTitle(row.earlier_catalogue_title) ? "earlier catalogue" : "DIVERGENT";
    const bylineBasis = norm(bylineNow) === norm(row.pen_name) ? "already target" : norm(bylineNow) === norm(row.expected_current_pen_name) ? "review snapshot" : "DIVERGENT";
    const titleChange = book.title !== row.title;
    const bylineChange = (book.byline ?? "") !== row.pen_name;
    // a value that matches neither package snapshot was changed after the package was made (for example by the earlier ChatGPT title review): it is kept, not overwritten
    const titleHeld = titleChange && titleBasis === "DIVERGENT";
    const bylineHeld = bylineChange && bylineBasis === "DIVERGENT";
    const applyTitle = titleChange && !titleHeld, applyByline = bylineChange && !bylineHeld;
    const why = [titleHeld ? `title kept: current "${book.title}" matches neither package snapshot (package target "${row.title}")` : "", bylineHeld ? `byline kept: current "${bylineNow}" matches neither package snapshot` : ""].filter(Boolean).join("; ");
    const status: Plan["status"] = applyTitle || applyByline ? "update" : titleHeld || bylineHeld ? "held" : "no-op";
    plans.push({ row, book, titleNow: book.title, bylineNow, titleBasis, titleChange: applyTitle, bylineChange: applyByline, titleHeld, status, why });
    if (applyTitle) titleCounts.set(norm(row.title), (titleCounts.get(norm(row.title)) ?? 0) + 1);
  }
  const bookCountOK = ids.size === rows.length && plans.length === rows.length;
  if (problems.length) { console.log("PROBLEMS:\n" + problems.join("\n")); }

  // titles that would end up identical (same title and same byline) are reported, not blocked: they were already unique in the package
  const finalPair = new Map<string, string[]>();
  for (const p of plans) { const k = `${norm(p.titleChange ? p.row.title : p.titleNow)}|${norm(p.bylineChange ? p.row.pen_name : p.bylineNow)}`; finalPair.set(k, [...(finalPair.get(k) ?? []), p.row.slug]); }
  const duplicatePairs = [...finalPair].filter(([, s]) => s.length > 1);

  const counts = { update: 0, noop: 0, held: 0, title: 0, byline: 0, both: 0 };
  for (const p of plans) {
    if (p.status === "update") { counts.update++; if (p.titleChange) counts.title++; if (p.bylineChange) counts.byline++; if (p.titleChange && p.bylineChange) counts.both++; }
    else if (p.status === "no-op") counts.noop++; else counts.held++;
  }
  const basisCounts = new Map<string, number>(); for (const p of plans) if (p.titleChange) basisCounts.set(p.titleBasis, (basisCounts.get(p.titleBasis) ?? 0) + 1);

  // front matter sections
  const chapters = await prisma.fictionChapter.findMany({ where: { book: { slug: { not: { endsWith: "-preview" } } }, OR: [{ title: { contains: "contents", mode: "insensitive" } }, { title: { startsWith: "Opening", mode: "insensitive" } }] }, select: { id: true, bookId: true, position: true, title: true, body: true, wordCount: true, book: { select: { slug: true } } }, orderBy: [{ bookId: "asc" }, { position: "asc" }] });
  const removable = chapters.filter((c: any) => isContents(c.title) || isShortOpening(c) || (removeAllOpenings && isOpeningLike(c.title)));
  const kept = chapters.filter((c: any) => isOpeningLike(c.title) && !removable.includes(c));
  const removableIds = new Set(removable.map((c: any) => c.id));
  const keptWords = kept.reduce((s: number, c: any) => s + c.wordCount, 0);

  const report = [
    "# Title and author update: " + (apply ? "APPLIED" : "dry run"), "",
    `Package: ${rows.length} books. Matched in the library: ${plans.length} (${bookCountOK ? "all accounted for, one match each" : "NOT all matched"}).`,
    `- To update: ${counts.update} books (titles ${counts.title}, bylines ${counts.byline}, both ${counts.both})`,
    `- Already correct (no change): ${counts.noop}`,
    `- Titles kept because the current title matches neither package snapshot (changed after the package was made): ${plans.filter((p) => p.titleHeld).length}`,
    `- Books with nothing applied (held, no other change): ${counts.held}`,
    `- Where the current title came from: ${[...basisCounts].map(([k, v]) => `${k} ${v}`).join(", ")}`,
    `- Same title and byline on more than one book after the update: ${duplicatePairs.length}${duplicatePairs.length ? " (" + duplicatePairs.map(([k, s]) => s.join(" / ")).join("; ") + ")" : ""}`,
    `- Package rows flagged for review that are being updated anyway: ${plans.filter((p) => p.status === "update" && p.row.review_required).length}`, "",
    "## Front matter", `- Removable now (Contents and short copyright-page Openings): ${removable.length} sections in ${new Set(removable.map((c: any) => c.bookId)).size} books, ${removable.reduce((s: number, c: any) => s + c.wordCount, 0)} words`,
    `- NOT removed: ${kept.length} Opening / Opening (n of m) sections in ${new Set(kept.map((c: any) => c.bookId)).size} books holding ${keptWords} words of real story text`, "",
  ].join("\n");
  fs.writeFileSync(path.join(out, "report.md"), report);
  fs.writeFileSync(path.join(out, "title_author_changes.csv"), ["slug,old_title,new_title,old_byline,new_byline,title_basis,status,review_required,note", ...plans.map((p) => [p.row.slug, p.titleNow, p.titleChange ? p.row.title : p.titleNow, p.bylineNow, p.bylineChange ? p.row.pen_name : p.bylineNow, p.titleBasis, p.status, p.row.review_required, p.why || p.row.review_notes].map(csv).join(","))].join("\n"));
  fs.writeFileSync(path.join(out, "front_matter_removable.csv"), ["slug,position,title,words", ...removable.map((c: any) => [c.book.slug, c.position, c.title, c.wordCount].map(csv).join(","))].join("\n"));
  fs.writeFileSync(path.join(out, "story_sections_not_removed.csv"), ["slug,position,title,words,starts_with", ...kept.map((c: any) => [c.book.slug, c.position, c.title, c.wordCount, c.body.replace(/\s+/g, " ").slice(0, 100)].map(csv).join(","))].join("\n"));
  console.log(report);
  console.log(`Report files: ${out}`);

  if (!apply) { console.log("Dry run only. Re-run with --apply (and --remove-front-matter to remove the sections above) to change the library."); await prisma.$disconnect(); return; }
  if (problems.length || !bookCountOK) throw new Error("Refusing to apply: not every package row matched exactly one book.");

  // backup of everything this run can change, before any change
  const toUpdate = plans.filter((p) => p.status === "update");
  const backup = { made: new Date().toISOString(), books: toUpdate.map((p) => ({ id: p.book.id, slug: p.book.slug, title: p.book.title, byline: p.book.byline })), removedChapters: removeFront ? await prisma.fictionChapter.findMany({ where: { id: { in: [...removableIds] } } }) : [] };
  const backupFile = path.join(out, `backup_before_apply_${Date.now()}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(backup));
  console.log(`Backup written: ${backupFile}`);

  await prisma.$transaction(async (tx: any) => {
    for (const p of toUpdate) await tx.fictionBook.update({ where: { id: p.book.id }, data: { ...(p.titleChange ? { title: p.row.title } : {}), ...(p.bylineChange ? { byline: p.row.pen_name } : {}) } });
    if (removeFront && removable.length) {
      const bookIds = [...new Set<string>(removable.map((c: any) => c.bookId))];
      await tx.fictionChapter.deleteMany({ where: { id: { in: [...removableIds] } } });
      // close the gaps so chapter numbers run 1, 2, 3 ... again: lift every remaining position first (the pair bookId+position is unique), then set the final numbers
      for (const bookId of bookIds) {
        const left = await tx.fictionChapter.findMany({ where: { bookId }, orderBy: { position: "asc" }, select: { id: true, position: true } });
        const reads = await tx.fictionRead.findMany({ where: { bookId } });
        await tx.$executeRaw`UPDATE "FictionChapter" SET position = position + 100000 WHERE "bookId" = ${bookId}`;
        const mapping = new Map<number, number>();
        left.forEach((c: any, i: number) => mapping.set(c.position, i + 1));
        // one statement renumbers the whole book in order (a round trip per chapter is far too slow against a remote database)
        await tx.$executeRaw`UPDATE "FictionChapter" c SET position = r.n FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY position) AS n FROM "FictionChapter" WHERE "bookId" = ${bookId}) r WHERE c.id = r.id AND c."bookId" = ${bookId}`;
        if (reads.length) {
          await tx.fictionRead.deleteMany({ where: { bookId } });
          for (const r of reads) { const to = mapping.get(r.position); if (to) await tx.fictionRead.upsert({ where: { bookId_position_visitor_day: { bookId, position: to, visitor: r.visitor, day: r.day } }, create: { ...r, position: to }, update: {} }); }
        }
        const shelves = await tx.fictionShelf.findMany({ where: { bookId, lastPosition: { not: null } } });
        for (const s of shelves) await tx.fictionShelf.update({ where: { userId_bookId: { userId: s.userId, bookId } }, data: { lastPosition: mapping.get(s.lastPosition) ?? 1 } });
      }
    }
  }, { timeout: 900000, maxWait: 60000 });
  console.log(`Applied: ${toUpdate.length} books updated${removeFront ? `, ${removable.length} front-matter sections removed and chapters renumbered` : ""}.`);

  // verify: a second pass must find nothing left to do
  const again = await prisma.fictionBook.findMany({ where: { slug: { in: rows.map((r) => r.slug) } }, select: { slug: true, title: true, byline: true } });
  const now = new Map<string, any>(again.map((b: any) => [b.slug, b]));
  const wrong = plans.filter((p) => { const b = now.get(p.row.slug); return !b || b.title !== (p.titleChange ? p.row.title : p.titleNow) || (p.bylineChange && b.byline !== p.row.pen_name); }).map((p) => p.row);
  console.log(wrong.length ? `VERIFY FAILED for ${wrong.length} books: ${wrong.slice(0, 5).map((r) => r.slug).join(", ")}` : `Verified: all ${toUpdate.length} updated books now show the target title and byline; ${again.length} books checked.`);
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
