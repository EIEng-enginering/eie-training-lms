// Dry-run analysis of candidate manuscripts with the site's own importer. Writes a summary, never touches a database.
import fs from "node:fs";
import path from "node:path";
import * as manuscript from "./bulk-manuscript.ts";
const analyseManuscript = (manuscript as any).analyseManuscript ?? (manuscript as any).default.analyseManuscript;

const [, , listPath, srcRoot, outPath] = process.argv;
const rels: string[] = JSON.parse(fs.readFileSync(listPath, "utf8"));
const results: Record<string, unknown> = {};
let done = 0;
for (const rel of rels) {
  const abs = path.join(srcRoot, rel);
  try {
    const bytes = fs.readFileSync(abs);
    const file = new File([bytes], path.basename(abs));
    const { drafts, notices } = await analyseManuscript(file);
    const words = drafts.reduce((sum, d) => sum + d.body.trim().split(/\s+/u).filter(Boolean).length, 0);
    results[rel] = {
      ok: true,
      chapters: drafts.length,
      words,
      titles: drafts.slice(0, 4).map((d) => d.title),
      lastTitle: drafts.at(-1)?.title,
      parts: [...new Set(drafts.map((d) => d.part).filter(Boolean))].slice(0, 6),
      opening: drafts[0]?.body.slice(0, 420),
      notices: notices.slice(0, 4),
    };
  } catch (error) {
    results[rel] = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  done += 1;
  if (done % 25 === 0) console.log(done, "of", rels.length);
}
fs.writeFileSync(outPath, JSON.stringify(results, null, 1));
console.log("done", done);
