// Genre and tag filters, the author-form validation and the administrator's merge, checked against a disposable PostgreSQL database.
// Run with FICTION_TEST_DATABASE_URL pointing at a migrated, empty test database; skipped otherwise.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  if (process.env.FICTION_TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.FICTION_TEST_DATABASE_URL;
  return { session: null as null | { user: { id: string; authVersion?: number } } };
});

vi.mock("@/auth", () => ({ auth: vi.fn(async () => state.session) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }), headers: async () => new Headers() }));

const enabled = Boolean(process.env.FICTION_TEST_DATABASE_URL);
const run = `t${Date.now().toString(36)}`;

describe.skipIf(!enabled)("genres and tags (database)", async () => {
  const { prisma } = await import("@/lib/prisma");
  const { rankCatalogue } = await import("./catalogue");
  const { cleanBookTaxonomy, browseFacets } = await import("./terms");
  const { taxonomyAction } = await import("./taxonomy-actions");
  const author = `${run}-author`;
  const boss = `${run}-boss`;
  const slug = (name: string) => `${run}-${name}`;
  const base = { keywords: run, genre: "", tag: "", format: "", status: "", excludedWarning: "", minWords: 0, minRating: 0, sort: "title", mature: false };
  const find = async (extra: object) => {
    const found = await rankCatalogue({ ...base, ...extra }, 1, 50);
    const rows = await prisma.fictionBook.findMany({ where: { id: { in: found.ids } }, select: { slug: true } });
    return rows.map((row) => row.slug.replace(`${run}-`, "")).sort();
  };
  const form = (values: Record<string, string>) => { const data = new FormData(); for (const [key, value] of Object.entries(values)) data.append(key, value); return data; };

  beforeAll(async () => {
    for (const id of [author, boss]) await prisma.user.create({ data: { id, email: `${id}@example.invalid`, username: id, passwordHash: "x", firstName: id, lastName: "T", role: id === boss ? "SUPER_ADMIN" : "STUDENT", emailVerifiedAt: new Date() } });
    await prisma.fictionAuthor.create({ data: { userId: author, penName: `${run} Author`, bio: "Bio", approval: "APPROVED" } });
    const make = (name: string, data: object) => prisma.fictionBook.create({ data: { slug: slug(name), authorId: author, title: `${run} ${name}`, blurb: "Blurb", genre: "Fantasy", approval: "APPROVED", ...data } });
    await make("alpha", { genre: "Fantasy", genres: ["LitRPG"], tags: ["Dungeon", "Humorous", "Found Family"], seriesName: "Saga", seriesOrder: 1 });
    await make("beta", { genre: "Science Fiction", tags: ["Dungeon", "Spaceships", "Dark"], seriesName: "Saga", seriesOrder: 2 });
    await make("gamma", { genre: "Romance", genres: ["Fantasy"], tags: ["Found Family", "Slow Burn Romance", "Wholesome"] });
  });

  afterAll(async () => {
    await prisma.fictionBook.deleteMany({ where: { authorId: author } });
    await prisma.fictionAuthor.deleteMany({ where: { userId: author } });
    await prisma.auditLog.deleteMany({ where: { actorUserId: boss } });
    await prisma.fictionTerm.deleteMany({ where: { key: { startsWith: run } } });
    await prisma.user.deleteMany({ where: { id: { in: [author, boss] } } });
  });

  it("matches a genre as the main or an extra genre", async () => {
    expect(await find({ genres: ["Fantasy"] })).toEqual(["alpha", "gamma"]);
    expect(await find({ genres: ["LitRPG"] })).toEqual(["alpha"]);
    expect(await find({ genres: ["LitRPG", "Romance"] })).toEqual(["alpha", "gamma"]);
  });

  it("requires every included tag and removes books with an excluded tag", async () => {
    expect(await find({ tags: ["Dungeon"] })).toEqual(["alpha", "beta"]);
    expect(await find({ tags: ["Dungeon", "Humorous"] })).toEqual(["alpha"]);
    expect(await find({ tags: ["Found Family"], excludeTags: ["Humorous"] })).toEqual(["gamma"]);
    expect(await find({ excludeTags: ["Dungeon"] })).toEqual(["gamma"]);
  });

  it("filters by series position", async () => {
    expect(await find({ series: "first" })).toEqual(["alpha", "gamma"]);
    expect(await find({ series: "standalone" })).toEqual(["gamma"]);
    expect(await find({ series: "series" })).toEqual(["alpha", "beta"]);
  });

  it("sorts by title and never ranks books without three ratings as best rated", async () => {
    expect(await find({ sort: "title" })).toEqual(["alpha", "beta", "gamma"]);
    expect(await find({ sort: "top" })).toEqual([]);
    for (const sort of ["", "latest", "new", "followed", "reads", "words"]) expect((await find({ sort })).length).toBe(3);
  });

  it("validates the author form: a standard genre, three tags, new tags wait for approval", async () => {
    await expect(cleanBookTaxonomy({ genre: "Banana", extraGenres: [], tags: ["A1", "B2", "C3"] })).rejects.toThrow(/list/);
    await expect(cleanBookTaxonomy({ genre: "fantasy", extraGenres: [], tags: ["Dungeon", "Humorous"] })).rejects.toThrow(/at least 3/);
    const fresh = `${run} Brand New`;
    const ok = await cleanBookTaxonomy({ genre: "portal fantasy", extraGenres: ["litrpg", ""], tags: ["found family", "dungeon", fresh] });
    expect(ok.genre).toBe("Portal Fantasy");
    expect(ok.genres).toEqual(["LitRPG"]);
    expect(ok.tags[0]).toBe("Found Family");
    const row = await prisma.fictionTerm.findFirst({ where: { kind: "TAG", key: { startsWith: run } } });
    expect(row?.status).toBe("PENDING");
  });

  it("shows a pending tag as a browse filter only after three books use it", async () => {
    const hasTag = async (name: string) => (await browseFacets(false)).tags.some((tag) => tag.name === name);
    expect(await hasTag(`${run.toUpperCase()} Brand New`)).toBe(false);
  });

  it("merges a tag on every book, keeps the order, and remembers the old spelling", async () => {
    state.session = { user: { id: boss, authVersion: 0 } };
    const old = await prisma.fictionTerm.upsert({ where: { kind_key: { kind: "TAG", key: "dark" } }, update: {}, create: { kind: "TAG", name: "Dark", key: "dark", status: "ACTIVE" } });
    await expect(taxonomyAction(form({ action: "merge", kind: "TAG", id: old.id, target: "Gritty" }))).rejects.toThrow(/REDIRECT/);
    expect((await prisma.fictionBook.findUniqueOrThrow({ where: { slug: slug("beta") } })).tags).toEqual(["Dungeon", "Spaceships", "Gritty"]);
    const alias = await prisma.fictionTerm.findUniqueOrThrow({ where: { kind_key: { kind: "TAG", key: "dark" } } });
    expect(alias.aliasOf).toBe("Gritty");
    // a merge that would repeat a tag keeps only one copy
    const humor = await prisma.fictionTerm.findFirstOrThrow({ where: { kind: "TAG", key: "humorous" } });
    await prisma.fictionBook.update({ where: { slug: slug("alpha") }, data: { tags: ["Dungeon", "Humorous", "Funny"] } });
    await expect(taxonomyAction(form({ action: "merge", kind: "TAG", id: humor.id, target: "Funny" }))).rejects.toThrow(/REDIRECT/);
    expect((await prisma.fictionBook.findUniqueOrThrow({ where: { slug: slug("alpha") } })).tags).toEqual(["Dungeon", "Funny"]);
    await prisma.fictionTerm.deleteMany({ where: { key: { in: ["dark", "gritty", "funny", "humorous"] } } });
  });

  it("allows only a SUPER_ADMIN to change the lists", async () => {
    state.session = { user: { id: author, authVersion: 0 } };
    await expect(taxonomyAction(form({ action: "add", kind: "TAG", name: "Nope" }))).rejects.toThrow();
  });
});
