# 12. Test plan and acceptance criteria

A milestone is done only when its acceptance criteria below pass. IDs (A-xx) are used in `14_PHASED_DELIVERY_PLAN.md`.

## 1. Acceptance criteria

### Foundations (milestone 1)
- A-01 The project builds with `./gradlew assembleDebug` and `bundleRelease` with no warnings treated as errors.
- A-02 Three flavors (dev, staging, production) install side by side; the base URL comes only from build config.
- A-03 Cleartext traffic is refused in staging and production, allowed only to `10.0.2.2` in dev.
- A-04 All nine reader themes render on a sample screen with the exact hex values in `data/reader_themes.json`.
- A-05 The mock server serves every sample response and can simulate 401, 403 locked, 404, 429 and slow replies.

### Browse and book pages (milestones 2 and 3)
- A-10 Browse lists books from the API; scrolling to the end loads the next page; total count is shown.
- A-11 Every filter and sort in `07_API_CONTRACT.md` works and combines; active chips remove individual filters.
- A-12 Tag include/exclude cycles none, include, exclude, none, and each state is distinguishable without colour.
- A-13 Search starts after 2 characters and 300 ms.
- A-14 Book detail shows every field; chapters list handles 500 chapters smoothly; locked rows show the standard message and no money words.
- A-15 With no network, previously opened books and lists still open (stale hint shown).
- A-16 A `404` shows *This title is not available.* and returns to the previous screen.

### Reader (milestone 4)
- A-20 Scroll mode: smooth at 60 fps on a 10,000-word chapter; scene breaks, bold, italic, bold-italic and hard line breaks render as in `data/chapter_sample.txt`.
- A-21 Every setting (theme, font, size, spacing, width, justify, indent, bold, tap zones, brightness, keep-awake) applies live and persists across restarts.
- A-22 Position restore: scroll to 62 percent, close, reopen: same text within 1 percent of the chapter height; also after rotation and after process death.
- A-23 End-of-chapter panel shows the right actions in each case (next, last chapter of a complete book, up to date, next locked).
- A-24 Paged mode paginates correctly, survives font changes, and keeps the text position.
- A-25 Prefetch of the next chapter starts at 70 percent; opening it is instant.
- A-26 Gaps in chapter numbers (27, 29) are handled; previous/next come from the API.
- A-27 Non-Latin text and very long words render without overflow.
- A-28 TalkBack reads the chapter paragraph by paragraph; headings are announced.

### Account and library (milestones 5 and 6)
- A-30 Sign in with email and with username; each error code shows its message; the password field is never logged.
- A-31 Tokens survive restart; a 401 triggers exactly one refresh even with 10 parallel calls; a rejected refresh signs the user out.
- A-32 Library tabs show reading, following and saved with correct unread counts.
- A-33 Follow, save and progress changes made offline reach the server after reconnecting, exactly once, newest wins.
- A-34 The same account on the website and the phone shows the same position within 30 seconds.
- A-35 Guest history merges on sign-in without losing newer server positions.
- A-36 Sign out removes tokens, drafts and the push token, stops sync, and **keeps downloaded chapters readable**; signing in as a different account asks whether to keep or delete the previous account's downloads.
- A-37 The 18+ gate: without a confirmation (account, or device for guests) no 18+ title appears anywhere (browse, search, library, notifications, deep links); after confirming, they do, on every device signed in to the account and on the website; turning the display switch off hides them again.
- A-38 Registration: every website rule is checked (name lengths, username format, 12-character password with upper, lower and number, not equal to email or username, terms accepted); `email_taken` and `username_taken` show the right messages; the 3-per-hour limit shows the rate-limit message; both outcomes (active, verification required) work.
- A-39 Verification and reset: the emailed links open the app (App Links) and the website when the app is not installed; used or expired links show the expired message; a reset signs out other devices; forgot-password shows the same message whether or not the account exists.

### Offline and notifications (milestone 7)
- A-40 Download a chapter, a range, and a whole book; read them in airplane mode.
- A-41 Locked chapters are skipped with a message and never downloaded; a downloaded chapter stays readable offline after sign-out and after a restart; downloads are removed only by the reader, by clearing app data, or when the server reports the book or chapter withdrawn; the locked dialog shows the website link only when `access.webAccess` is present, and never shows a price.
- A-42 Wi-Fi-only setting is honoured; downloads resume after network loss.
- A-43 Storage screen shows size per book and clears downloads.
- A-44 A push arrives for a followed book's new chapter, opens the chapter, and does not arrive twice; none arrive for locked chapters or gated 18+ titles; notification permission is requested at the right moment.
- A-45 Updates tab and badge match the server's `unreadCount`.

### Community, listen and polish (milestone 8)
- A-50 Review: five scores and text; editing replaces; errors for suspended accounts.
- A-51 Comments: list and post with length limits and rate-limit message.
- A-52 Report works for book, chapter, comment and review.
- A-53 Listen aloud continues with the screen off, lock-screen controls work, sleep timer stops playback, progress advances.
- A-54 Series and author pages work; deep links open the right screens; App Links verify.

### Release (milestone 9)
- A-60 Release build is minified; mapping file uploaded; no debug logging; no cleartext; backups disabled for sensitive data.
- A-61 Play Console data safety and content rating answers match `13_RELEASE_AND_OPERATIONS.md`.
- A-62 Pre-launch report shows no crashes; accessibility scanner reports no major issues.
- A-63 Update-required and maintenance screens work from `/config`.

## 2. Test matrix
| Dimension | Values |
|---|---|
| Android versions | 8.0 (26), 10 (29), 12 (31), 13 (33), 14 (34), current |
| Screens | 5.0 in small, 6.4 in typical, 7 in large, 10 in tablet, foldable open and closed |
| Fonts | system font scale 0.85, 1.0, 1.3, 2.0; bold text on |
| Themes | all nine reader themes, light and dark app themes |
| Networks | Wi-Fi, mobile, flaky (drop and restore mid-request), airplane mode |
| Locales | English (Australia); a device set to another language still shows English |
| Accounts | guest, verified reader, unverified reader, suspended reader, community-suspended reader, invited reader, administrator |
| Books | free, with locked chapters, owned, invitation-only, 18+, hidden, one with gaps in chapter numbers, 500 chapters, 10,000-word chapter, non-Latin title |

## 3. Automated tests to write
**Unit:** markup parser (every case in `data/chapter_sample.txt`), permille to scroll conversion, pagination, filter query builder, sync-op coalescing, token refresh mutex, error mapping, cache expiry, preferences validation (ranges), series and gap logic.
**Room:** DAO tests and migrations (schema JSON checked in).
**API:** MockWebServer tests driven by the sample JSON; contract tests that parse every sample response.
**UI (Compose):** browse filters, book detail states, reader controls, locked message wording (assert none of the forbidden words appear), sign-in errors.
**Screenshot tests:** reader in every theme and font; book row; filters sheet.
**Instrumented:** WorkManager sync with a fake server; offline reading; process death restore.
**Security:** a test that fails if the release manifest allows cleartext or backup; a lint rule that fails on logging calls with token-like variables; a test that the app contains no strings matching database URL patterns.

## 4. Performance budgets (measure with Macrobenchmark on a mid-range device)
| Measure | Budget |
|---|---|
| Cold start to first content (cached) | under 2.0 s |
| Open a cached chapter | under 400 ms |
| Reader scroll | no more than 2 percent slow frames; 0 frozen frames |
| Change font size | text relayouts in under 300 ms for a 5,000-word chapter |
| Memory | under 200 MB while reading a 30,000-word chapter |
| APK/AAB download | under 25 MB |
| Battery | one hour of reading uses under 8 percent on a typical phone with the screen at 50 percent |

## 5. Security and privacy checks before release
Run MobSF or an equivalent static scan; verify TLS with a proxy (the app must refuse a user-installed CA in production if pinning is on); confirm no tokens or text in `adb logcat`; confirm the backup exclusions; confirm there is no `READ_PHONE_STATE`, location, contacts or advertising-ID permission; confirm account deletion link works; confirm the privacy policy matches the data safety form.

## 6. Bug triage rules
Blocker: data loss (lost reading position), a locked chapter readable by an unauthorised reader, an 18+ title shown without the gate, a crash on launch. Fix before any release. Major: sync not converging, reader layout broken in a theme. Minor: cosmetic.
