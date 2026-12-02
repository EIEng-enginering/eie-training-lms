// Builds the zip that ChatGPT uses to choose genres and tags for every book, from the fixed lists.
//   node --import tsx scripts/export-taxonomy-pack.mts <out.zip> [--batch 25]
// The answers come back as taxonomy_batch_NN.json files, which `retag-books.mts --answers <zip>` checks and applies.
import fs from "node:fs";
import * as prismaPkg from "@prisma/client";
import * as jszipPkg from "jszip";
import * as taxonomyPkg from "../src/lib/fiction/taxonomy.ts";

const { DEFAULT_GENRES, DEFAULT_TAGS, CONTENT_WARNINGS, MAX_EXTRA_GENRES, MIN_TAGS, MAX_TAGS } = ((taxonomyPkg as any).default ?? taxonomyPkg) as typeof taxonomyPkg;
const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const JSZip = (jszipPkg as any).default ?? jszipPkg;
const argv = process.argv.slice(2);
const outPath = argv.find((a) => a.endsWith(".zip"));
if (!outPath) throw new Error("Usage: export-taxonomy-pack.mts <out.zip> [--batch 25]");
const at = argv.indexOf("--batch");
const batchSize = at >= 0 ? Number(argv[at + 1]) || 25 : 25;
const dbUrl = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(dbUrl.hostname)) throw new Error(`DATABASE_URL points at ${dbUrl.hostname}; this builder only reads a local database.`);

const group = (list: { name: string; group: string }[]) => Object.entries(list.reduce<Record<string, string[]>>((acc, item) => ((acc[item.group] ??= []).push(item.name), acc), {}));

async function main() {
  const prisma = new PrismaClient();
  const books = await prisma.fictionBook.findMany({ where: { slug: { not: { endsWith: "-preview" } } }, orderBy: { createdAt: "asc" },
    select: { id: true, slug: true, title: true, blurb: true, genre: true, genres: true, tags: true, status: true, seriesName: true, seriesOrder: true, mature: true } });
  const sums = await prisma.fictionChapter.groupBy({ by: ["bookId"], _sum: { wordCount: true }, _count: { _all: true } });
  const stats = new Map<string, { words: number; chapters: number }>(sums.map((x: any) => [x.bookId, { words: x._sum.wordCount ?? 0, chapters: x._count._all }]));
  const batches: any[][] = [];
  books.forEach((b: any, index: number) => {
    const s = stats.get(b.id) ?? { words: 0, chapters: 0 };
    (batches[Math.floor(index / batchSize)] ??= []).push({ slug: b.slug, title: b.title, series: b.seriesName ? `${b.seriesName}${b.seriesOrder ? ` (book ${b.seriesOrder})` : ""}` : null, status: b.status, words: s.words, chapters: s.chapters, adult: b.mature,
      current_genre: b.genre, current_tags: b.tags, blurb: b.blurb });
  });

  const lists = {
    genres: Object.fromEntries(group(DEFAULT_GENRES)),
    tags: Object.fromEntries(group(DEFAULT_TAGS)),
    content_warnings: CONTENT_WARNINGS,
    rules: { main_genre: 1, extra_genres_max: MAX_EXTRA_GENRES, tags_min: MIN_TAGS, tags_max: MAX_TAGS },
  };
  const prompt = `You are helping the editor of EIE Books & Web Novels give every book a proper genre and tags.
Attached: lists.json (the ONLY allowed genres and tags) and ${batches.length} files named books_batch_NN.json (${books.length} books).

For every book, in every batch file, in order, decide:
- "genre": ONE main genre, spelled exactly as in lists.json "genres". Judge from the blurb and the title, NOT from "current_genre", which was a rough guess and is often wrong.
- "extra_genres": 0 to ${MAX_EXTRA_GENRES} more genres from the same list that clearly also apply (for example Fantasy + LitRPG). Never repeat the main genre.
- "tags": between 5 and 8 tags spelled exactly as in lists.json "tags", choosing the ones that really describe the book (setting, themes, characters, tone, magic or systems, subject). Do not use a genre name as a tag.
- "new_tags": only if an important feature of the book has no suitable tag in the list, up to 2 short new tags (2-30 characters, Title Case). Otherwise an empty array.
- "content_warnings": only from lists.json "content_warnings", only when the blurb clearly signals them, otherwise an empty array.
- Non-fiction books: genre "Non-fiction" plus the subject genres (History, Science and Technology, Faith and Spirituality, Philosophy and so on) as extra_genres.

Work through ONE batch file at a time. After each batch, give me one downloadable file named taxonomy_batch_NN.json (same NN as the input file) containing a JSON array with one object per book, in this exact shape and nothing else:
[{"slug": "...", "genre": "...", "extra_genres": ["..."], "tags": ["..."], "new_tags": [], "content_warnings": []}]
Use the slug exactly as supplied. Do not skip a book. Do not change any other field. When I say "continue", do the next batch. When every batch is done, put all taxonomy_batch_NN.json files into ONE zip and give it to me.`;
  const readme = `# EIE genre and tag pack

${books.length} books in ${batches.length} batches of up to ${batchSize}.

1. Open a new ChatGPT chat and attach this whole zip (or the files inside it).
2. Paste the text of PROMPT_TO_PASTE.txt as your message.
3. Say "continue" after each batch until all ${batches.length} are done.
4. Put ChatGPT's taxonomy_batch_NN.json files in one zip and give that zip to Claude.

Claude checks every answer against the lists (anything not in the lists is reported, not applied), writes a review page, and only saves after you say yes.
`;
  const zip = new JSZip();
  zip.file("00_READ_ME_FIRST.md", readme);
  zip.file("PROMPT_TO_PASTE.txt", prompt);
  zip.file("lists.json", JSON.stringify(lists, null, 1));
  batches.forEach((batch, index) => zip.file(`books_batch_${String(index + 1).padStart(2, "0")}.json`, JSON.stringify(batch, null, 1)));
  zip.file("answers_TEMPLATE.json", JSON.stringify([{ slug: "example-slug", genre: "Fantasy", extra_genres: ["LitRPG"], tags: ["Found Family", "Dungeon", "Humorous", "Friendship", "Level System"], new_tags: [], content_warnings: [] }], null, 1));
  fs.writeFileSync(outPath!, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  console.log(`${books.length} books, ${batches.length} batches → ${outPath}`);
  await prisma.$disconnect();
}
main();
