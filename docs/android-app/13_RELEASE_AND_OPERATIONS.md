# 13. Release and operations

## 1. Accounts the owner needs
- A **Google Play developer account** (one-time registration fee; organisations must verify identity, which can take days).
- A **Firebase project** (for FCM push and Crashlytics); the `google-services.json` for each flavor.
- Access to the Azure App Service settings for the website (to add the mobile environment variables from `10_...`).
- A Play **upload key** and Play App Signing enabled (Google holds the app signing key; the owner keeps the upload key and its password safe, with a written recovery plan).

## 2. App identity
| Item | Default |
|---|---|
| App name | **EIE Books** |
| Package name | `au.com.eieng.books` (cannot change after publishing; confirm, Q10) |
| Category | Books & Reference |
| Developer | Enhance Integration Engineering Pty Ltd |
| Support email | the company support address (Q10) |
| Privacy policy URL | a page on the website that covers the app (to be written) |

## 3. Versioning
Semantic marketing version `MAJOR.MINOR.PATCH` and an integer `versionCode` that always increases (use the CI build number). Display *Version 1.0.0 (12)* in About. The API version is separate (`/v1`). `minAppVersion` from `/config` retires old apps; use it sparingly and always give a day or two of notice on the website.

## 4. Play Console answers (prepare these)
### Data safety form
| Question | Answer |
|---|---|
| Does the app collect user data? | Yes |
| Personal info | Name, email address, user ids: collected, linked to the user, for app functionality and account management; not shared |
| App activity | Reading position and library (app interactions), reviews and comments (user-generated content): collected, linked, for app functionality; not shared |
| App info and performance | Crash logs and diagnostics: collected, not linked, for analytics (stability) |
| Device or other ids | A random per-install device id and the push token: collected, linked, for app functionality and notifications |
| Location, contacts, photos, files, health, financial info, audio, calendar | Not collected |
| Is data encrypted in transit? | Yes |
| Can users request deletion? | Yes: via the website's account-deletion page (and the in-app link) |
| Data shared with third parties | None, except processing by service providers (Firebase for push and crash reports) |
Re-check against the final code; the form must match what the app does.

### Content rating (IARC)
The library contains fiction with violence, strong language and mature themes behind an 18+ gate, and user-generated content (reviews and comments with reporting and moderation). Answer the questionnaire honestly (violence, language, sexual content, user-generated content = yes, with moderation and report tools). Expect a **Mature 17+** or similar rating. Describe the 18+ gate in the notes.

### Other declarations
Target audience: 18 and over (so the store does not treat it as a children's app) or 13 and over with the gate; decide with the owner. Ads: none. Government app: no. News app: no. Financial features: none. Account deletion URL: required. Permissions declaration: only notifications.

### External payment links declaration
Only if the website link for locked chapters is switched on (`features.lockedChapterLink`): enrol the app in the external-links program that applies to the countries where the link will show, use Google's required APIs and disclosures, and follow its reporting and fee terms. Read the enrolment pages named in `09_PAID_CONTENT_AND_PLAY_POLICY.md` and keep a dated note of what was agreed. If the link stays off, answer the Play Console payment questions as "no external offers".

## 5. Store listing (draft copy)
- **Short description (80 characters):** Read web novels and books from EIE, with your place saved everywhere.
- **Full description:** a few short paragraphs: what is in the library (fiction and non-fiction, web novels and complete books), the reader (nine reading themes, your own font and size, scrolling or paged reading, listen aloud), the library (follow stories, continue reading, new-chapter alerts), offline reading, and that the same account works on the EIE website. Do not mention prices, buying or credits.
- **Graphics:** 512x512 icon, 1024x500 feature graphic, 4 to 8 phone screenshots (Home, Browse with filters, a book page, the reader in two themes, the library), and optional 7 inch and 10 inch tablet screenshots. Screenshots must show only public, non-18+ covers.

## 6. Release process
1. Internal testing track: the owner and a few testers (up to 100) install from Play.
2. Closed testing: invited readers (new personal developer accounts must run a closed test with a minimum number of testers for a minimum number of days before production; check Google's current requirement, which has changed over time and may not apply to organisation accounts).
3. Pre-launch report and the accessibility check in Play Console.
4. Production with a **staged rollout**: 5 percent, 20 percent, 50 percent, 100 percent, watching crash-free rate and API errors between steps.
5. Keep the previous release available to halt and roll back (halt the rollout; ship a fixed build with a higher versionCode).

## 7. Monitoring
- **Crashlytics:** crash-free sessions target 99.5 percent; alert on new fatal issues. Upload R8 mapping files for each release. No user identifiers beyond a random install id; no account email.
- **API:** Application Insights on the mobile routes (rate of 4xx and 5xx by endpoint, p95 latency, login failures, refresh failures, push send failures).
- **Product metrics (optional, aggregate, privacy-first):** daily active devices, chapters read per day, downloads started and finished, push opened rate. Collect through the existing server-side read counts and aggregate counters, not a third-party tracker. If a tracker is wanted later, decide with the owner and update the data safety form first.
- **Uptime:** an external check on `/api/mobile/v1/config`.

## 8. Support
- A *Help* screen with answers to: *I cannot sign in*, *My place is missing*, *A chapter says locked*, *Notifications do not arrive*, *Free up space*.
- *Send feedback* opens the email app with the app version, Android version and device model pre-filled (no account details).
- A runbook for the website team: how to revoke a device, force an update, switch on maintenance, and rotate the JWT key.

## 9. Operational switches (served by `/config`)
`minAppVersion`, `latestAppVersion`, `maintenance`, and feature flags (`comments`, `reviews`, `pushAlerts`, `offlineDownloads`, `lockedChapterLink`, `requireIntegrity`, `registration`, `secureReader`). The app reads them at start and every 6 hours and must degrade gracefully when a feature is off (hide the controls).

## 10. After launch (first 90 days)
Weekly review of crashes and API errors; monthly dependency updates; check the Google Play target API requirement each year (Google raises the minimum target API level annually and removes apps that fall behind); review the policy note in `09_...` whenever Google changes its payments policy.
