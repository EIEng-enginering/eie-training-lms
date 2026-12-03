// Moves every book in the LOCAL library onto the standard genre and tag lists.
//   node --import tsx scripts/retag-books.mts [--answers <zip|folder|json>] [--apply] [--apply-titles] [--allow-remote] [--out <folder>]
// --answers reads ChatGPT's taxonomy_batch_NN.json files (see export-taxonomy-pack.mts); each answer is checked against the lists and used in place of the keyword pass.
// Default is a DRY RUN: nothing is changed; a review (retag_review.html + retag_review.csv + retag_summary.md) is written.
// --apply saves the new genres and tags and seeds the genre/tag table. Titles, blurbs, covers and chapters are never touched.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as prismaPkg from "@prisma/client";
import * as jszipPkg from "jszip";
import * as taxonomyPkg from "../src/lib/fiction/taxonomy.ts";

const { DEFAULT_GENRES, GENRE_ALIASES, MAX_EXTRA_GENRES, MAX_TAGS, TAG_ALIASES, TAG_FILTER_THRESHOLD, cleanTerm, seedRows, termKey } = ((taxonomyPkg as any).default ?? taxonomyPkg) as typeof taxonomyPkg;
const JSZip = (jszipPkg as any).default ?? jszipPkg;
const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const argv = process.argv.slice(2);
const apply = argv.includes("--apply");
const applyTitles = argv.includes("--apply-titles");
const outArg = argv.indexOf("--out");
const dbUrl = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(dbUrl.hostname) && !argv.includes("--allow-remote")) throw new Error(`DATABASE_URL points at ${dbUrl.hostname}. Re-run with --allow-remote if that is intended.`);

const seed = seedRows();
const standardGenres = new Map(DEFAULT_GENRES.map((g) => [termKey(g.name), g.name]));
const standardTags = new Map(seed.filter((r) => r.kind === "TAG" && !r.aliasOf).map((r) => [r.key, r.name]));
const tagAlias = new Map(Object.entries(TAG_ALIASES).map(([k, v]) => [termKey(k), v]));
const genreAlias = new Map(Object.entries(GENRE_ALIASES).map(([k, v]) => [termKey(k), v]));

/** Phrases in a title or blurb that justify a tag when a book has too few. */
const RULES: [RegExp, string][] = [
  [/\bdragons?\b/i, "Dragons"], [/\bdungeons?\b/i, "Dungeon"], [/magic system|rune magic|spellcast/i, "Magic System"], [/isekai|another world|summoned to/i, "Isekai"],
  [/reincarnat|reborn|second life/i, "Reincarnation"], [/time travel|back in time/i, "Time Travel"], [/artificial intelligence|\bAI\b|sentient machine/i, "Artificial Intelligence"],
  [/spaceships?|starships?|interstellar|galact/i, "Spaceships"], [/court intrigue|throne|conspiracy|intrigue|succession/i, "Political Intrigue"], [/found family/i, "Found Family"],
  [/friendship|best friend/i, "Friendship"], [/coming of age|grows up|growing up/i, "Coming of Age"], [/surviv/i, "Survival"], [/revenge|vengeance/i, "Revenge"],
  [/\bwar\b|battle|army|invasion/i, "War"], [/slow burn/i, "Slow Burn Romance"], [/enemies to lovers/i, "Enemies to Lovers"], [/humou?r|comic|funny|hilarious|comedy/i, "Humorous"],
  [/\bfaith\b|prayer|church|temple|sacred/i, "Faith"], [/prophec/i, "Prophecy"], [/\bcraft(s|ing|ed)?\b|forge|blacksmith|enchant/i, "Crafting"], [/alchem/i, "Alchemy"], [/necromanc/i, "Necromancy"],
  [/superpower|powers? awaken|superhero/i, "Superpowers"], [/monsters?/i, "Monsters"], [/\bmyth|\bgods?\b|goddess/i, "Mythology"], [/merchant|trade routes?|shopkeep|business empire/i, "Business and Trade"],
  [/entrepreneur|startup|founder/i, "Entrepreneurship"], [/explor/i, "Exploration"], [/first contact|alien/i, "First Contact"], [/grief|mourning|loss of (a|his|her|their)/i, "Grief and Loss"],
  [/redemption|redeem/i, "Redemption"], [/heist/i, "Heist"], [/\bspy\b|espionage/i, "Espionage"], [/engineer/i, "Engineering"], [/quantum/i, "Quantum Physics"], [/cosmolog|the universe/i, "Cosmology"],
  [/relativity/i, "Relativity"], [/black holes?/i, "Black Holes"], [/neuro|the brain/i, "Neuroscience"], [/egypt/i, "Ancient Egypt"], [/athens|sparta|ancient greece|\bgreek\b/i, "Ancient Greece"],
  [/ancient rome|\broman\b/i, "Ancient Rome"], [/biblical|old testament/i, "Biblical History"], [/latter-day|book of mormon|joseph smith/i, "Latter-day Saint History"], [/mathemat/i, "Mathematics"],
  [/overpowered|strongest/i, "Overpowered Protagonist"], [/kingdom/i, "Kingdom"], [/empire/i, "Empire"], [/school|academy|university/i, "School"], [/ocean|\bsea\b|voyage|sailing/i, "Ocean"],
  [/revolution|rebellion|uprising/i, "Revolution"], [/marriage|wedding|husband|wife/i, "Marriage and Family"], [/robots?|androids?/i, "Robots and AI"], [/hidden (identity|past)|secret identity/i, "Identity"],

  [/mentor|apprentice|trains? (him|her|them)|master teaches/i, "Training and Mentorship"], [/dungeon core/i, "Dungeon Core"], [/base building|builds? (a|an|his|her) (town|village|city|settlement|fortress)|settlement/i, "Base Building"],
  [/summon/i, "Summoning"], [/\belves\b|\belven\b|\belf\b/i, "Elves"], [/\bgods\b|divine|deity|temple/i, "Gods and Religion"], [/artifact|relic/i, "Artifacts"], [/\bmechs?\b|power armou?r/i, "Mechs"],
  [/underdog|outcast|nobody|ordinary (man|woman|boy|girl|person)|overlooked/i, "Underdog"], [/anti-hero|ruthless|morally grey/i, "Anti-Hero"], [/teen|sixteen|seventeen|high school|fifteen-year/i, "Young Adult"],
  [/medieval|knights?\b|castle/i, "Medieval"], [/modern day|present day|contemporary|today's/i, "Modern Day"], [/near future|near-future|2[0-9]{3}\b/i, "Near Future"], [/far future|centuries from now|distant future/i, "Far Future"],
  [/apocalypse|post-apocalyptic|ruins of|after the collapse/i, "Post-Apocalyptic"], [/small town|village/i, "Small Town"], [/\bisland/i, "Island"], [/wilderness|forest|mountain/i, "Wilderness"], [/desert|dunes/i, "Desert"],
  [/underground|caves?\b|caverns?/i, "Underground"], [/virtual (reality|world)|game world|\bVR\b|simulation|logs? in/i, "Virtual World"], [/queen|king\b|noble|royal/i, "Royalty"], [/rise to power|claim the throne|becomes (king|queen|emperor)|seize power/i, "Rise to Power"],
  [/rags to riches|from nothing|poverty|penniless/i, "Rags to Riches"], [/lighthearted|heartwarming|cozy|warm-hearted|feel-good/i, "Wholesome"], [/\bdark\b|grim|brutal|bleak/i, "Dark"], [/\bhope(ful)?\b/i, "Hopeful"],
  [/moral|ethic|what it means|question(s|ing)? (of|whether)/i, "Thought-provoking"], [/fast-paced|relentless|race against|ticking clock/i, "Fast-paced"], [/epic|sweeping|saga/i, "Epic Scale"], [/inspir|uplift|spiritual growth/i, "Inspirational"],
  [/tragic|tragedy/i, "Tragic"], [/explains|introduces|a guide|step by step|lessons/i, "Educational"], [/true story|real events|historical record/i, "Based on Real Events"], [/psycholog|therapy|the mind/i, "Psychology"],
  [/econom|markets?|inflation|currency/i, "Economics"], [/climate|environment|ecolog/i, "Climate and Environment"], [/technolog/i, "Technology"], [/biolog|evolution|genetic|species/i, "Biology"], [/military|campaign|legion/i, "Military History"],
  [/biograph|life of|memoir/i, "Biography"], [/\bmages?\b|wizard|sorcer|witch/i, "Mage"], [/warrior|knight|soldier|mercenary/i, "Warrior"], [/gamer|\bplayers?\b/i, "Gamer"], [/\blevel(s|ed|ing)?\b|\bstats?\b|skill tree|experience points/i, "Level System"],
  [/cultivat/i, "Cultivation System"], [/forbidden love|star-crossed/i, "Forbidden Love"], [/quest\b|journey to/i, "Quest"], [/secret|hidden truth/i, "Identity"], [/trial|court of law|lawyer|judge/i, "Social Commentary"],
];
/** Tags that only make sense for non-fiction, so fiction books never get them from a keyword match. */
const NONFICTION_ONLY = new Set(["Biography", "Military History", "Psychology", "Economics", "Climate and Environment", "Technology", "Biology", "Educational", "Mathematics", "Quantum Physics", "Cosmology", "Relativity", "Black Holes", "Neuroscience", "Popular Science"]);
const GENERIC = new Set(["Exploration", "Survival", "War", "Friendship", "Humorous", "Engineering", "Kingdom", "Empire", "School", "Ocean", "Faith", "Political Intrigue", "Mythology", "Crafting", "Monsters", "Marriage and Family", "Business and Trade", "Mathematics", "Identity", "Revolution", "Dark", "Hopeful", "Thought-provoking", "Epic Scale", "Royalty", "Gamer", "Warrior", "Technology", "Economics", "Level System", "Modern Day", "Near Future", "Wilderness", "Small Town", "Virtual World", "Underdog", "Educational", "Social Commentary", "Wholesome", "Medieval", "Young Adult"]);
const NONFICTION_RULES: [RegExp, string][] = [
  [/history|historical|ancient|empire|dynasty/i, "History"], [/physics|quantum|cosmolog|relativity|universe|thermodynamic|neuroscience|astronom|technology|engineering/i, "Science and Technology"],
  [/scripture|gospel|bible|latter-day|christ|faith|prophet|temple|religio/i, "Faith and Spirituality"], [/philosoph|ethic|meaning of/i, "Philosophy"],
  [/business|entrepreneur|startup|marketing|invest|wealth/i, "Business and Entrepreneurship"], [/habit|personal growth|self-help|mindset|relationship advice|dating/i, "Self-Help and Personal Growth"],
  [/politic|democracy|dictator|government|society|social/i, "Politics and Society"], [/biograph|memoir|life of/i, "Biography and Memoir"], [/textbook|guide to|introduction to|learn/i, "Education and Reference"],
];

type Book = { status: string; seriesName: string | null; words: number; id: string; slug: string; title: string; blurb: string; genre: string; genres: string[]; tags: string[]; warnings: string[] };
type Result = { source?: string; title?: { ok: boolean; problem: string; next: string; options: string[]; reason: string }; cover?: { action: string; file: string; notes: string }; book: Book; genre: string; genres: string[]; tags: string[]; dropped: string[]; flags: string[] };

function mapGenre(raw: string): { main: string; extra: string[]; tags: string[]; known: boolean } {
  const key = termKey(raw);
  const std = standardGenres.get(key);
  if (std) return { main: std, extra: [], tags: [], known: true };
  const alias = genreAlias.get(key);
  if (typeof alias === "string") return { main: alias, extra: [], tags: [], known: true };
  if (Array.isArray(alias)) {
    const [main, ...rest] = alias;
    return { main, extra: rest.filter((x) => standardGenres.has(termKey(x))).map((x) => standardGenres.get(termKey(x))!), tags: rest.filter((x) => !standardGenres.has(termKey(x))), known: true };
  }
  return { main: "", extra: [], tags: [], known: false };
}

const cleanTitle = (t: string) => t.replace(/[<>*_`#]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
async function readAnswers(): Promise<Map<string, any>> {
  const at = argv.indexOf("--answers");
  const map = new Map<string, any>();
  if (at < 0) return map;
  const input = argv[at + 1];
  const texts: string[] = [];
  const wanted = (n: string) => /(taxonomy|review).*batch.*\.json$/i.test(n) && !/TEMPLATE/i.test(n) && !n.includes("__MACOSX");
  if (fs.statSync(input).isDirectory()) for (const f of fs.readdirSync(input)) { if (wanted(f)) texts.push(fs.readFileSync(path.join(input, f), "utf8")); }
  else if (/\.zip$/i.test(input)) { const zip = await JSZip.loadAsync(fs.readFileSync(input)); for (const e of Object.values(zip.files) as any[]) if (!e.dir && wanted(e.name)) texts.push(await e.async("string")); }
  else texts.push(fs.readFileSync(input, "utf8"));
  for (const text of texts) {
    let data: any;
    try { data = JSON.parse(text.replace(/^﻿/, "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "")); } catch { console.log("A file was not valid JSON and was skipped."); continue; }
    for (const item of Array.isArray(data) ? data : data.books ?? []) if (item?.slug) map.set(String(item.slug), item);
  }
  return map;
}

async function main() {
  const answers = await readAnswers();
  const prisma = new PrismaClient();
  const rows = await prisma.fictionBook.findMany({ select: { id: true, slug: true, title: true, blurb: true, genre: true, genres: true, tags: true, warnings: true, status: true, seriesName: true }, orderBy: { createdAt: "asc" } });
  const sums = await prisma.fictionChapter.groupBy({ by: ["bookId"], _sum: { wordCount: true } });
  const wordsOf = new Map<string, number>(sums.map((x: any) => [x.bookId, x._sum.wordCount ?? 0]));
  const books: Book[] = rows.map((r: any) => ({ ...r, words: wordsOf.get(r.id) ?? 0 }));

  // how many books use each spelling that is not in the lists: frequent ones are kept as "waiting for approval", one-offs are dropped
  const unknownUse = new Map<string, number>();
  for (const b of books) for (const t of new Set(b.tags.map((x) => termKey(x)))) if (!standardTags.has(t) && !tagAlias.has(t)) unknownUse.set(t, (unknownUse.get(t) ?? 0) + 1);
  const keepUnknown = new Set([...unknownUse].filter(([, n]) => n >= TAG_FILTER_THRESHOLD).map(([k]) => k));
  const unknownName = new Map<string, string>();
  for (const b of books) for (const t of b.tags) if (keepUnknown.has(termKey(t)) && !unknownName.has(termKey(t))) unknownName.set(termKey(t), cleanTerm(t));

  const results: Result[] = [];
  for (const b of books) {
    const flags: string[] = [];
    const g = mapGenre(b.genre);
    let main = g.main;
    const extra: string[] = [...g.extra];
    const tags: string[] = [];
    const dropped: string[] = [];
    const push = (t: string) => { if (t && !tags.some((x) => termKey(x) === termKey(t))) tags.push(t); };
    g.tags.forEach(push);
    const genreFromTags: string[] = [];
    for (const raw of b.tags) {
      const key = termKey(raw);
      const std = standardTags.get(key);
      const alias = tagAlias.get(key);
      if (standardGenres.has(key)) genreFromTags.push(standardGenres.get(key)!);
      else if (std) push(std);
      else if (alias?.startsWith("genre:")) genreFromTags.push(alias.slice(6));
      else if (alias) push(alias);
      else if (keepUnknown.has(key)) push(unknownName.get(key)!);
      else dropped.push(raw);
    }
    if (!g.known) {
      // an unrecognised genre: look for the best standard genre among the book's own tags, otherwise flag it
      main = genreFromTags.shift() ?? "";
      if (!main) { main = "Contemporary Fiction"; flags.push(`Genre "${b.genre}" not recognised; set to Contemporary Fiction. Please check.`); }
    }
    const isNonfiction = main === "Non-fiction";
    for (const x of genreFromTags) if (x !== main && !extra.includes(x)) extra.push(x);
    const text = `${b.title}\n${b.blurb}\n${b.tags.join(" ")}`;
    if (isNonfiction) {
      const scored = NONFICTION_RULES.map(([re, name]) => [name, (text.match(new RegExp(re.source, "gi")) ?? []).length] as const).filter(([, n]) => n > 0).sort((a, b2) => b2[1] - a[1]);
      for (const [name] of scored) if (!extra.includes(name)) extra.push(name);
    }
    // top up from the title and blurb: the phrases that match most often come first; common words need two matches
    if (tags.length < 5) {
      const scored = RULES.map(([re, name]) => ({ name, hits: (text.match(new RegExp(re.source, "gi")) ?? []).length })).filter((r) => r.hits >= (GENERIC.has(r.name) ? 2 : 1) && (isNonfiction || !NONFICTION_ONLY.has(r.name))).sort((a, b2) => b2.hits - a.hits);
      for (const { name } of scored) if (tags.length < 5) push(name);
    }
    // facts the library already knows
    if (b.status === "COMPLETE") push("Complete Story");
    if (b.words >= 200_000) push("Epic Length");
    if (!b.seriesName) push("Standalone");
    const she = (b.blurb.match(/\b(she|her|hers)\b/gi) ?? []).length;
    const he = (b.blurb.match(/\b(he|him|his)\b/gi) ?? []).length;
    if (!isNonfiction && she >= 4 && she >= he * 2) push("Female Lead");
    else if (!isNonfiction && he >= 4 && he >= she * 2) push("Male Lead");
    // an extra genre is also useful as a tag when there are still too few
    const finalExtra = extra.filter((x) => x !== main).slice(0, MAX_EXTRA_GENRES);
    if (tags.length < 3) flags.push(`Only ${tags.length} tag(s) found. Please add tags.`);
    results.push({ source: "keyword rules", book: b, genre: main, genres: finalExtra, tags: tags.slice(0, Math.min(8, MAX_TAGS)), dropped, flags });
  }

  // ChatGPT's answers replace the keyword result when they are valid (a listed main genre and at least three listed tags)
  const rejectedAnswers: string[] = [];
  for (const r of results) {
    const a = answers.get(r.book.slug);
    if (!a) continue;
    const g = mapGenre(String(a.genre ?? ""));
    const extra = (Array.isArray(a.extra_genres) ? a.extra_genres : []).map((x: unknown) => mapGenre(String(x))).filter((x: any) => x.known).map((x: any) => x.main as string);
    const tags: string[] = [];
    const dropped: string[] = [];
    for (const raw of (Array.isArray(a.tags) ? a.tags : []).map(String)) {
      const key = termKey(raw);
      const std = standardTags.get(key);
      const alias = tagAlias.get(key);
      if (standardGenres.has(key) || alias?.startsWith("genre:")) continue;
      const name = std ?? (alias && !alias.startsWith("genre:") ? alias : "");
      if (name) { if (!tags.includes(name)) tags.push(name); } else dropped.push(raw);
    }
    for (const raw of (Array.isArray(a.new_tags) ? a.new_tags : []).map(String)) {
      const name = cleanTerm(raw);
      if (name.length >= 2 && !tags.some((x) => termKey(x) === termKey(name)) && !standardTags.has(termKey(name))) tags.push(name);
    }
    if (!g.known || !g.main || tags.length < 3) { rejectedAnswers.push(`${r.book.slug}: ${!g.known ? `genre "${a.genre}" is not in the list` : `only ${tags.length} usable tag(s)`}`); r.flags.push("ChatGPT's answer was not usable; keyword result kept."); continue; }
    r.genre = g.main;
    r.genres = [...new Set([...g.extra, ...extra])].filter((x) => x !== g.main).slice(0, MAX_EXTRA_GENRES);
    r.tags = tags.slice(0, MAX_TAGS);
    r.dropped = dropped;
    r.flags = r.flags.filter((f) => !/tag\(s\) found|not recognised/.test(f));
    r.source = "ChatGPT";
    // title and cover decisions from the complete review pack
    if (typeof a.title_ok === "boolean" || a.new_title) {
      const next = cleanTitle(String(a.new_title ?? ""));
      r.title = { ok: a.title_ok !== false && !next, problem: String(a.title_problem ?? "").slice(0, 300), next, options: (Array.isArray(a.title_options) ? a.title_options : []).map((x: unknown) => cleanTitle(String(x))).filter(Boolean).slice(0, 5), reason: String(a.title_reason ?? "").slice(0, 400) };
    }
    if (a.cover_action) r.cover = { action: ["keep", "create", "recreate"].includes(String(a.cover_action)) ? String(a.cover_action) : "?", file: String(a.cover_file ?? ""), notes: String(a.cover_notes ?? "").slice(0, 300) };
  }
  const count = <T,>(items: T[]) => { const m = new Map<T, number>(); for (const i of items) m.set(i, (m.get(i) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
  const genreMap = count(results.map((r) => `${r.book.genre} → ${r.genre}`));
  const newGenres = count(results.flatMap((r) => [r.genre, ...r.genres]));
  const newTags = count(results.flatMap((r) => r.tags));
  const droppedTags = count(results.flatMap((r) => r.dropped.map((d) => termKey(d))));
  const titleProposals = results.filter((r) => r.title?.next && r.title.next.toLowerCase() !== r.book.title.toLowerCase());
  const takenTitles = new Map<string, string>(books.map((b) => [b.title.toLowerCase(), b.slug]));
  const titleIssues: string[] = [];
  const titleUsable: Result[] = [];
  const claimed = new Set<string>();
  for (const r of titleProposals) {
    const key = r.title!.next.toLowerCase();
    if (r.title!.next.length < 3) titleIssues.push(`${r.book.slug}: proposed title is too short`);
    else if ((takenTitles.has(key) && takenTitles.get(key) !== r.book.slug) || claimed.has(key)) titleIssues.push(`${r.book.slug}: "${r.title!.next}" is already used by another book`);
    else { claimed.add(key); titleUsable.push(r); }
  }
  const coverCounts = count(results.filter((r) => r.cover).map((r) => r.cover!.action));
  const coverNeeded = results.filter((r) => r.cover && (r.cover.action === "create" || r.cover.action === "recreate"));
  const flagged = results.filter((r) => r.flags.length);
  const distinctOld = new Set(books.flatMap((b) => b.tags.map(termKey))).size;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const out = outArg >= 0 ? argv[outArg + 1] : path.join(os.tmpdir(), `eie-retag-${stamp}`);
  fs.mkdirSync(out, { recursive: true });
  const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  fs.writeFileSync(path.join(out, "retag_review.csv"), ["slug,title,proposed_title,title_reason,cover_action,old_genre,new_genre,extra_genres,old_tags,new_tags,dropped_tags,source,flags", ...results.map((r) => [r.book.slug, r.book.title, r.title?.next ?? "", r.title?.reason ?? "", r.cover?.action ?? "", r.book.genre, r.genre, r.genres.join("; "), r.book.tags.join("; "), r.tags.join("; "), r.dropped.join("; "), r.source, r.flags.join(" ")].map(csv).join(","))].join("\n"));
  const mdTable = (rows: [string, number][], n: number) => rows.slice(0, n).map(([k, v]) => `| ${k} | ${v} |`).join("\n");
  const summary = `# Genre and tag re-tag review

${apply ? "APPLIED" : "Dry run: nothing has been changed."}

- Books: ${results.length}
- Different tags before: ${distinctOld}. Standard tags in use after: ${newTags.length} (${newTags.filter(([t]) => !standardTags.has(termKey(t))).length} of them waiting for approval).
- Different genres before: ${new Set(books.map((b) => b.genre)).size}. After: ${newGenres.length}.
- Genres and tags chosen by ChatGPT: ${results.filter((r) => r.source === "ChatGPT").length}; by keyword rules: ${results.filter((r) => r.source !== "ChatGPT").length}
- Answers not usable: ${rejectedAnswers.length}
- Books needing a manual look: ${flagged.length}
- Old tags dropped (used by fewer than ${TAG_FILTER_THRESHOLD} books and not in the list): ${droppedTags.length} different spellings.

## Genre changes (old → new, books)
| Change | Books |
|---|---|
${mdTable(genreMap.filter(([k]) => { const [a, b] = String(k).split(" → "); return a !== b; }) as [string, number][], 60)}

## Genres after (main or extra)
| Genre | Books |
|---|---|
${mdTable(newGenres as [string, number][], 60)}

## Tags after (top 80)
| Tag | Books |
|---|---|
${mdTable(newTags as [string, number][], 80)}

## Most common tags dropped
| Old tag | Books |
|---|---|
${mdTable(droppedTags as [string, number][], 40)}

## Answers that could not be used
${rejectedAnswers.map((x) => `- ${x}`).join("\n") || "None."}

## Titles
- Books ChatGPT judged to have a real title: ${results.filter((r) => r.title?.ok).length}; to have a working label instead: ${results.filter((r) => r.title && !r.title.ok).length}
- Proposed new titles that can be used: ${titleUsable.length}${titleIssues.length ? `; rejected: ${titleIssues.length}` : ""}
- Covers: ${coverCounts.map(([k, v]) => `${k} ${v}`).join(", ") || "no cover decisions"}; ${coverNeeded.length} need a new image (a title change means the cover must be redone)

| Current title | Proposed title | Other options | Why |
|---|---|---|---|
${titleUsable.map((r) => `| ${r.book.title} | **${r.title!.next}** | ${r.title!.options.filter((o) => o.toLowerCase() !== r.title!.next.toLowerCase()).join("; ")} | ${r.title!.reason.replace(/\|/g, "/")} |`).join("\n") || "| none | | | |"}

${titleIssues.length ? "Rejected title proposals:\n" + titleIssues.map((x) => `- ${x}`).join("\n") : ""}

## Needs a look
${flagged.map((r) => `- ${r.book.title} (${r.book.slug}): ${r.flags.join(" ")}`).join("\n") || "None."}
`;
  fs.writeFileSync(path.join(out, "retag_summary.md"), summary);
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
  fs.writeFileSync(path.join(out, "retag_review.html"), `<!doctype html><meta charset="utf-8"><title>Re-tag review</title><style>body{font:14px/1.45 system-ui;margin:1.5rem;max-width:80rem}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:.3rem .5rem;text-align:left;vertical-align:top}.f{background:#fff3cd}small{color:#666}</style><h1>Re-tag review ${apply ? "(applied)" : "(dry run)"}</h1><pre>${esc(summary)}</pre><h2>Every book</h2><table><tr><th>Book</th><th>Genre</th><th>Tags</th><th>Title and cover</th><th>Dropped</th></tr>${results.map((r) => `<tr class="${r.flags.length ? "f" : ""}"><td>${esc(r.book.title)}<br><small>${esc(r.book.slug)}</small></td><td>${esc(r.book.genre)} → <b>${esc(r.genre)}</b>${r.genres.length ? " + " + esc(r.genres.join(", ")) : ""}</td><td>${esc(r.tags.join(", "))}${r.flags.length ? "<br><b>" + esc(r.flags.join(" ")) + "</b>" : ""}</td><td>${r.title?.next ? "<b>" + esc(r.title.next) + "</b><br><small>" + esc(r.title.reason) + "</small>" : ""}${r.cover ? "<br><small>cover: " + esc(r.cover.action) + (r.cover.notes ? " – " + esc(r.cover.notes) : "") + "</small>" : ""}</td><td><small>${esc(r.dropped.join(", "))}</small></td></tr>`).join("")}</table>`);
  console.log(`Books ${results.length}; genres ${new Set(books.map((b) => b.genre)).size} → ${newGenres.length}; distinct tags ${distinctOld} → ${newTags.length}; flagged ${flagged.length}. Review: ${out}`);
  if (!apply) { console.log("Dry run only. Re-run with --apply to save."); await prisma.$disconnect(); return; }

  if ((await prisma.fictionTerm.count()) === 0) await prisma.fictionTerm.createMany({ data: seed.map((r) => ({ ...r })), skipDuplicates: true });
  const pending = [...new Set(results.flatMap((r) => r.tags).filter((t) => !standardTags.has(termKey(t))))];
  if (pending.length) await prisma.fictionTerm.createMany({ data: pending.map((name) => ({ kind: "TAG" as const, name, key: termKey(name), status: "PENDING" as const })), skipDuplicates: true });
  for (const r of results) await prisma.fictionBook.update({ where: { id: r.book.id }, data: { genre: r.genre, genres: r.genres, tags: r.tags } });
  if (applyTitles) {
    for (const r of titleUsable) await prisma.fictionBook.update({ where: { id: r.book.id }, data: { title: r.title!.next } });
    console.log(`Changed ${titleUsable.length} titles (slugs and addresses are unchanged). Their covers need to be redone if they print the old title.`);
  } else if (titleUsable.length) console.log(`${titleUsable.length} proposed titles were NOT applied. Add --apply-titles to apply them after you have approved them.`);
  console.log(`Saved genres and tags on ${results.length} books; ${pending.length} new tags are waiting for approval.`);
  await prisma.$disconnect();
}
main();
