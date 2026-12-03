// Builds ONE zip for ChatGPT with every book section that is NOT a normal chapter (Opening, Contents, Book cover, References, Introduction,
// footnotes, appendices, "Opening (2 of 3)" and so on) so ChatGPT can read what the book itself says it is called and who wrote it, and propose a better title.
//   node --import tsx scripts/export-nonchapter-pack.mts <out.zip> [--batch 10] [--all-books]
// Reads the LOCAL library only. Writes nothing to the database. The answers come back as rename_batch_NN.json and are applied only after a dry run and a yes.
import fs from "node:fs";
import * as prismaPkg from "@prisma/client";
import * as jszipPkg from "jszip";

const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const JSZip = (jszipPkg as any).default ?? jszipPkg;
const argv = process.argv.slice(2);
const option = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const outPath = argv.find((a, i) => !a.startsWith("--") && argv[i - 1] !== "--batch");
if (!outPath) throw new Error("Usage: export-nonchapter-pack.mts <out.zip> [--batch 10]");
const batchSize = Number(option("--batch")) || 10;
const dbUrl = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(dbUrl.hostname)) throw new Error(`DATABASE_URL points at ${dbUrl.hostname}; this builder only reads a local database.`);

/** A section title that is an ordinary chapter: "Chapter 4", "Chapter Four — The Siege", "4", "Part 2", "Episode 9", "Chapter 12 — Chapter 12". */
const NUMBER_WORDS = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|hundred";
const ORDINARY = new RegExp(`^\\W*(chapter|ch\\.?|episode|ep\\.?|part|book|vol(ume)?|act)?[\\s.:#-]*(\\d+|[ivxlc]+|${NUMBER_WORDS})(?![a-z])`, "i");
/** Bare, unlabelled chapter headings ("Chapter", "Chapter:", "Untitled") carry no information, but they are not front matter either. */
const BLANK = /^\W*(chapter|untitled|chapter title)?\W*$/i;

type Kind = "opening" | "contents" | "cover" | "front matter" | "references" | "back matter" | "split part";
const KINDS: [RegExp, Kind][] = [
  [/^opening\s*\(\d+\s+of\s+\d+\)/i, "split part"],
  [/^opening\b/i, "opening"],
  [/^(table of )?contents$|^toc$/i, "contents"],
  [/^(book |front |back )?cover\b|^title page|^cover page/i, "cover"],
  [/^(copyright|dedication|acknowledg|about the author|author.?s note|foreword|preface|introduction( and chapter overview)?$|intro$|disclaimer|credits|synopsis)/i, "front matter"],
  [/^(references|cross-?references|footnotes|translator footnotes|lds scholarship|scripture references|historical sources|chapter notes|bibliograph|further reading|additional resources|works cited|sources|notes and sources|source notes)/i, "references"],
  [/^(appendix|appendices|glossary|index$|afterword|notes?$|translator.?s note|about the (author|book)|acknowledg)/i, "back matter"],
];
function classify(title: string): Kind | null {
  const t = title.trim();
  if (!t || ORDINARY.test(t) || BLANK.test(t)) return null;
  for (const [re, kind] of KINDS) if (re.test(t)) return kind;
  return null;
}

const clean = (t: string) => t.replace(/\*\*|__/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const take = (text: string, n: number) => { const w = clean(text).split(/\s+/).filter(Boolean); return `${w.slice(0, n).join(" ")}${w.length > n ? " …" : ""}`; };
const takeKeepLines = (text: string, n: number) => {
  const out: string[] = []; let count = 0;
  for (const line of clean(text).split("\n")) { const c = line.split(/\s+/).filter(Boolean).length; if (count + c > n) { out.push("…"); break; } out.push(line); count += c; }
  return out.join("\n");
};
const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const fence = (text: string) => "```text\n" + text.replace(/```/g, "'''") + "\n```";

/** The first few lines of an Opening often say the title, subtitle, series line and author, so they are always shown whole. */
function sectionText(kind: Kind, position: number, body: string): { text: string; note: string } {
  if (kind === "split part") return { text: take(body, 120), note: "story text that was split into parts; excerpt only" };
  if (kind === "opening" && position > 3) return { text: take(body, 120), note: "an 'Opening' in the middle of the book; it starts with a chapter heading and story text, so only an excerpt is shown" };
  if (kind === "opening" || kind === "cover" || kind === "contents" || kind === "front matter") return { text: takeKeepLines(body, 700), note: "" };
  return { text: take(body, 120), note: "excerpt" };
}

async function main() {
  const prisma = new PrismaClient();
  const books = await prisma.fictionBook.findMany({
    where: { slug: { not: { endsWith: "-preview" } } },
    include: { author: { select: { penName: true } }, chapters: { select: { id: true, position: true, title: true, body: true, wordCount: true }, orderBy: { position: "asc" } } },
    orderBy: { createdAt: "asc" },
  });

  const records = books.map((b: any) => {
    const sections = b.chapters.map((c: any) => ({ c, kind: classify(c.title) })).filter((x: any) => x.kind);
    const ordinary = b.chapters.filter((c: any) => !classify(c.title));
    return { b, sections, ordinary };
  }).filter((r: any) => r.sections.length > 0);

  const zip = new JSZip();
  const index: string[] = ["number,id,slug,title,sections,kinds,chapters"];
  const batches: any[][] = [];
  records.forEach((r: any, i: number) => { (batches[Math.floor(i / batchSize)] ??= []).push(r); });

  const kindCounts = new Map<string, number>();
  batches.forEach((batch, bi) => {
    const lines: string[] = [`# Batch ${String(bi + 1).padStart(2, "0")} of ${batches.length}: ${batch.length} books`, "", "Answer in a file named `rename_batch_" + String(bi + 1).padStart(2, "0") + ".json` (see README.md for the exact format).", ""];
    batch.forEach((r: any, ri: number) => {
      const n = bi * batchSize + ri + 1;
      const { b, sections, ordinary } = r;
      index.push([n, b.id, b.slug, b.title, sections.length, [...new Set(sections.map((s: any) => s.kind))].join("; "), b.chapters.length].map(csv).join(","));
      for (const s of sections) kindCounts.set(s.kind, (kindCounts.get(s.kind) ?? 0) + 1);
      lines.push(`---`, "", `## ${n}. ${b.title}`, "", `- **slug:** ${b.slug}`, `- **id:** ${b.id}`, `- **current title:** ${b.title}`, `- **current byline / author:** ${b.byline ?? "(none)"} / ${b.author?.penName ?? "(none)"}`,
        `- **series:** ${b.seriesName ? `${b.seriesName}${b.seriesOrder ? ` #${b.seriesOrder}` : ""}` : "(none)"}`, `- **genre:** ${b.genre}${b.genres?.length ? " + " + b.genres.join(", ") : ""}`,
        `- **chapters in the book:** ${b.chapters.length} (${sections.length} are not ordinary chapters)`, "", "**Blurb:**", "", take(b.blurb ?? "", 160), "");
      lines.push("### Sections that are not ordinary chapters", "");
      const shown = new Map<string, number>();
      const skipped: string[] = [];
      for (const s of sections) {
        const seen = shown.get(s.kind) ?? 0;
        if (seen >= 3) { skipped.push(`position ${s.c.position}: ${s.c.title}`); continue; }
        shown.set(s.kind, seen + 1);
        const { text, note } = sectionText(s.kind, s.c.position, s.c.body);
        lines.push(`#### Position ${s.c.position}: "${s.c.title}"  (${s.kind}, ${s.c.wordCount} words${note ? `; ${note}` : ""})`, "", fence(text), "");
      }
      if (skipped.length) lines.push(`(${skipped.length} more sections of the same kinds are not shown in full: ${skipped.slice(0, 12).join("; ")}${skipped.length > 12 ? "; …" : ""})`, "");
      const first = ordinary.slice(0, 1)[0];
      lines.push("### For context: how the first real chapters are headed", "", ordinary.slice(0, 6).map((c: any) => `- position ${c.position}: ${c.title}`).join("\n") || "(none)", "");
      if (first) lines.push(`First real chapter, "${first.title}" (excerpt):`, "", fence(take(first.body, 110)), "");
    });
    zip.file(`batch_${String(bi + 1).padStart(2, "0")}.md`, lines.join("\n"));
  });

  zip.file("index.csv", index.join("\n"));
  zip.file("answer_template.json", JSON.stringify([{ slug: "the-book-slug", title_ok: false, new_title: "The title the book itself uses", subtitle: "", byline: "Author name exactly as printed, or empty", series_name: "", series_order: null, evidence: "Quote the line that shows the title/author, and say which section it came from", confidence: "high | medium | low", options: ["Two or three alternative titles, best first"], notes: "" }], null, 2));
  zip.file("README.md", `# EIE Books: rename review (sections that are not ordinary chapters)

You are helping an editor fix book titles in a web-novel library. Many books were imported from manuscripts and were given a working label as their title
(a file name, the first chapter heading, a draft marker, a topic, or a name that is not really a title). Many books begin with a section called
**Opening** (and some have Contents, Book cover, Introduction, References and similar sections). An Opening often prints the real title, a subtitle,
a series line (for example "Hero of the Reverse World – Book Two") and the author's name above the copyright notice.

This pack contains ${records.length} books out of ${books.length}: every book that has at least one section that is not an ordinary chapter (${[...kindCounts].map(([k, c]) => `${k}: ${c}`).join(", ")}).
Ordinary chapters ("Chapter 4", "Chapter Four — The Siege") are not included, except a short excerpt of the first real chapter for context.

## What to do, one batch file at a time

For every book in \`batch_NN.md\`:

1. Read the "Sections that are not ordinary chapters". Look for a title, subtitle, series line and author name printed in them (usually the first lines of an **Opening** at position 1).
2. Decide whether the **current title** is already the real title. If the book prints a different title, that printed title wins. Do not invent a title when the book prints one.
3. If the book does not print a title (or prints "???", a placeholder or only a copyright line), propose a good title from the blurb and the excerpts. Keep it short, specific, and fitting the genre. Never reuse another book's title, and never put the author's name, a series label, "Book 2", a folder code or a draft marker in the title itself.
4. Read the series line if there is one: put the series name in \`series_name\` and the number in \`series_order\`, and keep it out of \`new_title\`.
5. Copy the author name exactly as printed into \`byline\` only when the book prints one. Do not guess an author.
6. Give the evidence: quote the exact line you used and say which section it came from. If you are unsure, say \`low\` and offer options.

## Rules

- Be honest about uncertainty. A wrong title is worse than a flagged one.
- Do not change meaning, spelling or capitalisation of a printed title except to fix obvious typing damage (for example "??" or doubled spaces). Use Title Case.
- No profanity, no spoilers, no sexual wording in invented titles. Keep them suitable for a public website.
- If \`title_ok\` is true, leave \`new_title\` empty.

## How to answer

For each batch file produce one JSON file named \`rename_batch_NN.json\` (same number as the batch): an array with one object per book, in the same order, using
the \`slug\` from the batch file. See \`answer_template.json\` for the fields. Answer in valid JSON only, no comments. Put all the files in one zip and return it.
When you finish a batch, say how many books you changed and list the books where confidence is low.
`);
  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } });
  fs.writeFileSync(outPath, buf);
  console.log(`Wrote ${outPath}: ${records.length} of ${books.length} books, ${batches.length} batches, ${(buf.length / 1024).toFixed(0)} KB`);
  console.log(`Sections by kind: ${[...kindCounts].map(([k, c]) => `${k} ${c}`).join(", ")}`);
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
