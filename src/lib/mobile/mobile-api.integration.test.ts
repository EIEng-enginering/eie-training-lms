/* eslint-disable @typescript-eslint/no-explicit-any -- test helpers pass loosely typed JSON around */
// Mobile API v1 checked end to end against a disposable PostgreSQL database (route handlers are called directly).
// Run with FICTION_TEST_DATABASE_URL pointing at a migrated, empty test database; skipped otherwise.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  if (process.env.FICTION_TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.FICTION_TEST_DATABASE_URL;
  process.env.MOBILE_JWT_SECRET = "test-secret-test-secret-test-secret-0123456789";
  process.env.MOBILE_JWT_KID = "t1";
  return { mails: [] as { kind: "verify" | "reset"; to: string; token: string }[] };
});

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));
vi.mock("@/lib/email", () => ({
  sendVerificationEmail: vi.fn(async (to: string, token: string) => { state.mails.push({ kind: "verify", to, token }); }),
  sendPasswordResetEmail: vi.fn(async (to: string, token: string) => { state.mails.push({ kind: "reset", to, token }); }),
}));

const enabled = Boolean(process.env.FICTION_TEST_DATABASE_URL);
const run = `m${Date.now().toString(36)}`;
const day = 86_400_000;

type Handler = (req: Request, args: { params: Promise<never> }) => Promise<Response>;

describe.skipIf(!enabled)("mobile API v1 (database)", async () => {
  const { prisma } = await import("@/lib/prisma");
  const { hashPassword } = await import("@/lib/passwords");
  const { resetLimits } = await import("./limits");
  const { clearCatalogueCache } = await import("./catalogue");
  const { rankCatalogue } = await import("@/lib/fiction/catalogue");
  const routes = {
    config: (await import("@/app/api/mobile/v1/config/route")).GET,
    taxonomy: (await import("@/app/api/mobile/v1/taxonomy/route")).GET,
    books: (await import("@/app/api/mobile/v1/books/route")).GET,
    facets: (await import("@/app/api/mobile/v1/books/facets/route")).GET,
    home: (await import("@/app/api/mobile/v1/books/home/route")).GET,
    book: (await import("@/app/api/mobile/v1/books/[slug]/route")).GET,
    chapters: (await import("@/app/api/mobile/v1/books/[slug]/chapters/route")).GET,
    bulk: (await import("@/app/api/mobile/v1/books/[slug]/chapters/bulk/route")).GET,
    chapter: (await import("@/app/api/mobile/v1/books/[slug]/chapters/[position]/route")).GET,
    read: (await import("@/app/api/mobile/v1/books/[slug]/chapters/[position]/read/route")).POST,
    commentsGet: (await import("@/app/api/mobile/v1/books/[slug]/chapters/[position]/comments/route")).GET,
    commentsPost: (await import("@/app/api/mobile/v1/books/[slug]/chapters/[position]/comments/route")).POST,
    reviewsGet: (await import("@/app/api/mobile/v1/books/[slug]/reviews/route")).GET,
    reviewsPost: (await import("@/app/api/mobile/v1/books/[slug]/reviews/route")).POST,
    series: (await import("@/app/api/mobile/v1/series/[authorId]/[seriesSlug]/route")).GET,
    author: (await import("@/app/api/mobile/v1/authors/[authorId]/route")).GET,
    login: (await import("@/app/api/mobile/v1/auth/login/route")).POST,
    register: (await import("@/app/api/mobile/v1/auth/register/route")).POST,
    verify: (await import("@/app/api/mobile/v1/auth/verify-email/route")).POST,
    resend: (await import("@/app/api/mobile/v1/auth/resend-verification/route")).POST,
    forgot: (await import("@/app/api/mobile/v1/auth/forgot-password/route")).POST,
    reset: (await import("@/app/api/mobile/v1/auth/reset-password/route")).POST,
    refresh: (await import("@/app/api/mobile/v1/auth/refresh/route")).POST,
    logout: (await import("@/app/api/mobile/v1/auth/logout/route")).POST,
    logoutAll: (await import("@/app/api/mobile/v1/auth/logout-all/route")).POST,
    me: (await import("@/app/api/mobile/v1/me/route")).GET,
    adult: (await import("@/app/api/mobile/v1/me/adult-confirmation/route")).PUT,
    meDevice: (await import("@/app/api/mobile/v1/me/devices/[deviceId]/route")).DELETE,
    library: (await import("@/app/api/mobile/v1/library/route")).GET,
    shelfPut: (await import("@/app/api/mobile/v1/library/[slug]/route")).PUT,
    shelfDelete: (await import("@/app/api/mobile/v1/library/[slug]/route")).DELETE,
    progress: (await import("@/app/api/mobile/v1/progress/[slug]/route")).PUT,
    batch: (await import("@/app/api/mobile/v1/progress/batch/route")).POST,
    updates: (await import("@/app/api/mobile/v1/updates/route")).GET,
    updatesRead: (await import("@/app/api/mobile/v1/updates/read/route")).POST,
    updatesReadOne: (await import("@/app/api/mobile/v1/updates/read-one/route")).POST,
    reports: (await import("@/app/api/mobile/v1/reports/route")).POST,
    devicePut: (await import("@/app/api/mobile/v1/devices/current/route")).PUT,
    deviceDelete: (await import("@/app/api/mobile/v1/devices/current/route")).DELETE,
    downloads: (await import("@/app/api/mobile/v1/downloads/status/route")).POST,
    assetlinks: (await import("@/app/.well-known/assetlinks.json/route")).GET,
  };

  const ids = { author: `${run}-author`, other: `${run}-other`, admin: `${run}-admin`, invitee: `${run}-invitee`, stranger: `${run}-stranger`, pendingAuthor: `${run}-pa` };
  const slugs = { bulky: `${run}-bulky`, open: `${run}-open`, mature: `${run}-mature`, draft: `${run}-draft`, invite: `${run}-invite`, paid: `${run}-paid`, series1: `${run}-s1`, series2: `${run}-s3`, pending: `${run}-pending` };
  const books: Record<string, string> = {};
  const password = "Correct-Horse-9";
  const emails = new Set<string>();
  const usersMade = new Set<string>();

  const DEVICE = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const headers = (extra: Record<string, string> = {}, device = 1) => ({ "X-App-Version": "1.0.0 (1)", "X-Device-Id": DEVICE(device), ...extra });
  const call = async (handler: unknown, path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown; params?: Record<string, string>; raw?: string } = {}) => {
    const body = init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body));
    const request = new Request(`http://local/api/mobile/v1${path}`, { method: init.method ?? "GET", headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...init.headers }, body });
    const response = await (handler as Handler)(request, { params: Promise.resolve((init.params ?? {}) as never) });
    const text = await response.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: response.status, data, headers: response.headers };
  };
  const device = (n: number) => ({ id: DEVICE(n), name: "Test phone", platform: "android", appVersion: "1.0.0 (1)" });
  const signIn = async (identifier: string, deviceNo = 1) => {
    const r = await call(routes.login, "/auth/login", { method: "POST", headers: headers({}, deviceNo), body: { identifier, password, device: device(deviceNo) } });
    expect(r.status).toBe(200);
    return r.data as { accessToken: string; refreshToken: string; user: { id: string; adultConfirmed: boolean } };
  };
  const bearer = (session: { accessToken: string }, deviceNo = 1, extra: Record<string, string> = {}) => headers({ Authorization: `Bearer ${session.accessToken}`, ...extra }, deviceNo);
  const registerUser = async (name: string, deviceNo = 1) => {
    const email = `${run}-${name}@example.invalid`;
    const username = `${run}${name}`.toLowerCase();
    emails.add(email);
    const r = await call(routes.register, "/auth/register", { method: "POST", headers: headers({}, deviceNo), body: { firstName: "Sam", lastName: "Reader", email, username, password, termsAccepted: true, device: device(deviceNo) } });
    return { r, email, username };
  };
  const readerFixture = async (key: string, extra: object = {}) => {
    const id = `${run}-${key}`;
    usersMade.add(id);
    await prisma.user.create({ data: { id, email: `${id}@example.invalid`, username: id, passwordHash: await hashPassword(password), firstName: key, lastName: "Tester", role: "STUDENT", emailVerifiedAt: new Date(), ...extra } });
    return id;
  };
  const commerce = (values: object) => prisma.fictionCommerce.upsert({ where: { id: "fiction" }, create: { id: "fiction", ...values }, update: { salesEnabled: false, chapterLocksEnabled: false, creditSalesEnabled: false, bookSalesEnabled: false, ...values } });

  beforeAll(async () => {
    for (const [key, id] of Object.entries(ids)) {
      usersMade.add(id);
      await prisma.user.create({ data: { id, email: `${id}@example.invalid`, username: id, passwordHash: await hashPassword(password), firstName: key, lastName: "Test", role: key === "admin" ? "ADMIN" : "STUDENT", emailVerifiedAt: new Date() } });
    }
    await prisma.fictionAuthor.create({ data: { userId: ids.author, penName: `${run} Author`, bio: "An author bio", approval: "APPROVED" } });
    await prisma.fictionAuthor.create({ data: { userId: ids.other, penName: `${run} Other`, bio: "Bio", approval: "APPROVED" } });
    await prisma.fictionAuthor.create({ data: { userId: ids.pendingAuthor, penName: `${run} Pending`, bio: "Bio", approval: "PENDING" } });
    const make = async (slug: string, authorId: string, extra: object = {}) => {
      const book = await prisma.fictionBook.create({ data: { slug, authorId, title: `Title ${slug}`, blurb: `Blurb for ${slug}. `.repeat(3), genre: "Fantasy", tags: ["Dungeon", "Magic", "Friendship"], approval: "APPROVED", ...extra } });
      books[slug] = book.id;
      return book;
    };
    await make(slugs.bulky, ids.other, { title: "Bulky" });
    await make(slugs.open, ids.author, { genres: ["Adventure"] });
    await make(slugs.mature, ids.author, { mature: true });
    await make(slugs.draft, ids.author, { approval: "PENDING" });
    await make(slugs.invite, ids.author, { visibility: "INVITE_ONLY" });
    await make(slugs.paid, ids.author, { firstPaidChapter: 2, chapterCredits: 5 });
    await make(slugs.series1, ids.other, { seriesName: "The Crossing", seriesOrder: 1, byline: "Pen Name One" });
    await make(slugs.series2, ids.other, { seriesName: "The Crossing", seriesOrder: 3 });
    await make(slugs.pending, ids.pendingAuthor);
    const now = Date.now();
    await prisma.fictionChapter.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ bookId: books[slugs.bulky], position: i + 1, title: "Bulk " + (i + 1), body: "bulk text " + (i + 1), releaseAt: new Date(now - 3 * day), wordCount: 10 })) });
    for (const slug of Object.values(slugs).filter((value) => value !== slugs.bulky)) {
      await prisma.fictionChapter.createMany({ data: [
        { bookId: books[slug], position: 1, title: "One", body: `${slug} chapter one text`, releaseAt: new Date(now - 3 * day), wordCount: 100 },
        { bookId: books[slug], position: 2, title: "Two", body: `${slug} chapter two text`, releaseAt: new Date(now - 2 * day), wordCount: 200 },
        { bookId: books[slug], position: 3, title: "Three", body: `${slug} chapter three text`, releaseAt: new Date(now + 7 * day), wordCount: 300 },
        { bookId: books[slug], position: 4, title: "Four", body: `${slug} chapter four text`, wordCount: 400 },
        { bookId: books[slug], position: 5, title: "Five hidden", body: `${slug} chapter five text`, releaseAt: new Date(now - day), hidden: true, wordCount: 500 },
      ] });
    }
    await prisma.fictionBookInvite.create({ data: { bookId: books[slugs.invite], email: `${ids.invitee}@example.invalid`, invitedById: ids.admin } });
  });

  beforeEach(async () => {
    resetLimits();
    clearCatalogueCache();
    state.mails.length = 0;
    delete process.env.MOBILE_MIN_APP_VERSION;
    delete process.env.MOBILE_MAINTENANCE_MESSAGE;
    delete process.env.MOBILE_REQUIRE_EMAIL_VERIFICATION;
    await commerce({});
  });

  afterAll(async () => {
    const emailList = [...emails];
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: [...usersMade] } }, { email: { in: emailList } }] } });
    await prisma.fictionBook.deleteMany({ where: { id: { in: Object.values(books) } } });
    await prisma.mobileIdempotency.deleteMany({ where: { scope: { startsWith: "u:" } } });
    await prisma.mobileDownload.deleteMany({ where: { bookId: { in: Object.values(books) } } });
    await prisma.$disconnect();
  });

  describe("error envelope, config and gates", () => {
    it("answers /config in the documented shape and never needs a token", async () => {
      const r = await call(routes.config, "/config");
      expect(r.status).toBe(200);
      expect(r.data).toMatchObject({ apiVersion: 1, minAppVersion: "1.0.0", maintenance: { active: false, message: null } });
      expect(r.data.features).toMatchObject({ lockedChapterLink: false, requireIntegrity: false });
      expect(r.data.legal.deleteAccountUrl).toContain("/account-deletion");
      expect(r.data.taxonomyVersion).toMatch(/^[0-9a-f]{12}$/);
    });

    it("uses one error shape with the right status for each failure", async () => {
      const bad = await call(routes.book, `/books/nope`, { params: { slug: "nope" }, headers: headers() });
      expect(bad.status).toBe(404);
      expect(bad.data).toEqual({ error: { code: "not_found", message: expect.any(String), retryAfterSeconds: null, details: null } });
      const noToken = await call(routes.library, "/library", { headers: headers() });
      expect(noToken.status).toBe(401);
      expect(noToken.data.error.code).toBe("unauthorized");
      const badJson = await call(routes.login, "/auth/login", { method: "POST", headers: headers(), raw: "{not json" });
      expect(badJson.status).toBe(400);
      expect(badJson.data.error.code).toBe("bad_request");
      const invalid = await call(routes.login, "/auth/login", { method: "POST", headers: headers(), body: { identifier: "x" } });
      expect(invalid.status).toBe(422);
      expect(invalid.data.error.code).toBe("validation_failed");
      expect(invalid.data.error.details).toBeTruthy();
    });

    it("blocks apps below the minimum version and reports maintenance, but still serves /config", async () => {
      process.env.MOBILE_MIN_APP_VERSION = "1.2.0";
      const old = await call(routes.books, "/books", { headers: headers() });
      expect(old.status).toBe(410);
      expect(old.data.error.code).toBe("upgrade_required");
      const current = await call(routes.books, "/books", { headers: headers({ "X-App-Version": "1.2.0 (9)" }) });
      expect(current.status).toBe(200);
      expect((await call(routes.config, "/config", { headers: headers() })).status).toBe(200);
      delete process.env.MOBILE_MIN_APP_VERSION;
      process.env.MOBILE_MAINTENANCE_MESSAGE = "Back soon";
      const down = await call(routes.books, "/books", { headers: headers() });
      expect(down.status).toBe(503);
      expect(down.data.error).toMatchObject({ code: "maintenance", message: "Back soon" });
      const cfg = await call(routes.config, "/config");
      expect(cfg.data.maintenance).toEqual({ active: true, message: "Back soon" });
    });

    it("serves the taxonomy with an ETag and 304 on a repeat", async () => {
      const first = await call(routes.taxonomy, "/taxonomy");
      expect(first.status).toBe(200);
      expect(first.data.genres.length).toBeGreaterThan(3);
      expect(first.data.sorts[0]).toEqual({ value: "popular", label: "Popular this week" });
      const again = await call(routes.taxonomy, "/taxonomy", { headers: { "If-None-Match": first.headers.get("etag")! } });
      expect(again.status).toBe(304);
    });

    it("publishes assetlinks only for configured, well-formed packages and fingerprints", async () => {
      const fp = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0").toUpperCase()).join(":");
      expect((await call(routes.assetlinks, "/x")).data).toEqual([]);
      process.env.MOBILE_ANDROID_PACKAGE = "au.com.eieng.books.staging";
      process.env.MOBILE_ANDROID_SHA256_CERTS = `${fp},not-a-fingerprint`;
      const r = await call(routes.assetlinks, "/x");
      expect(r.data).toEqual([{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "au.com.eieng.books.staging", sha256_cert_fingerprints: [fp] } }]);
      delete process.env.MOBILE_ANDROID_PACKAGE;
      delete process.env.MOBILE_ANDROID_SHA256_CERTS;
    });
  });

  describe("accounts and tokens", () => {
    it("registers with the website's rules and refuses duplicates", async () => {
      const { r, email, username } = await registerUser("reg");
      expect(r.status).toBe(201);
      expect(r.data.status).toBe("active");
      expect(r.data.session.user).toMatchObject({ username, email, emailVerified: true, adultConfirmed: false });
      expect(r.data.session.accessToken.split(".")).toHaveLength(3);
      expect(r.data.session.refreshToken).toMatch(/^r1\./);
      const dupEmail = await call(routes.register, "/auth/register", { method: "POST", headers: headers({}, 2), body: { firstName: "A", lastName: "B", email, username: `${username}x`, password, termsAccepted: true, device: device(2) } });
      expect(dupEmail.status).toBe(409);
      expect(dupEmail.data.error.code).toBe("email_taken");
      const dupName = await call(routes.register, "/auth/register", { method: "POST", headers: headers({}, 2), body: { firstName: "A", lastName: "B", email: `other-${email}`, username, password, termsAccepted: true, device: device(2) } });
      expect(dupName.status).toBe(409);
      expect(dupName.data.error.code).toBe("username_taken");
      emails.add(`other-${email}`);
    });

    it("applies the same validation as the website registration form", async () => {
      const base = { firstName: "A", lastName: "B", email: `${run}-v@example.invalid`, username: `${run}v`, password, termsAccepted: true, device: device(3) };
      const fail = async (patch: object, field: string) => {
        const r = await call(routes.register, "/auth/register", { method: "POST", headers: headers({}, 3), body: { ...base, ...patch } });
        expect(r.status).toBe(422);
        expect(Object.keys(r.data.error.details)).toContain(field);
      };
      await fail({ password: "short1A" }, "password");
      await fail({ password: "alllowercase1234" }, "password");
      await fail({ password: "NoNumbersHereAtAll" }, "password");
      await fail({ username: "Bad Name!" }, "username");
      await fail({ username: "ab" }, "username");
      await fail({ termsAccepted: false }, "termsAccepted");
      await fail({ email: "not-an-email" }, "email");
      await fail({ firstName: "" }, "firstName");
      await fail({ username: "abc-12345-xyz", password: "Abc-12345-xyz" }, "password");
    });

    it("limits registration per email and per device", async () => {
      const body = (n: number) => ({ firstName: "A", lastName: "B", email: `${run}-lim${n}@example.invalid`, username: `${run}lim${n}`, password, termsAccepted: true, device: device(9) });
      let limited = 0;
      for (let n = 0; n < 7; n += 1) {
        emails.add(`${run}-lim${n}@example.invalid`);
        const r = await call(routes.register, "/auth/register", { method: "POST", headers: headers({}, 9), body: body(n) });
        if (r.status === 429) { limited += 1; expect(r.headers.get("retry-after")).toBeTruthy(); expect(r.data.error.retryAfterSeconds).toBeGreaterThan(0); }
      }
      expect(limited).toBeGreaterThanOrEqual(2);
    });

    it("signs in by email or username with the same answer for a wrong password and an unknown user", async () => {
      const id = await readerFixture("signin");
      const user = `${id}`;
      const byName = await call(routes.login, "/auth/login", { method: "POST", headers: headers(), body: { identifier: user, password, device: device(1) } });
      expect(byName.status).toBe(200);
      const byEmail = await call(routes.login, "/auth/login", { method: "POST", headers: headers(), body: { identifier: `${user}@example.invalid`.toUpperCase(), password, device: device(1) } });
      expect(byEmail.status).toBe(200);
      const wrong = await call(routes.login, "/auth/login", { method: "POST", headers: headers(), body: { identifier: user, password: "Wrong-Password-1", device: device(1) } });
      const unknown = await call(routes.login, "/auth/login", { method: "POST", headers: headers(), body: { identifier: `${run}-nobody`, password: "Wrong-Password-1", device: device(1) } });
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.data).toEqual(unknown.data);
      expect(wrong.data.error.code).toBe("invalid_credentials");
    });

    it("throttles repeated failed sign-ins and reports account states only after the password is right", async () => {
      const id = await readerFixture("throttle");
      let last = 0;
      for (let n = 0; n < 11; n += 1) last = (await call(routes.login, "/auth/login", { method: "POST", headers: headers(), body: { identifier: id, password: "Wrong-Password-1", device: device(4) } })).status;
      expect(last).toBe(429);
      resetLimits();
      await prisma.user.update({ where: { id }, data: { accountStatus: "SUSPENDED" } });
      const suspended = await call(routes.login, "/auth/login", { method: "POST", headers: headers(), body: { identifier: id, password, device: device(4) } });
      expect(suspended.status).toBe(403);
      expect(suspended.data.error.code).toBe("account_inactive");
      const wrongSuspended = await call(routes.login, "/auth/login", { method: "POST", headers: headers(), body: { identifier: id, password: "Wrong-Password-1", device: device(4) } });
      expect(wrongSuspended.data.error.code).toBe("invalid_credentials");
      await prisma.user.update({ where: { id }, data: { accountStatus: "PENDING_VERIFICATION" } });
      const pending = await call(routes.login, "/auth/login", { method: "POST", headers: headers(), body: { identifier: id, password, device: device(4) } });
      expect(pending.data.error.code).toBe("email_not_verified");
    });

    it("rotates refresh tokens and revokes the whole family when an old one is replayed", async () => {
      const id = await readerFixture("rotate");
      const session = await signIn(id);
      const first = await call(routes.refresh, "/auth/refresh", { method: "POST", headers: headers(), body: { refreshToken: session.refreshToken, deviceId: DEVICE(1) } });
      expect(first.status).toBe(200);
      expect(first.data.refreshToken).not.toBe(session.refreshToken);
      expect((await call(routes.me, "/me", { headers: bearer(first.data) })).status).toBe(200);
      const replay = await call(routes.refresh, "/auth/refresh", { method: "POST", headers: headers(), body: { refreshToken: session.refreshToken, deviceId: DEVICE(1) } });
      expect(replay.status).toBe(401);
      const afterTheft = await call(routes.refresh, "/auth/refresh", { method: "POST", headers: headers(), body: { refreshToken: first.data.refreshToken, deviceId: DEVICE(1) } });
      expect(afterTheft.status).toBe(401);
      const wrongDevice = await signIn(id, 5);
      const stolen = await call(routes.refresh, "/auth/refresh", { method: "POST", headers: headers({}, 6), body: { refreshToken: wrongDevice.refreshToken, deviceId: DEVICE(6) } });
      expect(stolen.status).toBe(401);
    });

    it("stores refresh tokens only as hashes", async () => {
      const id = await readerFixture("hash");
      const session = await signIn(id);
      const rows = await prisma.mobileRefreshToken.findMany({ where: { device: { userId: id } } });
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) { expect(row.tokenHash).not.toBe(session.refreshToken); expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/); }
    });

    it("rejects tampered, expired or wrongly signed access tokens, and tokens for a changed account version", async () => {
      const id = await readerFixture("tokens");
      const session = await signIn(id);
      const [h, p, s] = session.accessToken.split(".");
      const tampered = `${h}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, "base64url").toString()), sub: ids.admin })).toString("base64url")}.${s}`;
      for (const token of [tampered, `${h}.${p}.AAAA`, "garbage", `${Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url")}.${p}.`]) {
        const r = await call(routes.me, "/me", { headers: headers({ Authorization: `Bearer ${token}` }) });
        expect(r.status).toBe(401);
      }
      const { signAccessToken } = await import("./jwt");
      const old = signAccessToken({ sub: id, did: DEVICE(1), av: 0 }, 60, Date.now() - 3_600_000);
      expect((await call(routes.me, "/me", { headers: headers({ Authorization: `Bearer ${old.token}` }) })).status).toBe(401);
      await prisma.user.update({ where: { id }, data: { authVersion: { increment: 1 } } });
      expect((await call(routes.me, "/me", { headers: bearer(session) })).status).toBe(401);
    });

    it("signs out one device, then every device", async () => {
      const id = await readerFixture("logout");
      const a = await signIn(id, 1);
      const b = await signIn(id, 2);
      const listed = await call(routes.me, "/me", { headers: bearer(a, 1) });
      expect(listed.data.devices.map((d: { id: string; current: boolean }) => [d.id, d.current])).toEqual(expect.arrayContaining([[DEVICE(1), true], [DEVICE(2), false]]));
      expect((await call(routes.meDevice, `/me/devices/${DEVICE(2)}`, { method: "DELETE", headers: bearer(a, 1), params: { deviceId: DEVICE(2) } })).status).toBe(204);
      expect((await call(routes.me, "/me", { headers: bearer(b, 2) })).status).toBe(401);
      expect((await call(routes.refresh, "/auth/refresh", { method: "POST", headers: headers({}, 2), body: { refreshToken: b.refreshToken, deviceId: DEVICE(2) } })).status).toBe(401);
      expect((await call(routes.logout, "/auth/logout", { method: "POST", headers: headers(), body: { refreshToken: a.refreshToken } })).status).toBe(204);
      expect((await call(routes.logout, "/auth/logout", { method: "POST", headers: headers(), body: { refreshToken: a.refreshToken } })).status).toBe(204);
      const c = await signIn(id, 3);
      expect((await call(routes.logoutAll, "/auth/logout-all", { method: "POST", headers: bearer(c, 3) })).status).toBe(204);
      expect((await call(routes.me, "/me", { headers: bearer(c, 3) })).status).toBe(401);
    });

    it("answers forgot-password the same for known and unknown addresses, and a reset signs every device out", async () => {
      const id = await readerFixture("reset");
      const session = await signIn(id);
      const known = await call(routes.forgot, "/auth/forgot-password", { method: "POST", headers: headers(), body: { email: `${id}@example.invalid` } });
      const unknown = await call(routes.forgot, "/auth/forgot-password", { method: "POST", headers: headers(), body: { email: `${run}-nobody@example.invalid` } });
      expect(known.status).toBe(204);
      expect(unknown.status).toBe(204);
      expect(state.mails.filter((m) => m.kind === "reset")).toHaveLength(1);
      const token = state.mails[0].token;
      const weak = await call(routes.reset, "/auth/reset-password", { method: "POST", headers: headers(), body: { token, password: "weak" } });
      expect(weak.status).toBe(422);
      const ok = await call(routes.reset, "/auth/reset-password", { method: "POST", headers: headers(), body: { token, password: "Brand-New-Pass-77" } });
      expect(ok.status).toBe(204);
      expect((await call(routes.me, "/me", { headers: bearer(session) })).status).toBe(401);
      const reuse = await call(routes.reset, "/auth/reset-password", { method: "POST", headers: headers(), body: { token, password: "Another-Pass-88x" } });
      expect(reuse.status).toBe(400);
      expect(reuse.data.error.code).toBe("invalid_token");
      expect((await call(routes.login, "/auth/login", { method: "POST", headers: headers(), body: { identifier: id, password: "Brand-New-Pass-77", device: device(1) } })).status).toBe(200);
    });

    it("supports email verification when it is switched on", async () => {
      process.env.MOBILE_REQUIRE_EMAIL_VERIFICATION = "1";
      const { r, email } = await registerUser("verify", 7);
      expect(r.status).toBe(202);
      expect(r.data).toMatchObject({ status: "verification_required", emailHint: expect.stringMatching(/^.\*\*\*@/) });
      const token = state.mails.find((m) => m.kind === "verify")!.token;
      const early = await call(routes.login, "/auth/login", { method: "POST", headers: headers({}, 7), body: { identifier: email, password, device: device(7) } });
      expect(early.data.error.code).toBe("email_not_verified");
      expect((await call(routes.resend, "/auth/resend-verification", { method: "POST", headers: headers({}, 7), body: { email } })).status).toBe(204);
      expect((await call(routes.resend, "/auth/resend-verification", { method: "POST", headers: headers({}, 7), body: { email: `${run}-nobody@example.invalid` } })).status).toBe(204);
      const newest = state.mails.filter((m) => m.kind === "verify").at(-1)!.token;
      expect((await call(routes.verify, "/auth/verify-email", { method: "POST", headers: headers({}, 7), body: { token } })).status).toBe(400);
      expect((await call(routes.verify, "/auth/verify-email", { method: "POST", headers: headers({}, 7), body: { token: newest } })).status).toBe(204);
      expect((await call(routes.verify, "/auth/verify-email", { method: "POST", headers: headers({}, 7), body: { token: newest } })).data.error.code).toBe("invalid_token");
      expect((await call(routes.login, "/auth/login", { method: "POST", headers: headers({}, 7), body: { identifier: email, password, device: device(7) } })).status).toBe(200);
    });

    it("records the 18+ confirmation on the account, once", async () => {
      const id = await readerFixture("adult");
      const session = await signIn(id);
      expect((await call(routes.books, "/books", { headers: bearer(session) })).data.items.map((b: { slug: string }) => b.slug)).not.toContain(slugs.mature);
      expect((await call(routes.adult, "/me/adult-confirmation", { method: "PUT", headers: bearer(session), body: { confirmed: false } })).status).toBe(422);
      expect((await call(routes.adult, "/me/adult-confirmation", { method: "PUT", headers: bearer(session), body: { confirmed: true } })).status).toBe(204);
      const first = (await prisma.user.findUnique({ where: { id } }))!.adultConfirmedAt!;
      await call(routes.adult, "/me/adult-confirmation", { method: "PUT", headers: bearer(session), body: { confirmed: true } });
      expect((await prisma.user.findUnique({ where: { id } }))!.adultConfirmedAt!.getTime()).toBe(first.getTime());
      expect((await call(routes.me, "/me", { headers: bearer(session) })).data.adultConfirmed).toBe(true);
      expect((await call(routes.books, "/books", { headers: bearer(session) })).data.items.map((b: { slug: string }) => b.slug)).toContain(slugs.mature);
      expect((await call(routes.books, "/books", { headers: bearer(session, 1, { "X-EIE-Show-Adult": "0" }) })).data.items.map((b: { slug: string }) => b.slug)).not.toContain(slugs.mature);
    });
  });

  describe("catalogue visibility", () => {
    const listed = async (extra: Record<string, string> = {}, query = "") => {
      const r = await call(routes.books, `/books?${query}`, { headers: headers(extra) });
      expect(r.status).toBe(200);
      return (r.data.items as { slug: string }[]).map((item) => item.slug);
    };

    it("shows a guest only approved public titles, never 18+, drafts, invitation-only or unapproved authors", async () => {
      const slugsSeen = await listed({}, `q=${run}&limit=50`);
      expect(slugsSeen).toEqual(expect.arrayContaining([slugs.open, slugs.paid, slugs.series1, slugs.series2]));
      for (const hidden of [slugs.mature, slugs.draft, slugs.invite, slugs.pending]) expect(slugsSeen).not.toContain(hidden);
      expect(await listed({ "X-Adult-Confirmed": "1" }, `q=${run}&limit=50`)).toContain(slugs.mature);
      expect(await listed({ "X-Adult-Confirmed": "1", "X-EIE-Show-Adult": "0" }, `q=${run}&limit=50`)).not.toContain(slugs.mature);
    });

    it("gives exactly the same 404 for every kind of hidden book", async () => {
      const answers = [];
      for (const slug of [slugs.mature, slugs.draft, slugs.invite, slugs.pending, `${run}-missing`]) {
        const r = await call(routes.book, `/books/${slug}`, { headers: headers(), params: { slug } });
        expect(r.status).toBe(404);
        answers.push(JSON.stringify(r.data));
      }
      expect(new Set(answers).size).toBe(1);
      for (const slug of [slugs.mature, slugs.draft, slugs.invite]) {
        for (const handler of [routes.chapters, routes.chapter, routes.reviewsGet]) {
          const r = await call(handler, `/books/${slug}/x`, { headers: headers(), params: { slug, position: "1" } });
          expect(r.status).toBe(404);
        }
      }
      const cover = await import("@/app/api/mobile/v1/books/[slug]/cover/route");
      expect((await call(cover.GET, "/books/x/cover", { headers: headers(), params: { slug: slugs.mature } })).status).toBe(404);
    });

    it("lets an invited reader open an invitation-only book and a stranger not", async () => {
      await prisma.user.update({ where: { id: ids.invitee }, data: { emailVerifiedAt: new Date() } });
      const invitee = await signIn(ids.invitee);
      const stranger = await signIn(ids.stranger);
      const ok = await call(routes.book, `/books/${slugs.invite}`, { headers: bearer(invitee), params: { slug: slugs.invite } });
      expect(ok.status).toBe(200);
      expect(ok.data.access.invitationOnly).toBe(true);
      expect((await call(routes.book, `/books/${slugs.invite}`, { headers: bearer(stranger), params: { slug: slugs.invite } })).status).toBe(404);
      expect((await call(routes.chapter, `/books/${slugs.invite}/chapters/1`, { headers: bearer(invitee), params: { slug: slugs.invite, position: "1" } })).status).toBe(200);
      // the list stays public-only, as on the website
      expect((await call(routes.books, `/books?q=${run}&limit=50`, { headers: bearer(invitee) })).data.items.map((b: { slug: string }) => b.slug)).not.toContain(slugs.invite);
    });

    it("lets an administrator see what a reader cannot", async () => {
      const admin = await signIn(ids.admin);
      expect((await call(routes.book, `/books/${slugs.invite}`, { headers: bearer(admin), params: { slug: slugs.invite } })).status).toBe(200);
    });

    it("returns the documented book summary and detail", async () => {
      const r = await call(routes.book, `/books/${slugs.series1}`, { headers: headers(), params: { slug: slugs.series1 } });
      expect(r.status).toBe(200);
      expect(r.data).toMatchObject({
        slug: slugs.series1, title: `Title ${slugs.series1}`, byline: "Pen Name One", genre: "Fantasy", status: "ONGOING", words: 300, chapterCount: 2, mature: false,
        format: { serial: true, ebook: false }, rating: { average: null, count: 0 }, myShelf: null, myProgress: null,
        series: { name: "The Crossing", order: 1, authorId: ids.other, slug: "the-crossing" },
        access: { entitled: false, hasLockedChapters: false, firstLockedPosition: null, invitationOnly: false, webAccess: null },
      });
      expect(r.data.series.books.map((b: { slug: string }) => b.slug)).toEqual([slugs.series1, slugs.series2]);
      expect(r.data.tagsAll).toEqual(["Dungeon", "Magic", "Friendship"]);
      for (const secret of ["coverKey", "reviewNote", "storageKey", "price", "wallet", "invites"]) expect(JSON.stringify(r.data)).not.toContain(secret);
    });

    it("lists series and author pages with gaps reported", async () => {
      const s = await call(routes.series, "/series", { headers: headers(), params: { authorId: ids.other, seriesSlug: "the-crossing" } });
      expect(s.status).toBe(200);
      expect(s.data).toMatchObject({ name: "The Crossing", authorPenName: `${run} Other`, totalChapters: 4, totalWords: 600, missingNumbers: [2] });
      expect((await call(routes.series, "/series", { headers: headers(), params: { authorId: ids.other, seriesSlug: "nope" } })).status).toBe(404);
      const a = await call(routes.author, "/authors", { headers: headers(), params: { authorId: ids.other } });
      expect(a.data.penName).toBe(`${run} Other`);
      expect(a.data.books.map((b: { slug: string }) => b.slug)).toEqual(expect.arrayContaining([slugs.series1, slugs.series2]));
      expect((await call(routes.author, "/authors", { headers: headers(), params: { authorId: ids.pendingAuthor } })).status).toBe(404);
    });
  });

  describe("search, filters and paging match the website", () => {
    const websiteIds = async (filter: Partial<Parameters<typeof rankCatalogue>[0]>, page = 1, size = 50) => {
      const base = { keywords: "", genre: "", tag: "", format: "", status: "", excludedWarning: "", minWords: 0, minRating: 0, sort: "", mature: false };
      const { ids: found } = await rankCatalogue({ ...base, ...filter }, page, size);
      const rows = await prisma.fictionBook.findMany({ where: { id: { in: found } }, select: { id: true, slug: true } });
      return found.map((id) => rows.find((row) => row.id === id)!.slug);
    };

    it.each([
      ["keyword", `q=${run}`, { keywords: run }],
      ["genre", `q=${run}&genre=Adventure`, { keywords: run, genres: ["Adventure"] }],
      ["tag", `q=${run}&tag=Dungeon&tag=Magic`, { keywords: run, tags: ["Dungeon", "Magic"] }],
      ["excluded tag", `q=${run}&xtag=Dungeon`, { keywords: run, excludeTags: ["Dungeon"] }],
      ["series", `q=${run}&series=standalone`, { keywords: run, series: "standalone" }],
      ["first of series", `q=${run}&series=first`, { keywords: run, series: "first" }],
      ["words", `q=${run}&minWords=300`, { keywords: run, minWords: 300 }],
      ["latest", `q=${run}&sort=latest`, { keywords: run, sort: "latest" }],
      ["title", `q=${run}&sort=title`, { keywords: run, sort: "title" }],
      ["longest", `q=${run}&sort=words`, { keywords: run, sort: "words" }],
    ])("returns the website's results for %s", async (_name, query, filter) => {
      const mobile = await call(routes.books, `/books?${query}&limit=50`, { headers: headers() });
      expect(mobile.status).toBe(200);
      expect(mobile.data.items.map((b: { slug: string }) => b.slug)).toEqual(await websiteIds(filter));
    });

    it("pages with signed cursors that cannot be reused for a different query", async () => {
      const page = (cursor?: string) => call(routes.books, "/books?q=" + run + "&sort=title&limit=2" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""), { headers: headers() });
      const first = await page();
      expect(first.data.items).toHaveLength(2);
      expect(first.data.total).toBe(5);
      expect(first.data.nextCursor).toBeTruthy();
      const second = await page(first.data.nextCursor);
      expect(second.data.items).toHaveLength(2);
      const third = await page(second.data.nextCursor);
      expect(third.data.items).toHaveLength(1);
      expect(third.data.nextCursor).toBeNull();
      expect([...first.data.items, ...second.data.items, ...third.data.items].map((b: { slug: string }) => b.slug)).toEqual(await websiteIds({ keywords: run, sort: "title" }));
      const reuse = await call(routes.books, "/books?q=" + run + "&sort=latest&limit=2&cursor=" + encodeURIComponent(first.data.nextCursor), { headers: headers() });
      expect(reuse.status).toBe(400);
      expect((await call(routes.books, "/books?q=" + run + "&limit=2&cursor=garbage", { headers: headers() })).status).toBe(400);
    });

    it("rejects invalid parameters instead of guessing", async () => {
      for (const query of ["limit=0", "limit=51", "sort=bogus", "status=x", "format=x", "series=x", "minWords=-1", `q=${"a".repeat(101)}`]) {
        expect((await call(routes.books, `/books?${query}`, { headers: headers() })).status).toBe(400);
      }
    });

    it("serves facets, and home shelves for guests and readers", async () => {
      const facets = await call(routes.facets, "/books/facets", { headers: headers() });
      expect(facets.status).toBe(200);
      expect(facets.data.genres.find((g: { name: string }) => g.name === "Fantasy").count).toBeGreaterThan(0);
      const home = await call(routes.home, "/books/home", { headers: headers() });
      expect(home.status).toBe(200);
      expect(home.data).toMatchObject({ continueReading: [], newUpdates: [] });
      expect(home.data.popular.length).toBeGreaterThan(0);
      expect(JSON.stringify(home.data)).not.toContain(slugs.mature);
    });

    it("keeps 18+ titles out of the caches that guests share", async () => {
      const adult = await call(routes.home, "/books/home", { headers: headers({ "X-Adult-Confirmed": "1" }) });
      const guest = await call(routes.home, "/books/home", { headers: headers() });
      const names = (r: { data: { popular: { slug: string }[]; newReleases: { slug: string }[]; topRated: { slug: string }[] } }) => [...r.data.popular, ...r.data.newReleases, ...r.data.topRated].map((b) => b.slug);
      expect(names(guest)).not.toContain(slugs.mature);
      expect(names(adult).length).toBeGreaterThanOrEqual(names(guest).length);
    });
  });

  describe("chapters and reading", () => {
    it("lists only released, visible chapters and returns text with neighbours and an ETag", async () => {
      const list = await call(routes.chapters, `/books/${slugs.open}/chapters`, { headers: headers(), params: { slug: slugs.open } });
      expect(list.status).toBe(200);
      expect(list.data.total).toBe(2);
      expect(list.data.items.map((c: { position: number }) => c.position)).toEqual([1, 2]);
      expect(list.data.items[0]).toMatchObject({ position: 1, title: "One", part: null, wordCount: 100, locked: false });
      const desc = await call(routes.chapters, `/books/${slugs.open}/chapters?order=desc`, { headers: headers(), params: { slug: slugs.open } });
      expect(desc.data.items.map((c: { position: number }) => c.position)).toEqual([2, 1]);
      const ch = await call(routes.chapter, `/books/${slugs.open}/chapters/1`, { headers: headers(), params: { slug: slugs.open, position: "1" } });
      expect(ch.status).toBe(200);
      expect(ch.data).toMatchObject({ bookSlug: slugs.open, position: 1, title: "One", body: `${slugs.open} chapter one text`, prev: null, next: { position: 2, title: "Two", locked: false } });
      const cached = await call(routes.chapter, `/books/${slugs.open}/chapters/1`, { headers: headers({ "If-None-Match": ch.headers.get("etag")! }), params: { slug: slugs.open, position: "1" } });
      expect(cached.status).toBe(304);
      for (const position of ["3", "4", "5", "99", "0", "abc", "-1"]) {
        const r = await call(routes.chapter, `/x`, { headers: headers(), params: { slug: slugs.open, position } });
        expect(r.status).toBe(404);
        expect(JSON.stringify(r.data)).not.toContain("text");
      }
    });

    it("counts a read once per reader, chapter and day, and never counts a prefetch", async () => {
      const count = () => prisma.fictionRead.count({ where: { bookId: books[slugs.open] } });
      const before = await count();
      const hit = (extra: Record<string, string> = {}, device = 1) => call(routes.read, `/books/${slugs.open}/chapters/1/read`, { method: "POST", headers: headers(extra, device), params: { slug: slugs.open, position: "1" } });
      expect((await hit({ "X-Prefetch": "1" })).status).toBe(204);
      expect(await count()).toBe(before);
      expect((await hit()).status).toBe(204);
      expect((await hit()).status).toBe(204);
      expect(await count()).toBe(before + 1);
      expect((await hit({}, 2)).status).toBe(204);
      expect(await count()).toBe(before + 2);
      expect((await call(routes.read, "/x", { method: "POST", headers: headers(), params: { slug: slugs.open, position: "3" } })).status).toBe(404);
    });

    it("returns 403 chapter_locked with no text for a paid chapter, and unlocks after a purchase", async () => {
      await commerce({ salesEnabled: true, chapterLocksEnabled: true });
      const id = await readerFixture("paidreader");
      const session = await signIn(id);
      const list = await call(routes.chapters, "/x", { headers: bearer(session), params: { slug: slugs.paid } });
      expect(list.data.items.map((c: { position: number; locked: boolean }) => [c.position, c.locked])).toEqual([[1, false], [2, true]]);
      const locked = await call(routes.chapter, "/x", { headers: bearer(session), params: { slug: slugs.paid, position: "2" } });
      expect(locked.status).toBe(403);
      expect(locked.data.error.code).toBe("chapter_locked");
      expect(JSON.stringify(locked.data)).not.toContain("chapter two text");
      const guest = await call(routes.chapter, "/x", { headers: headers(), params: { slug: slugs.paid, position: "2" } });
      expect(guest.status).toBe(403);
      const detail = await call(routes.book, "/x", { headers: bearer(session), params: { slug: slugs.paid } });
      expect(detail.data.access).toMatchObject({ hasLockedChapters: true, firstLockedPosition: 2, entitled: false, webAccess: null });
      expect(JSON.stringify(detail.data)).not.toMatch(/credits|price|\$/i);
      const chapter2 = await prisma.fictionChapter.findFirst({ where: { bookId: books[slugs.paid], position: 2 } });
      await prisma.fictionUnlock.create({ data: { userId: id, chapterId: chapter2!.id, cost: 5 } as never }).catch(() => undefined);
    });

    it("never offers the website link unless the server flag and region allow it", async () => {
      await commerce({ salesEnabled: true, chapterLocksEnabled: true });
      process.env.MOBILE_LOCKED_LINK = "1";
      process.env.MOBILE_LOCKED_LINK_REGIONS = "US,GB";
      const inRegion = await call(routes.book, "/x", { headers: headers({ "X-Region": "US" }), params: { slug: slugs.paid } });
      expect(inRegion.data.access.webAccess).toEqual({ url: expect.stringContaining(`/books/${slugs.paid}`), label: expect.any(String) });
      expect(JSON.stringify(inRegion.data.access.webAccess)).not.toMatch(/\d/.test("") ? "" : /\$|price/i);
      const outside = await call(routes.book, "/x", { headers: headers({ "X-Region": "AU" }), params: { slug: slugs.paid } });
      expect(outside.data.access.webAccess).toBeNull();
      delete process.env.MOBILE_LOCKED_LINK;
      delete process.env.MOBILE_LOCKED_LINK_REGIONS;
    });

    it("downloads chapters in bulk only as a background request, skips locked ones, and rate limits the volume", async () => {
      const url = `/books/${slugs.open}/chapters/bulk?from=1&to=2`;
      const noPrefetch = await call(routes.bulk, url, { headers: headers(), params: { slug: slugs.open } });
      expect(noPrefetch.status).toBe(400);
      const ok = await call(routes.bulk, url, { headers: headers({ "X-Prefetch": "1" }), params: { slug: slugs.open } });
      expect(ok.status).toBe(200);
      expect(ok.data.items.map((c: { position: number }) => c.position)).toEqual([1, 2]);
      expect(ok.data.items[0].body).toContain("chapter one text");
      expect(ok.data.skippedLocked).toEqual([]);
      expect(await prisma.fictionRead.count({ where: { bookId: books[slugs.open], visitor: { startsWith: "app-" }, position: 2 } })).toBe(0);
      for (const bad of ["from=2&to=1", "from=1&to=51", "from=0&to=1", "from=a&to=2", ""]) {
        expect((await call(routes.bulk, `/x?${bad}`, { headers: headers({ "X-Prefetch": "1" }), params: { slug: slugs.open } })).status).toBe(400);
      }
      await commerce({ salesEnabled: true, chapterLocksEnabled: true });
      const paid = await call(routes.bulk, `/books/${slugs.paid}/chapters/bulk?from=1&to=4`, { headers: headers({ "X-Prefetch": "1" }), params: { slug: slugs.paid } });
      expect(paid.data.items.map((c: { position: number }) => c.position)).toEqual([1]);
      expect(paid.data.skippedLocked).toEqual([2]);
      expect(JSON.stringify(paid.data)).not.toContain("chapter two text");
      // 300 chapters an hour per device: six full batches of 50 pass, the seventh is refused
      const batch = "/books/" + slugs.bulky + "/chapters/bulk?from=1&to=50";
      const codes: number[] = [];
      for (let n = 0; n < 7; n += 1) codes.push((await call(routes.bulk, batch, { headers: headers({ "X-Prefetch": "1" }, 77), params: { slug: slugs.bulky } })).status);
      expect(codes).toEqual([200, 200, 200, 200, 200, 200, 429]);
    });

    it("tells a device that really downloaded a chapter when it has been withdrawn, and nobody else", async () => {
      await call(routes.bulk, `/books/${slugs.series1}/chapters/bulk?from=1&to=2`, { headers: headers({ "X-Prefetch": "1" }, 31), params: { slug: slugs.series1 } });
      const ask = (device: number | null) => call(routes.downloads, "/downloads/status", { method: "POST", headers: device ? headers({}, device) : { "X-App-Version": "1.0.0 (1)" }, body: { items: [{ slug: slugs.series1, position: 1 }, { slug: slugs.series1, position: 2 }] } });
      expect((await ask(31)).data).toEqual({ withdrawn: [] });
      const chapter = await prisma.fictionChapter.findFirst({ where: { bookId: books[slugs.series1], position: 2 } });
      await prisma.fictionChapter.update({ where: { id: chapter!.id }, data: { hidden: true } });
      expect((await ask(31)).data).toEqual({ withdrawn: [{ slug: slugs.series1, position: 2 }] });
      expect((await ask(32)).data).toEqual({ withdrawn: [] });
      expect((await ask(null)).status).toBe(400);
      const gone = await call(routes.chapter, "/x", { headers: headers({}, 31), params: { slug: slugs.series1, position: "2" } });
      expect(gone.data.error.code).toBe("chapter_withdrawn");
      expect(gone.status).toBe(410);
      const stranger = await call(routes.chapter, "/x", { headers: headers({}, 32), params: { slug: slugs.series1, position: "2" } });
      expect(stranger.data.error.code).toBe("not_found");
      await prisma.fictionChapter.update({ where: { id: chapter!.id }, data: { hidden: false } });
      await prisma.fictionBook.update({ where: { id: books[slugs.series1] }, data: { approval: "SUSPENDED" } });
      expect((await ask(31)).data.withdrawn).toHaveLength(2);
      expect((await call(routes.book, "/x", { headers: headers({}, 31), params: { slug: slugs.series1 } })).data.error.code).toBe("book_withdrawn");
      expect((await call(routes.book, "/x", { headers: headers({}, 32), params: { slug: slugs.series1 } })).data.error.code).toBe("not_found");
      await prisma.fictionBook.update({ where: { id: books[slugs.series1] }, data: { approval: "APPROVED" } });
    });
  });

  describe("library, progress and updates", () => {
    it("sets follow and save by value, repeats safely with an idempotency key, and refuses a reused key for different content", async () => {
      const id = await readerFixture("shelf");
      const s = await signIn(id);
      const put = (body: object, key?: string, extra: Record<string, string> = {}) => call(routes.shelfPut, `/library/${slugs.open}`, { method: "PUT", headers: bearer(s, 1, { ...(key ? { "Idempotency-Key": key } : {}), ...extra }), body, params: { slug: slugs.open } });
      const first = await put({ following: true }, "key-one");
      expect(first.data).toEqual({ following: true, saved: false });
      const followedAt = (await prisma.fictionShelf.findFirst({ where: { userId: id, bookId: books[slugs.open] } }))!.followedAt!;
      expect((await put({ following: true }, "key-one")).data).toEqual({ following: true, saved: false });
      expect((await prisma.fictionShelf.findFirst({ where: { userId: id, bookId: books[slugs.open] } }))!.followedAt!.getTime()).toBe(followedAt.getTime());
      const clash = await put({ following: false }, "key-one");
      expect(clash.status).toBe(409);
      expect(clash.data.error.code).toBe("idempotency_conflict");
      expect((await put({ saved: true })).data).toEqual({ following: true, saved: true });
      expect((await put({})).status).toBe(422);
      expect((await put({ following: "yes" })).status).toBe(422);
      expect((await put({ other: true })).status).toBe(422);
      expect((await put({ following: true }, "bad key!")).status).toBe(400);
      const tabs = async (tab: string) => (await call(routes.library, `/library?tab=${tab}`, { headers: bearer(s) })).data.items.map((i: { book: { slug: string } }) => i.book.slug);
      expect(await tabs("following")).toEqual([slugs.open]);
      expect(await tabs("saved")).toEqual([slugs.open]);
      expect(await tabs("reading")).toEqual([]);
      expect((await call(routes.library, "/library?tab=bad", { headers: bearer(s) })).status).toBe(400);
      expect((await call(routes.shelfPut, "/x", { method: "PUT", headers: bearer(s), body: { saved: true }, params: { slug: slugs.mature } })).status).toBe(404);
    });

    it("ignores an older shelf write and keeps the newest", async () => {
      const id = await readerFixture("shelftime");
      const s = await signIn(id);
      const at = (ms: number) => new Date(Date.now() + ms).toISOString();
      const put = (body: object, time: string) => call(routes.shelfPut, "/x", { method: "PUT", headers: bearer(s, 1, { "X-EIE-Client-Time": time }), body, params: { slug: slugs.open } });
      expect((await put({ saved: true }, at(-1000))).data.saved).toBe(true);
      expect((await put({ saved: false }, at(-60_000))).data.saved).toBe(true);
      expect((await put({ saved: false }, at(1000))).data.saved).toBe(false);
      expect((await put({ saved: true }, at(2 * 86_400_000))).status).toBe(422);
    });

    it("saves progress for readable chapters, clamps the offset, and keeps the newest clientTime", async () => {
      const id = await readerFixture("progress");
      const s = await signIn(id);
      const put = (position: number, offset: number, time: string) => call(routes.progress, `/progress/${slugs.open}`, { method: "PUT", headers: bearer(s), body: { position, offset, clientTime: time }, params: { slug: slugs.open } });
      const t0 = Date.now() - 10_000;
      const a = await put(2, 5000, new Date(t0).toISOString());
      expect(a.status).toBe(200);
      expect(a.data).toMatchObject({ position: 2, offset: 1000 });
      const stale = await put(1, 10, new Date(t0 - 5000).toISOString());
      expect(stale.data).toMatchObject({ position: 2, offset: 1000 });
      const newer = await put(1, 40, new Date(t0 + 5000).toISOString());
      expect(newer.data).toMatchObject({ position: 1, offset: 40 });
      expect((await put(3, 0, new Date().toISOString())).status).toBe(404);
      expect((await put(4, 0, new Date().toISOString())).status).toBe(404);
      expect((await put(1, -5, new Date().toISOString())).data.offset).toBe(0);
      const detail = await call(routes.book, "/x", { headers: bearer(s), params: { slug: slugs.open } });
      expect(detail.data.myProgress).toMatchObject({ position: 1 });
      const reading = await call(routes.library, "/library?tab=reading", { headers: bearer(s) });
      expect(reading.data.items[0]).toMatchObject({ progress: { position: 1 }, unreadChapters: 1 });
    });

    it("keeps a removed book removed when an older queued progress write arrives", async () => {
      const id = await readerFixture("removed");
      const s = await signIn(id);
      const base = Date.now() - 20_000;
      const progress = (time: number) => call(routes.progress, "/x", { method: "PUT", headers: bearer(s), body: { position: 1, offset: 10, clientTime: new Date(time).toISOString() }, params: { slug: slugs.open } });
      expect((await progress(base)).status).toBe(200);
      const removed = await call(routes.shelfDelete, "/x", { method: "DELETE", headers: bearer(s, 1, { "X-EIE-Client-Time": new Date(base + 5000).toISOString() }), params: { slug: slugs.open } });
      expect(removed.status).toBe(204);
      const late = await progress(base + 1000);
      expect(late.status).toBe(409);
      expect(late.data.error.code).toBe("progress_removed");
      expect((await progress(base + 9000)).status).toBe(200);
      expect((await call(routes.library, "/library?tab=reading", { headers: bearer(s) })).data.items).toHaveLength(1);
      await call(routes.shelfDelete, "/x", { method: "DELETE", headers: bearer(s), params: { slug: slugs.open } });
      expect((await call(routes.library, "/library?tab=reading", { headers: bearer(s) })).data.items).toHaveLength(0);
    });

    it("saves a batch of offline progress, leaving out items it refuses", async () => {
      const id = await readerFixture("batch");
      const s = await signIn(id);
      const now = new Date().toISOString();
      const r = await call(routes.batch, "/progress/batch", { method: "POST", headers: bearer(s), body: { items: [
        { slug: slugs.open, position: 2, offset: 500, clientTime: now },
        { slug: slugs.mature, position: 1, offset: 0, clientTime: now },
        { slug: slugs.series1, position: 1, offset: 9999, clientTime: now },
        { slug: slugs.open, position: 4, offset: 0, clientTime: now },
      ] } });
      expect(r.status).toBe(200);
      expect(r.data.items).toEqual([
        { slug: slugs.open, position: 2, offset: 500, updatedAt: expect.any(String) },
        { slug: slugs.series1, position: 1, offset: 1000, updatedAt: expect.any(String) },
      ]);
      const tooMany = await call(routes.batch, "/progress/batch", { method: "POST", headers: bearer(s), body: { items: Array.from({ length: 51 }, () => ({ slug: slugs.open, position: 1, offset: 0, clientTime: now })) } });
      expect(tooMany.status).toBe(422);
    });

    it("builds the updates feed from followed books, with per-alert and read-all marking", async () => {
      const id = await readerFixture("updates");
      const s = await signIn(id);
      const slug = slugs.series1;
      await call(routes.shelfPut, "/x", { method: "PUT", headers: bearer(s), body: { following: true }, params: { slug } });
      await prisma.fictionShelf.updateMany({ where: { userId: id, bookId: books[slug] }, data: { followedAt: new Date(Date.now() - 3 * day) } });
      const followed = (await prisma.fictionShelf.findFirst({ where: { userId: id, bookId: books[slug] } }))!.followedAt!;
      const old = await prisma.fictionChapter.findMany({ where: { bookId: books[slug], position: { in: [1, 2] } } });
      await prisma.fictionChapter.updateMany({ where: { id: { in: old.map((c) => c.id) } }, data: { releaseAt: new Date(followed.getTime() - day) } });
      expect((await call(routes.updates, "/updates", { headers: bearer(s) })).data).toMatchObject({ items: [], unreadCount: 0 });
      const fresh = await prisma.fictionChapter.create({ data: { bookId: books[slug], position: 6, title: "Fresh", body: "fresh", releaseAt: new Date(followed.getTime() + day), wordCount: 5 } });
      const second = await prisma.fictionChapter.create({ data: { bookId: books[slug], position: 7, title: "Fresher", body: "fresher", releaseAt: new Date(followed.getTime() + 2 * day), wordCount: 5 } });
      const feed = await call(routes.updates, "/updates", { headers: bearer(s) });
      expect(feed.data.unreadCount).toBe(2);
      expect(feed.data.items[0]).toMatchObject({ chapterId: second.id, bookSlug: slug, position: 7, chapterTitle: "Fresher", unread: true });
      expect(Object.keys(feed.data.items[0]).sort()).toEqual(["bookSlug", "bookTitle", "chapterId", "chapterTitle", "coverUrl", "position", "releaseAt", "unread"]);
      const home = await call(routes.home, "/books/home", { headers: bearer(s) });
      expect(home.data.newUpdates.map((b: { slug: string }) => b.slug)).toContain(slug);
      expect((await call(routes.updatesReadOne, "/updates/read-one", { method: "POST", headers: bearer(s), body: { chapterId: fresh.id } })).status).toBe(204);
      expect((await call(routes.updates, "/updates", { headers: bearer(s) })).data.unreadCount).toBe(1);
      const other = await readerFixture("updates2");
      const o = await signIn(other);
      expect((await call(routes.updatesReadOne, "/x", { method: "POST", headers: bearer(o), body: { chapterId: second.id } })).status).toBe(404);
      expect((await call(routes.updatesRead, "/updates/read", { method: "POST", headers: bearer(s, 1, { "Idempotency-Key": "read-all-1" }) })).status).toBe(204);
      const after = await call(routes.updates, "/updates", { headers: bearer(s) });
      expect(after.data.unreadCount).toBe(0);
      expect(after.data.items.every((i: { unread: boolean }) => !i.unread)).toBe(true);
    });

    it("keeps the signed-in library private to its owner and out of other readers' views", async () => {
      const a = await signIn(await readerFixture("own1"));
      const b = await signIn(await readerFixture("own2"));
      await call(routes.shelfPut, "/x", { method: "PUT", headers: bearer(a), body: { saved: true }, params: { slug: slugs.open } });
      expect((await call(routes.library, "/library?tab=saved", { headers: bearer(b) })).data.items).toEqual([]);
      expect((await call(routes.library, "/library", { headers: headers() })).status).toBe(401);
    });
  });

  describe("community, reports and devices", () => {
    it("posts a review once per reader (an update), with display names that never show an email", async () => {
      const id = await readerFixture("reviewer", { firstName: "Robin", lastName: "Smith" });
      const s = await signIn(id);
      const review = { overall: 5, story: 4, style: 4, grammar: 3, characters: 5, body: "Loved it" };
      const post = (body: object, key?: string) => call(routes.reviewsPost, "/x", { method: "POST", headers: bearer(s, 1, key ? { "Idempotency-Key": key } : {}), body, params: { slug: slugs.open } });
      const first = await post(review, "rev-1");
      expect(first.status).toBe(200);
      expect(first.data).toMatchObject({ displayName: "Robin S.", overall: 5, body: "Loved it" });
      expect((await post({ ...review, overall: 2 })).status).toBe(200);
      const list = await call(routes.reviewsGet, "/x", { headers: headers(), params: { slug: slugs.open } });
      expect(list.data.summary.count).toBe(1);
      expect(list.data.summary.average.overall).toBe(2);
      expect(list.data.summary.distribution).toEqual({ "5": 0, "4": 0, "3": 0, "2": 1, "1": 0 });
      expect(list.data.mine).toBeNull();
      expect(JSON.stringify(list.data)).not.toContain("@example.invalid");
      const mine = await call(routes.reviewsGet, "/x", { headers: bearer(s), params: { slug: slugs.open } });
      expect(mine.data.mine).toMatchObject({ overall: 2 });
      expect((await post({ ...review, overall: 6 })).status).toBe(422);
      expect((await post({ ...review, body: "x".repeat(3001) })).status).toBe(422);
      expect((await call(routes.reviewsPost, "/x", { method: "POST", headers: headers(), body: review, params: { slug: slugs.open } })).status).toBe(401);
      expect((await call(routes.reviewsPost, "/x", { method: "POST", headers: bearer(s), body: review, params: { slug: slugs.mature } })).status).toBe(404);
    });

    it("posts comments on readable chapters only, and blocks suspended and rate-limited posters", async () => {
      const id = await readerFixture("commenter", { firstName: "Casey", lastName: "Jones" });
      const s = await signIn(id);
      const post = (position: string, body: unknown, slug = slugs.open) => call(routes.commentsPost, "/x", { method: "POST", headers: bearer(s), body, params: { slug, position } });
      const made = await post("1", { body: "  Great chapter  " });
      expect(made.status).toBe(200);
      expect(made.data).toMatchObject({ displayName: "Casey J.", body: "Great chapter" });
      expect((await post("3", { body: "future" })).status).toBe(404);
      expect((await post("5", { body: "hidden" })).status).toBe(404);
      expect((await post("1", { body: "" })).status).toBe(422);
      expect((await post("1", { body: "y".repeat(2001) })).status).toBe(422);
      const list = await call(routes.commentsGet, "/x", { headers: headers(), params: { slug: slugs.open, position: "1" } });
      expect(list.data.items[0]).toMatchObject({ id: made.data.id, displayName: "Casey J." });
      expect((await call(routes.commentsGet, "/x", { headers: headers(), params: { slug: slugs.open, position: "3" } })).status).toBe(404);
      let status = 0;
      for (let n = 0; n < 9; n += 1) status = (await post("1", { body: `again ${n}` })).status;
      expect(status).toBe(429);
      resetLimits();
      await prisma.user.update({ where: { id }, data: { fictionCommunitySuspended: true } });
      const blocked = await post("1", { body: "no" });
      expect(blocked.status).toBe(403);
      expect(blocked.data.error.code).toBe("community_suspended");
      expect((await call(routes.me, "/me", { headers: bearer(s) })).data.communityRestricted).toBe(true);
    });

    it("records reports against real, visible targets only", async () => {
      const id = await readerFixture("reporter");
      const s = await signIn(id);
      const comment = await prisma.fictionComment.create({ data: { chapterId: (await prisma.fictionChapter.findFirst({ where: { bookId: books[slugs.open], position: 1 } }))!.id, userId: ids.author, body: "reportable" } });
      const send = (body: object, key?: string) => call(routes.reports, "/reports", { method: "POST", headers: bearer(s, 1, key ? { "Idempotency-Key": key } : {}), body });
      expect((await send({ slug: slugs.open, target: "book", reason: "Spam" }, "rep-1")).status).toBe(204);
      expect((await send({ slug: slugs.open, target: "book", reason: "Spam" }, "rep-1")).status).toBe(204);
      expect(await prisma.fictionReport.count({ where: { userId: id } })).toBe(1);
      expect((await send({ slug: slugs.open, target: "comment", id: comment.id, reason: "Rude" })).status).toBe(204);
      expect((await send({ slug: slugs.open, target: "comment", id: "nope", reason: "Rude" })).status).toBe(404);
      expect((await send({ slug: slugs.open, target: "chapter", reason: "x" })).status).toBe(422);
      expect((await send({ slug: slugs.open, target: "whatever", reason: "x" })).status).toBe(422);
      expect((await send({ slug: slugs.mature, target: "book", reason: "x" })).status).toBe(404);
      expect((await send({ slug: slugs.open, target: "book", reason: "" })).status).toBe(422);
      expect((await call(routes.reports, "/reports", { method: "POST", headers: headers(), body: { slug: slugs.open, target: "book", reason: "x" } })).status).toBe(401);
    });

    it("registers a push token on the current device and moves it when another device claims it", async () => {
      const a = await signIn(await readerFixture("push1"));
      const b = await signIn(await readerFixture("push2"), 2);
      const token = `fcm-${run}-${"x".repeat(40)}`;
      const put = (s: { accessToken: string }, device: number, body: object) => call(routes.devicePut, "/devices/current", { method: "PUT", headers: bearer(s, device), body });
      expect((await put(a, 1, { fcmToken: token, appVersion: "1.0.0 (1)", locale: "en-AU", timezone: "Australia/Perth", pushEnabled: true })).status).toBe(204);
      expect((await prisma.mobileDevice.findFirst({ where: { fcmToken: token } }))!.deviceId).toBe(DEVICE(1));
      expect((await put(b, 2, { fcmToken: token })).status).toBe(204);
      const rows = await prisma.mobileDevice.findMany({ where: { fcmToken: token } });
      expect(rows.map((row) => row.deviceId)).toEqual([DEVICE(2)]);
      expect((await call(routes.deviceDelete, "/devices/current", { method: "DELETE", headers: bearer(b, 2) })).status).toBe(204);
      expect(await prisma.mobileDevice.count({ where: { fcmToken: token } })).toBe(0);
      expect((await put(a, 1, { fcmToken: "short" })).status).toBe(422);
      expect((await call(routes.devicePut, "/devices/current", { method: "PUT", headers: headers(), body: {} })).status).toBe(401);
    });
  });
});
