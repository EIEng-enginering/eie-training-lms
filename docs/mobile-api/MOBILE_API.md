# Mobile API v1: what it is and how to run it

The Android app (EIE Books) talks to the website through JSON endpoints under `/api/mobile/v1`. They sit on top of the same library code as the web pages, so a reader sees exactly what the website would show them and nothing more.

- Contract: `docs/mobile-api/spec/openapi_mobile_v1.yaml` (41 operations: the 39 original plus `updates/read-one` and `downloads/status`) and sample answers in `docs/mobile-api/spec/sample_responses/`.
- Code: `src/app/api/mobile/v1/**/route.ts` (thin handlers), `src/lib/mobile/*` (tokens, sessions, accounts, DTOs, limits), `src/lib/fiction/core.ts` (the shared rules for shelves, progress, reviews, comments and reports, also used by the website's own buttons) and `src/lib/fiction/access.ts` (who may see which book).
- Tests: `src/lib/mobile/*.test.ts`. The database tests run when `FICTION_TEST_DATABASE_URL` points at a migrated disposable database whose name ends `_fiction`.
- Smoke walk: `node --import tsx scripts/mobile-api-smoke.mts <site origin>` (creates one throwaway reader; local or staging only, it refuses the production address).

## What was checked (3 Dec 2026, local)

| Check | Result |
|---|---|
| `tsc --noEmit` | no errors |
| ESLint on every file this work touched | 0 errors (the repository as a whole still has older lint errors in unrelated files) |
| Whole test suite against a fresh test database | 53 files, 370 tests, all passed |
| Contract test: all 41 operations called for real and validated against the YAML, samples compared | passed |
| `next build --webpack` | compiled; all mobile routes listed |
| Smoke walk against the production build on localhost | every step passed |
| Android app against this server on an emulator or phone | **NOT RUN** (the Android toolchain is not installed on this PC yet) |
| Staging deploy, phone, Firebase, Play | **NOT RUN** (needs the owner, see `MOBILE_API_PLAN.md` section 6) |

## Live deployment record

The mobile API went live on training.eieng.com.au on 3 Dec 2026 (the live App Service is `eieng-training-staging-ant15v`; there is no separate staging site yet).

| Step | Detail |
|---|---|
| Database backup | `live_eietraining_before_mobile_api_2026-12-03.dump` (taken before the migration) |
| Migration | `20261206000000_mobile_api_v1`, additive only, applied with `prisma migrate deploy` (it was the only one pending) |
| App settings added | `MOBILE_JWT_SECRET` (generated, never displayed or stored in the repository), `MOBILE_JWT_KID=k1`, `MOBILE_MIN_APP_VERSION=1.0.0`, `MOBILE_LATEST_APP_VERSION=1.0.0` |
| Unchanged | `ENABLE_FICTION_COMMERCE` (unset, so payments stay off), PayPal, FDS and calculation settings, DNS, certificates |
| Package | built from commit `f91c136` in a clean folder with its own `node_modules`; contains the 37 mobile route files, `assetlinks.json` and no `.env` |
| Firewall | a temporary database rule was opened for the backup and migration and deleted afterwards (the three original rules remain) |
| Rollback | redeploy the previous package (`live_package_2026-12-02_ROLLBACK.zip`); the new tables and columns are simply unused. See "Rollback" below to remove them |
| Checks on the live site (read-only) | config, taxonomy, browse (547 public books for a guest), book detail, chapter text, cover image, hidden duplicate is 404, library needs sign-in, a bad token is 401, the login path reaches the database, downloads status, assetlinks, account-deletion page, and the existing website pages |
| Not done on the live site | creating an account (the smoke script refuses the production address), push notifications, App Links association (`MOBILE_ANDROID_PACKAGE` and `MOBILE_ANDROID_SHA256_CERTS` are not set, so `assetlinks.json` is an empty list), Play release |

## Settings (names only; values go in `.env` or the hosting Configuration blade)

| Name | Meaning | Default |
|---|---|---|
| `MOBILE_JWT_SECRET` | Signs access tokens. 32+ random characters. Without it sign-in refuses to work. | none (required) |
| `MOBILE_JWT_KID` | Key id written into tokens | `k1` |
| `MOBILE_JWT_SECRET_PREVIOUS`, `MOBILE_JWT_KID_PREVIOUS` | The old key, accepted for verification during a rotation | none |
| `MOBILE_MIN_APP_VERSION`, `MOBILE_LATEST_APP_VERSION` | Served by `/config`; apps below the minimum get 410 `upgrade_required` | `1.0.0` |
| `MOBILE_MAINTENANCE_MESSAGE` | When set, all calls except `/config` answer 503 `maintenance` | off |
| `MOBILE_ANDROID_PACKAGE`, `MOBILE_ANDROID_SHA256_CERTS` | Published at `/.well-known/assetlinks.json` (comma separated; bad values are dropped) | empty list |
| `MOBILE_REQUIRE_EMAIL_VERIFICATION` | `1`: sign-up answers 202 and sends a verification email. Unset: active at once, as on the website | off |
| `MOBILE_REGISTRATION` | `off` closes sign-up in the app | on |
| `MOBILE_OFFLINE_DOWNLOADS` | `off` stops new downloads (`downloads_not_permitted`) | on |
| `MOBILE_LOCKED_LINK`, `MOBILE_LOCKED_LINK_REGIONS` | Website link on locked chapters, only in listed countries. **Keep off.** | off |
| `MOBILE_REQUIRE_INTEGRITY` | Play Integrity. Not built: switching it on makes register/forgot-password refuse (fails closed). | off |
| `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_JSON` | Firebase push (Phase 4). `/config` reports `pushAlerts: true` only when both are set. | none |

## How a few things work

- **Tokens.** Access token: HS256 JWT, 15 minutes, claims `sub` (user), `did` (device), `av` (the account's `authVersion`). Every call re-checks the account is ACTIVE, `av` matches and the device is not revoked, so a password change, suspension, "sign out all devices" or a device sign-out takes effect at once. Refresh token: `r1.` plus 256 random bits, 60 days sliding, stored only as a SHA-256 hash, rotated on every use. Using an old one revokes the whole family.
- **No account hints.** Wrong password and unknown user give the same answer in about the same time. Forgot-password, resend-verification and logout always succeed from the caller's side. A bad token on any endpoint is 401 (never "treated as a guest").
- **Hidden means 404, always.** Draft, unapproved, 18+ without confirmation, invitation-only without an invite, future and hidden chapters all return the identical `not_found`. A locked chapter returns 403 `chapter_locked` with no text, and no endpoint ever carries a price.
- **18+.** Signed in: `User.adultConfirmedAt` (set by `PUT /me/adult-confirmation`, or by the website's own 18+ button when signed in). Guest: header `X-Adult-Confirmed: 1`. `X-EIE-Show-Adult: 0` hides 18+ titles even for a confirmed reader. Shared caches are keyed by this, so an 18+ title never leaks into a guest's cached shelf.
- **Newest write wins.** `PUT/DELETE /library/{slug}` and `PUT /progress/{slug}` use the app's own clock (`X-EIE-Client-Time` or `clientTime`, never accepted more than a day ahead). An older write is ignored and returns the stored value. After a library removal an older progress write is refused with 409 `progress_removed`, so a queued offline write cannot bring the book back.
- **Idempotency.** `Idempotency-Key` (1 to 100 letters, digits, `_`, `-`) on shelf set/remove, mark-all-read, comments, reviews and reports. Same key and same content within 24 hours returns the first answer; same key with different content is 409 `idempotency_conflict`. Only successful answers are kept.
- **Downloads.** `GET .../chapters/bulk` must be sent with `X-Prefetch: 1` and an `X-Device-Id`, spans at most 50 chapters, is limited to 300 chapters an hour per device, skips locked chapters and lists them in `skippedLocked`. Each delivered chapter is recorded against the device. `POST /downloads/status` only ever answers about chapters that device really downloaded, and only reports a takedown (book suspended or rejected, chapter hidden or removed). A refund, lost access or an ordinary 404 never tells the app to delete anything. When a device asks for a withdrawn title it gets 410 `book_withdrawn` / `chapter_withdrawn` instead of 404.
- **Covers.** `?w=` accepts 160, 300, 600 or 1000 and is resized on the fly with `sharp`. The versioned address (`?v=`) of a public book is sent with `public, max-age=604800, immutable`; 18+ covers are `private`.
- **Reads.** Counted once per reader, chapter and day by `POST .../read`. `X-Prefetch: 1` is never counted. Guests are counted by a salted daily hash of the device id, not by address.

## Deviations from the original contract (the client and the YAML were updated together)

1. Four error codes the Android client already understands are real: `progress_removed` 409, `idempotency_conflict` 409, `book_withdrawn` 410, `chapter_withdrawn` 410. They are in the YAML enum.
2. `postComment` answers 200 (the YAML says 200; the prose in `07` says "returns the created comment" without a status).
3. `ReviewPage.summary.average` leaves out scores that have no reviews yet (an empty object for a new book), because the app reads it as a map of numbers.
4. `Progress`, `ShelfState` and `ReviewPage.mine` are marked nullable in the YAML so that `null` for a guest validates (the `allOf` plus `nullable` spelling in OpenAPI 3.0 does not permit null).
5. The two client extensions are added to the YAML: `markUpdateReadOne` and `downloadsStatus`.
6. `GET /me` lists devices with `id` set to the app's own device id, so `current` and `DELETE /me/devices/{id}` use one identifier.
7. `/books` lists public titles only (the same as the website's browse page); an invited reader can still open the invitation-only book directly.
8. When email verification is not required, registration of an address that is waiting for verification is 409 `email_taken` instead of taking the account over (the website's form does the take-over; the app does not).

## Not built yet (decisions or accounts needed)

- Push sending (Firebase). Device registration works and `FictionPushLog` exists; the sender needs the Firebase project (Phase 4).
- Google Play Integrity check (needs a linked Google Cloud project). The flag fails closed.
- Moderation policy for Play's user-generated-content rules: blocking other users, a report-response promise, suspension messages. The report, suspension and rate-limit mechanics exist; the policy is the owner's to decide.
- Per-book "mark read" and a reading History endpoint (client features not built either).
- Shared rate-limit store. Limits are counted in each server process, which is exact with one App Service instance. Before scaling out, move `src/lib/mobile/limits.ts` and `src/lib/rate-limit.ts` to Redis or a table.
- Admin screen for devices, maintenance and minimum version (these are environment settings today).

## Runbook

- **Sign one device out.** The reader does it in the app (`DELETE /me/devices/{id}`). By hand: set `MobileDevice.revokedAt` and `MobileRefreshToken.revokedAt` for that device row. The next call from it is 401 and the app signs out; chapters already downloaded stay on that phone by design.
- **Sign everyone out of an account.** `POST /auth/logout-all`, or add 1 to `User.authVersion` and revoke that user's refresh tokens.
- **Force an update.** Publish the new build, wait a day or two, then raise `MOBILE_MIN_APP_VERSION`. A wrong value locks every phone out, so check it against `/config` with `curl`. To undo, lower it again.
- **Maintenance.** Set `MOBILE_MAINTENANCE_MESSAGE` (short, neutral). `/config` keeps answering and reports `maintenance.active: true`.
- **Rotate the signing key.** Put the current secret into `MOBILE_JWT_SECRET_PREVIOUS` (and its id into `MOBILE_JWT_KID_PREVIOUS`), set a new `MOBILE_JWT_SECRET` and a new `MOBILE_JWT_KID`, restart. Tokens signed with the old key keep working for up to 15 minutes. Then remove the previous settings. If a key leaks, skip the overlap: everyone signs in again.
- **Monitoring.** Add an uptime check on `GET /api/mobile/v1/config`. Log status and endpoint only: never tokens, passwords or chapter text (the handlers log only an error class name).
- **Housekeeping.** Expired idempotency answers and long-expired refresh tokens are deleted now and then after writes; nothing needs scheduling.

## Rollback

The migration `20261206000000_mobile_api_v1` is additive. To undo the code, deploy the previous build: the new tables and columns are simply unused. Dropping them (after the app is gone from every phone) is `DROP TABLE "MobileDevice", "MobileRefreshToken", "MobileIdempotency", "MobileAlertRead", "FictionPushLog", "MobileDownload" CASCADE; ALTER TABLE "User" DROP COLUMN "adultConfirmedAt"; ALTER TABLE "FictionShelf" DROP COLUMN "shelfAt", DROP COLUMN "removedAt";`. Take a backup first. `adultConfirmedAt` also carries real readers' 18+ confirmations, so do not drop it lightly.

## A note on local databases

The site's own raw SQL compares chapter release times with `CURRENT_TIMESTAMP`. On a PostgreSQL server whose time zone is not UTC (the local test database here runs in Perth time) chapters scheduled up to 8 hours ahead can appear early. Azure PostgreSQL defaults to UTC, so the live site is not affected. The tests use margins of a day so they do not depend on it.
