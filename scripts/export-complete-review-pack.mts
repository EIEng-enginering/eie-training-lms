// Builds ONE zip for ChatGPT that reviews every book: is the title a real title (and if not, what the evidence says it should be),
// are the genre and tags the most fitting ones from the fixed lists, and does the book have a cover (create one if not).
//   node --import tsx scripts/export-complete-review-pack.mts <cover_manifest_all.json> <out.zip> [--blurbs <blurb answers zip>] [--batch 10]
// Reads the LOCAL library only. The answers (review_batch_NN.json + covers/<id>-<slug>.png) are read back by
// retag-books.mts (genres, tags, titles) and import-book-covers.mts (covers). Nothing is ever applied without a dry run and a yes.
import fs from "node:fs";
import path from "node:path";
import * as prismaPkg from "@prisma/client";
import * as jszipPkg from "jszip";
import * as sharpPkg from "sharp";
import * as taxonomyPkg from "../src/lib/fiction/taxonomy.ts";

const { DEFAULT_GENRES, DEFAULT_TAGS, CONTENT_WARNINGS, MAX_EXTRA_GENRES, MIN_TAGS, MAX_TAGS } = ((taxonomyPkg as any).default ?? taxonomyPkg) as typeof taxonomyPkg;
const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const JSZip = (jszipPkg as any).default ?? jszipPkg;
const sharp = (sharpPkg as any).default ?? sharpPkg;
const argv = process.argv.slice(2);
const option = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const [manifestPath, outPath] = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--blurbs" && argv[i - 1] !== "--batch");
if (!outPath) throw new Error("Usage: export-complete-review-pack.mts <cover_manifest_all.json> <out.zip> [--blurbs zip] [--batch 10]");
const batchSize = Number(option("--batch")) || 10;
const dbUrl = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(dbUrl.hostname)) throw new Error(`DATABASE_URL points at ${dbUrl.hostname}; this builder only reads a local database.`);
const privateDir = path.resolve(process.env.PRIVATE_UPLOAD_DIR ?? "./storage/private", "fiction");

const manifest: any[] = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const byslug = new Map(manifest.map((m) => [m.slug, m]));
const clean = (t: string) => t.replace(/\*\*|__|\*/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const take = (text: string, n: number, fromEnd = false) => { const w = clean(text).split(/\s+/).filter(Boolean); return fromEnd ? `… ${w.slice(-n).join(" ")}` : `${w.slice(0, n).join(" ")}${w.length > n ? " …" : ""}`; };
const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/** Titles that look like a file name, a draft marker or a bare subject label. ChatGPT still judges every book; this only points at the likely ones. */
function titleFlags(title: string): string[] {
  const flags: string[] = [];
  const words = title.trim().split(/\s+/);
  if (/^untitled/i.test(title)) flags.push("starts with 'Untitled'");
  if (/edit+ing|\bdraft\b|\brev\s?[a-z0-9]\b|\.docx?\b|chat output|\(\d(st|nd|rd|th) try\)|\btry\)/i.test(title)) flags.push("looks like a file or draft label");
  if (/\b(rewrite|earlier version|a|b|c|d)\b$/i.test(title) && /\b(rewrite|earlier version)\b/i.test(title)) flags.push("version note in the title");
  if (/^\W*\?+\W*$|\?{2,}/.test(title) || !/[a-z]{3}/i.test(title)) flags.push("unreadable or placeholder characters");
  if (/\b[A-Z]{2,4}\b/.test(title) && words.length <= 3 && !/\b(AI|LitRPG|USA|UK|DNA)\b/.test(title)) flags.push("contains an abbreviation or code");
  if (/\bB\d{2}\b/.test(title)) flags.push("contains a folder code");
  if (words.length === 1 && title.length < 14) flags.push("one word: may be a subject label, not a title");
  return flags;
}

/** Names and recurring words that say what a book is about: the raw material for a title. */
const STOP = new Set("the and was were that with from they their there have this will would could been what when then into over about after before again while which where there these those said just like some more other than them also only even very much your you our out for are but not had has his her she him its who how why can one all any may did does done let new own two off per via".split(" "));
const OPENERS = new Set("you that then and what this there but now when she they its his her yes not here how why who let maybe perhaps still just only even after before once each every some most many such both either neither another chapter".split(" "));
function evidence(texts: string[]) {
  const names = new Map<string, number>();
  const words = new Map<string, number>();
  for (const text of texts) {
    for (const m of text.matchAll(/(?<![.!?]\s)(?<!^)\b([A-Z][a-z]{2,}(?:\s[A-Z][a-z]{2,})?)\b/gm)) {
      if (!m[1].split(" ").some((part) => STOP.has(part.toLowerCase()) || OPENERS.has(part.toLowerCase()))) names.set(m[1], (names.get(m[1]) ?? 0) + 1);
    }
    for (const w of text.toLowerCase().match(/[a-z]{5,}/g) ?? []) if (!STOP.has(w)) words.set(w, (words.get(w) ?? 0) + 1);
  }
  const top = (m: Map<string, number>, n: number, min: number) => [...m].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, c]) => `${k} (${c})`);
  const nameWords = new Set([...names.keys()].flatMap((n) => n.toLowerCase().split(" ")));
  for (const w of [...words.keys()]) if (nameWords.has(w)) words.delete(w);
  return { names: top(names, 12, 6), words: top(words, 12, 12) };
}

async function earlierTitles(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const zipPath = option("--blurbs");
  if (!zipPath) return map;
  const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
  for (const entry of Object.values(zip.files) as any[]) {
    if (entry.dir || !/blurbs_batch_\d+\.json$/i.test(entry.name)) continue;
    for (const item of JSON.parse(await entry.async("string"))) if (item.slug && item.suggested_title) map.set(item.slug, String(item.suggested_title));
  }
  return map;
}

async function main() {
  const prisma = new PrismaClient();
  const suggested = await earlierTitles();
  const books = await prisma.fictionBook.findMany({ where: { slug: { not: { endsWith: "-preview" } } }, include: { author: { select: { penName: true } } }, orderBy: { createdAt: "asc" } });
  const siblings = new Map<string, string[]>();
  for (const b of books) if (b.seriesName) siblings.set(`${b.authorId}|${b.seriesName}`, [...(siblings.get(`${b.authorId}|${b.seriesName}`) ?? []), `${b.seriesOrder ?? "?"}: ${b.title}`]);

  type Brief = { id: string; slug: string; file: string; title: string; flags: string[]; hasCover: boolean; md: string; row: any };
  const briefs: Brief[] = [];
  const thumbs: { name: string; data: Buffer }[] = [];
  for (const b of books) {
    const m = byslug.get(b.slug);
    if (!m) continue;
    const chapters = await prisma.fictionChapter.findMany({ where: { bookId: b.id }, orderBy: { position: "asc" }, select: { position: true, title: true, body: true, wordCount: true } });
    if (!chapters.length) continue;
    const id = String(m.id);
    const file = `${id}-${b.slug}`;
    const words = chapters.reduce((s, c) => s + c.wordCount, 0);
    const mid = chapters[Math.floor(chapters.length / 2)];
    const ev = evidence(chapters.map((c) => c.body));
    const flags = titleFlags(b.title);
    if (suggested.has(b.slug)) flags.push(`an earlier review suggested the working title should become "${suggested.get(b.slug)}"`);
    const hasCover = Boolean(b.coverKey) && fs.existsSync(path.join(privateDir, b.coverKey!));
    if (hasCover) thumbs.push({ name: `existing_covers/${file}.jpg`, data: await sharp(path.join(privateDir, b.coverKey!)).resize({ width: 300 }).jpeg({ quality: 70 }).toBuffer() });
    const sib = b.seriesName ? (siblings.get(`${b.authorId}|${b.seriesName}`) ?? []).sort() : [];
    const chapterList = chapters.length <= 16 ? chapters.map((c) => `${c.position}. ${clean(c.title)}`) : [...chapters.slice(0, 10).map((c) => `${c.position}. ${clean(c.title)}`), "…", ...chapters.slice(-3).map((c) => `${c.position}. ${clean(c.title)}`)];
    const md = `## ${id}. ${b.title}
- **file_name for any cover:** \`${file}.png\`   |   **slug:** \`${b.slug}\`
- **Current title:** ${b.title}${flags.length ? `\n- **Title warning signs found automatically:** ${flags.join("; ")}` : "\n- **Title warning signs found automatically:** none (still judge it yourself)"}
- **Pen name:** ${b.byline ?? b.author.penName}  |  **Words:** ${words.toLocaleString("en-AU")}  |  **Chapters:** ${chapters.length}  |  **Status:** ${b.status}  |  **18+:** ${b.mature ? "yes" : "no"}
- **Series:** ${b.seriesName ? `${b.seriesName}${b.seriesOrder ? `, book ${b.seriesOrder}` : ""}. All the books on the site in this series: ${sib.join(" | ")}` : "standalone"}
- **Current genre:** ${b.genre}${b.genres.length ? ` + ${b.genres.join(", ")}` : ""}  |  **Current tags:** ${b.tags.join(", ") || "none"}
- **Cover now:** ${hasCover ? `YES, thumbnail in existing_covers/${file}.jpg (look at it: does it suit the book, is the printed title right?)` : "NONE. Create one."}
- **Suggested palette:** ${m.palette}  |  **Visual direction:** ${m.visual_direction}
- **Names that recur in the text (count):** ${ev.names.join(", ") || "none found"}
- **Words that recur (count):** ${ev.words.join(", ") || "none found"}
- **Chapter titles:** ${chapterList.join(" · ")}

**Blurb on the site:**
${b.blurb}

**Opening:**
${take(chapters[0].body, 450)}

**Middle (chapter ${mid.position}):**
${take(mid.body, 250)}

**Ending (for understanding only; never reveal it in a title or blurb):**
${take(chapters[chapters.length - 1].body, 250, true)}
`;
    briefs.push({ id, slug: b.slug, file, title: b.title, flags, hasCover, md, row: { id, slug: b.slug, file_name: `${file}.png`, title: b.title, pen_name: b.byline ?? b.author.penName, series: b.seriesName, series_order: b.seriesOrder, genre: b.genre, extra_genres: b.genres.join("; "), tags: b.tags.join("; "), has_cover: hasCover, title_flags: flags.join("; "), words, chapters: chapters.length } });
    if (briefs.length % 50 === 0) console.log("read", briefs.length, "books");
  }
  briefs.sort((a, b) => a.id.localeCompare(b.id));

  const batches: Brief[][] = [];
  briefs.forEach((brief, index) => (batches[Math.floor(index / batchSize)] ??= []).push(brief));
  const nn = (n: number) => String(n).padStart(2, "0");
  const flagged = briefs.filter((b) => b.flags.length).length;
  const noCover = briefs.filter((b) => !b.hasCover).length;
  const group = (list: { name: string; group: string }[]) => Object.fromEntries(Object.entries(list.reduce<Record<string, string[]>>((acc, item) => ((acc[item.group] ??= []).push(item.name), acc), {})));

  const master = `# EIE Books: complete review. Master instructions for ChatGPT

You are an experienced fiction and non-fiction editor and a book-cover art director. I run an online library of web novels and books. I need a complete review of **${briefs.length} books**, delivered in batches of ${batchSize} so quality stays high. One file per batch (batches/batch_01.md, batch_02.md, ...) holds the books. The files lists.json (the only allowed genres, tags and content warnings), books_manifest.json and the existing_covers folder (thumbnails of the covers that already exist) are attached to this chat. Keep these instructions in mind for every batch.

For EVERY book you do four jobs.

## 1. Is the title a real title?
A real title is a distinctive name for THIS story or book that a reader could see on a shelf. It is NOT a file name, folder code, draft marker ("Editting", "Rev A", "chat output", "2nd try"), "Untitled ...", a bare subject label that would fit a hundred other books, or a string of placeholder characters.
- Judge every book yourself, not only those with warning signs. Plain but real descriptive titles are fine, especially for non-fiction (for example "Entropy and the Arrow of Time"). Keep a title that works: do not change titles for style.
- A series title keeps the naming pattern of its siblings (shown in each brief).
- If the title is NOT a real title, create one from the evidence given (blurb, opening, middle, recurring names and words, chapter titles, genre and tone): "new_title" must be original, at most 60 characters, specific to the book, in the voice of its genre, must NOT reveal the ending or a twist, must not copy a famous book's title, and must differ from every other title in books_manifest.json. Also give "title_options": 3 alternatives, and "title_reason": one or two sentences saying what in the book the title comes from.
- If the title is fine, "new_title" is "" and "title_options" is [].

## 2. Genre and tags: pick the most appropriate from the lists
Use lists.json only. Judge from the blurb and the text, NOT from the current genre or tags, which were rough guesses and are often wrong.
- "genre": ONE main genre, spelled exactly as listed.
- "extra_genres": 0 to ${MAX_EXTRA_GENRES} more listed genres that clearly also apply. Never repeat the main genre.
- "tags": ${MIN_TAGS + 2} to 8 listed tags that really describe the book (setting, themes, characters, tone, magic or systems, subject). Never use a genre name as a tag.
- "new_tags": up to 2 short new tags (2-30 characters, Title Case) ONLY when an important feature has no suitable listed tag; otherwise [].
- "content_warnings": only from the listed warnings, only when the text clearly signals them; otherwise [].
- Non-fiction: genre "Non-fiction" plus the subject genres as extra_genres.

## 3. Cover
Look at "Cover now" in each brief.
- If a cover exists, look at its thumbnail in existing_covers. Set "cover_action" to "keep" if it suits the book (and, if you changed the title, its printed title is still right), or "recreate" if it is wrong for the book, misspells the title, prints a different title than the final one, or the title changed. Say why in "cover_notes".
- If there is NO cover, set "cover_action" to "create" and make one.
- When you create or recreate a cover, set "cover_file" to the file_name given in the brief (for example 007-the-ember-crown.png). Make the cover for the FINAL title (new_title if you made one, otherwise the current title).

### Cover specification
- Portrait 2:3, **1024 x 1536 pixels**, PNG, one image per book. Flat cover artwork only: no collage, mock-up, 3D book render, border or device frame.
- A striking, original illustration that tells a reader the genre, mood and setting at a glance, using the book's genre, tags, blurb and the visual direction. One strong focal image, clear depth, professional lighting. Distinctive, not generic stock art.
- The title text must appear, **spelled exactly as the final title**, large, legible and high contrast in the central area. If a letter is wrong, regenerate until it is right.
- Pen name in smaller text near the bottom, spelled exactly as given.
- Series books: a small "BOOK N" label near the title; books in one series must look like a family (same palette, typography, emblem) with a distinct scene each. If the series already has covers (see existing_covers), match their look.
- Keep text and the main subject at least 8% from every edge. Use the suggested palette as the dominant mood. Make every book and series look clearly different.
- 18+ books: tasteful and non-explicit, no nudity. Non-fiction: sober book-jacket style; religious subjects respectful. No real people, no copying existing covers, logos or brands, no watermarks, no signatures, no extra text beyond title, pen name and optional "BOOK N".

## 4. Output after each batch
Give me ONE downloadable file named \`review_batch_NN.json\` (NN as in the batch file) holding a JSON array with one object per book, in this exact shape and nothing else:

[{"slug": "...", "title_ok": true, "title_problem": "", "new_title": "", "title_options": [], "title_reason": "", "genre": "...", "extra_genres": [], "tags": ["..."], "new_tags": [], "content_warnings": [], "cover_action": "keep", "cover_file": "", "cover_notes": ""}]

Use the slug exactly as given and do not skip a book. Then, for each cover you made, show the image and write one line \`Save as: <file_name>\`.
When every batch is done, put ALL review_batch_NN.json files and a folder named covers containing all the images (named exactly by file_name) into ONE zip and give it to me. If you cannot make a zip, give me each file and I will zip them.

Image limits in ChatGPT are per few hours. If you run out, tell me which books are still waiting; the JSON for those books must still be given, with "cover_action": "create" and "cover_file": "".

Reply "Ready" when you have read this. Do not start until I paste the first batch.
`;
  const readme = `EIE COMPLETE BOOK REVIEW: HOW TO USE THIS PACK
================================================

${briefs.length} books in ${batches.length} batches of up to ${batchSize}.
  - ${flagged} books have a title that looks like a working label (ChatGPT must judge all of them)
  - ${noCover} books have no cover yet and ${briefs.length - noCover} have one (thumbnails are in existing_covers)

STEPS
1. In ChatGPT start a NEW chat (a Project works best) and attach this zip's files: lists.json, books_manifest.json,
   the whole existing_covers folder, and the batches folder (or paste one batch at a time).
2. Paste 00_MASTER_INSTRUCTIONS_paste_first.md and send it. ChatGPT replies "Ready".
3. Paste batches/batch_01.md. ChatGPT answers with review_batch_01.json and any new covers, each with "Save as: <file_name>".
4. Repeat for every batch. Cover limits are per few hours, so this can take several days; partial results are fine.
5. Put all review_batch_NN.json files and a folder called covers (images named exactly as told) into ONE zip and give it to Claude.

WHAT HAPPENS NEXT
 - Claude checks every answer against the lists and shows a review page (titles, genres, tags, covers). Nothing is saved until you say yes.
 - Proposed new titles are reported and applied only when you approve them.
 - Covers are imported by the existing cover importer (dry run and contact sheet first).

FILES
  00_MASTER_INSTRUCTIONS_paste_first.md   paste first
  batches/batch_NN.md                      one at a time
  lists.json                               the only allowed genres, tags and warnings
  books_manifest.json / .csv               every book: id, file_name, title, flags, has_cover
  existing_covers/<id>-<slug>.jpg          thumbnails of the covers that exist now
  review_answer_TEMPLATE.json              the shape of each answer
`;
  const zip = new JSZip();
  zip.file("README_FIRST.txt", readme);
  zip.file("00_MASTER_INSTRUCTIONS_paste_first.md", master);
  zip.file("lists.json", JSON.stringify({ genres: group(DEFAULT_GENRES), tags: group(DEFAULT_TAGS), content_warnings: CONTENT_WARNINGS, rules: { main_genre: 1, extra_genres_max: MAX_EXTRA_GENRES, tags_min: MIN_TAGS, tags_max: MAX_TAGS } }, null, 1));
  zip.file("books_manifest.json", JSON.stringify(briefs.map((b) => b.row), null, 1));
  zip.file("books_manifest.csv", [Object.keys(briefs[0].row).join(","), ...briefs.map((b) => Object.values(b.row).map(csv).join(","))].join("\n"));
  zip.file("review_answer_TEMPLATE.json", JSON.stringify([{ slug: "example-slug", title_ok: false, title_problem: "Working label from a draft file", new_title: "The Salt Road", title_options: ["The Salt Road", "Where the Salt Ends", "A Hundred Miles of Salt"], title_reason: "Comes from the caravan route that the whole story follows.", genre: "Historical Fiction", extra_genres: ["Adventure"], tags: ["Ancient World", "Quest", "Found Family", "Survival", "Desert"], new_tags: [], content_warnings: [], cover_action: "create", cover_file: "000-example-slug.png", cover_notes: "" }], null, 1));
  batches.forEach((batch, index) => zip.file(`batches/batch_${nn(index + 1)}.md`, `# Batch ${nn(index + 1)} of ${nn(batches.length)}: ${batch.length} books (${batch[0].id} to ${batch[batch.length - 1].id})\n\nReview every book below following the Master Instructions. Give review_batch_${nn(index + 1)}.json and the covers.\n\n${batch.map((b) => b.md).join("\n---\n\n")}`));
  for (const t of thumbs) zip.file(t.name, t.data);
  fs.writeFileSync(outPath!, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  console.log(`${briefs.length} books, ${batches.length} batches, ${thumbs.length} existing covers, ${flagged} flagged titles, ${noCover} without a cover → ${outPath}`);
  await prisma.$disconnect();
}
main();
