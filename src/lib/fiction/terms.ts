import { prisma } from "@/lib/prisma";
import { MAX_TAGS, MIN_TAGS, TAG_FILTER_THRESHOLD, resolveGenres, resolveTags, seedRows, termKey, type TermKind, type TermRow } from "./taxonomy";

/** Seeds the default genre, tag and alias rows the first time the lists are used. Safe to call on every request. */
let seeded = false;
export async function ensureTerms() {
  if (seeded) return;
  if ((await prisma.fictionTerm.count()) === 0) {
    await prisma.fictionTerm.createMany({ data: seedRows().map((row) => ({ ...row })), skipDuplicates: true });
  }
  seeded = true;
}

export async function loadTerms(): Promise<TermRow[]> {
  await ensureTerms();
  return prisma.fictionTerm.findMany({ select: { kind: true, name: true, key: true, status: true, aliasOf: true } });
}

/** The lists shown in the author form: standard genres and tags only (not aliases), grouped. */
export async function pickerLists() {
  await ensureTerms();
  const rows = await prisma.fictionTerm.findMany({ where: { aliasOf: null, status: "ACTIVE" }, orderBy: [{ group: "asc" }, { name: "asc" }], select: { kind: true, name: true, group: true } });
  const group = (kind: TermKind) => {
    const map = new Map<string, string[]>();
    for (const row of rows) if (row.kind === kind) {
      const name = row.group ?? "Other";
      map.set(name, [...(map.get(name) ?? []), row.name]);
    }
    return [...map.entries()].map(([name, items]) => ({ name, items }));
  };
  return { genres: group("GENRE"), tags: group("TAG") };
}

/** Validates what an author submitted. Throws a readable message; adds a PENDING row for each brand-new tag. */
export async function cleanBookTaxonomy(input: { genre: string; extraGenres: string[]; tags: string[] }) {
  const terms = await loadTerms();
  const picked = resolveGenres(terms, input.genre, input.extraGenres);
  if (!picked.genre) throw new Error("Choose a main genre from the list.");
  if (picked.unknown.length) throw new Error(`Choose genres from the list (not recognised: ${picked.unknown.join(", ")}).`);
  const { tags, fresh } = resolveTags(terms, input.tags);
  if (tags.length < MIN_TAGS) throw new Error(`Add at least ${MIN_TAGS} tags (up to ${MAX_TAGS}).`);
  if (fresh.length) {
    await prisma.fictionTerm.createMany({ data: fresh.map((name) => ({ kind: "TAG" as const, name, key: termKey(name), status: "PENDING" as const, group: null })), skipDuplicates: true });
  }
  return { genre: picked.genre, genres: picked.genres, tags };
}

/** Filter lists for the browse page: genres with live book counts, and the tags readers can filter by. */
export async function browseFacets(mature: boolean) {
  await ensureTerms();
  const matureClause = mature ? "" : "AND NOT b.mature";
  const base = `FROM "FictionBook" b JOIN "FictionAuthor" a ON a."userId" = b."authorId" JOIN "User" u ON u.id = a."userId"
    WHERE b.approval = 'APPROVED' AND b.visibility = 'PUBLIC' AND a.approval = 'APPROVED' AND u."accountStatus" = 'ACTIVE' ${matureClause}`;
  const genreRows = await prisma.$queryRawUnsafe<{ name: string; count: bigint }[]>(`SELECT g AS name, COUNT(*) AS count FROM (SELECT b.genre AS g ${base} UNION ALL SELECT unnest(b.genres) ${base}) x GROUP BY g ORDER BY count DESC, g ASC`);
  const tagRows = await prisma.$queryRawUnsafe<{ name: string; count: bigint }[]>(`SELECT t AS name, COUNT(*) AS count FROM (SELECT unnest(b.tags) AS t ${base}) x GROUP BY t ORDER BY count DESC, t ASC`);
  const terms = await prisma.fictionTerm.findMany({ where: { kind: "TAG" }, select: { name: true, group: true, status: true, aliasOf: true } });
  const info = new Map(terms.filter((term) => !term.aliasOf).map((term) => [term.name, term]));
  const genres = genreRows.map((row) => ({ name: row.name, count: Number(row.count) }));
  const tags = tagRows.flatMap((row) => {
    const term = info.get(row.name);
    const count = Number(row.count);
    if (term?.status === "HIDDEN") return [];
    if (term?.status !== "ACTIVE" && count < TAG_FILTER_THRESHOLD) return [];
    return [{ name: row.name, count, group: term?.group ?? "Other" }];
  });
  return { genres, tags };
}
