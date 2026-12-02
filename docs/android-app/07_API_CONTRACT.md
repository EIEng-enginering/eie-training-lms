# 07. Mobile API contract (version 1)

**Status: to be built on the website.** None of these endpoints exist yet. This file is the agreement between the app and the website. The app is built against it (and against the mock responses in `data/sample_responses`), and the website team builds the endpoints from it using the existing library code (see `10_WEBSITE_BACKEND_WORK.md`). `openapi_mobile_v1.yaml` is the same contract as an OpenAPI file; generate the Retrofit/DTO layer from it or keep the two in step.

Base URL: `https://<site>/api/mobile/v1/` (the site is the EIE Training website). All paths below are relative to it. JSON only, UTF-8, camelCase, ISO 8601 UTC timestamps (`2026-12-02T05:01:00Z`).

## 1. Conventions

### 1.1 Headers sent by the app
| Header | When | Meaning |
|---|---|---|
| `Authorization: Bearer <accessToken>` | signed in | Identifies the reader. Absent for guests |
| `X-App-Version: 1.0.0 (12)` | always | Marketing version and build; used for `minAppVersion` and diagnostics |
| `X-Device-Id: <uuid>` | always | Random UUID generated on install; stored in app storage; not a hardware id |
| `X-Adult-Confirmed: 1` | guests only, after they confirmed they are 18+ on the device | Lets the server include 18+ titles for a guest. Signed-in readers do not send it: the server uses `adultConfirmedAt` on the account |
| `Accept-Language: en-AU` | always | Reserved |
| `If-None-Match: "<etag>"` | on cached resources | Conditional requests (`304` when unchanged) |
| `X-Prefetch: 1` | background downloads and prefetch | The server must not count these as reads |

### 1.2 Success and error shapes
Success returns the resource directly (no envelope). Lists return `{ "items": [...], "nextCursor": "..." | null, "total": 123 }` (`total` only where stated).

Errors always use this body and a correct HTTP status:
```json
{ "error": { "code": "chapter_locked", "message": "This chapter is not available to you.", "retryAfterSeconds": null, "details": null } }
```
| HTTP | `code` | When | App behaviour |
|---|---|---|---|
| 400 | `bad_request` | Invalid or missing field | Show a generic message, log |
| 401 | `unauthorized` | Missing, expired or revoked access token | Refresh once, then sign out |
| 401 | `invalid_credentials` | Wrong identifier or password | Show *Check your details* |
| 403 | `email_not_verified` | Account still pending verification | Show verify-email message |
| 403 | `account_inactive` | Suspended or closed account | Show inactive message, sign out |
| 400 | `invalid_token` | A verify-email or reset-password link is expired or already used | Show *This link has expired* with a request-a-new-one button |
| 409 | `email_taken` | Registration with an email that has an account | Show the message in `03_...` |
| 409 | `username_taken` | Registration with a username that is in use | Ask for another username |
| 403 | `community_suspended` | Cannot review or comment | Hide post controls, show notice |
| 403 | `downloads_not_permitted` | Offline caching of this book is not allowed for this reader | Skip the download, show a short message |
| 403 | `chapter_locked` | The chapter needs payment the reader has not made | Show the locked message (no money text) |
| 404 | `not_found` | Missing, hidden, withdrawn, 18+ without confirmation, invitation-only without access, or a future chapter | *This title is not available.* Never reveal why |
| 409 | `conflict` | Reserved for write conflicts | Refetch |
| 410 | `upgrade_required` | App version is below `minAppVersion` | Blocking update screen |
| 422 | `validation_failed` | Field-level problems in `details` | Show field messages |
| 429 | `rate_limited` | Too many requests | Honour `retryAfterSeconds` / `Retry-After` |
| 503 | `maintenance` | Site in maintenance | Show the message from `/config` |
| 5xx | `server_error` | Anything else | Retry with back-off |

### 1.3 Paging
Cursor paging: `?limit=20&cursor=<opaque>`; `limit` 1 to 50 (default 20). Cursors are opaque strings and expire after 24 hours (`400 bad_request` if invalid; restart the list). `total` is returned on `/books` only.

### 1.4 Caching
Responses that can be cached send `ETag` and `Cache-Control`. The app must send `If-None-Match`. Covers: `Cache-Control: public, max-age=604800, immutable` with the URL containing a version (`?v=<hash>`), unlike the website's current `no-store` cover route. Chapter bodies: `ETag` of `updatedAt`.

### 1.5 Rate limits
The server already limits several actions per reader per minute: follow/save 30, progress 45, comment 8, review 4, report 5. The mobile API keeps those and adds: login 10 per 10 minutes per identifier and per device, refresh 30 per hour per device, read events 120 per hour, general GET 300 per minute per device. A limited call returns `429` with `Retry-After`.

### 1.6 Idempotency and ordering
Write calls that the app may repeat after a network failure are idempotent: `PUT` for follow/save/progress; `POST` for reviews (upsert), comments and reports accept an `Idempotency-Key: <uuid>` header and the server returns the original result for a repeat within 24 hours.

---

## 2. Endpoints

### 2.1 Config and taxonomy
**`GET /config`** (no auth)
```json
{
  "apiVersion": 1,
  "minAppVersion": "1.0.0",
  "latestAppVersion": "1.2.0",
  "maintenance": { "active": false, "message": null },
  "siteUrl": "https://www.example.org",
  "features": { "comments": true, "reviews": true, "pushAlerts": true, "offlineDownloads": true, "lockedChapterLink": false, "requireIntegrity": false, "registration": true },
  "limits": { "commentMax": 2000, "reviewMax": 3000, "reportMax": 1200, "pageSizeMax": 50, "downloadBatchMax": 50 },
  "taxonomyVersion": "2026-12-05.1",
  "legal": { "privacyUrl": "https://.../privacy", "termsUrl": "https://.../terms", "deleteAccountUrl": "https://.../account/delete", "supportEmail": "support@example.org" }
}
```

**`GET /taxonomy`** (no auth, `ETag`)
```json
{
  "version": "2026-12-05.1",
  "genres": [ { "group": "Fantasy", "items": ["Fantasy", "Epic Fantasy", "Urban Fantasy"] } ],
  "tags":   [ { "group": "Setting", "items": ["Dungeon", "Medieval"] } ],
  "contentWarnings": ["Graphic Violence", "Profanity", "Sexual Content"],
  "sorts": [ { "value": "popular", "label": "Popular this week" }, { "value": "latest", "label": "Latest updates" } ]
}
```
`GET /books/facets?mature=0|1&genre=&tag=` returns counts for the filter sheet: `{ "genres": [{"name":"Fantasy","count":157}], "tags": [{"name":"Dungeon","count":32,"group":"Setting"}] }`.

### 2.2 Authentication (see `08_AUTH_AND_SECURITY.md`)
**`POST /auth/login`**
```json
{ "identifier": "reader@example.org", "password": "********", "device": { "id": "uuid", "name": "Pixel 8", "platform": "android", "appVersion": "1.0.0 (12)" } }
```
200:
```json
{
  "accessToken": "eyJ...", "accessExpiresAt": "2026-12-02T05:16:00Z",
  "refreshToken": "r1.8f3b...", "refreshExpiresAt": "2027-02-01T05:01:00Z",
  "user": { "id": "cm...", "displayName": "Sam Reader", "username": "samr", "email": "reader@example.org", "emailVerified": true, "adultConfirmed": false, "communityRestricted": false }
}
```
Errors: `invalid_credentials`, `email_not_verified`, `account_inactive`, `rate_limited`.

**`POST /auth/register`** (guest). Same validation as the website's registration form:
```json
{ "firstName": "Sam", "lastName": "Reader", "email": "reader@example.org", "username": "samr",
  "password": "********", "termsAccepted": true,
  "integrityToken": "optional Play Integrity token",
  "device": { "id": "uuid", "name": "Pixel 8", "platform": "android", "appVersion": "1.0.0 (12)" } }
```
Rules (identical to the website): first and last name 1 to 80 characters; email valid, stored lower-case; username 3 to 32 characters, lower-case letters, numbers, dots, underscores and hyphens, starting and ending with a letter or number; password at least 12 characters with an uppercase letter, a lowercase letter and a number, and not equal to the email or username; `termsAccepted` must be true. Rate limit 3 per hour per email and per username (existing website rule), plus per device and per network address (new).
- **201** `{ "status": "active", "session": { ...same as login... } }` when the website activates the account at once (today's behaviour).
- **202** `{ "status": "verification_required", "emailHint": "s***@example.org" }` when the website requires email verification (a verification email is sent; link valid 24 hours).
- Errors: `email_taken`, `username_taken`, `validation_failed` (`details` lists each failing field with the website's message), `rate_limited`.

**`POST /auth/verify-email`** `{ "token": "..." }` marks the email verified and activates the account (204). Errors: `invalid_token`.
**`POST /auth/resend-verification`** `{ "email": "reader@example.org" }` (limit 3 per hour per email) always returns 204 with no information about whether the email exists.
**`POST /auth/forgot-password`** `{ "email": "reader@example.org", "integrityToken": "optional" }` always returns 204 (same response whether or not the account exists); sends a reset email, link valid 1 hour.
**`POST /auth/reset-password`** `{ "token": "...", "password": "********" }` (same password rules) returns 204, bumps `authVersion` (every device is signed out, the reader signs in again). Errors: `invalid_token`, `validation_failed`, `rate_limited`.
Email links are the website's own: `https://<site>/register/verify?token=...` and `https://<site>/reset-password?token=...`; they open in the app when it is installed (App Links) and on the website otherwise.

**`POST /auth/refresh`** `{ "refreshToken": "r1...", "deviceId": "uuid" }` returns a new access and refresh token pair (the refresh token **rotates**: the old one stops working). If an already-used refresh token is presented, the server revokes the whole session family and returns `401 unauthorized`.
**`POST /auth/logout`** `{ "refreshToken": "r1..." }` revokes this device's session (204).
**`POST /auth/logout-all`** (auth) revokes every device session (204) and bumps the account's session version.
**`GET /me`** (auth) returns the `user` object above plus `devices: [{ "id","name","lastSeenAt","current" }]`.
**`DELETE /me/devices/{deviceId}`** (auth) signs out one device.
**`PUT /me/adult-confirmation`** (auth) `{ "confirmed": true }` records the reader's confirmation that they are 18 or older on the account (date stored; 204). It also applies on the website. There is no endpoint to remove it; turning 18+ titles off in the app is a local display setting.

### 2.3 Catalogue
**`GET /books`** (guest or auth). Query parameters mirror the website browse page exactly:
| Param | Values |
|---|---|
| `q` | text, up to 100 chars (title, author, series, blurb) |
| `genre` | repeatable; matches the main genre or an extra genre (any of) |
| `tag` | repeatable; the book must have **all** of them |
| `xtag` | repeatable; the book must have **none** of them |
| `status` | `ONGOING`, `COMPLETE`, `HIATUS` |
| `format` | `serial` (web novels), `ebook` |
| `series` | `first`, `standalone`, `series` |
| `minWords` | integer 0 to 10,000,000 |
| `minRating` | 1 to 5 |
| `sort` | `popular` (default), `latest`, `new`, `top`, `followed`, `reads`, `words`, `title` |
| `limit`, `cursor` | paging |
Returns `BookSummary` items and `total`:
```json
{
  "items": [ {
    "slug": "the-first-crossing", "title": "The First Crossing", "byline": "Maren Finch",
    "coverUrl": "https://.../api/mobile/v1/books/the-first-crossing/cover?v=a1b2c3&w=300",
    "genre": "Epic Fantasy", "genres": ["Portal Fantasy"], "tags": ["Friendship", "Exploration"],
    "status": "COMPLETE", "format": { "serial": true, "ebook": false },
    "series": { "name": "The Crossing", "order": 1, "authorId": "cm...", "slug": "the-crossing" },
    "authorId": "cm...", "words": 162318, "chapterCount": 38, "rating": { "average": 4.3, "count": 28 },
    "lastChapterAt": "2026-11-28T00:00:00Z", "mature": false,
    "blurbSnippet": "Four-year-old Arien wants to know why…"
  } ],
  "nextCursor": "eyJ...", "total": 551
}
```
Business rules the server applies (same as the website): approved books only, public (or invited), 18+ only with `X-Adult-Confirmed: 1`, best rated needs at least 3 ratings.

**`GET /books/home`** (guest or auth) returns the Home shelves in one call (fewer round trips):
`{ "continueReading": [...auth only], "newUpdates": [...auth only], "popular": [...], "newReleases": [...], "topRated": [...], "genres": [{"name":"Fantasy","count":157}] }` (each shelf is up to 12 `BookSummary`).

**`GET /books/{slug}`** returns `BookDetail`: everything in `BookSummary` plus:
```json
{
  "blurb": "full text…", "warnings": ["Profanity"], "tagsAll": [...],
  "access": { "entitled": false, "hasLockedChapters": true, "firstLockedPosition": 13, "invitationOnly": false,
             "webAccess": { "url": "https://<site>/books/the-first-crossing", "label": "Get access on the EIE website" } },
  "myShelf": { "following": true, "saved": false },
  "myProgress": { "position": 12, "offset": 380, "updatedAt": "2026-12-01T10:22:00Z" },
  "series": { "name": "The Crossing", "order": 1, "authorId": "cm...", "slug": "the-crossing",
              "books": [ { "slug": "the-first-crossing", "title": "…", "order": 1 } ] },
  "updatedAt": "2026-11-28T00:00:00Z"
}
```
`myShelf` and `myProgress` are null for guests. `404 not_found` as described.

**`GET /books/{slug}/chapters`** returns `ChapterMeta` rows (paged, `limit` up to 200 for this endpoint, `order=asc|desc`):
```json
{ "items": [ { "position": 1, "title": "Chapter 1 – Greywood at Dusk", "part": null, "wordCount": 3120, "releaseAt": "2026-10-01T00:00:00Z", "locked": false } ], "nextCursor": null, "total": 38 }
```
Only released, non-hidden chapters appear.

**`GET /books/{slug}/chapters/{position}`** returns the chapter text:
```json
{
  "bookSlug": "the-first-crossing", "position": 12, "title": "Chapter 12 – The Road North", "part": null,
  "body": "By the time the sun slipped low…\n\nThe next paragraph…\n\n* * *\n\nA new scene.",
  "wordCount": 3340, "releaseAt": "2026-10-12T00:00:00Z", "updatedAt": "2026-10-12T00:00:00Z",
  "prev": { "position": 11, "title": "Chapter 11 – …" }, "next": { "position": 13, "title": "Chapter 13 – …", "locked": true }
}
```
`prev` and `next` are the neighbouring released chapters (gaps skipped). A locked chapter returns `403 chapter_locked` with no body. Sending `X-Prefetch: 1` means the call is not counted as a read.

**`GET /books/{slug}/chapters/bulk?from=12&to=21`** returns up to 50 chapters in one response (`{ "items": [ChapterFull...] }`) for downloads. Locked chapters are omitted and listed in `"skippedLocked": [13]`. Downloaded chapters stay on the device until the reader deletes them, so this call is the only gate: it returns only chapters the reader may read at that moment. Returns `403 downloads_not_permitted` if the server's rule is that this book may not be cached offline for this reader.

**`GET /books/{slug}/cover?w=300`** returns the image (JPEG or PNG); cacheable as described; `w` is a width hint (160, 300, 600, 1000); 404 if the book has no cover (the app draws its own typographic cover, like the website).

**`GET /series/{authorId}/{seriesSlug}`** returns `{ "name", "authorPenName", "totalWords", "totalChapters", "genres": [...], "books": [BookSummary...], "missingNumbers": [3] }`.
**`GET /authors/{authorId}`** returns `{ "penName", "bio", "books": [BookSummary...] }`.

### 2.4 Library, progress, alerts (auth required)
**`GET /library?tab=reading|following|saved&cursor=`** returns:
```json
{ "items": [ {
  "book": { /* BookSummary */ },
  "following": true, "saved": false,
  "progress": { "position": 12, "offset": 380, "updatedAt": "..." },
  "unreadChapters": 3, "lastChapterAt": "2026-12-01T00:00:00Z"
} ], "nextCursor": null }
```
`reading` = books with progress, ordered by most recently read; `following`; `saved`. `unreadChapters` = released chapters after `progress.position` (or after `followedAt` when no progress).

**`PUT /library/{slug}`** body `{ "following": true, "saved": false }` (either or both; omitted fields unchanged) returns the new state. Idempotent.
**`DELETE /library/{slug}`** clears following, saved and progress (the website has no such action today; see backend doc).
**`PUT /progress/{slug}`** body `{ "position": 12, "offset": 380, "clientTime": "2026-12-02T05:01:00Z" }` -> `{ "position": 12, "offset": 380, "updatedAt": "..." }`. The server accepts the write only for a chapter the reader may read, clamps `offset` to 0..1000, and keeps the newest `clientTime` (ignore a write older than the stored one, and respond with the stored value).
**`POST /progress/batch`** body `{ "items": [ { "slug", "position", "offset", "clientTime" } ] }` (up to 50) for offline catch-up; returns the stored values.
**`POST /books/{slug}/chapters/{position}/read`** records one read (per reader, chapter and day); 204. Send only after the chapter has been on screen 8 seconds.

**`GET /updates?cursor=`** returns alerts (new chapters of followed books released after the follow), newest first:
`{ "items": [ { "chapterId", "bookSlug", "bookTitle", "coverUrl", "position", "chapterTitle", "releaseAt", "unread": true } ], "nextCursor": null, "unreadCount": 4 }`.
**`POST /updates/read`** marks all alerts read (204).

### 2.5 Community (auth required to write; reading is open to guests)
**`GET /books/{slug}/reviews?cursor=`** -> `{ "summary": { "count": 28, "average": { "overall": 4.3, "story": 4.4, "style": 4.1, "grammar": 4.0, "characters": 4.5 }, "distribution": {"5": 14, "4": 9, "3": 3, "2": 1, "1": 1} }, "items": [ { "userId": "cm...", "displayName": "Sam R.", "overall": 5, "story": 5, "style": 4, "grammar": 4, "characters": 5, "body": "text", "createdAt": "..." } ], "nextCursor": null, "mine": null }`
Display names are first name plus last initial (`Sam R.`); never email addresses.
**`POST /books/{slug}/reviews`** `{ "overall": 5, "story": 5, "style": 4, "grammar": 4, "characters": 5, "body": "optional up to 3000 chars" }` upserts the reader's review; returns it. Errors: `community_suspended`, `validation_failed`.
**`GET /books/{slug}/chapters/{position}/comments?cursor=`** -> `{ "items": [ { "id", "displayName", "body", "createdAt" } ], "nextCursor": null }`.
**`POST /books/{slug}/chapters/{position}/comments`** `{ "body": "..." }` (1 to 2000 chars) returns the created comment.
**`POST /reports`** `{ "slug": "...", "target": "book|chapter|comment|review", "id": "...", "reason": "..." }` (reason 1 to 1200) -> 204.

### 2.6 Devices and push (auth required)
**`PUT /devices/current`** `{ "fcmToken": "...", "appVersion": "1.0.0 (12)", "locale": "en-AU", "timezone": "Australia/Perth", "pushEnabled": true }` registers or updates this device (204). Call on sign-in, when the token changes, and once a week.
**`DELETE /devices/current`** removes the push token (on sign-out).
A push message is a data message `{ "type": "new_chapter", "bookSlug": "...", "position": "13", "title": "...", "bookTitle": "..." }`; the app builds the notification and opens the chapter. See `11_NOTIFICATIONS_AND_SYNC.md`.

### 2.7 Things that stay on the website
Deleting the account (a page on the website that Play Console also lists), changing the email address, and anything to do with buying, access, credits or refunds. The URLs come from `/config` -> `legal` and `siteUrl`. In the app these open in a Custom Tab.


---

## 3. Versioning and change policy
- The version is in the path (`/v1`). Within v1 the server may **add** fields and endpoints; it must never remove or change the meaning of a field. The app ignores unknown fields (`ignoreUnknownKeys = true`).
- Breaking changes go to `/v2`; `/v1` stays alive for at least 12 months after `/v2` ships. `minAppVersion` in `/config` is how old apps are retired.
- Enumerations may gain values; the app treats an unknown value as a safe default.

## 4. Mock server
Provide a small mock (for example a Ktor or Node script, or MockWebServer in tests) that serves the files in `data/sample_responses` so milestone 1 to 5 can be built before the website API exists. It must also simulate: 401 then refresh, 404, 403 locked, 429 with `Retry-After`, slow responses, and offline.
