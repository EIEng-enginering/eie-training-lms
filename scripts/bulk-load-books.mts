// Loads the curated book list (final_books.json) into a LOCAL _fiction database under one SUPER_ADMIN-managed author profile.
// Refuses to run against anything that is not localhost with a database name ending in _fiction. Safe to re-run: it replaces its own books.
import fs from "node:fs";
import path from "node:path";
import * as prismaPkg from "@prisma/client";
import * as argon from "@node-rs/argon2";
import * as manuscript from "./bulk-manuscript.ts";
import { cleanDrafts } from "./chapter-clean.mts";

const analyseManuscript = (manuscript as any).analyseManuscript ?? (manuscript as any).default.analyseManuscript;
const countWords = (manuscript as any).countWords ?? (manuscript as any).default.countWords;
const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const hash = (argon as any).hash ?? (argon as any).default.hash;

const [, , finalPath, srcRoot] = process.argv;
const url = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.endsWith("_fiction")) {
  throw new Error("Refusing to run: DATABASE_URL must be a local database whose name ends in _fiction.");
}
const password = process.env.FICTION_FIXTURE_PASSWORD ?? "";
if (password.length < 12 && !only0()) throw new Error("Set FICTION_FIXTURE_PASSWORD (12+ characters) for the local super admin.");
function only0() { return Boolean((process.env.ONLY ?? "").trim()); }
const limit = Number(process.env.LIMIT ?? "0") || Infinity;

const prisma = new PrismaClient();
const MARKER = process.env.BULK_MARKER ?? "Bulk import from the B81 master style text folder.";
const data = JSON.parse(fs.readFileSync(finalPath, "utf8")) as { books: any[] };
// ONLY=slug1,slug2 reloads just those books (keeping their covers); everything else is left untouched.
const only = new Set((process.env.ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const aggressiveSlugs = new Set(["the-probability-of-everything", "serah", "elias-rourke"]);
const featuredSlugs = new Set(["the-fifth-rune", "the-ember-crown", "the-first-crossing", "the-first-bargain", "the-rarest-adventurer", "the-immortal-entrepreneur"]);

function mergeTitle(draft: { title: string; body: string; part?: string }) {
  if (!/^chapter\s+[\w-]+[\s:.–—-]*$/i.test(draft.title.trim())) return draft;
  const lines = draft.body.split("\n");
  const first = lines.findIndex((line) => line.trim());
  if (first < 0) return draft;
  const raw = lines[first].trim();
  const bold = raw.match(/^\*\*(.+?)\*\*$/);
  const text = (bold ? bold[1] : raw).trim();
  const words = text.split(/\s+/).length;
  if (text.length > 90 || words > 12 || (!bold && /[.!?”"]$/.test(text))) return draft;
  const rest = lines.slice(first + 1).join("\n").replace(/^\s+/, "");
  if (!rest) return draft;
  return { ...draft, title: `${draft.title.trim().replace(/[\s:.–—-]+$/, "")} — ${text}`.slice(0, 160), body: rest };
}

async function main() {
  // a partial reload (ONLY=...) never touches the existing super admin account or its password
  const passwordHash = password.length >= 12 ? await hash(password, { memoryCost: 19_456, timeCost: 2, parallelism: 1, outputLen: 32 }) : null;
  const user = await prisma.user.upsert({
    where: { email: "eie-superadmin@example.test" }, update: passwordHash ? { role: "SUPER_ADMIN", passwordHash } : { role: "SUPER_ADMIN" },
    create: { email: "eie-superadmin@example.test", username: "eiesuperadmin", firstName: "EIE", lastName: "Publishing", passwordHash: passwordHash ?? "", emailVerifiedAt: new Date(), role: "SUPER_ADMIN" },
  });
  await prisma.fictionAuthor.upsert({
    where: { userId: user.id }, update: { approval: "APPROVED" },
    create: { userId: user.id, penName: "EIE Publishing", bio: "Managed publishing account for the EIE book library. Individual titles carry their own pen names.", approval: "APPROVED" },
  });
  const keptCovers = new Map<string, string | null>();
  const existing = await prisma.fictionBook.findMany({ where: { authorId: user.id, reviewNote: MARKER, ...(only.size ? { slug: { in: [...only] } } : {}) }, select: { slug: true, coverKey: true } });
  for (const row of existing) keptCovers.set(row.slug, row.coverKey);
  const removed = await prisma.fictionBook.deleteMany({ where: { authorId: user.id, reviewNote: MARKER, ...(only.size ? { slug: { in: [...only] } } : {}) } });
  console.log("replaced", removed.count, "earlier bulk-imported books");

  const base = Date.now() - 86_400_000;
  let loaded = 0, chapters = 0;
  const failed: { slug: string; error: string }[] = [];
  const report: any[] = [];
  for (const [index, spec] of data.books.entries()) {
    if (loaded >= limit) break;
    if (only.size && !only.has(spec.slug)) continue;
    let drafts: { title: string; body: string; part?: string }[] = [];
    const notices: string[] = [];
    try {
      for (const rel of spec.files) {
        const bytes = fs.readFileSync(path.join(srcRoot, rel));
        const result = await analyseManuscript(new File([bytes], path.basename(rel)));
        drafts.push(...result.drafts);
        notices.push(...result.notices);
      }
    } catch (error) {
      // a book that cannot be split into 1-500 chapters is reported and skipped, so the rest still load
      failed.push({ slug: spec.slug, error: error instanceof Error ? error.message : String(error) });
      console.log("could not load", spec.slug, "-", failed[failed.length - 1].error);
      continue;
    }
    drafts = cleanDrafts(drafts.map(mergeTitle), { aggressive: aggressiveSlugs.has(spec.slug) }).drafts;
    const book = await prisma.fictionBook.create({
      data: {
        slug: spec.slug, authorId: user.id, title: spec.title, blurb: spec.blurb, genre: spec.genre, tags: spec.tags, warnings: [],
        mature: spec.mature, ebook: false, serial: true, featured: !spec.mature && featuredSlugs.has(spec.slug), approval: "APPROVED",
        status: spec.status, art: spec.art, seriesName: spec.series, seriesOrder: spec.order, byline: spec.byline, reviewNote: MARKER, coverKey: keptCovers.get(spec.slug) ?? null,
      },
    });
    const release = new Date(base - (index % 45) * 86_400_000);
    const rows = drafts.map((draft, i) => ({
      bookId: book.id, position: i + 1, title: draft.title.slice(0, 160), part: draft.part ?? null, body: draft.body,
      wordCount: countWords(draft.body), releaseAt: new Date(release.getTime() + i * 1000),
    }));
    for (let at = 0; at < rows.length; at += 40) await prisma.fictionChapter.createMany({ data: rows.slice(at, at + 40) });
    loaded += 1; chapters += rows.length;
    report.push({ slug: spec.slug, title: spec.title, chapters: rows.length, words: rows.reduce((s, r) => s + r.wordCount, 0), notices: [...new Set(notices)].slice(0, 3), sample: rows.slice(0, 2).map((r) => r.title) });
    if (loaded % 10 === 0) console.log(loaded, "books,", chapters, "chapters");
  }
  fs.writeFileSync(path.join(path.dirname(finalPath), "load_report.json"), JSON.stringify(report, null, 1));
  fs.writeFileSync(path.join(path.dirname(finalPath), "load_failed.json"), JSON.stringify(failed, null, 1));
  console.log("done:", loaded, "books,", chapters, "chapters;", failed.length, "could not be loaded");
}

main().finally(() => prisma.$disconnect());
