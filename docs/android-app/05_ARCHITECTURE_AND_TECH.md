# 05. Architecture and technology

## 1. Decisions and why
| Decision | Choice | Reason |
|---|---|---|
| Platform | Native Android, **Kotlin** | Best reading performance, TalkBack, Keystore, TTS and background work; no cross-platform layer to fight |
| UI | **Jetpack Compose** + Material 3 | Lazy lists for long chapters, theming of nine reading themes is simple |
| Pattern | MVVM with unidirectional data flow (`UiState` + `UiEvent` + `ViewModel`), repository layer, single source of truth in Room | Offline first and predictable state |
| DI | **Hilt** | Standard, testable |
| Network | **Retrofit + OkHttp + kotlinx.serialization** | Simple, mockable, interceptors for auth |
| Local data | **Room** (SQLite) + **DataStore** (preferences) | Chapters, library, queue; settings |
| Paging | **Paging 3** with `RemoteMediator` for Browse and chapter lists | Cursor paging with an offline cache |
| Images | **Coil** with an OkHttp disk cache | Covers cached 7 days |
| Background | **WorkManager** | Downloads, sync queue, token refresh retry |
| Audio | **Media3** (`MediaSessionService`) + `TextToSpeech` | Listen aloud with lock-screen controls |
| Push | **Firebase Cloud Messaging** | New-chapter alerts; no other Firebase product needed except Crashlytics |
| Min / target SDK | min **26** (Android 8.0), target the current stable API level | Covers about 98 percent of devices |
| Language of strings | `strings.xml` English (Australia) | Translation possible later |
| Build | Gradle Kotlin DSL, version catalog (`libs.versions.toml`), KSP (not kapt) | Modern defaults |

Flutter or React Native would work, but the reader (very long text, exact position restore, TTS service, offline) is easier and faster native. If the owner insists on one codebase for iOS later, the API and data rules in this pack are platform neutral.

## 2. The app talks to the website, never to the database
```
 Android app ──HTTPS──▶ https://<site>/api/mobile/v1/*  ──▶ website server ──▶ PostgreSQL
 (Room cache)             (bearer token)                     (Next.js, Prisma)    (private)
```
The database is on a private network and holds every reader's account and the whole library. Putting database credentials in an APK would expose all of it to anyone who unzips the app. The website server already contains every access rule (hidden books, 18+, scheduled chapters, locked chapters), so the app uses it as the one gatekeeper. See `07_API_CONTRACT.md` and `10_WEBSITE_BACKEND_WORK.md`.

## 3. Module structure
Single Gradle app module first (`:app`), packaged by feature, with a clean enough layout to split into modules later.
```
au.com.eieng.books
 ├─ core
 │   ├─ network    ApiService, AuthInterceptor, TokenAuthenticator, ErrorMapper, ConnectivityMonitor
 │   ├─ database   AppDatabase, DAOs, entities, migrations
 │   ├─ datastore  ReaderPrefsStore, AppSettingsStore, SessionStore (encrypted)
 │   ├─ model      domain models (Book, Chapter, LibraryEntry, ...)
 │   ├─ sync       SyncQueue, ProgressSyncWorker, LibrarySyncWorker
 │   ├─ ui         theme, components (BookCover, BookRow, Shelf, Chip, Skeleton), reader themes
 │   └─ util       Result, Clock, dispatchers, logging (no PII)
 ├─ feature
 │   ├─ home, browse, filters, book, series, author
 │   ├─ reader     ReaderScreen, ReaderViewModel, Markup parser, Paginator, ReaderSettingsSheet
 │   ├─ listen     TtsService, ListenSheet
 │   ├─ library, updates, downloads
 │   ├─ reviews, comments, report
 │   ├─ auth       SignIn, SessionManager
 │   └─ settings, more, about
 ├─ push           FcmService, NotificationChannels, DeepLinkRouter
 └─ App.kt, MainActivity.kt (single activity, Navigation Compose)
```
Rules: UI knows only ViewModels; ViewModels know only repositories; repositories combine `RemoteDataSource` and `LocalDataSource`; DAOs are the only code that touches Room; no Android classes in domain models.

## 4. Navigation
Navigation Compose, type-safe routes (kotlinx.serialization). Top-level destinations in a bottom bar: `home`, `browse`, `library`, `updates`, `more`. The reader is a route above the bar (`reader/{slug}/{position}`). Deep links map to routes (see `03_SCREENS_AND_UX.md` section 15). Save and restore state across process death with `SavedStateHandle`.

## 5. Offline-first data flow
**Principle:** the UI reads only from Room. Network refreshes Room. If the network fails, the user keeps seeing the last good data with a small staleness hint.

| Data | Cache rule |
|---|---|
| Config, taxonomy | Refresh at start; use `ETag`; keep forever, replace on change |
| Home shelves | Cache 10 min; show cached immediately |
| Browse results | Paging 3 `RemoteMediator`; cache pages 30 min; cleared when filters change |
| Book detail and chapter list | Cache until the server `updatedAt` changes (conditional GET with `ETag`) |
| Chapter text | Cached when downloaded or after reading (LRU cap, default 300 chapters); downloaded chapters are pinned |
| Covers | Coil disk cache, 150 MB cap, 7 days |
| Library, progress, follow/save | Local first; synced by a queue (section 7) |

### Room tables (client side)
```
book(id, slug, title, byline, penName, coverUrl, genre, genres, tags, warnings, blurb, status, format,
     seriesName, seriesOrder, authorId, mature, words, chapterCount, ratingAvg, ratingCount, updatedAt, fetchedAt)
chapter_meta(bookSlug, position, title, part, wordCount, releaseAt, locked)   -- list rows
chapter_text(bookSlug, position, title, part, body, updatedAt, downloaded, lastOpenedAt, sizeBytes)
library_entry(bookSlug, following, saved, lastPosition, lastOffset, progressUpdatedAt, alertsReadAt, dirty)
sync_op(id, type, bookSlug, payloadJson, createdAt, attempts, lastError)    -- queued writes
update_item(chapterId, bookSlug, bookTitle, position, chapterTitle, releaseAt, unread)
history(bookSlug, lastReadAt, lastPosition)
review_draft(bookSlug, ...)  comment_draft(bookSlug, position, text)
remote_key(queryKey, nextCursor)                                             -- paging
```
Migrations are written and tested from the first release (`exportSchema = true`, `AutoMigration` where possible).

**Chapter storage and size:** a 5,000-word chapter is about 30 KB of text. Store the body as TEXT. 300 cached chapters is about 9 MB. Compress with GZIP when a chapter is over 100 KB.

**Downloaded text stays on the phone, encrypted:** chapters are readable only inside the app. Store them in the app's private database (not external storage) and encrypt the `body` at rest (SQLCipher, or AES-GCM column encryption with a key held in the Android Keystore). The key belongs to the device, **not** to the signed-in account, so downloads stay readable after sign-out and with no connection. This is not DRM; it keeps casual copying out. Downloads are removed only when (a) the reader deletes them, (b) the reader clears the app's data, or (c) the server reports the book or chapter is withdrawn on the next online check. When a different account signs in on the same phone, ask once: *Keep the books downloaded by the previous account on this phone?* with *Keep* and *Delete* (default *Delete*).

## 6. Authentication plumbing
- `SessionStore` (EncryptedSharedPreferences or DataStore with a Keystore-wrapped key) holds the access token, refresh token, expiry and user summary.
- `AuthInterceptor` adds `Authorization: Bearer <access>` when signed in, plus `X-App-Version`, `X-Device-Id`, `X-Adult-Confirmed` (guests only, after the device confirmation) and `Accept-Language: en-AU`.
- `TokenAuthenticator` (OkHttp `Authenticator`) refreshes on a 401 with `POST /auth/refresh`, **once at a time** (a mutex), retries the original call, and signs the user out if the refresh is rejected.
- Guests use the same API without a token; the server returns public data only.

## 7. Sync queue
Writes that must reach the server: follow/unfollow, save/unsave, progress, read events, reviews, comments, reports.
- Write to Room first (instant UI), insert a `sync_op`, and enqueue a unique `WorkManager` job with network constraint `CONNECTED` and exponential back-off (30 s, doubling, max 1 hour).
- Coalesce: only the latest `progress` per book and the latest follow/save state per book are kept.
- On a `4xx` (other than 401, 408, 429) drop the op and log it; on `401` the authenticator handles it; on `429` honour `Retry-After`.
- Full detail: `11_NOTIFICATIONS_AND_SYNC.md`.

## 8. Error handling
Map every failure to one sealed type: `Offline`, `Timeout`, `Unauthorized`, `Forbidden(code)`, `NotFound`, `RateLimited(retryAfter)`, `Server`, `Unknown`. The API's error body is `{ "error": { "code": "...", "message": "..." } }` (see `07_...`). Never show raw exception text. Log the code and HTTP status, never tokens, email addresses or chapter text.

## 9. Build variants and configuration
```
buildTypes: debug, release (R8 full mode, resource shrinking, minify, mapping file uploaded to Crashlytics)
flavors:    dev        BASE_URL=http://10.0.2.2:3000/api/mobile/v1/ (mock or local website; cleartext allowed ONLY here)
            staging    BASE_URL=https://<staging host>/api/mobile/v1/
            production BASE_URL=https://<production host>/api/mobile/v1/
```
- Cleartext traffic is disabled everywhere except the `dev` flavor via a debug-only `network_security_config.xml`.
- Consider certificate pinning for production with a backup pin and an update path (`13_...`). Do not pin before the production certificate plan is agreed.
- Secrets: none in the repo. The only configuration is the base URL, the Firebase `google-services.json` (not secret, but per flavor), and the Play signing key (kept off the repo).
- Package name: `au.com.eieng.books` (confirm, Q10). App ID suffix `.dev` and `.staging` for side-by-side installs.

## 10. Quality tooling
- ktlint + detekt, Android Lint with warnings as errors for release.
- Unit tests (JUnit5/Kotest, Turbine for flows, MockK), Room tests, API tests with MockWebServer using the JSON in `data/sample_responses`.
- UI tests with Compose testing; screenshot tests (Paparazzi or Roborazzi) for each reader theme and font.
- CI (GitHub Actions or Azure DevOps): build, lint, unit tests, instrumented tests on a Gradle managed device, assemble the staging APK as an artifact.

## 11. Performance rules
- Never load a whole chapter into one `Text`. Use `LazyColumn` of paragraph blocks and `remember` the parsed blocks.
- Pre-parse and measure off the main thread.
- Use `key` on list items; avoid recomposition from changing `lambda` captures; stable models.
- Baseline Profiles for startup and the reader; measure with Macrobenchmark.
- Image requests sized to the target (`/books/{slug}/cover?w=`), never the full-size cover in a list.

## 12. Dependencies (suggested; ChatGPT must pin current stable versions)
androidx core-ktx, activity-compose, lifecycle (runtime-compose, viewmodel-compose), navigation-compose, compose BOM, material3, material3-window-size-class, hilt + hilt-navigation-compose, room (runtime, ktx, paging), paging (runtime, compose), datastore-preferences, work-runtime-ktx + hilt-work, media3 (session, common), retrofit + converter-kotlinx-serialization, okhttp + logging-interceptor (debug only), kotlinx-serialization-json, kotlinx-coroutines, coil-compose + coil-network-okhttp, firebase-bom (messaging, crashlytics), security-crypto (or Tink), sqlcipher-android (if chosen), androidx.browser (Custom Tabs), androidx.profileinstaller; test: junit, mockk, turbine, mockwebserver, compose-ui-test, room-testing, work-testing.
