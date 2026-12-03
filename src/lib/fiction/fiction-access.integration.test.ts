// Server-side authorisation checks against a disposable PostgreSQL database.
// Run with FICTION_TEST_DATABASE_URL pointing at a migrated, empty test database; skipped otherwise.
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  if (process.env.FICTION_TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.FICTION_TEST_DATABASE_URL;
  return { session: null as null | { user: { id: string; authVersion?: number } }, cookies: new Map<string, string>() };
});

vi.mock("@/auth", () => ({ auth: vi.fn(async () => state.session) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => state.cookies.has(name) ? { name, value: state.cookies.get(name) } : undefined,
    set: (name: string, value: string) => { state.cookies.set(name, value); },
  }),
}));

const enabled = Boolean(process.env.FICTION_TEST_DATABASE_URL);
const run = `t${Date.now().toString(36)}`;

describe.skipIf(!enabled)("fiction server-side authorisation (database)", async () => {
  const { prisma } = await import("@/lib/prisma");
  const actions = await import("./actions");
  const { rankCatalogue } = await import("./catalogue");
  const { chapterAlerts, unreadAlertCount } = await import("./alerts");
  const { GET } = await import("@/app/api/fiction/[slug]/[asset]/route");
  const ids = { reader: `${run}-reader`, author: `${run}-author`, other: `${run}-other`, admin: `${run}-admin`, pending: `${run}-pending` };
  const slugs = { open: `${run}-open`, mature: `${run}-mature`, draft: `${run}-draft`, paid: `${run}-paid`, pendingAuthor: `${run}-pending-author` };
  const books: Record<string, string> = {};
  let storage = "";
  const day = 86_400_000;

  const as = (user: keyof typeof ids | null, authVersion = 0) => {
    state.session = user ? { user: { id: ids[user], authVersion } } : null;
  };
  const download = (slug: string, asset = "epub") => GET(new Request(`http://local/api/fiction/${slug}/${asset}`), { params: Promise.resolve({ slug, asset }) });
  const form = (values: Record<string, string | string[]>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(values)) for (const item of [value].flat()) data.append(key, item);
    return data;
  };
  const commerce = (values: Partial<Record<"salesEnabled" | "chapterLocksEnabled" | "creditSalesEnabled" | "bookSalesEnabled", boolean>>) =>
    prisma.fictionCommerce.upsert({ where: { id: "fiction" }, create: { id: "fiction", ...values }, update: { salesEnabled: false, chapterLocksEnabled: false, creditSalesEnabled: false, bookSalesEnabled: false, ...values } });

  beforeAll(async () => {
    storage = await mkdtemp(path.join(os.tmpdir(), "fiction-access-"));
    process.env.PRIVATE_UPLOAD_DIR = storage;
    await mkdir(path.join(storage, "fiction"), { recursive: true });
    for (const [key, id] of Object.entries(ids)) {
      await prisma.user.create({ data: { id, email: `${id}@example.invalid`, username: id, passwordHash: "not-a-real-hash", firstName: key, lastName: "Test", role: key === "admin" ? "ADMIN" : "STUDENT" } });
    }
    await prisma.fictionAuthor.create({ data: { userId: ids.author, penName: `${run} Author`, bio: "Bio", approval: "APPROVED" } });
    await prisma.fictionAuthor.create({ data: { userId: ids.other, penName: `${run} Other`, bio: "Bio", approval: "APPROVED" } });
    await prisma.fictionAuthor.create({ data: { userId: ids.pending, penName: `${run} Pending`, bio: "Bio", approval: "PENDING" } });
    const make = async (slug: string, authorId: string, extra: object) => {
      const book = await prisma.fictionBook.create({ data: { slug, authorId, title: `Title ${slug}`, blurb: `Blurb ${slug}`, genre: "Fantasy", approval: "APPROVED", ebook: true, ...extra } });
      books[slug] = book.id;
      const key = `${crypto.randomUUID()}.epub`;
      await writeFile(path.join(storage, "fiction", key), "epub bytes");
      await prisma.fictionEdition.create({ data: { bookId: book.id, format: "epub", storageKey: key } });
      return book;
    };
    await make(slugs.open, ids.author, {});
    await make(slugs.mature, ids.author, { mature: true });
    await make(slugs.draft, ids.author, { approval: "PENDING" });
    await make(slugs.paid, ids.author, { firstPaidChapter: 2, chapterCredits: 5 });
    await make(slugs.pendingAuthor, ids.pending, {});
    const now = Date.now();
    for (const slug of [slugs.open, slugs.paid, slugs.draft, slugs.pendingAuthor]) {
      await prisma.fictionChapter.createMany({ data: [
        { bookId: books[slug], position: 1, title: "Released", body: `${slug} released text`, releaseAt: new Date(now - day), wordCount: 3 },
        { bookId: books[slug], position: 2, title: "Second", body: `${slug} second text`, releaseAt: new Date(now - day / 2), wordCount: 3 },
        { bookId: books[slug], position: 3, title: "Scheduled", body: `${slug} scheduled text`, releaseAt: new Date(now + 7 * day), wordCount: 3 },
        { bookId: books[slug], position: 4, title: "Draft", body: `${slug} draft text`, wordCount: 3 },
        { bookId: books[slug], position: 5, title: "Hidden", body: `${slug} hidden text`, releaseAt: new Date(now - day), hidden: true, wordCount: 3 },
      ] });
    }
    await prisma.fictionShelf.create({ data: { userId: ids.reader, bookId: books[slugs.open], following: true, followedAt: new Date(now - 2 * day) } });
    await prisma.fictionShelf.create({ data: { userId: ids.reader, bookId: books[slugs.draft], following: true, followedAt: new Date(now - 2 * day) } });
  });

  beforeEach(async () => {
    state.cookies.clear();
    as(null);
    await commerce({});
  });

  afterAll(async () => {
    await prisma.fictionBook.deleteMany({ where: { id: { in: Object.values(books) } } });
    await prisma.auditLog.deleteMany({ where: { actorUserId: { in: Object.values(ids) } } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
    await prisma.$disconnect();
    await rm(storage, { recursive: true, force: true });
  });

  it("serves e-book files only to signed-in, active readers of public titles", async () => {
    expect((await download(slugs.open)).status).toBe(401);
    as("reader");
    expect((await download(slugs.open)).status).toBe(200);
    expect((await download(slugs.draft)).status).toBe(404);
    expect((await download(slugs.pendingAuthor)).status).toBe(404);
    expect((await download(slugs.mature)).status).toBe(404);
    state.cookies.set("eie-fiction-adult", "confirmed");
    expect((await download(slugs.mature)).status).toBe(200);
    expect((await download(slugs.open, "../../.env")).status).toBe(404);
  });

  it("rejects stale and suspended sessions", async () => {
    as("reader", 7);
    expect((await download(slugs.open)).status).toBe(401);
    await prisma.user.update({ where: { id: ids.reader }, data: { accountStatus: "SUSPENDED" } });
    try {
      as("reader");
      expect((await download(slugs.open)).status).toBe(401);
      await expect(actions.toggleShelf(slugs.open, "saved")).rejects.toThrow("REDIRECT /login");
    } finally {
      await prisma.user.update({ where: { id: ids.reader }, data: { accountStatus: "ACTIVE" } });
    }
  });

  it("restricts complete editions while paid chapters are locked, and releases them to owners", async () => {
    as("reader");
    expect((await download(slugs.paid)).status).toBe(200);
    await commerce({ salesEnabled: true, chapterLocksEnabled: true });
    expect((await download(slugs.paid)).status).toBe(403);
    expect((await download(slugs.open)).status).toBe(200);
    await prisma.fictionBookAccess.create({ data: { sourceItemId: `${run}-item`, userId: ids.reader, bookId: books[slugs.paid] } });
    expect((await download(slugs.paid)).status).toBe(200);
    await prisma.fictionBookAccess.update({ where: { sourceItemId: `${run}-item` }, data: { revokedAt: new Date() } });
    expect((await download(slugs.paid)).status).toBe(403);
  });

  it("refuses progress and comments on scheduled, draft, hidden and locked chapters", async () => {
    as("reader");
    await actions.saveProgress(slugs.open, 2, 400);
    expect(await prisma.fictionShelf.findUnique({ where: { userId_bookId: { userId: ids.reader, bookId: books[slugs.open] } } })).toMatchObject({ lastPosition: 2, lastOffset: 400 });
    for (const position of [3, 4, 5]) await expect(actions.saveProgress(slugs.open, position, 0)).rejects.toThrow("NOT_FOUND");
    await expect(actions.saveProgress(slugs.draft, 1)).rejects.toThrow("NOT_FOUND");
    await actions.saveProgress(slugs.open, 1, 99_999);
    expect((await prisma.fictionShelf.findUnique({ where: { userId_bookId: { userId: ids.reader, bookId: books[slugs.open] } } }))?.lastOffset).toBe(1000);
    await commerce({ salesEnabled: true, chapterLocksEnabled: true });
    await expect(actions.postComment(slugs.paid, 2, form({ comment: "hello" }))).rejects.toThrow("NOT_FOUND");
    await actions.postComment(slugs.paid, 1, form({ comment: "free chapter comment" }));
    await commerce({});
    await actions.postComment(slugs.paid, 2, form({ comment: "unlocked once locks are off" }));
    expect(await prisma.fictionComment.count({ where: { userId: ids.reader } })).toBe(2);
  });

  it("keeps unapproved, unreleased and 18+ titles out of the catalogue and alerts", async () => {
    const filter = { keywords: run, genre: "", tag: "", format: "", status: "", excludedWarning: "", minWords: 0, minRating: 0, sort: "latest", mature: false };
    const general = await rankCatalogue(filter, 1, 50);
    expect(general.ids.sort()).toEqual([books[slugs.open], books[slugs.paid]].sort());
    const adult = await rankCatalogue({ ...filter, mature: true }, 1, 50);
    expect(adult.ids.sort()).toEqual([books[slugs.open], books[slugs.paid], books[slugs.mature]].sort());
    const alerts = await chapterAlerts(ids.reader, false, 1, 50);
    expect(alerts.map(({ position }) => position).sort()).toEqual([1, 2]);
    expect(alerts.every(({ slug }) => slug === slugs.open)).toBe(true);
    expect(await unreadAlertCount(ids.reader, false)).toBe(2);
    as("reader");
    await actions.markAlertsRead();
    expect(await unreadAlertCount(ids.reader, false)).toBe(0);
  });

  it("limits author tools to the owning approved author", async () => {
    as("other");
    await expect(actions.addChapter(books[slugs.open], form({ title: "Intrusion", body: "Not mine" }))).rejects.toThrow("NOT_FOUND");
    await expect(actions.scheduleChapters(books[slugs.open], form({ release: "now", chapter: "x" }))).rejects.toThrow("NOT_FOUND");
    await expect(actions.deleteDraftChapter(books[slugs.open], "x")).rejects.toThrow("NOT_FOUND");
    await expect(actions.confirmImport(books[slugs.open], "x")).rejects.toThrow("NOT_FOUND");
    as("pending");
    await expect(actions.addChapter(books[slugs.pendingAuthor], form({ title: "Early", body: "Pending author" }))).rejects.toThrow("NOT_FOUND");
    as("reader");
    await expect(actions.moderateFiction("book", books[slugs.draft], form({ decision: "APPROVED" }))).rejects.toThrow("REDIRECT /dashboard");
    as("author");
    await expect(actions.moderateFiction("book", books[slugs.draft], form({ decision: "APPROVED" }))).rejects.toThrow("REDIRECT /dashboard");
    expect((await prisma.fictionBook.findUnique({ where: { id: books[slugs.draft] } }))?.approval).toBe("PENDING");
  });

  it("deletes only unreleased drafts and returns only future releases to draft", async () => {
    as("author");
    const chapters = await prisma.fictionChapter.findMany({ where: { bookId: books[slugs.open] }, orderBy: { position: "asc" } });
    await actions.deleteDraftChapter(books[slugs.open], chapters[0].id);
    await actions.deleteDraftChapter(books[slugs.open], chapters[4].id);
    expect(await prisma.fictionChapter.count({ where: { id: { in: [chapters[0].id, chapters[4].id] } } })).toBe(2);
    await actions.scheduleChapters(books[slugs.open], form({ release: "draft", chapter: [chapters[0].id, chapters[2].id] }));
    const after = await prisma.fictionChapter.findMany({ where: { id: { in: [chapters[0].id, chapters[2].id] } }, orderBy: { position: "asc" } });
    expect(after[0].releaseAt).not.toBeNull();
    expect(after[1].releaseAt).toBeNull();
    await actions.deleteDraftChapter(books[slugs.open], chapters[2].id);
    expect(await prisma.fictionChapter.count({ where: { id: chapters[2].id } })).toBe(0);
  });

  it("records moderator notes and takes non-approved titles out of the featured list", async () => {
    as("admin");
    await prisma.fictionBook.update({ where: { id: books[slugs.open] }, data: { featured: true } });
    await actions.moderateFiction("book", books[slugs.open], form({ decision: "REJECTED", note: "Please add content warnings." }));
    const book = await prisma.fictionBook.findUnique({ where: { id: books[slugs.open] } });
    expect(book).toMatchObject({ approval: "REJECTED", featured: false, reviewNote: "Please add content warnings." });
    as("reader");
    expect((await download(slugs.open)).status).toBe(404);
    as("admin");
    await actions.moderateFiction("book", books[slugs.open], form({ decision: "APPROVED" }));
    expect((await prisma.fictionBook.findUnique({ where: { id: books[slugs.open] } }))?.reviewNote).toBeNull();
  });
});
