// Builds ONE zip for ChatGPT: detailed blurbs for every book in the library AND a duplicate / repeated-book check.
//   node --import tsx scripts/export-book-review-pack.mts <cover_manifest_all.json> <out.zip> [final_books.json ...] [--premise premise.json]
// Reads the LOCAL library only. ChatGPT's answer (a zip of blurbs_*.json and duplicates_*.json) is read back by import-book-blurbs.mts.
import fs from "node:fs";
import * as prismaPkg from "@prisma/client";
import * as jszipPkg from "jszip";

const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const JSZip = (jszipPkg as any).default ?? jszipPkg;
const args = process.argv.slice(2);
const premiseAt = args.indexOf("--premise");
const premise: Record<string, { text?: string }> = premiseAt >= 0 ? JSON.parse(fs.readFileSync(args[premiseAt + 1], "utf8")) : {};
const files = args.filter((a, i) => !a.startsWith("--") && !(premiseAt >= 0 && i === premiseAt + 1));
const [manifestPath, outPath, ...finals] = files;
if (!outPath) throw new Error("Usage: export-book-review-pack.mts <cover_manifest_all.json> <out.zip> [final_books.json ...] [--premise premise.json]");

const manifest: { id: string; slug: string }[] = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const idOf = new Map(manifest.map((m) => [m.slug, m.id]));
const status = new Map<string, string>();
const folderOf = new Map<string, string>();
for (const f of finals) for (const b of (JSON.parse(fs.readFileSync(f, "utf8")) as { books: any[] }).books) {
  status.set(b.slug, b.title_status ?? "set");
  folderOf.set(b.slug, String(b.files?.[0] ?? "").split(/[\\/]/)[0]);
}
const prisma = new PrismaClient();

const clean = (t: string) => t.replace(/\*\*|__|\*/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const takeWords = (text: string, n: number, fromEnd = false) => {
  const w = clean(text).split(/\s+/).filter(Boolean);
  return (fromEnd ? "… " + w.slice(-n).join(" ") : w.slice(0, n).join(" ") + (w.length > n ? " …" : ""));
};
const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function fnv(words: string[], at: number, n: number) {
  let h = 0x811c9dc5;
  for (let i = at; i < at + n; i++) {
    const w = words[i];
    for (let k = 0; k < w.length; k++) { h ^= w.charCodeAt(k); h = Math.imul(h, 0x01000193); }
    h ^= 32; h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

type Info = { id: string; slug: string; title: string; byline: string; series: string | null; order: number | null; genre: string; tags: string[]; mature: boolean; status: string; blurb: string;
  chapters: number; words: number; titles: string[]; opening: string; middle: string; ending: string; fp: Set<number>; titleStatus: string; folder: string };

async function main() {
  const books = await prisma.fictionBook.findMany({ include: { author: { select: { penName: true } }, _count: { select: { chapters: true } } }, orderBy: { createdAt: "asc" } });
  const infos: Info[] = [];
  for (const b of books) {
    const id = idOf.get(b.slug);
    if (!id) continue;                      // sample titles that are not part of the library lists
    const chapters = await prisma.fictionChapter.findMany({ where: { bookId: b.id }, orderBy: { position: "asc" }, select: { position: true, title: true, body: true, wordCount: true } });
    if (!chapters.length) continue;
    const fp = new Set<number>();
    let words = 0;
    for (const c of chapters) {
      const w = c.body.toLowerCase().split(/[^a-z0-9']+/).filter(Boolean);
      words += c.wordCount;
      for (let i = 0; i + 8 <= w.length; i++) { const h = fnv(w, i, 8); if ((h & 31) === 0) fp.add(h); }
    }
    const mid = chapters[Math.floor(chapters.length / 2)];
    infos.push({ id, slug: b.slug, title: b.title, byline: b.byline ?? b.author.penName, series: b.seriesName, order: b.seriesOrder, genre: b.genre, tags: b.tags, mature: b.mature,
      status: b.status, blurb: b.blurb, chapters: chapters.length, words, titles: chapters.map((c) => `${c.position}. ${clean(c.title)}`),
      opening: takeWords(chapters[0].body, 700), middle: takeWords(mid.body.split("\n").slice(3).join("\n") || mid.body, 350), ending: takeWords(chapters[chapters.length - 1].body, 350, true),
      fp, titleStatus: status.get(b.slug) ?? "set", folder: folderOf.get(b.slug) ?? "" });
    if (infos.length % 50 === 0) console.log("read", infos.length, "books");
  }
  infos.sort((a, b) => a.id.localeCompare(b.id));

  // ---- whole-book overlap (shared sampled 8-word phrases) ----
  const index = new Map<number, number[]>();
  infos.forEach((info, i) => { for (const h of info.fp) { const list = index.get(h); if (list) list.push(i); else index.set(h, [i]); } });
  const shared = new Map<string, number>();
  for (const list of index.values()) if (list.length > 1 && list.length < 8) for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
    const key = `${list[x]}|${list[y]}`; shared.set(key, (shared.get(key) ?? 0) + 1);
  }
  type Pair = { a: Info; b: Info; shared: number; pct: number; why: string };
  const pairs: Pair[] = [];
  for (const [key, n] of shared) {
    const [x, y] = key.split("|").map(Number);
    const a = infos[x], b = infos[y];
    const pct = n / Math.min(a.fp.size, b.fp.size);
    if (n >= 15 && pct >= 0.1) pairs.push({ a, b, shared: n, pct, why: `${Math.round(pct * 100)}% of the smaller book's sampled phrases appear in the other (${n} shared)` });
  }
  const byTitle = new Map<string, Info[]>();
  for (const i of infos) { if (/^untitled/i.test(i.title)) continue; const k = norm(i.title.replace(/\(.*?\)/g, "")); byTitle.set(k, [...(byTitle.get(k) ?? []), i]); }
  for (const list of byTitle.values()) if (list.length > 1) for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++)
    if (!pairs.some((p) => (p.a === list[x] && p.b === list[y]) || (p.a === list[y] && p.b === list[x]))) pairs.push({ a: list[x], b: list[y], shared: 0, pct: 0, why: "same title" });
  const seriesSlot = new Map<string, Info[]>();
  for (const i of infos) if (i.series && i.order) { const k = `${norm(i.series)}#${i.order}`; seriesSlot.set(k, [...(seriesSlot.get(k) ?? []), i]); }
  for (const list of seriesSlot.values()) if (list.length > 1) for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++)
    pairs.push({ a: list[x], b: list[y], shared: 0, pct: 0, why: "two books in the same series position" });
  pairs.sort((p, q) => q.pct - p.pct);
  const hints = new Map<string, string[]>();
  for (const p of pairs) {
    hints.set(p.a.slug, [...(hints.get(p.a.slug) ?? []), `${p.b.id} ${p.b.title} (${p.b.slug}): ${p.why}`]);
    hints.set(p.b.slug, [...(hints.get(p.b.slug) ?? []), `${p.a.id} ${p.a.title} (${p.a.slug}): ${p.why}`]);
  }

  // ---- zip ----
  const zip = new JSZip();
  const batchSize = 10;
  const batches: Info[][] = [];
  for (let i = 0; i < infos.length; i += batchSize) batches.push(infos.slice(i, i + batchSize));
  for (const [bi, batch] of batches.entries()) for (const i of batch) {
    const siblings = i.series ? infos.filter((o) => o.series === i.series).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : [];
    const planning = premise[i.folder]?.text ? clean(premise[i.folder]!.text!).slice(0, 1500) : "";
    const brief = `# BRIEF ${i.id}  (batch ${String(bi + 1).padStart(2, "0")})
id: ${i.id}
slug: ${i.slug}

TITLE: ${i.title}${i.titleStatus === "untitled" || /^Untitled/.test(i.title) ? "   <-- WORKING LABEL ONLY: suggest a real title" : i.titleStatus.startsWith("working") ? "   <-- working title taken from a file name: suggest a better one if the story calls for it" : ""}
PEN NAME: ${i.byline}
SERIES: ${i.series ? `${i.series}, book ${i.order ?? "?"}${siblings.length > 1 ? ` · volumes on the site: ${siblings.map((s) => `${s.order}. ${s.title}`).join("; ")}` : " (only this volume is on the site)"}` : "Standalone"}
GENRE: ${i.genre}
TAGS: ${i.tags.join(", ") || "none"}
AUDIENCE: ${i.mature ? "Mature (18+)" : "General"}
STATUS: ${i.status.toLowerCase()} · ${i.chapters} chapters · about ${Math.round(i.words / 1000)}k words
${i.blurb ? `\nCURRENT BLURB (improve it; keep any good lines):\n${clean(i.blurb)}\n` : ""}
POSSIBLE REPEATS FOUND BY A TEXT SCAN (check these):
${(hints.get(i.slug) ?? ["none found"]).slice(0, 6).join("\n")}
${planning ? `\nPLANNING NOTES (internal; for story facts only):\n${planning}\n` : ""}
OPENING (chapter 1):
${i.opening}

FROM THE MIDDLE (chapter ${Math.floor(i.chapters / 2) + 1}):
${i.middle}

THE ENDING (for your understanding only, never reveal it in the blurb):
${i.ending}

CHAPTER TITLES:
${[...i.titles.slice(0, 50), ...(i.titles.length > 60 ? ["…"] : []), ...i.titles.slice(Math.max(50, i.titles.length - 8))].join("\n")}
`;
    zip.file(`briefs/batch_${String(bi + 1).padStart(2, "0")}/${i.id}-${i.slug}.md`, brief);
  }
  zip.file("books_index.csv", ["id,slug,title,series,book_number,pen_name,genre,18_plus,status,chapters,words,title_status,source_folder",
    ...infos.map((i) => [i.id, i.slug, i.title, i.series ?? "", i.order ?? "", i.byline, i.genre, i.mature, i.status, i.chapters, i.words, i.titleStatus, i.folder].map(csv).join(","))].join("\n"));
  zip.file("suspected_repeats.csv", ["book_a_id,book_a,book_b_id,book_b,reason,shared_phrases",
    ...pairs.map((p) => [p.a.id, p.a.title, p.b.id, p.b.title, p.why, p.shared].map(csv).join(","))].join("\n"));
  zip.file("batches.txt", batches.map((b, i) => `batch_${String(i + 1).padStart(2, "0")}: ${b[0].id} to ${b[b.length - 1].id}`).join("\n"));
  zip.file("blurbs_TEMPLATE.json", JSON.stringify([{ id: "001", slug: "the-fifth-rune", blurb: "150-250 word blurb.", tagline: "One line, 120 characters or fewer.", tags: ["LitRPG", "Mystery"], content_notes: "Violence, mild", suggested_title: "Only for working-title books", repeat_of: null }], null, 2));
  zip.file("duplicates_TEMPLATE.json", JSON.stringify({ groups: [{ type: "same_story | earlier_version | omnibus_contains | overlaps | same_series_slot | same_title", books: ["slug-a", "slug-b"], keep: "slug-a", reason: "One or two sentences of evidence.", confidence: "high | medium | low" }], checked_all_books: true, notes: "" }, null, 2));
  zip.file("PROMPT_TO_PASTE.txt", PROMPT(infos.length, batches.length));
  zip.file("00_READ_ME_FIRST.md", `# EIE book review pack\n\nThis pack asks ChatGPT to do two jobs for ${infos.length} books:\n1. write a detailed, spoiler-light blurb for every book, and\n2. check whether any book is repeated (the same story twice, an older draft of another book, an omnibus that contains separate volumes, two books in the same series slot).\n\nHow to use it\n1. Open a new ChatGPT chat and upload this zip.\n2. Paste the whole of PROMPT_TO_PASTE.txt as your message.\n3. ChatGPT works through the ${batches.length} batches (10 books each). After each batch it gives you blurbs_batch_NN.json. If it stops, say "continue with the next batch".\n4. At the end ChatGPT gives you duplicates_report.json.\n5. Put every JSON file ChatGPT gave you into one .zip and give that zip to Claude. Claude checks the answers, shows you a review page and only then saves the blurbs. Nothing is changed until you approve it.\n\nFiles: briefs/ (one per book), books_index.csv (all books), suspected_repeats.csv (a text scan of whole books, so ChatGPT can confirm or reject each pair), batches.txt, the two TEMPLATE files.\n`);
  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  fs.writeFileSync(outPath, buffer);
  console.log(`Wrote ${infos.length} briefs, ${pairs.length} suspected repeats, ${batches.length} batches -> ${outPath} (${Math.round(buffer.length / 1024)} KB)`);
  await prisma.$disconnect();
}

const PROMPT = (count: number, batches: number) => `You are a senior book-marketing copywriter and a careful editor. I am giving you a zip with ${count} books from the EIE Training "Books & Web Novels" library, as one brief per book (folder "briefs", ${batches} batches of 10).

You have TWO jobs. Do job 1 batch by batch. Do job 2 at the end, using everything you have read.

JOB 1 - A DETAILED BLURB FOR EVERY BOOK
For each brief write:
- "blurb": 150 to 250 words, plain text, 3 to 5 short paragraphs separated by a blank line. No markdown, bullets, emoji or hashtags.
  * Paragraph 1: a concrete hook (the protagonist in a specific situation, or the central question). Never open with "In a world where".
  * Paragraph 2-3: the set-up, the stakes, the main relationships or factions, the tone and what makes this book different. Use only facts shown in the brief.
  * Final paragraph: for series books say which book it is ("Book 2 of the Avarra series") without spoiling earlier books; end with one sentence on why to start reading.
  * Fit the genre and voice (comic LitRPG should sound witty; historical or scriptural books serious and warm; romance romantic; non-fiction clear and authoritative).
  * No spoilers beyond the first act. The ENDING section is only so you understand the book: never reveal it.
  * Mature (18+) books: suitable for a public listing, not graphic.
  * Australian/British spelling. Do not mention AI, ChatGPT, "plot bible", "manuscript", "Act", "Rev" or any internal note. No pen name, price or website.
- "tagline": one line, 120 characters or fewer.
- "tags": 3 to 6 reader-facing tags (for example "LitRPG", "Slow-burn romance", "Ancient Egypt").
- "content_notes": a short plain list of content a reader should know (violence, strong language, sexual content, religious themes). Use "none" if nothing.
- "suggested_title": ONLY when the brief says WORKING LABEL or working title. One memorable title of 2 to 6 words. Otherwise leave this key out.
- "repeat_of": the slug of another book in the pack if THIS book is clearly a repeat of it (same story, earlier draft, contained in an omnibus), otherwise null.
Use the "id" and "slug" printed at the top of each brief, unchanged. If a brief is thin, write a shorter, more general blurb rather than inventing facts.
Return each batch as ONE JSON file named blurbs_batch_NN.json containing an array in brief order, for example:
[ { "id": "001", "slug": "the-fifth-rune", "blurb": "...", "tagline": "...", "tags": ["..."], "content_notes": "...", "repeat_of": null } ]
Also show the JSON in the chat. Do not skip any book.

JOB 2 - FIND REPEATED BOOKS
Use books_index.csv, suspected_repeats.csv (a scan of whole-book text; each pair lists how many sampled phrases they share), the "POSSIBLE REPEATS" line in each brief, and your own reading of the openings, middles, endings and chapter titles. Look for:
- same_story: the same novel under two titles or two copies;
- earlier_version: one book is an older draft or different revision of another;
- omnibus_contains: one book is a collection that already contains other separate books on the site;
- overlaps: two books share long passages but are not the same book;
- same_series_slot: two books claim the same position in one series, or a series has a gap or a volume that clearly belongs to another series;
- same_title: different books with the same or near-identical title.
Confirm or reject EVERY pair in suspected_repeats.csv with a short reason. Say which book to keep (the more complete or newer one). Be conservative: only mark "high" when the evidence is strong (shared passages, identical characters and plot).
Return ONE JSON file named duplicates_report.json in this shape:
{ "checked_all_books": true, "notes": "overall comments",
  "groups": [ { "type": "earlier_version", "books": ["slug-a", "slug-b"], "keep": "slug-b", "reason": "...", "confidence": "high" } ],
  "rejected_pairs": [ { "books": ["slug-a", "slug-c"], "reason": "Shared names only; different stories." } ] }

FINISH
Give me a single .zip containing every blurbs_batch_NN.json and duplicates_report.json. Work in order, tell me when each batch is done, and if you run out of space say "continue with the next batch" so I can prompt you.`;

main();
