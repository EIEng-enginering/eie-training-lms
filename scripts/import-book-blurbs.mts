// Reads ChatGPT's answers to the book review pack into the LOCAL library.
//   node --import tsx scripts/import-book-blurbs.mts <zip|json|folder> [--apply] [--apply-tags] [--allow-remote]
// Accepts blurbs*.json (an array of { id, slug, blurb, tagline?, tags?, content_notes?, suggested_title?, repeat_of? }) and
// duplicates*.json ({ groups: [...], rejected_pairs: [...] }). Default is a DRY RUN: every answer is checked and a review page is written.
// --apply saves the blurbs; --apply-tags also replaces each book's tags. Duplicates and suggested titles are only REPORTED, never applied.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as prismaPkg from "@prisma/client";
import * as jszipPkg from "jszip";

const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const JSZip = (jszipPkg as any).default ?? jszipPkg;
const argv = process.argv.slice(2);
const input = argv.find((a) => !a.startsWith("--"));
if (!input) throw new Error("Usage: import-book-blurbs.mts <zip|json|folder> [--apply] [--apply-tags] [--allow-remote]");
const apply = argv.includes("--apply");
const applyTags = argv.includes("--apply-tags");
const dbUrl = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(dbUrl.hostname) && !argv.includes("--allow-remote")) throw new Error(`DATABASE_URL points at ${dbUrl.hostname}. Re-run with --allow-remote if that is intended.`);
console.log(`Target database: ${dbUrl.hostname}${dbUrl.pathname}   Mode: ${apply ? "APPLY" : "dry run (no changes)"}${applyTags ? " + tags" : ""}`);

async function readTexts(): Promise<{ name: string; text: string }[]> {
  const out: { name: string; text: string }[] = [];
  const stat = fs.statSync(input!);
  const wanted = (n: string) => /\.json$/i.test(n) && !/TEMPLATE/i.test(n) && !n.includes("__MACOSX");
  if (stat.isDirectory()) { for (const f of fs.readdirSync(input!)) if (wanted(f)) out.push({ name: f, text: fs.readFileSync(path.join(input!, f), "utf8") }); }
  else if (/\.zip$/i.test(input!)) { const zip = await JSZip.loadAsync(fs.readFileSync(input!)); for (const e of Object.values(zip.files) as any[]) if (!e.dir && wanted(e.name)) out.push({ name: e.name, text: await e.async("string") }); }
  else out.push({ name: path.basename(input!), text: fs.readFileSync(input!, "utf8") });
  return out;
}

const parse = (text: string) => JSON.parse(text.replace(/^﻿/, "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
const bad = /\b(plot bible|manuscript|chatgpt|as an ai|\bAct (I|II|III|IV|V|\d)\b|\bRev [A-Z]\b|lorem ipsum|\[.*?\])/i;
const esc = (s: string) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

async function main() {
  const prisma = new PrismaClient();
  const books = await prisma.fictionBook.findMany({ select: { id: true, slug: true, title: true, blurb: true } });
  const bySlug = new Map<string, any>(books.map((b: any) => [b.slug, b]));
  type Row = { slug: string; title?: string; blurb: string; tagline?: string; tags: string[]; notes?: string; suggested?: string; repeatOf?: string; status: "ok" | "warning" | "error"; note: string; old?: string };
  const rows: Row[] = [];
  const groups: any[] = [];
  const rejected: any[] = [];
  let duplicateNotes = "";
  let checkedAll: boolean | undefined;
  for (const file of await readTexts()) {
    let data: any;
    try { data = parse(file.text); } catch { rows.push({ slug: file.name, blurb: "", tags: [], status: "error", note: "Not valid JSON." }); continue; }
    if (/duplicate/i.test(file.name) || (data && !Array.isArray(data) && (data.groups || data.rejected_pairs))) {
      groups.push(...(data.groups ?? [])); rejected.push(...(data.rejected_pairs ?? [])); duplicateNotes += data.notes ? `${data.notes}\n` : ""; if (typeof data.checked_all_books === "boolean") checkedAll = data.checked_all_books;
      continue;
    }
    for (const item of Array.isArray(data) ? data : data.blurbs ?? []) {
      const slug = String(item.slug ?? "");
      const blurb = String(item.blurb ?? "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").trim();
      const book = bySlug.get(slug);
      const words = blurb.split(/\s+/).filter(Boolean).length;
      const notes: string[] = [];
      let status: Row["status"] = "ok";
      if (!book) { rows.push({ slug, blurb, tags: [], status: "error", note: "No book with this slug." }); continue; }
      if (!blurb) status = "error", notes.push("Empty blurb.");
      if (blurb.length > 3000) status = "error", notes.push("Longer than the site limit (3000 characters).");
      if (status !== "error" && (words < 90 || words > 330)) status = "warning", notes.push(`${words} words (target 150-250).`);
      if (bad.test(blurb)) status = status === "error" ? "error" : "warning", notes.push("Contains an internal term or placeholder.");
      if (/[#*_`]/.test(blurb)) status = status === "error" ? "error" : "warning", notes.push("Contains markdown characters.");
      const tags = (Array.isArray(item.tags) ? item.tags : []).map((t: unknown) => String(t).trim().slice(0, 30)).filter(Boolean).slice(0, 8);
      rows.push({ slug, title: book.title, blurb, tagline: item.tagline ? String(item.tagline).slice(0, 160) : undefined, tags, notes: item.content_notes ? String(item.content_notes) : undefined,
        suggested: item.suggested_title ? String(item.suggested_title).slice(0, 120) : undefined, repeatOf: item.repeat_of ? String(item.repeat_of) : undefined, status, note: notes.join(" "), old: book.blurb });
    }
  }
  const latest = new Map<string, Row>();
  for (const r of rows) if (r.title) latest.set(r.slug, r);
  const usable = [...latest.values()].filter((r) => r.status !== "error");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.join(os.tmpdir(), `eie-review-import-${stamp}`);
  fs.mkdirSync(outDir, { recursive: true });
  const title = (slug: string) => bySlug.get(slug)?.title ?? `${slug} (not found)`;
  const unknown = groups.flatMap((g) => (g.books ?? []).filter((s: string) => !bySlug.has(s)));
  const suggestions = [...latest.values()].filter((r) => r.suggested);
  fs.writeFileSync(path.join(outDir, "title_suggestions.csv"), ["slug,current_title,suggested_title", ...suggestions.map((r) => [r.slug, r.title, r.suggested].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))].join("\n"));
  fs.writeFileSync(path.join(outDir, "duplicates_report.json"), JSON.stringify({ groups, rejected, notes: duplicateNotes }, null, 1));
  const dupHtml = groups.length ? groups.map((g) => `<article class="${esc(g.confidence ?? "")}"><strong>${esc(g.type ?? "repeat")}</strong> · confidence ${esc(g.confidence ?? "?")}<br>${(g.books ?? []).map((s: string) => `${esc(title(s))} <small>(${esc(s)})</small>${s === g.keep ? " <b>← keep</b>" : ""}`).join("<br>")}<p>${esc(g.reason ?? "")}</p></article>`).join("") : "<p>No repeated books were reported.</p>";
  fs.writeFileSync(path.join(outDir, "review.html"), `<!doctype html><meta charset="utf-8"><title>Book review import</title><style>body{font:15px/1.5 system-ui;margin:1.5rem;max-width:62rem;background:#f4f4f2}article{background:#fff;padding:.8rem 1rem;margin:.7rem 0;border-radius:.4rem;border-left:5px solid #2d7a4f}article.warning,article.medium{border-color:orange}article.error,article.high{border-color:#b00020}small{color:#555}del{color:#777}h2{margin-top:2rem}</style>
<h1>Book review import ${apply ? "(applied)" : "(dry run, nothing changed)"}</h1>
<p>${usable.length} usable blurbs · ${rows.length - usable.length} rejected · ${books.length - latest.size} books without a new blurb · ${groups.length} repeat groups · ${suggestions.length} title suggestions${checkedAll === false ? " · <b>ChatGPT said it did NOT check all books</b>" : ""}.</p>
<h2>Repeated books reported</h2>${dupHtml}${unknown.length ? `<p>Unknown slugs in the repeat report: ${esc(unknown.join(", "))}</p>` : ""}${duplicateNotes ? `<p><i>${esc(duplicateNotes)}</i></p>` : ""}
<h2>Blurbs</h2>${[...latest.values()].map((r) => `<article class="${r.status}"><strong>${esc(r.title ?? r.slug)}</strong> <small>${r.status}${r.note ? " · " + esc(r.note) : ""}</small>${r.tagline ? `<p><i>${esc(r.tagline)}</i></p>` : ""}<p>${esc(r.blurb).replace(/\n/g, "<br>")}</p><small>${r.tags.length ? "Tags: " + esc(r.tags.join(", ")) + " · " : ""}${r.notes ? "Content: " + esc(r.notes) + " · " : ""}${r.suggested ? "Suggested title: <b>" + esc(r.suggested) + "</b> · " : ""}${r.repeatOf ? "Repeat of: <b>" + esc(title(r.repeatOf)) + "</b>" : ""}</small>${r.old ? `<br><small>Current: <del>${esc(r.old.slice(0, 220))}</del></small>` : ""}</article>`).join("")}`);
  console.log(`Read ${rows.length} blurbs: ${rows.filter((r) => r.status === "ok").length} ok, ${rows.filter((r) => r.status === "warning").length} warnings, ${rows.filter((r) => r.status === "error").length} rejected. Repeat groups: ${groups.length}. Title suggestions: ${suggestions.length}.`);
  console.log(`Review page: ${path.join(outDir, "review.html")}`);
  if (!apply) { console.log("Dry run only. Re-run with --apply (and --apply-tags to replace tags) to save the usable blurbs."); await prisma.$disconnect(); return; }
  for (const r of usable) await prisma.fictionBook.update({ where: { slug: r.slug }, data: { blurb: r.blurb, ...(applyTags && r.tags.length ? { tags: r.tags } : {}) } });
  console.log(`Saved ${usable.length} blurbs${applyTags ? " and their tags" : ""}. Repeats and title suggestions were NOT applied; see ${outDir}.`);
  await prisma.$disconnect();
}
main();
