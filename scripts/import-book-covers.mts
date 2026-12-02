// Imports AI-generated book covers (a .zip or a folder of images) into the Books library.
//   node --import tsx scripts/import-book-covers.mts <zip-or-folder> [--manifest books_manifest.json] [--apply] [--allow-remote]
// Default is a DRY RUN: it matches files to books, checks them, converts to web JPEG and writes a contact sheet to review.
// Nothing in the database or in private storage changes unless --apply is given.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import * as prismaPkg from "@prisma/client";
import * as jszipPkg from "jszip";
import * as sharpPkg from "sharp";

const PrismaClient = (prismaPkg as any).PrismaClient ?? (prismaPkg as any).default.PrismaClient;
const JSZip = (jszipPkg as any).default ?? jszipPkg;
const sharp = (sharpPkg as any).default ?? sharpPkg;

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(name);
const option = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const input = argv.find((a) => !a.startsWith("--") && a !== option("--manifest") && a !== option("--out"));
if (!input) throw new Error("Usage: import-book-covers.mts <zip-or-folder> [--manifest file] [--apply] [--allow-remote] [--out dir]");
const apply = flag("--apply");

const dbUrl = new URL(process.env.DATABASE_URL ?? "");
const isLocal = ["localhost", "127.0.0.1"].includes(dbUrl.hostname);
if (!isLocal && !flag("--allow-remote")) throw new Error(`DATABASE_URL points at ${dbUrl.hostname}. Re-run with --allow-remote if that is intended.`);
console.log(`Target database: ${dbUrl.hostname}${dbUrl.pathname}   Mode: ${apply ? "APPLY" : "dry run (no changes)"}`);

type Found = { name: string; bytes: Buffer; date: number };
async function collect(): Promise<{ files: Found[]; manifest?: any[] }> {
  const files: Found[] = [];
  let manifest: any[] | undefined;
  const isImage = (n: string) => /\.(png|jpe?g)$/i.test(n) && !/(^|\/)(__MACOSX|\.)/.test(n);
  if (fs.statSync(input!).isDirectory()) {
    const walk = (dir: string) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (isImage(e.name)) files.push({ name: e.name, bytes: fs.readFileSync(p), date: fs.statSync(p).mtimeMs });
      else if (e.name === "books_manifest.json" && !manifest) manifest = JSON.parse(fs.readFileSync(p, "utf8"));
    } };
    walk(input!);
  } else {
    const zip = await JSZip.loadAsync(fs.readFileSync(input!));
    for (const entry of Object.values(zip.files) as any[]) {
      if (entry.dir) continue;
      const base = path.basename(entry.name);
      if (isImage(entry.name) && !entry.name.includes("__MACOSX")) files.push({ name: base, bytes: await entry.async("nodebuffer"), date: entry.date.getTime() });
      else if (base === "books_manifest.json") manifest = JSON.parse(await entry.async("string"));
    }
  }
  return { files, manifest };
}

const norm = (s: string) => s.toLowerCase().replace(/\.[a-z]+$/, "");
const privateDir = path.resolve(process.env.PRIVATE_UPLOAD_DIR ?? "./storage/private", "fiction");

async function main() {
  const prisma = new PrismaClient();
  const { files, manifest: embedded } = await collect();
  let manifest = embedded;
  const manifestPath = option("--manifest");
  if (manifestPath) manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const idToSlug = new Map<string, string>((manifest ?? []).map((m: any) => [m.id, m.slug]));
  const books = await prisma.fictionBook.findMany({ select: { id: true, slug: true, title: true, coverKey: true } });
  const bySlug = new Map<string, (typeof books)[number]>(books.map((b: any) => [b.slug, b]));
  const slugsLongestFirst = [...bySlug.keys()].sort((a, b) => b.length - a.length);
  console.log(`Found ${files.length} image file(s) and ${books.length} books in the library.`);

  type Row = { file: string; slug?: string; title?: string; status: string; note?: string; inKB: number; outKB?: number; dims?: string; out?: Buffer; thumb?: string; date: number };
  const rows: Row[] = [];
  for (const f of files) {
    const base = norm(f.name);
    let slug = slugsLongestFirst.find((s) => new RegExp(`(^|[^a-z0-9])${s.replace(/[-]/g, "[-_ ]")}($|[^a-z0-9])`).test(base));
    if (!slug) { const id = base.match(/^(\d{3})(?!\d)/)?.[1]; if (id) slug = idToSlug.get(id); }
    const row: Row = { file: f.name, status: "unmatched", inKB: Math.round(f.bytes.length / 1024), date: f.date };
    rows.push(row);
    if (!slug || !bySlug.has(slug)) { row.note = "No book matches this file name (use <id>-<slug>.png)."; continue; }
    row.slug = slug; row.title = bySlug.get(slug)!.title;
    try {
      const sig = f.bytes.subarray(0, 8).toString("hex");
      if (sig !== "89504e470d0a1a0a" && !sig.startsWith("ffd8ff")) throw new Error("Not a real PNG or JPEG file.");
      const meta = await sharp(f.bytes).metadata();
      const w = meta.width ?? 0, h = meta.height ?? 0;
      row.dims = `${w}x${h}`;
      if (w < 512 || h < 700) throw new Error(`Too small (${w}x${h}); at least 512 px wide is needed.`);
      const ratio = w / h;
      row.status = ratio < 0.58 || ratio > 0.78 ? "warning" : "ok";
      if (row.status === "warning") row.note = `Unusual shape ${w}x${h} (expected portrait 2:3); it will be cropped to fit by the site.`;
      let quality = 88, out: Buffer;
      do { out = await sharp(f.bytes).resize({ width: 1024, withoutEnlargement: true }).jpeg({ quality, mozjpeg: true }).toBuffer(); quality -= 6; }
      while (out.length > 2.8 * 1024 * 1024 && quality > 50);
      if (out.length > 3 * 1024 * 1024) throw new Error("Could not compress under the 3 MB cover limit.");
      row.out = out; row.outKB = Math.round(out.length / 1024);
      row.thumb = (await sharp(out).resize({ width: 220 }).jpeg({ quality: 70 }).toBuffer()).toString("base64");
    } catch (error) { row.status = "error"; row.note = error instanceof Error ? error.message : String(error); }
  }

  // one image per book: keep the newest, mark the rest superseded
  const best = new Map<string, Row>();
  for (const r of rows) if (r.slug && r.out) { const cur = best.get(r.slug); if (!cur || r.date > cur.date) best.set(r.slug, r); }
  for (const r of rows) if (r.slug && r.out && best.get(r.slug) !== r) { r.status = "superseded"; r.note = "A newer image for the same book was supplied."; }
  const chosen = [...best.values()];

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.resolve(option("--out") ?? path.join(os.tmpdir(), `eie-cover-import-${stamp}`));
  fs.mkdirSync(outDir, { recursive: true });
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const cards = chosen.sort((a, b) => a.title!.localeCompare(b.title!)).map((r) => `<figure class="${r.status}"><img src="data:image/jpeg;base64,${r.thumb}" alt=""><figcaption><strong>${esc(r.title!)}</strong><br><small>${esc(r.file)} · ${r.dims} · ${r.outKB} KB${r.note ? `<br>${esc(r.note)}` : ""}</small></figcaption></figure>`).join("");
  const others = rows.filter((r) => !chosen.includes(r)).map((r) => `<li class="${r.status}"><b>${r.status}</b>: ${esc(r.file)}${r.title ? ` → ${esc(r.title)}` : ""} ${r.note ? `(${esc(r.note)})` : ""}</li>`).join("");
  const missing = books.filter((b: any) => !best.has(b.slug)).length;
  fs.writeFileSync(path.join(outDir, "cover_import_report.html"), `<!doctype html><meta charset="utf-8"><title>Cover import ${apply ? "(applied)" : "(dry run)"}</title><style>body{font:14px system-ui;margin:1.5rem;background:#f4f4f2}figure{display:inline-block;width:230px;margin:.5rem;vertical-align:top;background:#fff;padding:.5rem;border-radius:.4rem;box-shadow:0 1px 4px #0002}figure.warning{outline:3px solid orange}img{width:100%;aspect-ratio:360/525;object-fit:cover;border-radius:.3rem;display:block}li.error,li.unmatched{color:#a00}</style><h1>Cover import ${apply ? "APPLIED" : "dry run, nothing changed yet"}</h1><p>${chosen.length} covers ready · ${rows.length - chosen.length} files not used · ${missing} books will still have no cover. Check each title is spelled correctly on its image.</p>${cards}<h2>Files not used</h2><ul>${others || "<li>None</li>"}</ul>`);
  fs.writeFileSync(path.join(outDir, "cover_import_report.json"), JSON.stringify(rows.map(({ out, thumb, ...r }) => r), null, 1));
  console.log(`Ready: ${chosen.length} covers (${rows.filter((r) => r.status === "warning").length} warnings). Not used: ${rows.length - chosen.length}. Books without a cover afterwards: ${missing}.`);
  console.log(`Contact sheet: ${path.join(outDir, "cover_import_report.html")}`);

  if (!apply) { console.log("Dry run only. Re-run with --apply to import these covers."); await prisma.$disconnect(); return; }
  fs.mkdirSync(privateDir, { recursive: true });
  let applied = 0;
  for (const r of chosen) {
    const book = bySlug.get(r.slug!)!;
    const key = `${randomUUID()}.jpg`;
    const target = path.join(privateDir, key);
    fs.writeFileSync(target, r.out!);
    try { await prisma.fictionBook.update({ where: { id: book.id }, data: { coverKey: key } }); }
    catch (error) { fs.rmSync(target, { force: true }); throw error; }
    // The cover being replaced is KEPT, not deleted: it moves to a sibling folder and is recorded in originals.json (slug, old file, date).
    if (book.coverKey && /^[\da-f-]{36}\.(?:png|jpg)$/.test(book.coverKey) && book.coverKey !== key) {
      const keep = path.join(privateDir, "..", "fiction-originals");
      fs.mkdirSync(keep, { recursive: true });
      const old = path.join(privateDir, book.coverKey);
      if (fs.existsSync(old)) fs.renameSync(old, path.join(keep, book.coverKey));
      const logPath = path.join(keep, "originals.json");
      const list = fs.existsSync(logPath) ? JSON.parse(fs.readFileSync(logPath, "utf8")) : [];
      list.push({ slug: book.slug, title: book.title, file: book.coverKey, replacedAt: new Date().toISOString() });
      fs.writeFileSync(logPath, JSON.stringify(list, null, 1));
    }
    applied += 1;
  }
  console.log(`Applied ${applied} covers to ${privateDir}`);
  await prisma.$disconnect();
}
main();
