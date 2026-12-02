// Hidden (invitation-only) books and the monitoring screen, checked against a disposable PostgreSQL database.
// Run with FICTION_TEST_DATABASE_URL pointing at a migrated, empty test database; skipped otherwise.
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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
  headers: async () => new Headers({ "user-agent": "Mozilla/5.0 test reader", "x-forwarded-for": "203.0.113.9" }),
}));

const enabled = Boolean(process.env.FICTION_TEST_DATABASE_URL);
const run = `v${Date.now().toString(36)}`;

describe.skipIf(!enabled)("hidden books and monitoring (database)", async () => {
  const { prisma } = await import("@/lib/prisma");
  const { accessibleBook, publicBook } = await import("./access");
  const { rankCatalogue } = await import("./catalogue");
  const { bulkBookAction } = await import("./monitor-actions");
  const { monitorRows, monitorCsv, recordRead } = await import("./monitor");
  const { GET } = await import("@/app/api/fiction/[slug]/[asset]/route");
  const ids = { author: `${run}-author`, invited: `${run}-invited`, stranger: `${run}-stranger`, unverified: `${run}-unverified`, admin: `${run}-admin`, boss: `${run}-boss` };
  const slugs = { secret: `${run}-secret`, open: `${run}-open` };
  const emails = { invited: `${run}-invited@example.invalid`, unverified: `${run}-unverified@example.invalid` };
  const books: Record<string, string> = {};
  let storage = "";
  const as = (user: keyof typeof ids | null) => { state.session = user ? { user: { id: ids[user], authVersion: 0 } } : null; };
  const form = (values: Record<string, string | string[]>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(values)) for (const item of [value].flat()) data.append(key, item);
    return data;
  };
  const cover = (slug: string) => GET(new Request(`http://local/api/fiction/${slug}/cover`), { params: Promise.resolve({ slug, asset: "cover" }) });
  const search = (keywords: string) => rankCatalogue({ keywords, genre: "", tag: "", format: "", status: "", excludedWarning: "", minWords: 0, minRating: 0, sort: "latest", mature: false }, 1, 20);

  beforeAll(async () => {
    storage = await mkdtemp(path.join(os.tmpdir(), "fiction-visibility-"));
    process.env.PRIVATE_UPLOAD_DIR = storage;
    await mkdir(path.join(storage, "fiction"), { recursive: true });
    const key = "00000000-0000-4000-8000-000000000001.png";
    await writeFile(path.join(storage, "fiction", key), Buffer.from("89504e470d0a1a0a", "hex"));
    for (const [name, id] of Object.entries(ids)) {
      await prisma.user.create({ data: {
        id, email: `${id}@example.invalid`, username: id, passwordHash: "not-a-real-hash", firstName: name, lastName: "Test",
        role: name === "boss" ? "SUPER_ADMIN" : name === "admin" ? "ADMIN" : "STUDENT", emailVerifiedAt: name === "unverified" ? null : new Date(),
      } });
    }
    await prisma.fictionAuthor.create({ data: { userId: ids.author, penName: `${run} Author`, bio: "Bio", approval: "APPROVED" } });
    for (const slug of Object.values(slugs)) {
      const book = await prisma.fictionBook.create({ data: { slug, authorId: ids.author, title: `Title ${slug}`, blurb: "Blurb", genre: "Fantasy", approval: "APPROVED", coverKey: key } });
      books[slug] = book.id;
      await prisma.fictionChapter.create({ data: { bookId: book.id, position: 1, title: "One", body: "Words here.", releaseAt: new Date(Date.now() - 1000), wordCount: 2 } });
    }
  });

  afterAll(async () => {
    await prisma.fictionBook.deleteMany({ where: { slug: { in: Object.values(slugs) } } });
    await prisma.fictionAuthor.deleteMany({ where: { userId: ids.author } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
    await rm(storage, { recursive: true, force: true });
    await prisma.$disconnect();
  });

  it("lets only the super admin hide books and manage invitations", async () => {
    for (const user of [null, "stranger", "admin"] as const) {
      as(user);
      await expect(bulkBookAction(form({ action: "hide", ids: books[slugs.secret] }))).rejects.toThrow(/REDIRECT/);
    }
    expect((await prisma.fictionBook.findUniqueOrThrow({ where: { id: books[slugs.secret] } })).visibility).toBe("PUBLIC");
    as("boss");
    await expect(bulkBookAction(form({ action: "hide", ids: books[slugs.secret] }))).rejects.toThrow(/REDIRECT .*notice=/);
    expect((await prisma.fictionBook.findUniqueOrThrow({ where: { id: books[slugs.secret] } })).visibility).toBe("INVITE_ONLY");
    await expect(bulkBookAction(form({ action: "invite", ids: books[slugs.secret], emails: `${emails.invited.toUpperCase()}, not-an-email, ${emails.unverified}` }))).rejects.toThrow(/REDIRECT/);
    const invites = await prisma.fictionBookInvite.findMany({ where: { bookId: books[slugs.secret] }, orderBy: { email: "asc" } });
    expect(invites.map((invite) => invite.email)).toEqual([emails.invited, emails.unverified].sort());
    expect(await prisma.auditLog.count({ where: { action: "FICTION_VISIBILITY_HIDE", entityId: books[slugs.secret] } })).toBe(1);
  });

  it("shows a hidden book only to invited verified readers and administrators", async () => {
    as(null);
    expect(await accessibleBook(slugs.secret)).toBeNull();
    expect((await accessibleBook(slugs.open))?.slug).toBe(slugs.open);
    as("stranger");
    expect(await accessibleBook(slugs.secret)).toBeNull();
    as("unverified"); // invited address, but the email is not verified
    expect(await accessibleBook(slugs.secret)).toBeNull();
    as("invited");
    expect((await accessibleBook(slugs.secret))?.slug).toBe(slugs.secret);
    as("admin");
    expect((await accessibleBook(slugs.secret))?.slug).toBe(slugs.secret);
    as("boss");
    expect((await accessibleBook(slugs.secret))?.slug).toBe(slugs.secret);
  });

  it("keeps hidden books out of public lists, search and cover downloads", async () => {
    expect(publicBook.visibility).toBe("PUBLIC");
    as("stranger");
    const found = await search(run);
    const slugsFound = (await prisma.fictionBook.findMany({ where: { id: { in: found.ids } }, select: { slug: true } })).map((row) => row.slug);
    expect(slugsFound).toContain(slugs.open);
    expect(slugsFound).not.toContain(slugs.secret);
    expect((await cover(slugs.secret)).status).toBe(404);
    expect((await cover(slugs.open)).status).toBe(200);
    as("invited");
    expect((await cover(slugs.secret)).status).toBe(200);
  });

  it("stops access when an invitation is removed or the book is made public again", async () => {
    as("boss");
    await expect(bulkBookAction(form({ action: "revoke", ids: books[slugs.secret], emails: emails.invited }))).rejects.toThrow(/REDIRECT/);
    as("invited");
    expect(await accessibleBook(slugs.secret)).toBeNull();
    as("boss");
    await expect(bulkBookAction(form({ action: "invite", ids: books[slugs.secret], emails: emails.invited }))).rejects.toThrow(/REDIRECT/);
    as("invited");
    expect((await accessibleBook(slugs.secret))?.slug).toBe(slugs.secret);
    as("boss");
    await expect(bulkBookAction(form({ action: "revoke-all", ids: books[slugs.secret] }))).rejects.toThrow(/REDIRECT/);
    as("invited");
    expect(await accessibleBook(slugs.secret)).toBeNull();
    as("boss");
    await expect(bulkBookAction(form({ action: "unhide", ids: books[slugs.secret] }))).rejects.toThrow(/REDIRECT/);
    as("stranger");
    expect((await accessibleBook(slugs.secret))?.slug).toBe(slugs.secret);
  });

  it("counts one read per reader, chapter and day and reports activity", async () => {
    await recordRead(books[slugs.open], 1, ids.invited);
    await recordRead(books[slugs.open], 1, ids.invited);
    await recordRead(books[slugs.open], 1, undefined);
    await prisma.fictionShelf.create({ data: { userId: ids.invited, bookId: books[slugs.open], saved: true, following: true } });
    await prisma.fictionReview.create({ data: { userId: ids.invited, bookId: books[slugs.open], overall: 4, story: 4, style: 4, grammar: 4, characters: 4, body: "Good." } });
    const rows = await monitorRows({ q: run, vis: "all", sort: "reads30" });
    const open = rows.find((row) => row.slug === slugs.open)!;
    expect(open).toMatchObject({ reads7: 2, reads30: 2, readsAll: 2, readers30: 2, library: 1, followers: 1, reviews: 1, hidden: false });
    expect(open.rating).toBe(4);
    expect(rows[0].slug).toBe(slugs.open);
    const csv = monitorCsv(rows);
    expect(csv.startsWith('"Title","Pen name"')).toBe(true);
    expect(csv).toContain(`Title ${slugs.open}`);
    const hiddenOnly = await monitorRows({ q: run, vis: "hidden", sort: "title" });
    expect(hiddenOnly).toEqual([]);
  });
});
