# 08. Sign-in, security and privacy

## 1. Accounts
Readers use the **same account as the website** (email or username plus password). The app can **create an account, verify the email, reset a forgotten password and sign in**, all through the mobile API and with exactly the website's rules (see `07_API_CONTRACT.md` section 2.2). Deleting the account and changing the email stay on the website (Custom Tab).

Registration and recovery are the most abused parts of any app, so:
- the server applies the website's limits (3 registrations per hour per email and per username, 3 verification emails per hour, reset limits) **plus** limits per device and per network address;
- when `features.requireIntegrity` is on, the app sends a **Google Play Integrity** token with register and forgot-password and the server verifies it (this needs a Google Cloud project linked to the Play Console; it is the replacement for a CAPTCHA in a native app). Never ship a CAPTCHA web view;
- forgot-password, resend-verification and login give the same answer whether or not the account exists; registration reveals only what the website already reveals (`email_taken`, `username_taken`);
- password rules are validated on the device for convenience and on the server for real; passwords are never logged, never stored on the device, and sent only over TLS;
- a reset-password or verify-email token is single use; reset signs out every device; the tokens are the website's existing tokens (stored hashed).

Roles: readers are `STUDENT`. Staff roles exist but the app gives them no extra screens; the server still lets staff see invitation-only titles, as on the website.


## 2. Token design
The website uses cookie sessions (Auth.js). The app cannot use cookies safely, so the mobile API issues its own **bearer tokens**.

| Token | Form | Lifetime | Stored |
|---|---|---|---|
| Access token | Signed JWT (claims: `sub` user id, `did` device id, `av` authVersion, `iat`, `exp`) | 15 minutes | In memory and in encrypted storage |
| Refresh token | 256-bit random string, prefixed `r1.` | 60 days, sliding on use | In encrypted storage; the server stores only its SHA-256 hash |

- **Rotation:** each refresh returns a new refresh token and invalidates the old. Presenting an old (already used) refresh token means theft is possible: the server revokes the whole token family (every device session created from that login) and the app signs out.
- **Immediate revocation:** the access token carries the account's `authVersion`. When a password changes, the account is suspended, or the reader taps *Sign out of all devices*, `authVersion` increases and every access token stops working at once (the server compares on each request, as the website does for cookie sessions).
- **Active account check:** each request also confirms `accountStatus = ACTIVE`.
- **Device sessions:** one row per device (see `10_...`), listed in *More > Account > Signed-in devices*, each can be signed out remotely.
- **Login throttling:** 10 failed logins per 10 minutes per identifier and per device; identical responses for unknown user and wrong password (no account enumeration).

## 3. On-device storage
- Tokens: Android Keystore-backed `EncryptedSharedPreferences` (or a DataStore encrypted with a Tink AEAD whose key lives in the Keystore). Never in plain `SharedPreferences`, logs or Room.
- Downloaded chapter text: private app storage only, encrypted at rest (SQLCipher or AES-GCM column encryption). The key is held in the Keystore and belongs to the **device**, not to the account, so downloads stay readable offline and after sign-out until the reader deletes them.
- `android:allowBackup="false"` and `dataExtractionRules` excluding the databases, DataStore and token files from cloud backup and device transfer.
- `FLAG_SECURE` is **not** set in the reader by default (readers may want screenshots of their own place), but provide the code path behind a server-controlled flag (`features.secureReader`) in case the owner wants to prevent screenshots of paid chapters.
- On sign-out clear the tokens, unsent drafts and the sync queue's account data. **Keep downloaded chapters** (see `09_...`); if a different account signs in later, ask whether to keep or delete the previous account's downloads (default delete).

## 4. Network security
- HTTPS only. `usesCleartextTraffic="false"`; a debug-only `network_security_config` allows `10.0.2.2` for the dev flavor.
- TLS 1.2+ only; default Android trust store. Optional certificate pinning for production **with a backup pin and a documented rotation procedure**; do not pin until the production certificate arrangement (Azure) is settled, otherwise a certificate renewal can lock every user out.
- No secrets, API keys or database details in the app or the repository. The base URL is configuration.
- Redact `Authorization` and any body fields named `password` or `token` from HTTP logs; HTTP logging only in debug builds.
- Timeouts: connect 10 s, read 20 s, call 30 s. Retries only for idempotent calls.

## 5. What the server must enforce (never trust the app)
The app is untrusted code on a phone the reader controls. Every rule is checked on the server on every call:
- Visibility (approved, public or invited, author active), 18+ confirmation, release date, hidden chapters, locked chapters.
- Write permissions and limits (suspended community accounts, rate limits, text lengths).
- That progress writes are only accepted for chapters the reader may read.
- Offsets clamped, lengths limited, all inputs validated, output encoded (chapter text is plain text, never HTML).
A modified app must not be able to read anything a signed-in reader could not read on the website.

## 6. Abuse and content protection
- Rate limits as in `07_API_CONTRACT.md` section 1.5; bulk chapter downloads limited to 50 per request and 300 chapters per hour per device.
- Do not expose a "copy text" action and do not offer export of chapter text.
- Offline chapter caching is limited to chapters the reader may read at the moment of the download (the server enforces it). Downloads then stay on the phone, encrypted, until the reader deletes them (see `09_...`); the only automatic removal is when the server reports a book or chapter withdrawn.
- The server logs mobile requests with device id, user id, endpoint and status (no bodies) for abuse investigation; retained 90 days.

## 7. Age gate (18+)
- **Signed in:** the reader confirms once (*I am 18 or older*), the app calls `PUT /me/adult-confirmation` and the server stores `adultConfirmedAt` on the account. It then applies on every device and on the website, and the server never returns 18+ titles to an account without it.
- **Guest:** the confirmation is stored on the device and sent as `X-Adult-Confirmed: 1`. After sign-in the app offers to save it to the account.
- An 18+ title is invisible (and its link is *not found*) unless one of the two applies. The in-app *Show 18+ titles* switch is a display preference on top of the confirmation.
- Never show 18+ covers or titles in notifications, widgets, share previews or the recent-apps thumbnail unless the reader has confirmed and turned them on.
- Content warnings are shown on the book page and in the filters before the reader starts.
- The confirmation is a self-declaration. Record only the date on the account (the website's existing cookie gate is also a self-declaration).


## 8. Privacy
Applies to the Australian Privacy Act 1988 and the Australian Privacy Principles, and to Google Play's User Data policy.
- **Collected, linked to the account:** email, name, username (already held by the website), library, reading position, reviews, comments, reports, push token, device name and last-seen time.
- **Collected, not linked to identity:** crash reports; aggregate reading counts (the website keeps reads as a reader id or a salted daily hash and no IP addresses).
- **Never collected:** advertising ID, location, contacts, photos, microphone, SMS, installed-app list. The only runtime permission is `POST_NOTIFICATIONS` (Android 13 and above), requested at the moment the reader follows their first book, not at launch.
- Tracking SDKs: none. If analytics are added they must be privacy-first, aggregate and optional (see `13_...`).
- Children: the app is not directed at children under 13; 18+ content is gated.
- Provide: a privacy policy URL (inside the app and on the Play listing), the Play Data Safety form (see `13_...`), and an in-app route to **delete the account** (Google Play requires an account-deletion path for apps that let people sign in to accounts created elsewhere to say where deletion is). Use the website's deletion page via a Custom Tab, and list the same URL in Play Console.
- Data kept after sign-out: downloaded chapters (they belong to the device until the reader deletes them) and public caches. Data removed on sign-out: tokens, drafts, the sync queue's account data and the push token. The reader can remove everything with *Settings > Delete all downloads* or by clearing the app's storage.
- Logs: never write email, username, token, chapter text or review text to logs or crash reports.

## 9. Secure coding checklist for the build
R8 full mode with a keep-rule review; `minSdk 26`; `targetSdk` current; `exported="false"` on every component except `MainActivity`, the FCM service (as required) and the deep-link activity; verified App Links (`android:autoVerify="true"`); intent extras validated; WebView not used (Custom Tabs for web pages); no `addJavascriptInterface`; dependency scanning (OWASP Dependency-Check or GitHub Dependabot); no debug code paths in release; signing keystore and passwords outside the repository.

## 10. Threats and answers (short list)
| Threat | Answer |
|---|---|
| Someone unzips the APK looking for database passwords | There are none; the app only has the public API address |
| A stolen phone | Tokens are in the Keystore; the owner can sign out all devices from the website or app; access tokens last 15 minutes |
| A modified app asks for locked chapters | The server refuses (`chapter_locked`) |
| A script harvests every chapter | Rate limits, per-device download caps, login required for downloads, monitoring |
| A leaked refresh token | Rotation with reuse detection revokes the family |
| Man-in-the-middle | HTTPS only, optional pinning |
| Account enumeration at login | Same response and timing for unknown user and wrong password |
