# 10. Work required on the website

The Android app needs a new, thin **mobile API layer** on the existing website (Next.js 16, Prisma 6, PostgreSQL). It reuses the library code that already enforces every rule, so the app gets exactly what a reader would see on the website and cannot see more. This is separate work from the app; it can be done in parallel and the app can start against the mock.

> Next.js in this repository has breaking changes from older versions. Before writing route handlers, read the relevant guide in `node_modules/next/dist/docs/` (as `AGENTS.md` says). Use Prisma migrations for the database changes below. Update `README.md` when setup changes.

## 1. Where it goes
`src/app/api/mobile/v1/**/route.ts` (route handlers), shared code in `src/lib/mobile/` (`auth.ts`, `tokens.ts`, `dto.ts`, `errors.ts`, `limits.ts`). Each handler: authenticate (optional or required), rate limit, validate with Zod, call existing library functions, map to a DTO, return JSON with the error shape from `07_API_CONTRACT.md`.

## 2. Existing code to reuse (do not duplicate the rules)
| Need | Existing function (in `src/lib/fiction/`) |
|---|---|
| Which books may this reader see (public, invited, admin) | `viewerBookScope()` and `accessibleBook(slug)` in `access.ts` (the mobile version must take the user from the bearer token instead of the cookie session; the 18+ test becomes: the account has `adultConfirmedAt`, or, for a guest, the request has `X-Adult-Confirmed: 1`) |
| Released, non-hidden chapters only | `releasedChapters()` |
| May this reader read this chapter (paid chapters) | `canReadChapter(userId, book, chapter)` and `volumeAccess(book, userId)` |
| Search, filters, sorts, paging | `rankCatalogue(filter, page, pageSize)` in `catalogue.ts` |
| Genre and tag lists with counts | `browseFacets(mature)` and `pickerLists()` in `terms.ts` |
| Follow, save | the logic in `toggleShelf` (turn it into set-to-value, not toggle, for idempotency) |
| Save progress | `saveProgress` logic (clamp 0..1000, release and access checks) |
| Alerts | `chapterAlerts`, `unreadAlertCount` in `alerts.ts` |
| Read counting | `recordRead` in `monitor.ts` (skips bots and prefetch; one row per reader, chapter and day) |
| Reviews, comments, reports | `postReview`, `postComment`, `reportFiction` (extract the core into functions that take a user id; the current ones read the session) |
| Series addressing | `seriesAnchor`, `seriesUrl` in `series.ts` |
| Rate limit | `checkRateLimit` in `src/lib/rate-limit.ts` (in-memory today; for several Azure instances move to Redis or a table, see section 6) |
| Password check | `verifyPassword` as used in `src/auth.ts` |

Refactor server actions into plain functions that take `(userId, input)` and have both the server action and the mobile handler call them. Keep behaviour identical.

## 3. New database tables (Prisma migration)
```prisma
model MobileDevice {
  id          String   @id @default(cuid())
  userId      String
  user        User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  deviceId    String                      // client UUID from X-Device-Id
  name        String?
  platform    String   @default("android")
  appVersion  String?
  fcmToken    String?
  pushEnabled Boolean  @default(true)
  locale      String?
  timezone    String?
  lastSeenAt  DateTime @default(now())
  createdAt   DateTime @default(now())
  revokedAt   DateTime?
  refreshTokens MobileRefreshToken[]
  @@unique([userId, deviceId])
  @@index([fcmToken])
}

model MobileRefreshToken {
  id         String   @id @default(cuid())
  deviceRowId String
  device     MobileDevice @relation(fields: [deviceRowId], references: [id], onDelete: Cascade)
  familyId   String                         // all rotations from one login share this
  tokenHash  String   @unique               // SHA-256 of the token; the token itself is never stored
  expiresAt  DateTime
  usedAt     DateTime?                      // set when rotated; reuse of a used token revokes the family
  revokedAt  DateTime?
  createdAt  DateTime @default(now())
  @@index([familyId])
}

model FictionPushLog {                      // avoids sending a chapter alert twice
  userId    String
  chapterId String
  sentAt    DateTime @default(now())
  @@id([userId, chapterId])
}
```
Optional later: `FictionBookmark(userId, bookId, chapterPosition, offset, note, createdAt)` for account-wide bookmarks and highlights.
**Required (decision: 18+ is stored on the account):** `User.adultConfirmedAt DateTime?`. The website's existing 18+ confirmation action (`confirmMature`, today a 30-day cookie) must also write `adultConfirmedAt` when the reader is signed in, and the website must treat `adultConfirmedAt` as confirmed, so the account setting applies on the website and the app.

## 3a. Account endpoints (new)
Build on the existing server actions in `src/actions/auth-actions.ts` (`registerAction`, `resendVerificationAction`, `requestPasswordResetAction`, `resetPasswordAction`) and `src/lib/validators.ts` (`registerSchema`, `forgotPasswordSchema`, `resetPasswordSchema`): extract their cores into plain functions that take validated input and return a result, so the form actions and the mobile handlers share them.
- `POST /auth/register`: today the website creates the account as ACTIVE with the email marked verified at once, and tells the visitor if the email or username already exists. The mobile endpoint mirrors that exactly (201 with a session) and returns 202 `verification_required` if the website later turns verification on. Add per-device and per-address rate limits next to the existing per-email and per-username ones.
- `POST /auth/verify-email`, `POST /auth/resend-verification`: use `EmailVerificationToken` (24 hour tokens, existing email template; the link is `/register/verify?token=`).
- `POST /auth/forgot-password`, `POST /auth/reset-password`: use `PasswordResetToken` (1 hour tokens; the link is `/reset-password?token=`); a successful reset must bump `authVersion` and revoke the account's mobile refresh tokens.
- `PUT /me/adult-confirmation`: sets `adultConfirmedAt` if empty.
- **Play Integrity verification** (when `MOBILE_REQUIRE_INTEGRITY=1`): verify the token server-side with Google's Play Integrity API before register and forgot-password; reject with `403 forbidden`/`rate_limited` semantics defined in the contract; allow bypass in staging.
- **App Links for email links:** the existing emails already contain `https://<site>/register/verify?token=...` and `https://<site>/reset-password?token=...`. Add those two path prefixes to the Android intent filters and publish `assetlinks.json`; no change to the emails is needed.
- **Locked-chapter website link (`access.webAccess`):** return a non-null object only when the server flag `MOBILE_LOCKED_LINK=1` is on and the reader's region is allowed (`MOBILE_LOCKED_LINK_REGIONS=US,GB,...`, taken from the app's `X-Region` hint, a device-locale country code, and never trusted for security). The URL is always the book's public web page. Never send prices.


## 4. New configuration (environment variables; Azure App Service settings; never in the repo)
| Name | Purpose |
|---|---|
| `MOBILE_JWT_SECRET` (or an asymmetric key pair) | Signs access tokens; 32+ random bytes; rotate with a key id |
| `MOBILE_MIN_APP_VERSION`, `MOBILE_LATEST_APP_VERSION` | Served by `/config` |
| `MOBILE_MAINTENANCE_MESSAGE` | When set, `/config` reports maintenance |
| `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_JSON` (or workload identity) | Sends push messages |
| `MOBILE_ANDROID_PACKAGE`, `MOBILE_ANDROID_SHA256_CERTS` | Used to publish `assetlinks.json` |

## 5. Endpoints to build
Everything in `07_API_CONTRACT.md` section 2. Build order that supports the app milestones:
1. `/config`, `/taxonomy`, `/books/facets`, `/books`, `/books/home`, cover endpoint with cache headers (milestone 2).
2. `/books/{slug}`, chapters list, single chapter, series, author (milestone 3).
3. `/auth/*`, `/me` (milestone 5).
4. `/library`, `/progress`, `/read`, `/updates` (milestone 6).
5. bulk chapters (milestone 7), reviews/comments/reports (milestone 8), devices/push (milestone 7 or 8).

### Handler rules
- Resolve the viewer: optional bearer token; if present and valid, load the user (`accountStatus ACTIVE`, `authVersion` equal to the token's `av`), else treat as a guest. A **bad** token on an endpoint that requires auth is `401 unauthorized`; on a public endpoint a bad token is treated as a guest only if no `Authorization` header was sent, otherwise `401` so the app can refresh.
- 18+: include mature books only if the signed-in user has `adultConfirmedAt`, or (guest) the request has `X-Adult-Confirmed: 1`.
- Reads and prefetch: honour `X-Prefetch: 1` (skip counting); the explicit `/read` call is how reads are counted.
- Cover endpoint: stream the existing private file, but send `ETag` and `Cache-Control: public, max-age=604800, immutable` for versioned URLs. Add `?w=` resizing with `sharp` (160, 300, 600, 1000) cached on disk or in blob storage. Today the website's cover route sends `private, no-store`, which would make phones re-download every cover.
- Never return a chapter body for a chapter that is hidden, unreleased or locked.
- Responses never include internal fields: `coverKey`, `reviewNote`, `storageKey`, invites, emails, prices, wallets.
- Display names for reviews and comments: first name plus last initial.

## 6. Production concerns (Azure)
- **Rate limiting and several instances:** the current limiter is in memory per process. With more than one App Service instance use a shared store (Azure Cache for Redis, or a small PostgreSQL table with `INSERT ... ON CONFLICT`).
- **Push:** a small job (Azure Function timer or an in-app scheduled route protected by a secret) finds chapters whose `releaseAt` passed in the last N minutes, finds followers (`FictionShelf.following` and `followedAt <= releaseAt`), skips ones in `FictionPushLog`, batches FCM sends, removes tokens that FCM reports as invalid. Respect the book's visibility and the reader's access (do not push for locked chapters unless the reader can read them, and never push 18+ titles to readers who have not confirmed the gate on that device).
- **Caching:** put `GET /books/home`, `/taxonomy` and `/config` behind short server-side caching (60 s) to protect the database.
- **Monitoring:** Application Insights for the mobile routes; alert on 5xx rate and on login failure spikes.
- **Cost and size:** responses are small JSON; chapter bodies are the largest (about 30 KB each).
- **CORS:** not needed for a native app.

## 7. Website changes outside the API
- Serve `/.well-known/assetlinks.json` for Android App Links (package name and the SHA-256 certificate fingerprints of the upload and Play signing keys).
- Add a visible page for **account deletion** and keep its URL stable (it is listed in Play Console).
- Publish a privacy policy page that covers the app (see `08_...`).
- Admin screen (optional): list of mobile devices, ability to revoke a device, and a switch for `maintenance` and `minAppVersion`.
- Add the app to the website footer (*Get the app*) once it is on Google Play.

## 8. Tests the website team must add
Use the existing integration-test pattern (`FICTION_TEST_DATABASE_URL`, a disposable database). Cover: a guest cannot see a hidden, unapproved or 18+ book; an invited reader can see an invitation-only book and a stranger cannot; a locked chapter returns 403 and no body; future and hidden chapters never appear; refresh-token rotation and reuse detection; `authVersion` bump invalidates access tokens; progress offset clamping and stale-write rejection; rate limits; idempotency keys; filters match the website's results for the same query.

## 9. Work estimate (for planning only)
About 4 to 6 working days for an experienced developer who knows this codebase: auth and tokens 1 to 1.5 days, catalogue and chapters 1 to 1.5, library, progress and alerts 1, community 0.5, push 1, cover resizing and caching 0.5, tests and docs 1.
