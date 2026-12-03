# 15. Open questions, with the default to build

Answer any of these, or say "use the defaults" and build the default. The recommendation is marked.

| # | Question | Options | Default (recommended) |
|---|---|---|---|
| Q1 | Native Android (Kotlin) or cross-platform? | Kotlin native; Flutter; React Native | **Kotlin native with Jetpack Compose.** Best reader performance and offline control. Revisit only if iOS is needed soon |
| Q2 | Who may use the app without signing in? | Guests may browse and read free chapters; sign-in required for everything | **Guests may browse and read free public chapters.** Library, follow, review and comment need an account |
| Q3 | Account creation, password reset and email verification inside the app? | In-app screens; website in a browser tab | **DECIDED: inside the app,** using new mobile endpoints that mirror the website's rules (`07_...` section 2.2). Deleting the account stays on the website |
| Q4 | Offline reading allowed for protected books? | Free only; also owned and unlocked chapters; none | **DECIDED: keep everything until the reader deletes it.** Downloads (including protected chapters the reader could read) stay on the phone, encrypted with a device key, readable offline and after sign-out. Only exception: removed when the server reports the book or chapter withdrawn. Accepted trade-off: a reader who later loses access (for example a refund) can keep reading what was already downloaded; ask the authors' terms to cover this |
| Q5 | Listen aloud in the first release? | Yes; later | **Milestone 8, in the first release if time allows** (Android's built-in voices) |
| Q6 | Locked chapters and the Google Play payments policy | Plain message only; plain message plus website link where Google allows; only free books in the app; Play Billing | **DECIDED: lock plus a website link, switched on only where Google's program allows it.** Server flag `lockedChapterLink` (off by default) and per-reader `access.webAccess`; no prices; no payment in the app. Check and enrol in Google's program before turning it on (`09_...`) |
| Q7 | Where is the 18+ confirmation stored? | On the device; on the account | **DECIDED: on the account** (`User.adultConfirmedAt`, applies on every device and on the website); guests confirm on the device |
| Q8 | Reading preferences sync across devices? | Local only; synced through the account | **Local only in v1.** The website keeps them in a cookie today, so syncing needs a small new table |
| Q9 | Bookmarks and highlights? | Not in v1; account-wide bookmarks | **Not in v1.** Reading position is the only saved marker, as on the website |
| Q10 | App name, package id, support email, privacy URL | EIE Books; `au.com.eieng.books` | **EIE Books, `au.com.eieng.books`,** support address and privacy page to be confirmed by the owner |
| Q11 | Push notifications | Data messages via FCM; email only | **FCM data messages** with quiet hours, off by default until the first follow |
| Q12 | Analytics | None beyond crashes and server counts; a privacy-first tool | **Crashlytics plus server-side counts only.** No advertising or tracking SDKs |
| Q13 | Download whole books for offline? | Chapters only; whole book too | **Both,** with Wi-Fi only on by default and a storage manager |
| Q14 | Tablets | Phone only; adaptive layouts | **Adaptive layouts using window size classes;** phone first |
| Q15 | Target audience on Play | 18+; 13+ with the age gate | **18+ audience** because the library contains mature fiction; confirm with the owner |
| Q16 | Who builds the website API and when? | Same developer; the website team | **The website team, in parallel,** from `10_WEBSITE_BACKEND_WORK.md`. The app uses the mock until it is ready |
| Q17 | Languages | English only; more | **English (Australia) only,** strings externalised |
| Q18 | Continuous reading mode (next chapter appended) | Not in v1; yes | **Optional setting, off by default,** added with paged mode |
| Q19 | Copying text from chapters | Allowed; blocked | **Blocked** (no copy action) to protect authors; screenshots allowed unless `secureReader` is turned on by the server |
| Q20 | How is the app updated when the API changes? | Forced updates; gentle prompts | **Gentle prompt for `latestAppVersion`, forced update only when `minAppVersion` is raised** |

## Things only the owner can decide or provide
- Google Play developer account and who owns it.
- The production website address the app should talk to, and the staging address.
- A privacy policy and an account-deletion page on the website.
- The upload key custody plan.
- Whether to answer Q6 with a legal or policy review before release.
