# 14. Phased delivery plan

Nine milestones. Build one at a time; each ends with a working app you can run and test. Paste the milestone's prompt into the same ChatGPT chat (it already has the pack). After each milestone, run it in Android Studio, check the acceptance IDs from `12_TEST_PLAN_AND_ACCEPTANCE.md`, and paste any errors back.

The website's mobile API is built in parallel (see `10_WEBSITE_BACKEND_WORK.md`). Milestones 1 to 4 need only the mock server.

| # | Milestone | Needs website API? | Acceptance |
|---|---|---|---|
| 1 | Foundations: project, theme, mock server, networking skeleton | No (mock) | A-01..A-05 |
| 2 | Home and Browse with all filters | Mock, then `/books*`, `/taxonomy` | A-10..A-13 |
| 3 | Book detail, series, author, chapter list | Mock, then `/books/{slug}*` | A-14..A-16 |
| 4 | The reader (scroll, themes, fonts, position) | Mock, then chapters | A-20..A-28 |
| 5 | Sign-in, session and tokens, 18+ gate | `/auth/*`, `/me` | A-30, A-31, A-36, A-37 |
| 6 | Library, progress sync, follow, save, updates | `/library`, `/progress`, `/updates` | A-32..A-35, A-45 |
| 7 | Offline downloads and push notifications | bulk chapters, `/devices` | A-40..A-44 |
| 8 | Reviews, comments, reports, listen aloud, paged mode, deep links | community endpoints | A-24, A-50..A-54 |
| 9 | Hardening and release | everything | A-60..A-63 |

---

## Milestone 1: Foundations
**Goal:** a project that builds, themed, with the network layer and a mock server.
**Deliver:** Gradle project (Kotlin DSL, version catalog), three flavors, Hilt, Retrofit with the DTOs generated from `openapi_mobile_v1.yaml`, OkHttp interceptors (headers only; auth is stubbed), Room skeleton, DataStore, the Material 3 theme and the nine reader themes from `data/reader_themes.json`, base components (BookCover with typographic fallback, BookRow, Shelf, Chip, Skeleton), the bottom navigation with empty screens, and a mock server (MockWebServer in debug or a small standalone script) serving `data/sample_responses`.
**Prompt:**
```
Milestone 1 of 9: Foundations. Follow the pack. Create the Android Studio project (Kotlin, Compose, Material 3, Hilt, Retrofit + kotlinx.serialization, Room, DataStore, WorkManager, Coil) with flavors dev/staging/production and the base URL in build config. Generate the API models from openapi_mobile_v1.yaml. Build the theme with the nine reader themes (exact hex values from data/reader_themes.json) and a screen that previews each theme and each of the four fonts. Build BookCover (with the typographic fallback used when there is no cover), BookRow and Shelf components. Add the five-tab bottom navigation with placeholder screens. Add a mock server that serves data/sample_responses and can simulate 401, 403 chapter_locked, 404, 429 with Retry-After and slow responses. Give me complete files with paths, the Gradle files, how to run it, and which of A-01 to A-05 it meets.
```

## Milestone 2: Home and Browse
**Goal:** discovery works against the mock, then the real API.
**Deliver:** Home screen (shelves, pull to refresh, cached first), Browse with search, filter sheet (genres multi-select, tags include/exclude with search and groups, status, format, series, minimum words, minimum rating, 18+ section hidden until gate), 8 sorts, active chips, Paging 3 with `RemoteMediator`, result rows, empty and error states, taxonomy cache with ETag.
**Prompt:**
```
Milestone 2 of 9: Home and Browse. Implement the Home shelves and the Browse screen exactly as 03_SCREENS_AND_UX.md sections 2 and 3 and the GET /books, /books/home, /taxonomy and /books/facets contracts. Use Paging 3 with a RemoteMediator and Room so results survive offline. The tag filter cycles none, include, exclude, none and must be understandable without colour. Include loading skeletons, empty and error states, and unit tests for the filter-to-query mapping. List the acceptance criteria met (A-10 to A-13).
```

## Milestone 3: Book detail, series, author
**Deliver:** Book detail with every field, expandable blurb, chapter list (paged, 500 chapters, sort, jump to chapter, read marks from progress, lock rows with the standard message, downloaded marks later), series page with missing numbers, author page, share and open-on-website, 404 handling, conditional GET caching.
**Prompt:**
```
Milestone 3 of 9: Book detail, series and author pages per 03_SCREENS_AND_UX.md sections 4 and 8 and the matching API calls. Locked chapters follow 09_PAID_CONTENT_AND_PLAY_POLICY.md: a lock and the locked message, and a website link only when the server supplies access.webAccess; never show a price or any payment wording (add a UI test that asserts the forbidden words are absent). Handle 404 as "This title is not available." Cache with ETag. Test with a 500-chapter book and a book with gaps in chapter numbers. Show A-14 to A-16 results.
```

## Milestone 4: The reader
**Deliver:** the full scroll-mode reader of `04_READER_SPEC.md`: markup parser with unit tests, blocks in a LazyColumn, chapter heading, scene breaks, themes, fonts (bundled open-licence fonts), size, spacing, width, justify, indent, bold, tap zones, immersive mode, brightness, keep awake, top and bottom bars, settings sheet, chapter-list sheet, progress bar, end-of-chapter panel, position save (local) and restore by permille, prefetch of the next chapter, process-death restore. Screenshot tests for every theme and font.
**Prompt:**
```
Milestone 4 of 9: The reader. Build the scroll-mode chapter reader exactly as 04_READER_SPEC.md. Start with the markup parser and unit-test every case in data/chapter_sample.txt. Then the reader screen, the settings sheet (all nine themes, four fonts, size 14-32, line spacing 1.3-2.4, width, justify, indent, bold, tap zones, brightness, keep awake), the chapter-list sheet, the end-of-chapter panel, local position saving and restore using the 0-1000 permille offset, prefetch at 70 percent, and restore after process death. Bundle Literata, Source Serif 4 and Atkinson Hyperlegible and show their licences. Add screenshot tests for each theme. Do not implement paged mode yet. List A-20 to A-23 and A-25 to A-28 results.
```

## Milestone 5: Sign-in and session
**Deliver:** sign-in, create account, verify email, forgot and reset password screens (all against the mobile API, with the website's rules), `SessionStore` (Keystore), `AuthInterceptor`, `TokenAuthenticator` with a mutex, sign-out, signed-in devices, expired and revoked handling, Play Integrity token support behind the server flag, deep links for the verify and reset emails, the 18+ gate stored on the account (guests on the device), and guest vs signed-in states throughout the UI.
**Prompt:**
```
Milestone 5 of 9: Accounts and session per 08_AUTH_AND_SECURITY.md and the /auth, /me and /me/adult-confirmation contracts. Build sign-in, create account (every website rule validated on the device and shown as the reader types), verify email, forgot and reset password. Verification and reset links open the app via App Links. Tokens in Keystore-backed encrypted storage. One OkHttp Authenticator with a mutex that refreshes once for many parallel 401s, then retries; sign out if refresh is rejected. Show the exact messages in 16_BRANDING_AND_COPY.md. Implement the 18+ gate: PUT /me/adult-confirmation when signed in, X-Adult-Confirmed for guests, and the offer to save a guest confirmation to the account on sign-in. Never log tokens or passwords (add a test). Show A-30, A-31, A-36, A-37, A-38 and A-39 results.
```

## Milestone 6: Library, progress, updates
**Deliver:** Library tabs (Reading, Following, Saved, History), follow/save buttons everywhere, progress sync (local first, queue, newest wins, batch on sign-in), continue-reading on Home, unread counts, Updates tab with badge and mark all read, WorkManager sync, offline queue, conflict prompt for another device.
**Prompt:**
```
Milestone 6 of 9: Library, progress and updates per 11_NOTIFICATIONS_AND_SYNC.md and the /library, /progress, /updates and /read contracts. Local-first writes with a sync_op queue, coalescing, WorkManager with back-off, newest-clientTime-wins, guest-to-account merge using /progress/batch, and the "Continue where you left off on another device?" prompt. Record a read only after 8 seconds on screen. Unit-test the queue and conflict rules and instrumented-test offline-then-online sync. Show A-32 to A-35 and A-45 results.
```

## Milestone 7: Downloads and push
**Deliver:** download chapter/range/book via `/chapters/bulk` with `X-Prefetch`, queue screen, Wi-Fi only, auto-download next N, storage manager with delete per book and delete all, **encrypted storage whose key belongs to the device so downloads stay readable offline after sign-out**, the keep-or-delete question when a different account signs in, removal only when the server reports a book or chapter withdrawn, offline banner, FCM service, notification channel and design, `POST_NOTIFICATIONS` request at first follow, quiet hours, deep link from notification, device registration.
**Prompt:**
```
Milestone 7 of 9: Offline downloads and push per 09_PAID_CONTENT_AND_PLAY_POLICY.md section 5, 11_NOTIFICATIONS_AND_SYNC.md and the /chapters/bulk and /devices contracts. Download chapters, ranges and whole books, skipping locked ones with a message; Wi-Fi only by default; auto-download the next N chapters; storage screen. Downloaded text is encrypted with a device-held Keystore key, stays readable with no connection after sign-out, and is deleted only by the reader, by clearing app data, or when the server reports the book or chapter withdrawn. When a different account signs in, ask whether to keep the previous account's downloads. FCM data messages build the notification, honour the 18+ rule and the user's settings, and open the chapter. Ask for notification permission at the first follow with an explanation. Show A-40 to A-44 results.
```

## Milestone 8: Community, listen aloud, paged mode, deep links
**Deliver:** reviews (read, write, edit), comments (read, post), report dialog, listen aloud (Media3 service, TTS, sleep timer, highlight, lock-screen controls), paged mode with correct pagination and position mapping, optional continuous mode, series and author polish, verified App Links.
**Prompt:**
```
Milestone 8 of 9: Reviews, comments, reports, listen aloud, paged mode and deep links. Implement per 03_SCREENS_AND_UX.md sections 9 and 10, 04_READER_SPEC.md sections 2 and 7 and the /reviews, /comments and /reports contracts. Listen aloud runs in a Media3 MediaSessionService with notification and lock-screen controls and a sleep timer, and saves progress as it reads. Paged mode must keep the text position when the font or rotation changes (store the character offset). Add the deep-link intent filters with autoVerify. Show A-24 and A-50 to A-54 results.
```

## Milestone 9: Hardening and release
**Deliver:** performance work (Baseline Profile, Macrobenchmark), accessibility pass, security review against `08_...`, R8 and mapping, manifest checks, strings review, About and Licences, Help screen, update-required and maintenance screens, Crashlytics, store assets, Play Console data safety answers, signed bundle instructions, release checklist, handover README.
**Prompt:**
```
Milestone 9 of 9: Hardening and release. Run the security checklist in 08_AUTH_AND_SECURITY.md and the pre-release checks in 12_TEST_PLAN_AND_ACCEPTANCE.md section 5 against the code and report anything that fails. Add a Baseline Profile and Macrobenchmark and report the numbers against the budgets in section 4. Do an accessibility pass. Add the Update-required and Maintenance screens driven by /config, the Help screen, About, Licences and Crashlytics with no personal data. Prepare the release: R8 rules, mapping upload, a step-by-step signed bundle guide that keeps the keystore outside the repo, the Play Console answers from 13_RELEASE_AND_OPERATIONS.md, and a final README. Show A-60 to A-63 results.
```

---

## Working agreements with ChatGPT
- Ask for **complete files**, never fragments. If a reply is cut off, say "continue from the last file".
- Always run the project after each reply. Paste the first error, not the whole log, plus the file it names.
- Keep one running file in the chat called `DECISIONS.md` listing choices made (versions, libraries, names), and ask ChatGPT to update it every milestone.
- Commit to git after each green milestone with the milestone number in the message.
- If the model suggests a library that is not in `05_...`, ask why and what it replaces.
- Never paste real passwords, tokens, keystore files or `google-services.json` into the chat; use placeholders.
