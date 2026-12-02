import { describe, expect, it } from "vitest";
import { DEFAULT_GENRES, DEFAULT_TAGS, GENRE_ALIASES, TAG_ALIASES, cleanTerm, resolveGenres, resolveTags, seedRows, termKey, type TermRow } from "./taxonomy";

const terms: TermRow[] = seedRows().map((row) => ({ kind: row.kind, name: row.name, key: row.key, status: row.status, aliasOf: row.aliasOf }));

describe("term cleaning", () => {
  it("makes spelling variants compare equal", () => {
    expect(termKey("Portal fantasy")).toBe(termKey("PORTAL  Fantasy"));
    expect(termKey("Self-Help & Growth")).toBe("self help and growth");
  });

  it("tidies what an author types without changing known capitals", () => {
    expect(cleanTerm("  #found   family ")).toBe("Found Family");
    expect(cleanTerm("LitRPG")).toBe("LitRPG");
    expect(cleanTerm("rise of the empire")).toBe("Rise of the Empire");
    expect(cleanTerm("x".repeat(80)).length).toBeLessThanOrEqual(30);
    expect(cleanTerm("<script>")).not.toContain("<");
  });
});

describe("seed lists", () => {
  it("have no repeated names and no tag that is also a genre", () => {
    const genres = DEFAULT_GENRES.map((g) => termKey(g.name));
    const tags = DEFAULT_TAGS.map((t) => termKey(t.name));
    expect(new Set(genres).size).toBe(genres.length);
    expect(new Set(tags).size).toBe(tags.length);
    expect(tags.filter((t) => genres.includes(t))).toEqual([]);
  });

  it("only point aliases at names that exist", () => {
    const genreNames = new Set(DEFAULT_GENRES.map((g) => g.name));
    const tagNames = new Set(DEFAULT_TAGS.map((t) => t.name));
    for (const [alias, target] of Object.entries(GENRE_ALIASES)) {
      const [main, ...rest] = Array.isArray(target) ? target : [target];
      expect(genreNames.has(main), `${alias} → ${main}`).toBe(true);
      for (const extra of rest) expect(genreNames.has(extra) || tagNames.has(extra), `${alias} → ${extra}`).toBe(true);
    }
    for (const [alias, target] of Object.entries(TAG_ALIASES)) {
      if (target.startsWith("genre:")) expect(genreNames.has(target.slice(6)), `${alias} → ${target}`).toBe(true);
      else expect(tagNames.has(target), `${alias} → ${target}`).toBe(true);
    }
  });
});

describe("resolving what authors choose", () => {
  it("turns spelling variants of a genre into the standard one and drops repeats", () => {
    const result = resolveGenres(terms, "portal fantasy", ["Portal Fantasy", "litrpg", "Epic Fantasy"]);
    expect(result).toEqual({ genre: "Portal Fantasy", genres: ["LitRPG", "Epic Fantasy"], unknown: [] });
  });

  it("allows only two extra genres and reports a name that is not a genre", () => {
    expect(resolveGenres(terms, "Fantasy", ["Romance", "Thriller", "Mystery"]).genres).toHaveLength(2);
    expect(resolveGenres(terms, "Fantasy", ["Banana"]).unknown).toEqual(["Banana"]);
  });

  it("maps tag spellings to one tag and flags tags that are new", () => {
    const { tags, fresh } = resolveTags(terms, ["found family", "Found Family", "sci-fi?", "quantum gravity", "Brand New Idea", "#"]);
    expect(tags).toContain("Found Family");
    expect(tags.filter((tag) => tag === "Found Family")).toHaveLength(1);
    expect(tags).toContain("Quantum Physics");
    expect(fresh).toContain("Brand New Idea");
    expect(tags).not.toContain("");
  });

  it("never returns more than ten tags", () => {
    const many = Array.from({ length: 30 }, (_, index) => `Tag number ${index}`);
    expect(resolveTags(terms, many).tags).toHaveLength(10);
  });
});
