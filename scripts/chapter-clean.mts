// Tidies the chapter list of an imported manuscript so a book reads straight through.
//  1. Overlapping files: the same chapter supplied twice (or three times) is kept once, at its first position (the longest copy wins).
//  2. Title-only stubs: a "CHAPTER 3" line that only introduces "CHAPTER 3 What the Capital Wants" is removed.
//  3. Reference lists: a bare "Chapter 21" holding only scripture references after the real chapter 21 is retitled so the two are not confused.
// Used by bulk-load-books.mts (at load time) and fix-chapter-order.mts (on an existing library).
export type Draft = { title: string; body: string; part?: string | null; wordCount?: number };
export type Change = { kind: "duplicate" | "stub" | "retitled"; title: string; detail: string };

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const words = (d: Draft) => d.wordCount ?? d.body.split(/\s+/).filter(Boolean).length;
const chapterNo = (title: string) => title.trim().match(/^chapter\s+(\d+)\b/i)?.[1];

export function cleanDrafts<T extends Draft>(input: T[], options: { aggressive?: boolean } = {}): { drafts: T[]; changes: Change[] } {
  const changes: Change[] = [];

  // 2. stubs
  let list = input.filter((d, i) => {
    const n = chapterNo(d.title);
    const next = input[i + 1];
    if (n && /^chapter\s+\d+\s*$/i.test(d.title.trim()) && words(d) <= 15 && next && chapterNo(next.title) === n && words(next) > 100) {
      changes.push({ kind: "stub", title: d.title, detail: `title-only line before "${next.title}"` });
      return false;
    }
    return true;
  });

  // 1. duplicates (keep the longest copy at the first position)
  const seen = new Map<string, number>();
  const result: (T | null)[] = [];
  for (const d of list) {
    const key = squash(d.title);
    const start = squash(d.body).slice(0, 240);
    const bare = /^chapter\s+\w+\s*$/i.test(d.title.trim());
    const numberedAndNamed = /^chapter\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b\s*[-–—:.]?\s*\S/i.test(d.title.trim()) && !bare;
    const hit = bare ? undefined : [...seen.entries()].find(([k]) => k.split("|")[0] === key);
    if (hit) {
      const idx = hit[1];
      const old = result[idx]!;
      const lengthRatio = Math.min(words(old), words(d)) / Math.max(words(old), words(d));
      // a much shorter chapter with the same title is a companion notes/references section: keep it, but label it
      if (!options.aggressive && numberedAndNamed && lengthRatio < 0.4) {
        changes.push({ kind: "retitled", title: d.title, detail: "companion notes for the chapter above" });
        seen.set(`${key}|${seen.size}`, result.length);
        result.push({ ...d, title: `Notes — ${d.title}`.slice(0, 160) });
        continue;
      }
      const similar = squash(old.body).slice(0, 240) === start || (numberedAndNamed && lengthRatio > 0.7 && words(d) > 150) || (options.aggressive === true && numberedAndNamed);
      if (similar) {
        if (words(d) > words(old)) result[idx] = { ...d } as T;
        changes.push({ kind: "duplicate", title: d.title, detail: "same chapter supplied again; kept once" });
        continue;
      }
    }
    seen.set(`${key}|${seen.size}`, result.length);
    result.push(d);
  }
  list = result.filter((d): d is T => d !== null);

  // 3. bare "Chapter N" reference lists that repeat an earlier chapter number
  const numbers = new Set<string>();
  list = list.map((d) => {
    const n = chapterNo(d.title);
    if (n && /^chapter\s+\d+\s*$/i.test(d.title.trim()) && numbers.has(n) && words(d) < 200) {
      changes.push({ kind: "retitled", title: d.title, detail: `reference list for chapter ${n}` });
      return { ...d, title: `Scripture references — Chapter ${n}` };
    }
    if (n) numbers.add(n);
    return d;
  });
  return { drafts: list, changes };
}
