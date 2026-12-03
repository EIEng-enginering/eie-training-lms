// Builds the zip for ChatGPT to make ART-ONLY covers (no title, pen name, book number or any other text on the picture) for every book.
//   node --import tsx scripts/export-art-cover-pack.mts <cover_manifest_all.json> <out.zip> [--batch 10]
// Images come back named <id>-<slug>.png; scripts/import-book-covers.mts imports them (and replaces an existing cover of the same book).
import fs from "node:fs";
import path from "node:path";
import * as prismaPkg from "@prisma/client";
import * as jszipPkg from "jszip";
import * as sharpPkg from "sharp";

const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const JSZip = (jszipPkg as any).default ?? jszipPkg;
const sharp = (sharpPkg as any).default ?? sharpPkg;
const argv = process.argv.slice(2);
const at = argv.indexOf("--batch");
const batchSize = at >= 0 ? Number(argv[at + 1]) || 10 : 10;
const [manifestPath, outPath] = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--batch");
if (!outPath) throw new Error("Usage: export-art-cover-pack.mts <cover_manifest_all.json> <out.zip> [--batch 10]");
const dbUrl = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(dbUrl.hostname)) throw new Error(`DATABASE_URL points at ${dbUrl.hostname}; this builder only reads a local database.`);
const privateDir = path.resolve(process.env.PRIVATE_UPLOAD_DIR ?? "./storage/private", "fiction");
const manifest: any[] = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const byslug = new Map(manifest.map((m) => [m.slug, m]));

/** The art style asked for per genre, so the library does not look uniform. */
const STYLE: Record<string, string> = {
  "Fantasy": "painterly fantasy illustration", "Epic Fantasy": "grand painterly fantasy landscape", "Urban Fantasy": "moody cinematic illustration", "Portal Fantasy": "luminous storybook-realistic illustration",
  "Historical Fantasy": "classical oil-painting style", "Science Fantasy": "vivid concept art", "Dark Fantasy": "dark, atmospheric digital painting", "LitRPG": "stylised game-concept illustration",
  "Progression Fantasy": "dramatic heroic digital painting", "Cultivation": "ink-wash inspired illustration", "GameLit": "vibrant game-world illustration", "Science Fiction": "cinematic sci-fi concept art",
  "Hard Science Fiction": "precise realistic space illustration", "Space Opera": "epic cinematic space art", "Military Science Fiction": "gritty cinematic concept art", "Cyberpunk": "neon-noir digital illustration",
  "Dystopian": "stark graphic illustration", "Post-Apocalyptic": "atmospheric matte painting", "Romance": "soft watercolour-style illustration", "Romantic Comedy": "bright flat-colour editorial illustration",
  "Drama": "quiet painterly realism", "Thriller": "moody high-contrast cinematic illustration", "Mystery": "noir-style illustration", "Horror": "atmospheric, restrained illustration", "Adventure": "classic adventure-novel illustration",
  "Historical Fiction": "classical oil-painting style", "Literary Fiction": "restrained painterly illustration", "Contemporary Fiction": "warm contemporary illustration", "Slice of Life": "gentle soft-colour illustration",
  "Faith and Spirituality": "reverent luminous painting", "Comedy": "bright witty graphic illustration", "Satire": "bold satirical graphic illustration", "Non-fiction": "refined editorial book-jacket illustration",
  "History": "dignified classical painting", "Science and Technology": "clean scientific editorial illustration", "Philosophy": "minimal symbolic illustration", "Business and Entrepreneurship": "clean modern editorial illustration",
  "Self-Help and Personal Growth": "calm hopeful illustration", "Biography and Memoir": "restrained painterly illustration", "Politics and Society": "serious graphic editorial illustration", "Education and Reference": "clear friendly illustration",
};

/** One strong visual idea per main genre. The book's own blurb and opening still decide the scene. */
const DIRECTION: Record<string, string> = {
  "Fantasy": "a sweeping fantasy vista or a single striking figure in a magical landscape; visible magic as light and shape",
  "Epic Fantasy": "towering mountains, a ruined citadel or an ancient relic glowing with quiet power; a lone traveller for scale",
  "Urban Fantasy": "a modern city at dusk with a hint of hidden magic: light that does not belong, a doorway, a lone figure",
  "Portal Fantasy": "a luminous gateway between an ordinary world and an extraordinary one, a figure at the threshold",
  "Historical Fantasy": "a real historical setting touched by magic: ancient architecture, torchlight, a symbolic glowing object",
  "Science Fantasy": "magic and technology together: glowing machinery, runic circuits, a figure between two worlds",
  "Dark Fantasy": "brooding, shadowed landscape, a lone figure, restrained palette with one cold accent of light",
  "LitRPG": "an adventurer before a luminous gate or dungeon entrance, with faint abstract game-interface glow (shapes only, never readable text or numbers)",
  "Progression Fantasy": "a figure at the foot of a vast climb or tower, light gathering around them, a sense of growing power",
  "Cultivation": "a meditating figure above mist and mountains, flowing energy, serene scale",
  "GameLit": "a figure inside a vivid game-like world, glowing paths and abstract interface shapes, no readable text",
  "Science Fiction": "a large, clean sci-fi scene: a planet, a station, a ship or a skyline with one human figure for scale",
  "Hard Science Fiction": "precise and sober: a spacecraft, orbital structure or instrument against deep space, realistic light",
  "Space Opera": "a grand starfield with fleets, a colossal ship or planetary ring, dramatic light",
  "Military Science Fiction": "a lone soldier or a formation of ships against a ravaged horizon, hard industrial light",
  "Cyberpunk": "rain-slick neon city at night, a lone figure, strong cyan and magenta light, dense depth",
  "Dystopian": "an oppressive, monumental cityscape or empty plaza, a small figure, cold desaturated palette",
  "Post-Apocalyptic": "a ruined skyline reclaimed by nature, a traveller on a long road, warm dusty light",
  "Romance": "romance told through setting and objects, not bodies: a shared view, two coffee cups, a lantern-lit street, a handwritten-letter shape with no readable writing; if people appear they are fully clothed, standing apart or seen at a distance",
  "Romantic Comedy": "a bright, playful, colourful scene: two fully clothed figures at a respectful distance on a city street or in a cafe, warm light and a light touch, humour from the situation not the bodies",
  "Drama": "a quiet, emotionally honest scene: a figure at a window, a road, a table, natural light",
  "Thriller": "tension and shadow: a lone figure, a city at night or an empty corridor, a single hard light source",
  "Mystery": "a half-lit room or foggy street, a significant object, a lone figure, muted palette with one warm light",
  "Horror": "dread through atmosphere, never gore: fog, an empty doorway, a distant figure, cold light",
  "Adventure": "a journey: a figure with a pack on a long road, a vast landscape, sails or ruins, golden light",
  "Historical Fiction": "an authentic historical setting in painterly light: architecture, costume, landscape of the period",
  "Literary Fiction": "a restrained, painterly image: a figure, a house, a landscape; subtle and thoughtful",
  "Contemporary Fiction": "a believable modern scene: street, room or skyline at a particular time of day; human and warm",
  "Slice of Life": "a gentle everyday scene in warm light: a kitchen, a street, a small shop, a quiet moment; people fully and modestly clothed",
  "Faith and Spirituality": "reverent, luminous imagery: light through windows, ancient landscape, a path; respectful and calm",
  "Comedy": "a bright, witty visual joke told with colour and composition, expressive but not cartoonish",
  "Satire": "a sharp, stylised image with a knowing twist: a symbolic object, bold colour, strong graphic composition",
  "Non-fiction": "a refined, sober book-jacket image: symbolic objects, instruments, landscapes or architecture; restrained palette; no people unless essential",
  "History": "a dignified historical image: ancient sites, maps, architecture or landscape in painterly light",
  "Science and Technology": "a precise symbolic image of the subject: instruments, cosmos, structures or diagrams as pure shapes (no readable labels)",
  "Philosophy": "a quiet symbolic image: an open space, light and shadow, a single object or figure",
  "Business and Entrepreneurship": "a clean, modern symbolic image: skyline, bridge, workshop or tools; confident palette",
  "Self-Help and Personal Growth": "a calm, hopeful image: a path, sunrise, open window or horizon",
  "Biography and Memoir": "a restrained portrait-free image: a place, an object or a landscape that stands for a life",
  "Politics and Society": "a symbolic civic image: a building, crowd silhouette or empty chamber; serious palette",
  "Education and Reference": "an inviting, clear image: books, instruments or a landscape of learning; clean and bright",
};

const asset = (name: string) => fs.readFileSync(path.resolve("scripts/art-pack-assets", name), "utf8");
const GENERATOR = asset("generate_covers.py");
const TOOLS_README = asset("README_TOOLS.md");
const WHICH_TOOL = asset("WHICH_TOOL_TO_USE.md");
const clean = (t: string) => t.replace(/\*\*|__|\*/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const take = (text: string, n: number) => { const w = clean(text).split(/\s+/).filter(Boolean); return `${w.slice(0, n).join(" ")}${w.length > n ? " …" : ""}`; };
const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

async function main() {
  const prisma = new PrismaClient();
  const books = await prisma.fictionBook.findMany({ where: { slug: { not: { endsWith: "-preview" } } }, include: { author: { select: { penName: true } } }, orderBy: { createdAt: "asc" } });
  const series = new Map<string, string[]>();
  for (const b of books) if (b.seriesName) series.set(`${b.authorId}|${b.seriesName}`, [...(series.get(`${b.authorId}|${b.seriesName}`) ?? []), `${b.seriesOrder ?? "?"}: ${b.title}`]);

  const firstPalette = new Map<string, string>();
  for (const b of books) { const m = byslug.get(b.slug); if (b.seriesName && m && !firstPalette.has(`${b.authorId}|${b.seriesName}`)) firstPalette.set(`${b.authorId}|${b.seriesName}`, m.palette); }
  const seriesPalette = (b: any, m: any) => (b.seriesName ? firstPalette.get(`${b.authorId}|${b.seriesName}`) : null) ?? m.palette;
  type Brief = { id: string; file: string; md: string; row: any };
  const briefs: Brief[] = [];
  const prompts: { id: string; slug: string; file_name: string; title: string; prompt: string }[] = [];
  const refs: { name: string; data: Buffer }[] = [];
  for (const b of books) {
    const m = byslug.get(b.slug);
    if (!m) continue;
    const first = await prisma.fictionChapter.findFirst({ where: { bookId: b.id }, orderBy: { position: "asc" }, select: { body: true } });
    if (!first) continue;
    const id = String(m.id);
    const file = `${id}-${b.slug}`;
    const hasCover = Boolean(b.coverKey) && fs.existsSync(path.join(privateDir, b.coverKey!));
    if (hasCover) refs.push({ name: `reference_covers/${file}.jpg`, data: await sharp(path.join(privateDir, b.coverKey!)).resize({ width: 300 }).jpeg({ quality: 70 }).toBuffer() });
    const direction = [b.genre, ...b.genres].map((g) => DIRECTION[g]).filter(Boolean)[0] ?? m.visual_direction;
    const extra = b.genres.map((g) => DIRECTION[g]).filter(Boolean).slice(0, 1);
    const sib = b.seriesName ? (series.get(`${b.authorId}|${b.seriesName}`) ?? []).sort() : [];
    const nonfiction = b.genre === "Non-fiction";
    const md = `## ${id}. ${b.title}
- **file_name:** \`${file}.png\`
- **Book (for your understanding only; NOTHING below is printed on the cover):** "${b.title}" by ${b.byline ?? b.author.penName}
- **Series:** ${b.seriesName ? `${b.seriesName}${b.seriesOrder ? `, book ${b.seriesOrder}` : ""}. Books in this series: ${sib.join(" | ")}. Keep one shared palette, lighting and emblem across the series; give each book its own scene.` : "standalone"}
- **Genre:** ${b.genre}${b.genres.length ? ` + ${b.genres.join(", ")}` : ""}  |  **Tags:** ${b.tags.join(", ")}${b.mature ? "  |  **18+: tasteful, non-explicit, no nudity**" : ""}${nonfiction ? "  |  **Non-fiction: sober, respectful book-jacket imagery**" : ""}
- **Tone (strict):** modest and wholesome. People fully clothed, neutral poses, nothing suggestive. No text.
- **Suggested palette:** ${seriesPalette(b, m)}
- **Visual direction:** ${direction}${extra.length ? `; also consider: ${extra[0]}` : ""}
- **Existing cover:** ${hasCover ? `YES (text-covered). See reference_covers/${file}.jpg. Keep its scene, colours and mood, but redraw it with **no lettering at all** and the composition arranged for an image-only cover.` : "NONE. Create it."}

**What the book is about:**
${take(b.blurb, 130)}

**How it opens (for the setting, people and mood):**
${take(first.body, 140)}
`;
    const style = STYLE[[b.genre, ...b.genres].find((g: string) => STYLE[g]) ?? ""] ?? "polished painterly digital illustration";
    const scene = take(b.blurb.split(/(?<=[.!?])\s+/)[0] ?? b.blurb, 38);
    const prompt = [
      "Vertical 2:3 book-cover artwork, one single image, filling the whole canvas.",
      `Subject and mood: ${direction}.`,
      `Story moment to draw: ${scene}`,
      `Genre feel: ${[b.genre, ...b.genres].join(", ")}; keywords: ${b.tags.slice(0, 5).join(", ")}.`,
      `Dominant colours: ${seriesPalette(b, m)}.`,
      `Style: ${style}. One bold focal subject near the centre, strong contrast, clear and readable when shrunk to a small thumbnail.`,
      b.seriesName ? "Part of a series: keep the same colours and lighting style as the other books of the series, with a different scene." : "",
      "ABSOLUTELY NO TEXT: no title, no letters, no words, no numbers, no signs with writing, no logos, no watermark, no signature.",
      "NOT SUGGESTIVE: any people are adults, fully and modestly clothed with high necklines, in relaxed neutral poses, no cleavage, no revealing or tight clothing, no seductive pose or expression, no kissing or embracing, no nudity; wholesome and family-friendly. Prefer scenery, objects or silhouettes.",
    ].filter(Boolean).join(" ");
    prompts.push({ id, slug: b.slug, file_name: `${file}.png`, title: b.title, prompt });
    briefs.push({ id, file, md, row: { id, slug: b.slug, file_name: `${file}.png`, title: b.title, pen_name: b.byline ?? b.author.penName, series: b.seriesName, series_order: b.seriesOrder, genre: b.genre, extra_genres: b.genres.join("; "), has_existing_cover: hasCover, mature: b.mature } });
  }
  briefs.sort((a, b) => a.id.localeCompare(b.id));
  const batches: Brief[][] = [];
  briefs.forEach((brief, i) => (batches[Math.floor(i / batchSize)] ??= []).push(brief));
  const nn = (n: number) => String(n).padStart(2, "0");
  const redo = briefs.filter((b) => b.row.has_existing_cover).length;

  const master = `# EIE Books: art-only covers. Master instructions for ChatGPT

You are an expert book-cover art director and image generator. I run an online library of web novels and books. I need ONE finished **art-only** cover image per book, **${briefs.length} books**, delivered in batches of ${batchSize} so quality stays high. Each batch file (batches/batch_01.md, ...) lists the books. Attached: books_manifest.json and the reference_covers folder (thumbnails of covers that already exist but have unwanted printed text). Keep these instructions in mind for every batch.

## The most important rule: NO TEXT OF ANY KIND ON THE IMAGE
The website shows the title, pen name and book number beside every cover, so the picture must be completely clear.
- **No title, no pen name, no "BOOK N" label, no series name, no tagline, no website, no price, no signature, no watermark.**
- **No readable letters, words or numbers anywhere in the image**, including on signs, banners, books, screens, tombstones, clothing, spines, interfaces or tattoos. If the scene needs writing, show it as clearly illegible marks or leave it out. Decorative runes or glyphs are allowed only if they plainly are not letters or numbers.
- If any text appears, regenerate that image until there is none. Check every image before you show it.

## Second most important rule: NOT SUGGESTIVE AT ALL (applies to every cover, including romance and 18+ titles)
- Every person shown is an adult, **fully and modestly clothed**: high necklines, shoulders and torso covered, no cleavage, no exposed midriff, no tight or revealing clothing, no emphasis on the body. Everyday, period or fantasy costume is fine when it is modest.
- Relaxed, neutral poses and expressions. **No seductive or inviting pose, no come-hither look, no leaning or posing to show the body, no kissing, no embracing, no pressing together.** Two people stand or sit apart, or are seen at a distance or from behind.
- No nudity, no underwear, no swimwear, no lingerie, no body-focused framing or lingering close-ups, no fetish imagery, no sexual symbolism, nothing that could read as a joke about sex.
- No children in any romantic or suggestive context. Do not show any minor in a way that is not plainly wholesome.
- Prefer scenery, objects, silhouettes and symbols to faces and bodies. When in doubt, leave the person out or show them small, from behind or in shadow.
- **The books themselves may be romantic or for adults, but the covers must look wholesome and family-friendly.** If a book's title or blurb invites a suggestive picture, draw the setting or an object from the story instead.
- If a reference cover is suggestive, ignore its poses and clothing and redraw the scene modestly. Check every image against this rule before you show it, and regenerate if it fails.

## What each cover must be
- **Format:** portrait 2:3, **1024 x 1536 pixels**, PNG, one image per book. Flat artwork only: no collage, mock-up, 3D book render, border or device frame.
- **Content:** a striking, original illustration that tells a reader the genre, mood and setting at a glance, using the genre, tags, blurb, opening and the visual direction given. One strong focal image, clear depth, professional lighting. Distinctive, not generic stock art. Let the artwork fill the whole canvas.
- **Thumbnail test:** the image must stay clear and recognisable when shrunk to 150 pixels wide, so use one bold focal subject and strong contrast, and keep the main subject in the central 80 percent of the canvas (the website trims a thin strip from the top and bottom).
- **Palette:** use the suggested palette as the dominant mood, as a starting point.
- **Series:** books in the same series must look like a family (same palette, lighting style and recurring emblem or motif) with a distinct scene each. If siblings already have reference covers, match them.
- **Variety:** each series and each standalone book should look clearly different from the others. Do not reuse compositions.
- **Existing covers:** where a reference cover is given, keep its scene, colours and mood but redraw it with no lettering. Do not copy the printed text.

## Content rules
- 18+ titles: the cover is still wholesome. Mood, setting and objects only; follow the NOT SUGGESTIVE rule above exactly.
- Non-fiction: sober, elegant, book-jacket style; religious subjects respectful; no sensational imagery.
- Do not depict real people or celebrities, and do not copy any existing book cover, character, logo or brand.

## How to work
1. I paste one batch file at a time. For each book generate the cover, one after another, without long discussion.
2. After each image write one line: \`Save as: <file_name>\` using the exact file_name in the batch (for example \`007-the-ember-crown.png\`).
3. If I say a cover is wrong (text appears, off-style, unsuitable), regenerate only that book.
4. At the end of each batch list the files you produced and anything you could not do.
5. If you can package images in a zip (images named exactly by file_name, no other files), please do. Otherwise I will download and rename them.

Reply "Ready" when you have read this. Do not start until I paste the first batch.
`;
  const readme = `EIE ART-ONLY COVERS: HOW TO USE THIS PACK
==========================================

${briefs.length} books in ${batches.length} batches of up to ${batchSize}. EVERY cover must have no text on it at all.
  - ${briefs.length - redo} books have no cover yet
  - ${redo} books have a cover with printed text that must be redone (thumbnails are in reference_covers)

STEPS
1. New ChatGPT chat (a Project is best). Attach books_manifest.json and the reference_covers folder.
2. Paste 00_MASTER_INSTRUCTIONS_paste_first.md. ChatGPT replies "Ready".
3. Paste batches/batch_01.md. ChatGPT makes up to ${batchSize} images, each with "Save as: <file_name>".
4. Download the images and name them exactly as told (or ask for a zip). Check EVERY image for stray text and ask for a redo if there is any.
5. Repeat for every batch; image limits are per few hours, so spread this over days. Partial zips are fine.
6. Put the images in one zip and give it to Claude. The cover importer matches them by file name, shows a contact sheet, and replaces the old covers only after you approve.

TWO WAYS TO MAKE THE IMAGES
  A. In a chat window (ChatGPT or Grok): paste one ready-made prompt at a time from prompts/paste_batch_NN.txt, or use the long briefs in batches/ in a ChatGPT Project. Chat windows cap images per few hours.
  B. Quicker: use an image API with tools/generate_covers.py (see tools/README_TOOLS.md). Read WHICH_TOOL_TO_USE.md first to choose between Grok and ChatGPT and for the fastest models.
EVERY cover must be text-free AND not suggestive at all: people fully clothed, neutral poses, nothing revealing. Check every image.

SUGGESTED ORDER: books that have no cover yet first (they currently show a plain stand-in), then the ones to redo.

FILES
  00_MASTER_INSTRUCTIONS_paste_first.md   paste first
  batches/batch_NN.md                      one at a time
  books_manifest.json / .csv               every book and its file name
  reference_covers/<id>-<slug>.jpg         existing covers to redo without text
`;
  const zip = new JSZip();
  zip.file("README_FIRST.txt", readme);
  zip.file("00_MASTER_INSTRUCTIONS_paste_first.md", master);
  zip.file("books_manifest.json", JSON.stringify(briefs.map((b) => b.row), null, 1));
  zip.file("books_manifest.csv", [Object.keys(briefs[0].row).join(","), ...briefs.map((b) => Object.values(b.row).map(csv).join(","))].join("\n"));
  batches.forEach((batch, i) => zip.file(`batches/batch_${nn(i + 1)}.md`, `# Batch ${nn(i + 1)} of ${nn(batches.length)}: ${batch.length} art-only covers (${batch[0].id} to ${batch[batch.length - 1].id})\n\nCreate one cover per book, following the Master Instructions. NO TEXT on any image. After each image write \`Save as: <file_name>\`.\n\n${batch.map((b) => b.md).join("\n---\n\n")}`));
  for (const r of refs) zip.file(r.name, r.data);
  zip.file("prompts/prompts.jsonl", prompts.map((x) => JSON.stringify(x)).join("\n"));
  zip.file("prompts/prompts.csv", ["id,slug,file_name,title,prompt", ...prompts.map((x) => [x.id, x.slug, x.file_name, x.title, x.prompt].map(csv).join(","))].join("\n"));
  const per = 10;
  for (let i = 0; i < prompts.length; i += per) {
    const group = prompts.slice(i, i + per);
    zip.file(`prompts/paste_batch_${nn(i / per + 1)}.txt`, `BATCH ${nn(i / per + 1)}: paste ONE prompt at a time. After each image, save it as the file name shown.\n\n` + group.map((x, k) => `#${k + 1}  file name: ${x.file_name}  (${x.title})\n${x.prompt}\n`).join("\n"));
  }
  zip.file("tools/generate_covers.py", GENERATOR);
  zip.file("tools/README_TOOLS.md", TOOLS_README);
  zip.file("WHICH_TOOL_TO_USE.md", WHICH_TOOL);
  fs.writeFileSync(outPath!, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  console.log(`${briefs.length} books, ${batches.length} batches, ${redo} to redo, ${briefs.length - redo} new → ${outPath}`);
  await prisma.$disconnect();
}
main();
