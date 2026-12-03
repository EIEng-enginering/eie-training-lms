# Mobile API v1 — Phase 0 findings and Phase 1 plan

Status: **Phase 1 (website side) is built and tested locally on branch `feature/mobile-api-v1`; see `MOBILE_API.md` for what was checked and what is left.** This file keeps the original plan and Phase 0 findings. Source of the requirements: `EIE_Books_Claude_Handoff_Phone_and_Web.zip` (unpacked outside the repo at `C:\eie-handoff\`). Contract priority: `spec/DECISIONS.md` → `openapi_mobile_v1.yaml` → `07_API_CONTRACT.md` → `08`, `10`, `11`.

## 1. Phase 0 findings (what was actually checked on this PC, 3 Dec 2026)

| Item | Result |
|---|---|
| Full website repo | **Yes.** This repository (branch `feature/fiction-rev-c`, pushed to `EIEng-enginering/eie-training-lms`). It has calculations, FDS, PayPal, Azure scripts, and the Books feature. |
| Books feature already in this repo | **Yes**, including migrations through `20261205000000_fiction_taxonomy` (the handoff only knew up to `20261202000000_fiction_rev_b`). The Rev C patch must **not** be re-applied. |
| Books feature on the live site | **Yes** (released 2 Dec 2026, payments off, 569 books). The handoff assumed it was not. |
| Functions the spec says to reuse | All present: `viewerBookScope`, `accessibleBook`, `releasedChapters`, `canReadChapter`, `volumeAccess`, `rankCatalogue`, `browseFacets`, `pickerLists`, `chapterAlerts`, `unreadAlertCount`, `recordRead`, `postReview`, `postComment`, `reportFiction`, `toggleShelf`, `saveProgress`, `seriesAnchor`, `seriesUrl`, `confirmMature`, and the four auth actions. |
| `User.adultConfirmedAt` | **Missing** (spec decision 4). Needs an additive migration. The website's 18+ gate is still a cookie (`eie-fiction-adult`). |
| `src/lib/mobile/`, `/api/mobile/v1`, `/.well-known/assetlinks.json` | None exist yet. |
| Login | Auth.js, JWT sessions, credentials by email or username (`src/auth.ts`). |
| Rate limiter | In memory per process (`src/lib/rate-limit.ts`). Must become shared before more than one App Service instance. |
| `src/proxy.ts` matcher | Only `/dashboard`, `/trainer`, `/admin`, `/calculations`. `/api/mobile/**` and `/.well-known/**` are not intercepted, so no exemption is needed. |
| `/register/verify` and `/reset-password` pages | Both exist (needed for App Links). |
| Spec operation count | 39 operationIds in the YAML (matches the prompt). |
| Tools on this PC | Node 24.19, npm 11.17, git 2.54, Python 3.12.10, Postgres (local test copy). **Not installed: JDK 17, Android SDK (platform 37, build-tools 37), adb, Android Studio.** The Android build and the phone steps cannot start until those are installed. |
| Website baseline | Last full run in this session: 47 test files passed / 3 skipped, 283 tests passed, 21 skipped. `tsc`, lint and a build were not re-run today. |

Differences from the handoff text worth knowing: the live App Service is named `eieng-training-staging-ant15v` (it serves `training.eieng.com.au`, so **there is currently no separate staging site**), and the handoff's Rev C migration list is out of date.

## 2. Endpoint map (39 + extensions)

Handlers live in `src/app/api/mobile/v1/**/route.ts`; shared code in `src/lib/mobile/` (`errors.ts`, `context.ts`, `auth.ts`, `tokens.ts`, `dto.ts`, `etag.ts`, `cursor.ts`, `limits.ts`, `idempotency.ts`).

| Group | Operations | Reuses |
|---|---|---|
| Config / taxonomy | `GET /config`, `/taxonomy`, `/books/facets` | `pickerLists`, `browseFacets`; env vars for versions and maintenance; 60 s server cache |
| Catalogue | `GET /books`, `/books/home`, `/books/{slug}`, `/cover`, `/series/...`, `/authors/{id}` | `rankCatalogue` (same SQL as the website, tested for parity), `accessibleBook`, `seriesAnchor`; cover via `sharp` resize with long cache headers (website cover route is `private, no-store`) |
| Chapters | `GET .../chapters`, `/chapters/bulk`, `/chapters/{position}`, `POST .../read` | `releasedChapters`, `canReadChapter`, `recordRead` (ignores `X-Prefetch: 1`); locked → 403 with no body |
| Auth | `login`, `refresh`, `logout`, `logout-all`, `register`, `verify-email`, `resend-verification`, `forgot-password`, `reset-password` | `verifyPassword`, existing validators, email helpers and token tables; new rotating refresh tokens |
| Account | `GET /me`, `PUT /me/adult-confirmation`, `DELETE /me/devices/{id}` | `adultConfirmedAt` |
| Library / progress | `GET /library`, `PUT/DELETE /library/{slug}`, `PUT /progress/{slug}`, `POST /progress/batch` | `toggleShelf` and `saveProgress` cores turned into set-to-value functions that take a user id |
| Updates | `GET /updates`, `POST /updates/read`, extension `POST /updates/read-one` | `chapterAlerts`, `unreadAlertCount`; new per-alert read table |
| Community | reviews, comments, `POST /reports` | `postReview`, `postComment`, `reportFiction` cores |
| Devices | `PUT/DELETE /devices/current` | new `MobileDevice` |
| Extension | `POST /downloads/status` | new; withdrawal detection only on explicit book/chapter withdrawal |
| Extension headers | `Idempotency-Key`, `X-EIE-Client-Time`, `X-EIE-Show-Adult` | new idempotency table |

Refactor rule: web server actions and mobile handlers call the **same** plain functions `(userId, input) → result`. No copies of access rules.

## 3. New database objects (additive migrations only)

`MobileDevice`, `MobileRefreshToken` (hashed, family id, rotation, reuse detection), `MobileIdempotency`, `MobileAlertRead`, `FictionPushLog`, and `User.adultConfirmedAt DateTime?`. The website's `confirmMature` is changed to also write `adultConfirmedAt` for signed-in readers, and the web gate treats `adultConfirmedAt` as confirmed.

## 4. Environment variables (names only; values set by the owner in hosting config)

`MOBILE_JWT_SECRET` (+ key id), `MOBILE_MIN_APP_VERSION`, `MOBILE_LATEST_APP_VERSION`, `MOBILE_MAINTENANCE_MESSAGE`, `MOBILE_ANDROID_PACKAGE`, `MOBILE_ANDROID_SHA256_CERTS`, `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_JSON`, `MOBILE_LOCKED_LINK` (stays off), `MOBILE_REQUIRE_INTEGRITY` (stays off).

## 5. Tests I will write and run

Vitest integration tests on a disposable `_fiction` database: guest cannot see hidden / unapproved / 18+; invite-only; locked chapter 403 with no body; future and hidden chapters never listed; refresh rotation and reuse detection; `authVersion` invalidation; progress clamping and stale-write rejection; rate limits; idempotency; catalogue filter parity with the website; error envelope for every code. Contract tests validate real responses against `openapi_mobile_v1.yaml` and the sample JSON files. A boot-and-walk script runs the whole flow against a local server.

## 5a. Result

Built as planned: 41 operations, additive migration `20261206000000_mobile_api_v1`, shared `core.ts` rules used by both the website and the API, 4 test files (54 + 2 + 10 tests for the new work; whole suite 370 passed on a fresh database), smoke script, docs. Not run: the Android app against this server (no Android toolchain installed), staging, phone.

## 6. Deferred / needs the owner

- Moderation, user-blocking and suspension policy for Google Play user-generated-content rules.
- Per-book mark-read and History API (client features not built yet).
- Push fan-out (needs a Firebase project); registration endpoints will work without it.
- Play Integrity (optional, flag off).
- A real staging site and database (does not exist yet) before anything is deployed.
- Owner decisions O-01 (retry on stale connection), O-02 (screenshots in the reader on old Android), O-03 (refresh cadence): wait for phone testing.

## 7. Guardrails being followed

Local work only. Nothing touches the live site, DNS, Google Play, Firebase or any signing key. No secrets in the repo. Paid features stay off. No real titles are published by this work. The preview copy's temporary stub `catalog.ts` is not used.
