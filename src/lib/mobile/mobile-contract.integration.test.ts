// Contract test: every operation in docs/mobile-api/spec/openapi_mobile_v1.yaml is called for real and its answer is validated against the spec.
// Also checks the spec's sample responses against the same schemas and that real answers carry the same keys.
// Run with FICTION_TEST_DATABASE_URL pointing at a migrated, empty test database; skipped otherwise.
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Ajv from "ajv";
import yaml from "js-yaml";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  if (process.env.FICTION_TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.FICTION_TEST_DATABASE_URL;
  process.env.MOBILE_JWT_SECRET = "contract-secret-contract-secret-0123456789ab";
  return { mails: [] as { kind: string; token: string }[] };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));
vi.mock("@/lib/email", () => ({
  sendVerificationEmail: vi.fn(async (_to: string, token: string) => { state.mails.push({ kind: "verify", token }); }),
  sendPasswordResetEmail: vi.fn(async (_to: string, token: string) => { state.mails.push({ kind: "reset", token }); }),
}));

const enabled = Boolean(process.env.FICTION_TEST_DATABASE_URL);
const run = `c${Date.now().toString(36)}`;
const day = 86_400_000;
const specDir = path.resolve(__dirname, "../../../docs/mobile-api/spec");

type Handler = (req: Request, args: { params: Promise<never> }) => Promise<Response>;
type Operation = { responses: Record<string, { $ref?: string; content?: { "application/json"?: { schema: unknown } } }> };

describe.skipIf(!enabled)("mobile API v1 matches the OpenAPI contract", async () => {
  const { prisma } = await import("@/lib/prisma");
  const { hashPassword } = await import("@/lib/passwords");
  const spec = yaml.load(await readFile(path.join(specDir, "openapi_mobile_v1.yaml"), "utf8")) as { paths: Record<string, Record<string, Operation & { operationId: string }>>; components: unknown };
  const operations = new Map<string, Operation>();
  for (const methods of Object.values(spec.paths)) for (const op of Object.values(methods)) operations.set(op.operationId, op);

  const ajv = new Ajv({ nullable: true, allErrors: true, unknownFormats: "ignore", extendRefs: true } as never);
  const validators = new Map<string, ReturnType<typeof ajv.compile>>();
  const validatorFor = (ref: string) => {
    let validate = validators.get(ref);
    if (!validate) { validate = ajv.compile({ $ref: ref, components: spec.components } as never); validators.set(ref, validate); }
    return validate;
  };
  const schemaRefOf = (op: Operation, status: number) => {
    const response = op.responses[String(status)];
    if (!response) return null;
    if (response.$ref) return "#/components/schemas/ErrorBody";
    const schema = response.content?.["application/json"]?.schema as { $ref?: string } | undefined;
    return schema?.$ref ?? null;
  };

  const covered = new Set<string>();
  const bodies = new Map<string, unknown>();
  const check = (opId: string, status: number, data: unknown) => {
    const op = operations.get(opId);
    expect(op, `operation ${opId} exists in the spec`).toBeTruthy();
    if (status >= 400) {
      const validate = validatorFor("#/components/schemas/ErrorBody");
      expect(validate(data), JSON.stringify(validate.errors)).toBe(true);
      return;
    }
    const known = op!.responses[String(status)];
    expect(known, `${opId} answered ${status}, which the spec does not list`).toBeTruthy();
    const ref = schemaRefOf(op!, status);
    if (ref) {
      const validate = validatorFor(ref);
      expect(validate(data), `${opId} ${status}: ${JSON.stringify(validate.errors?.slice(0, 3))}`).toBe(true);
      bodies.set(opId, data);
    }
    covered.add(opId);
  };

  const routes = {
    getConfig: (await import("@/app/api/mobile/v1/config/route")).GET,
    getTaxonomy: (await import("@/app/api/mobile/v1/taxonomy/route")).GET,
    getFacets: (await import("@/app/api/mobile/v1/books/facets/route")).GET,
    listBooks: (await import("@/app/api/mobile/v1/books/route")).GET,
    getHome: (await import("@/app/api/mobile/v1/books/home/route")).GET,
    getBook: (await import("@/app/api/mobile/v1/books/[slug]/route")).GET,
    getCover: (await import("@/app/api/mobile/v1/books/[slug]/cover/route")).GET,
    listChapters: (await import("@/app/api/mobile/v1/books/[slug]/chapters/route")).GET,
    bulkChapters: (await import("@/app/api/mobile/v1/books/[slug]/chapters/bulk/route")).GET,
    getChapter: (await import("@/app/api/mobile/v1/books/[slug]/chapters/[position]/route")).GET,
    recordRead: (await import("@/app/api/mobile/v1/books/[slug]/chapters/[position]/read/route")).POST,
    getSeries: (await import("@/app/api/mobile/v1/series/[authorId]/[seriesSlug]/route")).GET,
    getAuthor: (await import("@/app/api/mobile/v1/authors/[authorId]/route")).GET,
    login: (await import("@/app/api/mobile/v1/auth/login/route")).POST,
    refresh: (await import("@/app/api/mobile/v1/auth/refresh/route")).POST,
    logout: (await import("@/app/api/mobile/v1/auth/logout/route")).POST,
    logoutAll: (await import("@/app/api/mobile/v1/auth/logout-all/route")).POST,
    register: (await import("@/app/api/mobile/v1/auth/register/route")).POST,
    verifyEmail: (await import("@/app/api/mobile/v1/auth/verify-email/route")).POST,
    resendVerification: (await import("@/app/api/mobile/v1/auth/resend-verification/route")).POST,
    forgotPassword: (await import("@/app/api/mobile/v1/auth/forgot-password/route")).POST,
    resetPassword: (await import("@/app/api/mobile/v1/auth/reset-password/route")).POST,
    confirmAdult: (await import("@/app/api/mobile/v1/me/adult-confirmation/route")).PUT,
    getMe: (await import("@/app/api/mobile/v1/me/route")).GET,
    signOutDevice: (await import("@/app/api/mobile/v1/me/devices/[deviceId]/route")).DELETE,
    getLibrary: (await import("@/app/api/mobile/v1/library/route")).GET,
    setShelf: (await import("@/app/api/mobile/v1/library/[slug]/route")).PUT,
    removeFromLibrary: (await import("@/app/api/mobile/v1/library/[slug]/route")).DELETE,
    putProgress: (await import("@/app/api/mobile/v1/progress/[slug]/route")).PUT,
    batchProgress: (await import("@/app/api/mobile/v1/progress/batch/route")).POST,
    getUpdates: (await import("@/app/api/mobile/v1/updates/route")).GET,
    markUpdatesRead: (await import("@/app/api/mobile/v1/updates/read/route")).POST,
    markUpdateReadOne: (await import("@/app/api/mobile/v1/updates/read-one/route")).POST,
    listReviews: (await import("@/app/api/mobile/v1/books/[slug]/reviews/route")).GET,
    postReview: (await import("@/app/api/mobile/v1/books/[slug]/reviews/route")).POST,
    listComments: (await import("@/app/api/mobile/v1/books/[slug]/chapters/[position]/comments/route")).GET,
    postComment: (await import("@/app/api/mobile/v1/books/[slug]/chapters/[position]/comments/route")).POST,
    report: (await import("@/app/api/mobile/v1/reports/route")).POST,
    registerDevice: (await import("@/app/api/mobile/v1/devices/current/route")).PUT,
    unregisterDevice: (await import("@/app/api/mobile/v1/devices/current/route")).DELETE,
    downloadsStatus: (await import("@/app/api/mobile/v1/downloads/status/route")).POST,
  };

  const DEVICE = "00000000-0000-4000-8000-0000000000c1";
  const base = { "X-App-Version": "1.0.0 (1)", "X-Device-Id": DEVICE };
  const call = async (opId: keyof typeof routes, url: string, init: { method?: string; headers?: Record<string, string>; body?: unknown; params?: Record<string, string>; expect?: number } = {}) => {
    const body = init.body === undefined ? undefined : JSON.stringify(init.body);
    const request = new Request(`http://local/api/mobile/v1${url}`, { method: init.method ?? "GET", headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...base, ...init.headers }, body });
    const response = await (routes[opId] as unknown as Handler)(request, { params: Promise.resolve((init.params ?? {}) as never) });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (init.expect !== undefined) expect(response.status, `${opId} ${url}: ${text.slice(0, 200)}`).toBe(init.expect);
    if (response.status !== 304) check(opId, response.status, data);
    return { status: response.status, data, headers: response.headers };
  };

  let storage = "";
  const ids = { author: `${run}-author`, reader: `${run}-reader`, other: `${run}-other` };
  const slug = `${run}-book`;
  const password = "Correct-Horse-9";
  let session!: { accessToken: string; refreshToken: string };
  let bookId = "";
  let commentId = "";
  const auth = () => ({ Authorization: `Bearer ${session.accessToken}` });

  beforeAll(async () => {
    storage = await mkdtemp(path.join(os.tmpdir(), "mobile-contract-"));
    process.env.PRIVATE_UPLOAD_DIR = storage;
    await mkdir(path.join(storage, "fiction"), { recursive: true });
    const coverKey = `${crypto.randomUUID()}.png`;
    await writeFile(path.join(storage, "fiction", coverKey), await sharp({ create: { width: 800, height: 1200, channels: 3, background: "#336699" } }).png().toBuffer());
    for (const [key, id] of Object.entries(ids)) {
      await prisma.user.create({ data: { id, email: `${id}@example.invalid`, username: id, passwordHash: await hashPassword(password), firstName: key, lastName: "Contract", role: "STUDENT", emailVerifiedAt: new Date() } });
    }
    await prisma.fictionAuthor.create({ data: { userId: ids.author, penName: `${run} Author`, bio: "Bio", approval: "APPROVED" } });
    const book = await prisma.fictionBook.create({ data: { slug, authorId: ids.author, title: `Contract ${run}`, blurb: "A blurb for the contract test.", genre: "Fantasy", genres: ["Adventure"], tags: ["Dungeon", "Magic", "Friendship"], approval: "APPROVED", seriesName: "Contract Series", seriesOrder: 1, coverKey } });
    bookId = book.id;
    await prisma.fictionChapter.createMany({ data: [1, 2, 3].map((n) => ({ bookId, position: n, title: `Chapter ${n}`, body: `Text of chapter ${n}\n\n* * *\n\nMore.`, releaseAt: new Date(Date.now() - (5 - n) * day), wordCount: 100 * n })) });
    commentId = (await prisma.fictionComment.create({ data: { chapterId: (await prisma.fictionChapter.findFirstOrThrow({ where: { bookId, position: 1 } })).id, userId: ids.other, body: "Someone else's comment" } })).id;
    await prisma.fictionReview.create({ data: { userId: ids.other, bookId, overall: 4, story: 4, style: 4, grammar: 4, characters: 4, body: "Good" } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: Object.values(ids) } }, { email: { startsWith: `${run}-new` } }] } });
    await prisma.fictionBook.deleteMany({ where: { id: bookId } });
    await prisma.mobileDownload.deleteMany({ where: { bookId } });
    await prisma.$disconnect();
    await rm(storage, { recursive: true, force: true });
  });

  it("answers every operation in the spec in the documented shape", async () => {
    await call("getConfig", "/config", { expect: 200 });
    await call("getTaxonomy", "/taxonomy", { expect: 200 });
    await call("getFacets", "/books/facets?mature=0", { expect: 200 });
    await call("listBooks", `/books?q=${run}&limit=5`, { expect: 200 });
    await call("getHome", "/books/home", { expect: 200 });

    // accounts
    const email = `${run}-new@example.invalid`;
    const device = { id: DEVICE, name: "Contract phone", platform: "android", appVersion: "1.0.0 (1)" };
    const registered = await call("register", "/auth/register", { method: "POST", expect: 201, body: { firstName: "New", lastName: "Reader", email, username: `${run}new`, password, termsAccepted: true, device } });
    expect(registered.data.status).toBe("active");
    await call("login", "/auth/login", { method: "POST", expect: 200, body: { identifier: `${run}-reader`, password, device } }).then((r) => { session = r.data; });
    await call("getMe", "/me", { headers: auth(), expect: 200 });
    await call("confirmAdult", "/me/adult-confirmation", { method: "PUT", headers: auth(), body: { confirmed: true }, expect: 204 });
    await call("registerDevice", "/devices/current", { method: "PUT", headers: auth(), body: { fcmToken: `token-${"x".repeat(40)}`, appVersion: "1.0.0 (1)", locale: "en-AU", timezone: "Australia/Perth", pushEnabled: true }, expect: 204 });

    // catalogue
    await call("getBook", `/books/${slug}`, { headers: auth(), params: { slug }, expect: 200 });
    const cover = await (routes.getCover as unknown as Handler)(new Request(`http://local/api/mobile/v1/books/${slug}/cover?w=300`, { headers: base }), { params: Promise.resolve({ slug } as never) });
    expect(cover.status).toBe(200);
    expect(cover.headers.get("content-type")).toBe("image/jpeg");
    const resized = await sharp(Buffer.from(await cover.arrayBuffer())).metadata();
    expect(resized.width).toBe(300);
    covered.add("getCover");
    await call("listChapters", `/books/${slug}/chapters`, { headers: auth(), params: { slug }, expect: 200 });
    await call("getChapter", `/books/${slug}/chapters/2`, { headers: auth(), params: { slug, position: "2" }, expect: 200 });
    await call("bulkChapters", `/books/${slug}/chapters/bulk?from=1&to=3`, { headers: { ...auth(), "X-Prefetch": "1" }, params: { slug }, expect: 200 });
    await call("recordRead", `/books/${slug}/chapters/2/read`, { method: "POST", headers: auth(), params: { slug, position: "2" }, expect: 204 });
    await call("getSeries", "/series", { headers: auth(), params: { authorId: ids.author, seriesSlug: "contract-series" }, expect: 200 });
    await call("getAuthor", "/authors", { headers: auth(), params: { authorId: ids.author }, expect: 200 });

    // library and progress
    await call("setShelf", `/library/${slug}`, { method: "PUT", headers: auth(), body: { following: true, saved: true }, params: { slug }, expect: 200 });
    await call("putProgress", `/progress/${slug}`, { method: "PUT", headers: auth(), body: { position: 2, offset: 400, clientTime: new Date().toISOString() }, params: { slug }, expect: 200 });
    await call("batchProgress", "/progress/batch", { method: "POST", headers: auth(), body: { items: [{ slug, position: 3, offset: 10, clientTime: new Date().toISOString() }] }, expect: 200 });
    await call("getLibrary", "/library?tab=reading", { headers: auth(), expect: 200 });
    await call("getLibrary", "/library?tab=following", { headers: auth(), expect: 200 });

    // updates
    const followedAt = new Date(Date.now() - 3 * day);
    await prisma.fictionShelf.updateMany({ where: { userId: ids.reader, bookId }, data: { followedAt } });
    const fresh = await prisma.fictionChapter.create({ data: { bookId, position: 4, title: "Fresh", body: "fresh", releaseAt: new Date(Date.now() - day), wordCount: 5 } });
    const updates = await call("getUpdates", "/updates", { headers: auth(), expect: 200 });
    expect(updates.data.items.map((i: { chapterId: string }) => i.chapterId)).toContain(fresh.id);
    await call("markUpdateReadOne", "/updates/read-one", { method: "POST", headers: auth(), body: { chapterId: fresh.id }, expect: 204 });
    await call("markUpdatesRead", "/updates/read", { method: "POST", headers: auth(), expect: 204 });

    // community
    await call("listReviews", `/books/${slug}/reviews`, { headers: auth(), params: { slug }, expect: 200 });
    await call("postReview", `/books/${slug}/reviews`, { method: "POST", headers: auth(), body: { overall: 5, story: 5, style: 4, grammar: 4, characters: 5, body: "Great" }, params: { slug }, expect: 200 });
    await call("listComments", `/books/${slug}/chapters/1/comments`, { headers: auth(), params: { slug, position: "1" }, expect: 200 });
    await call("postComment", `/books/${slug}/chapters/1/comments`, { method: "POST", headers: auth(), body: { body: "Nice" }, params: { slug, position: "1" }, expect: 200 });
    await call("report", "/reports", { method: "POST", headers: auth(), body: { slug, target: "comment", id: commentId, reason: "Rude" }, expect: 204 });
    await call("downloadsStatus", "/downloads/status", { method: "POST", headers: auth(), body: { items: [{ slug, position: 1 }] }, expect: 200 });

    // token lifecycle
    const refreshed = await call("refresh", "/auth/refresh", { method: "POST", body: { refreshToken: session.refreshToken, deviceId: DEVICE }, expect: 200 });
    session = refreshed.data;
    await call("unregisterDevice", "/devices/current", { method: "DELETE", headers: auth(), expect: 204 });
    await call("removeFromLibrary", `/library/${slug}`, { method: "DELETE", headers: auth(), params: { slug }, expect: 204 });
    const second = (await call("login", "/auth/login", { method: "POST", headers: { "X-Device-Id": "00000000-0000-4000-8000-0000000000c2" }, body: { identifier: `${run}-reader`, password, device: { id: "00000000-0000-4000-8000-0000000000c2" } }, expect: 200 })).data;
    await call("signOutDevice", "/me/devices/00000000-0000-4000-8000-0000000000c2", { method: "DELETE", headers: auth(), params: { deviceId: "00000000-0000-4000-8000-0000000000c2" }, expect: 204 });
    expect(second.accessToken).toBeTruthy();
    await call("logout", "/auth/logout", { method: "POST", body: { refreshToken: session.refreshToken }, expect: 204 });

    // recovery flows
    await call("forgotPassword", "/auth/forgot-password", { method: "POST", body: { email }, expect: 204 });
    const resetToken = state.mails.find((m) => m.kind === "reset")!.token;
    await call("resetPassword", "/auth/reset-password", { method: "POST", body: { token: resetToken, password: "Brand-New-Pass-77" }, expect: 204 });
    await prisma.user.update({ where: { email }, data: { accountStatus: "PENDING_VERIFICATION", emailVerifiedAt: null } });
    await call("resendVerification", "/auth/resend-verification", { method: "POST", body: { email }, expect: 204 });
    const verifyToken = state.mails.find((m) => m.kind === "verify")!.token;
    await call("verifyEmail", "/auth/verify-email", { method: "POST", body: { token: verifyToken }, expect: 204 });
    const again = await call("login", "/auth/login", { method: "POST", body: { identifier: email, password: "Brand-New-Pass-77", device }, expect: 200 });
    await call("logoutAll", "/auth/logout-all", { method: "POST", headers: { Authorization: `Bearer ${again.data.accessToken}` }, expect: 204 });

    const original39 = [...operations.keys()];
    expect(original39).toHaveLength(41); // the 39 in the original contract plus the two client extensions
    const missing = original39.filter((id) => !covered.has(id));
    expect(missing, `operations never answered successfully: ${missing.join(", ")}`).toEqual([]);
  });

  it("has the same keys as the spec's sample responses, and the samples themselves fit the schemas", async () => {
    const dir = path.join(specDir, "sample_responses");
    const samples: Record<string, string> = {
      "book_detail.json": "getBook", "books_list.json": "listBooks", "chapter_12.json": "getChapter", "chapters_list.json": "listChapters", "comments.json": "listComments",
      "config.json": "getConfig", "home.json": "getHome", "library_following.json": "getLibrary", "login_ok.json": "login", "me.json": "getMe", "reviews.json": "listReviews",
      "series.json": "getSeries", "updates.json": "getUpdates",
    };
    const present = await readdir(dir);
    for (const [file, opId] of Object.entries(samples)) {
      expect(present, file).toContain(file);
      const sample = JSON.parse(await readFile(path.join(dir, file), "utf8"));
      const op = operations.get(opId)!;
      const validate = validatorFor(schemaRefOf(op, 200)!);
      expect(validate(sample), `${file} should fit the ${opId} schema: ${JSON.stringify(validate.errors?.slice(0, 2))}`).toBe(true);
      const mine = bodies.get(opId) as Record<string, unknown> | undefined;
      expect(mine, `no real ${opId} answer was captured`).toBeTruthy();
      const missingKeys = Object.keys(sample as object).filter((key) => !(key in mine!));
      expect(missingKeys, `${opId} is missing keys the sample has`).toEqual([]);
      const items = (sample as { items?: Record<string, unknown>[] }).items;
      const mineItems = (mine as { items?: Record<string, unknown>[] }).items;
      if (items?.length && mineItems?.length) {
        const itemKeys = Object.keys(items[0]).filter((key) => !(key in mineItems[0]));
        expect(itemKeys, `${opId} items are missing keys the sample items have`).toEqual([]);
      }
    }
    for (const file of present.filter((name) => name.startsWith("error_"))) {
      const sample = JSON.parse(await readFile(path.join(dir, file), "utf8"));
      const validate = validatorFor("#/components/schemas/ErrorBody");
      expect(validate(sample), `${file}: ${JSON.stringify(validate.errors)}`).toBe(true);
    }
  });
});
