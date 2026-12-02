// Builds a zip that can be given to ChatGPT to write a back-cover blurb for every book in the library.
//   node --import tsx scripts/export-blurb-briefs.mts <cover_manifest.json> <final_books.json> <premise.json> <out.zip>
// Reads the LOCAL library database; writes only the zip. The returned answers are loaded with import-book-blurbs.mts.
import fs from "node:fs";
import * as prismaPkg from "@prisma/client";
import * as jszipPkg from "jszip";

const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const JSZip = (jszipPkg as any).default ?? jszipPkg;
const [, , manifestPath, finalPath, premisePath, outPath] = process.argv;
if (!outPath) throw new Error("Usage: export-blurb-briefs.mts <cover_manifest.json> <final_books.json> <premise.json> <out.zip>");

const manifest: any[] = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const final = (JSON.parse(fs.readFileSync(finalPath, "utf8")) as { books: any[] }).books;
const premise: Record<string, { text?: string }> = JSON.parse(fs.readFileSync(premisePath, "utf8"));
const folderOf = new Map(final.map((b) => [b.slug, String(b.files[0]).split(/[\\/]/)[0]]));
const prisma = new PrismaClient();

const clean = (t: string) => t.replace(/\*\*|__|\*/g, "").replace(/\s+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const excerpt = (body: string, maxWords: number) => { const w = clean(body).split(/\s+/); return w.slice(0, maxWords).join(" ") + (w.length > maxWords ? " …" : ""); };
const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

const PROMPT = `You are a book-marketing copywriter writing back-cover blurbs for web novels and books on the EIE Training "Books & Web Novels" site.

I will give you one brief per book (files in the "briefs" folder). For EVERY brief, write one blurb.

RULES
1. Length: 90 to 150 words, 2 to 4 short paragraphs. Plain text only (no markdown, no bullet points, no emoji, no hashtags).
2. Open with a hook: the protagonist in a concrete situation, or the central question of the story. Never start with "In a world where".
3. Use ONLY the facts in the brief (story material, chapter titles, existing draft). Do not invent characters, places, powers or plot events. If the brief is thin, write a shorter, more general blurb rather than guessing.
4. No spoilers beyond the first act. Do not reveal endings, deaths, twists or the final chapters. The planning notes often describe a WHOLE series: for a series book, describe only what belongs to this volume and the situation at its start, never the later books' events.
5. Series books: say which book it is (for example "Book 2 of the Avarra series") in the last paragraph, and do NOT spoil earlier books for later volumes. Keep the same voice across all volumes of one series.
6. Match the genre and tone shown (comic LitRPG should sound light and witty; historical or scriptural books should sound serious and warm; romance should sound romantic).
7. Mature (18+) books: do not make the blurb graphic. Keep it suitable for a public listing.
8. Use Australian/British spelling. Do not mention AI, ChatGPT, "plot bible", "manuscript", "Act", "Rev" or any internal working notes found in the briefs.
9. Finish with one sentence that tells the reader why to start reading.
10. Do not put the pen name, price or website in the blurb.
11. If the TITLE line says "Untitled", the book only has a working label. Write the blurb anyway, and add a "suggested_title" key with one memorable title (2 to 6 words) that fits the story. Leave "suggested_title" out for books that already have a real title.

OUTPUT FORMAT
Return ONE JSON file (and also show it in the chat) with exactly this shape, in the same order as the briefs:
[
  { "id": "001", "slug": "the-fifth-rune", "blurb": "Blurb text here." }
]
Use the "id" and "slug" printed at the top of each brief, unchanged. Do not add other keys. Do not skip any book. Work in batches of 10 briefs if the answer would be too long, and return one JSON file per batch (blurbs_batch_01.json, blurbs_batch_02.json and so on).`;

async function main() {
  const books = await prisma.fictionBook.findMany({ include: { author: { select: { penName: true } }, chapters: { select: { position: true, title: true, wordCount: true }, orderBy: { position: "asc" } } } });
  const bySlug = new Map<string, any>(books.map((b: any) => [b.slug, b]));
  const zip = new JSZip();
  const index: string[] = ["id,slug,title,series,book_number,pen_name,genre,status,18_plus,chapters,words"];
  const seriesMembers = new Map<string, any[]>();
  for (const b of books) if (b.seriesName) seriesMembers.set(b.seriesName, [...(seriesMembers.get(b.seriesName) ?? []), b]);
  let written = 0;
  for (const m of manifest.sort((a, b) => a.id.localeCompare(b.id))) {
    const b = bySlug.get(m.slug);
    if (!b) continue;
    const first = await prisma.fictionChapter.findFirst({ where: { bookId: b.id }, orderBy: { position: "asc" }, select: { title: true, body: true } });
    const words = b.chapters.reduce((s: number, c: any) => s + c.wordCount, 0);
    const siblings = (seriesMembers.get(b.seriesName) ?? []).sort((x, y) => (x.seriesOrder ?? 0) - (y.seriesOrder ?? 0));
    const seriesLine = b.seriesName
      ? `${b.seriesName}, book ${b.seriesOrder ?? "?"}${siblings.length > 1 ? ` of the ${siblings.length} volumes available (${siblings.map((s: any) => `${s.seriesOrder}. ${s.title}`).join("; ")})` : " (the first volume; later volumes are not yet written)"}`
      : "Standalone (not part of a series)";
    const folder = folderOf.get(b.slug);
    const bible = (folder && premise[folder]?.text ? clean(premise[folder]!.text!).slice(0, 1800) : "").trim();
    const titles = b.chapters.slice(0, 45).map((c: any) => `${c.position}. ${clean(c.title)}`).join("\n");
    const brief = `# BRIEF ${m.id}
id: ${m.id}
slug: ${b.slug}

TITLE: ${b.title}
PEN NAME: ${b.byline ?? b.author.penName}
SERIES: ${seriesLine}
GENRE: ${b.genre}
TAGS: ${(b.tags ?? []).join(", ") || "none"}
AUDIENCE: ${b.mature ? "Mature (18+)" : "General"}
STATUS: ${b.status.toLowerCase()} · ${b.chapters.length} chapters · about ${Math.round(words / 1000)}k words
${b.blurb ? `\nCURRENT DRAFT BLURB (rewrite it, do not just copy it):\n${clean(b.blurb)}\n` : ""}
STORY MATERIAL FROM THE BOOK'S PLANNING NOTES (internal; use for story facts only, never quote labels or notes):
${bible || "(none available)"}

OPENING OF THE BOOK (${first ? clean(first.title) : "chapter 1"}):
${first ? excerpt(first.body, 650) : "(no text)"}

CHAPTER TITLES (shows the shape of the story; do not reveal late ones):
${titles}
`;
    zip.file(`briefs/${m.id}-${b.slug}.md`, brief);
    index.push([m.id, b.slug, b.title, b.seriesName ?? "", b.seriesOrder ?? "", b.byline ?? b.author.penName, b.genre, b.status, b.mature, b.chapters.length, words].map(csv).join(","));
    written += 1;
  }
  zip.file("PROMPT_TO_PASTE.txt", PROMPT);
  zip.file("books_index.csv", index.join("\n"));
  zip.file("blurbs_TEMPLATE.json", JSON.stringify([{ id: "001", slug: "the-fifth-rune", blurb: "Blurb text here." }], null, 2));
  zip.file("00_READ_ME_FIRST.md", `# Book blurb pack\n\n1. Open a new ChatGPT chat and upload this zip (or the briefs of one batch).\n2. Paste the whole text of PROMPT_TO_PASTE.txt as your message.\n3. ChatGPT returns blurbs as JSON. Ask for 10 books at a time if it stops early ("continue with the next 10").\n4. Save the JSON answers as .json files (or one .zip of them) and give them back to Claude, who will check them and load them into the site.\n\n${written} briefs are included, numbered ${manifest[0].id} onwards. Nothing is published until you approve the blurbs on the site.\n`);
  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  fs.writeFileSync(outPath, buffer);
  console.log(`Wrote ${written} briefs to ${outPath} (${Math.round(buffer.length / 1024)} KB)`);
  await prisma.$disconnect();
}
main();
