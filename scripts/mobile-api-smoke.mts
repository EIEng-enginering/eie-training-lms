/* eslint-disable @typescript-eslint/no-explicit-any -- a smoke script reading loosely typed JSON */
// Walks the whole mobile reader journey against a running site and prints PASS or FAIL for each step.
//   node --import tsx scripts/mobile-api-smoke.mts <site origin> [--book <slug>] [--insecure-local]
// Config, taxonomy, browse, detail, chapter, sign up, sign in, refresh, follow, progress, library, updates, review, comment, report,
// devices, sign out. It creates one throwaway reader on the site it is pointed at, so use it only on a local or staging site, never production.
// Secrets are never printed. Exit code 0 only when every step passes.
const argv = process.argv.slice(2);
const origin = (argv.find((a) => !a.startsWith("--")) ?? "").replace(/\/$/, "");
if (!origin) throw new Error("Usage: mobile-api-smoke.mts <site origin> [--book slug]");
const host = new URL(origin).hostname;
const local = ["localhost", "127.0.0.1", "10.0.2.2"].includes(host);
if (/^(www\.)?training\.eieng\.com\.au$/.test(host)) throw new Error("Refusing to run against the production site: this script creates an account.");
if (!local && !origin.startsWith("https://")) throw new Error("Use an https:// address (plain http is only allowed for localhost).");
const base = `${origin}/api/mobile/v1`;
const wantedBook = argv.includes("--book") ? argv[argv.indexOf("--book") + 1] : undefined;

const device = crypto.randomUUID();
const stamp = Date.now().toString(36);
const password = `Smoke-${crypto.randomUUID().slice(0, 8)}-Aa1`;
const email = `smoke-${stamp}@example.invalid`;
const username = `smoke${stamp}`;
let failures = 0;
let access = "";
let refresh = "";

type Reply = { status: number; data: any; headers: Headers };
async function call(method: string, path: string, init: { body?: unknown; auth?: boolean; headers?: Record<string, string> } = {}): Promise<Reply> {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "X-App-Version": "1.0.0 (1)", "X-Device-Id": device, ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.auth === false || !access ? {} : { Authorization: `Bearer ${access}` }), ...init.headers },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await response.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, headers: response.headers };
}

async function step(name: string, run: () => Promise<string | void>) {
  try {
    const note = await run();
    console.log(`PASS  ${name}${note ? `  (${note})` : ""}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL  ${name}  ${error instanceof Error ? error.message : String(error)}`);
  }
}
const expect = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
const is = (reply: Reply, status: number) => expect(reply.status === status, `expected ${status}, got ${reply.status} ${JSON.stringify(reply.data)?.slice(0, 160)}`);

let slug = "";
let chapterCount = 0;

await step("config", async () => {
  const r = await call("GET", "/config", { auth: false });
  is(r, 200);
  expect(r.data.apiVersion === 1 && !r.data.maintenance.active, "unexpected config");
  expect(r.data.features.lockedChapterLink === false, "locked chapter link must be off");
  expect(origin.startsWith("http://") || String(r.data.siteUrl).startsWith("https://"), "siteUrl must be https");
  return `min ${r.data.minAppVersion}, site ${r.data.siteUrl}`;
});
await step("taxonomy", async () => { const r = await call("GET", "/taxonomy", { auth: false }); is(r, 200); expect(r.data.genres.length > 0, "no genres"); const again = await call("GET", "/taxonomy", { auth: false, headers: { "If-None-Match": r.headers.get("etag") ?? "" } }); is(again, 304); });
await step("browse (guest)", async () => {
  const r = await call("GET", `/books?limit=10${wantedBook ? `&q=${encodeURIComponent(wantedBook)}` : ""}`, { auth: false });
  is(r, 200);
  expect(r.data.items.length > 0, "the catalogue is empty: seed demo books first");
  expect(r.data.items.every((b: any) => b.mature === false), "a guest was shown an 18+ title");
  slug = wantedBook ?? r.data.items[0].slug;
  return `${r.data.total} titles`;
});
await step("home shelves", async () => { const r = await call("GET", "/books/home", { auth: false }); is(r, 200); expect(Array.isArray(r.data.popular), "no popular shelf"); });
await step("book detail", async () => { const r = await call("GET", `/books/${slug}`, { auth: false }); is(r, 200); chapterCount = r.data.chapterCount; expect(r.data.myShelf === null, "guest has a shelf"); return `${r.data.title}, ${chapterCount} chapters`; });
await step("cover", async () => { const r = await fetch(`${base}/books/${slug}/cover?w=300`, { headers: { "X-App-Version": "1.0.0 (1)", "X-Device-Id": device } }); expect(r.status === 200 || r.status === 404, `cover answered ${r.status}`); await r.arrayBuffer(); return String(r.status); });
await step("chapter list and first chapter", async () => {
  const list = await call("GET", `/books/${slug}/chapters`, { auth: false });
  is(list, 200);
  expect(list.data.items.length > 0, "no readable chapters");
  const first = list.data.items.find((c: any) => !c.locked)?.position ?? 1;
  const r = await call("GET", `/books/${slug}/chapters/${first}`, { auth: false });
  is(r, 200);
  expect(typeof r.data.body === "string" && r.data.body.length > 20, "chapter has no text");
  const cached = await call("GET", `/books/${slug}/chapters/${first}`, { auth: false, headers: { "If-None-Match": r.headers.get("etag") ?? "" } });
  is(cached, 304);
  return `chapter ${first}`;
});
await step("hidden books are a plain 404", async () => { const r = await call("GET", `/books/${slug}-does-not-exist`, { auth: false }); is(r, 404); expect(r.data.error.code === "not_found", "wrong code"); });
await step("library needs sign in", async () => is(await call("GET", "/library", { auth: false }), 401));
await step("register", async () => {
  const r = await call("POST", "/auth/register", { auth: false, body: { firstName: "Smoke", lastName: "Test", email, username, password, termsAccepted: true, device: { id: device, name: "Smoke script", platform: "android", appVersion: "1.0.0 (1)" } } });
  expect(r.status === 201 || r.status === 202, `register answered ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`);
  if (r.status === 201) { access = r.data.session.accessToken; refresh = r.data.session.refreshToken; return "active at once"; }
  return "verification email required: stop here and verify the address";
});
if (!access) {
  await step("sign in", async () => {
    const r = await call("POST", "/auth/login", { auth: false, body: { identifier: username, password, device: { id: device, name: "Smoke script", platform: "android", appVersion: "1.0.0 (1)" } } });
    is(r, 200);
    access = r.data.accessToken; refresh = r.data.refreshToken;
  });
}
await step("who am I", async () => { const r = await call("GET", "/me"); is(r, 200); expect(r.data.username === username, "wrong account"); expect(r.data.devices.some((d: any) => d.current), "no current device"); });
await step("refresh rotates the token", async () => {
  const r = await call("POST", "/auth/refresh", { auth: false, body: { refreshToken: refresh, deviceId: device } });
  is(r, 200);
  expect(r.data.refreshToken !== refresh, "refresh token did not rotate");
  const oldToken = refresh;
  access = r.data.accessToken; refresh = r.data.refreshToken;
  const replay = await call("POST", "/auth/refresh", { auth: false, body: { refreshToken: oldToken, deviceId: device } });
  is(replay, 401);
  const dead = await call("POST", "/auth/refresh", { auth: false, body: { refreshToken: refresh, deviceId: device } });
  is(dead, 401);
  // replaying an old token ends the whole session, so sign in again for the rest of the walk
  const again = await call("POST", "/auth/login", { auth: false, body: { identifier: username, password, device: { id: device, name: "Smoke script", platform: "android", appVersion: "1.0.0 (1)" } } });
  is(again, 200);
  access = again.data.accessToken; refresh = again.data.refreshToken;
  return "replay refused";
});
await step("follow and save", async () => { const r = await call("PUT", `/library/${slug}`, { body: { following: true, saved: true }, headers: { "Idempotency-Key": crypto.randomUUID() } }); is(r, 200); expect(r.data.following && r.data.saved, "state not saved"); });
await step("progress", async () => { const r = await call("PUT", `/progress/${slug}`, { body: { position: 1, offset: 250, clientTime: new Date().toISOString() } }); is(r, 200); expect(r.data.offset === 250, "offset not stored"); });
await step("library shows the book", async () => { const r = await call("GET", "/library?tab=reading"); is(r, 200); expect(r.data.items.some((i: any) => i.book.slug === slug), "book missing from Continue Reading"); });
await step("book detail knows my state", async () => { const r = await call("GET", `/books/${slug}`); is(r, 200); expect(r.data.myShelf?.following === true && r.data.myProgress?.position === 1, "my state missing"); });
await step("updates feed", async () => { const r = await call("GET", "/updates"); is(r, 200); expect(typeof r.data.unreadCount === "number", "no unread count"); const m = await call("POST", "/updates/read", { headers: { "Idempotency-Key": crypto.randomUUID() } }); is(m, 204); });
await step("read event", async () => is(await call("POST", `/books/${slug}/chapters/1/read`), 204));
await step("review", async () => { const r = await call("POST", `/books/${slug}/reviews`, { body: { overall: 5, story: 5, style: 4, grammar: 4, characters: 5, body: "Smoke test review" } }); is(r, 200); const list = await call("GET", `/books/${slug}/reviews`); is(list, 200); expect(list.data.mine?.overall === 5, "own review not returned"); });
await step("comment", async () => { const r = await call("POST", `/books/${slug}/chapters/1/comments`, { body: { body: "Smoke test comment" } }); is(r, 200); const list = await call("GET", `/books/${slug}/chapters/1/comments`); is(list, 200); expect(list.data.items.some((c: any) => c.id === r.data.id), "comment missing from the list"); });
await step("report", async () => is(await call("POST", "/reports", { body: { slug, target: "book", reason: "Smoke test report" } }), 204));
await step("device registration", async () => {
  is(await call("PUT", "/devices/current", { body: { fcmToken: `smoke-${stamp}-${"x".repeat(40)}`, appVersion: "1.0.0 (1)", locale: "en-AU", timezone: "Australia/Perth", pushEnabled: true } }), 204);
  is(await call("DELETE", "/devices/current"), 204);
});
await step("18+ confirmation on the account", async () => { is(await call("PUT", "/me/adult-confirmation", { body: { confirmed: true } }), 204); const me = await call("GET", "/me"); expect(me.data.adultConfirmed === true, "not recorded"); });
await step("remove from library", async () => { is(await call("DELETE", `/library/${slug}`), 204); const r = await call("GET", "/library?tab=reading"); expect(!r.data.items.some((i: any) => i.book.slug === slug), "still in the library"); });
await step("sign out", async () => { is(await call("POST", "/auth/logout", { auth: false, body: { refreshToken: refresh } }), 204); is(await call("GET", "/me"), 401); });

console.log(failures ? `\n${failures} step(s) FAILED` : "\nAll steps passed");
process.exit(failures ? 1 : 0);
