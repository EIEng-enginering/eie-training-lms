# 03. Screens and UX

Navigation: a bottom bar with **Home, Browse, Library, Updates, More**. The reader is full screen and sits above the bar. Every list screen supports pull to refresh. Every screen has four states that must all be designed and built: **loading** (skeletons, never a lone spinner), **content**, **empty** (friendly text and one action) and **error** (message, *Try again*, and whatever cached data exists is still shown).

Visual style: calm, book-like, EIE-branded (see `16_BRANDING_AND_COPY.md`). Material 3 components, generous spacing, serif for book titles, covers are the hero.

## Screen map
```
Splash -> Home ──────────────┐
 │                           ├─ Book detail ── Reader
 ├─ Browse ── Filters ───────┤        │            │
 ├─ Library ─────────────────┤        ├─ Series    ├─ Reader settings (sheet)
 ├─ Updates ─────────────────┘        ├─ Author    ├─ Chapter list (sheet)
 └─ More ── Sign in / Account         ├─ Reviews   ├─ Listen controls (sheet)
        ├─ Downloads                  └─ Comments  └─ Report (dialog)
        ├─ Reading history
        ├─ Settings
        └─ About, Help, Privacy
```

---

## 1. Splash and first run
- System splash (Android 12 splash API) with the EIE Books mark, then Home. No onboarding carousel. A single dismissible card on Home first time: *Sign in to sync your library, or just start reading.*
- On start the app calls `GET /config`. If the installed version is below `minAppVersion` show a blocking *Update required* screen with a *Update* button to Google Play. If `maintenance.active` show the message and a *Retry* button.

## 2. Home
```
┌──────────────────────────────┐
│ EIE Books              🔍  👤 │
├──────────────────────────────┤
│ Continue reading             │
│ [cover] Title        ch 12/40│
│         ▓▓▓▓▓░░░░ 38%  [Resume]
│ ─ New updates in your follows │
│ [c][c][c][c] ►               │
│ Popular this week            │
│ [c][c][c][c] ►               │
│ New releases                 │
│ Best rated                   │
│ Browse by genre  (chips)     │
└──────────────────────────────┘
```
- **Continue reading** shows the most recently read book (guests: from local history). *Resume* opens the reader at the saved position. If none, the section is hidden.
- **New updates** shows followed books with chapters released since the last visit (signed-in only).
- Shelves are horizontal lists of covers with title and *Book N* badge where relevant. Each ends with *See all*, which opens Browse with that sort or genre applied.
- Pull to refresh reloads everything. Shelves cache for 10 minutes and always show cached content first.

## 3. Browse
- Top: a search field (search as you type after 300 ms, minimum 2 characters), a *Filters* button with a count badge, and a *Sort* menu.
- Results: a vertical list of **result rows** (cover 72×108 dp, title, by pen name, series line, genre chips, up to 3 tag chips, two-line blurb, then words, chapters, rating, updated date). A grid view toggle (3 columns) is optional.
- Active filters appear as removable chips under the bar.
- Infinite scroll with Paging 3 (cursor based). Total count shown: *551 titles*.
- **Filters sheet** (full-height bottom sheet), same filters as the website:
  - **Genre**: checkboxes, several at once, each with a book count.
  - **Tags**: search box, grouped (Setting, Themes, Characters, Tone, Magic and Systems, Science and Ideas, History and Faith, Format). Tap once to *require*, twice to *leave out*, third tap clears. Chips show a plus or minus mark and colour, never colour alone.
  - **Status**: Any, Ongoing, Complete, Hiatus.
  - **Format**: All, Web novels, E-books.
  - **Series**: All books; Book 1 of each series and standalone; Only books in a series; Only standalone.
  - **Minimum words**: slider (0, 10k, 25k, 50k, 100k, 250k, 500k).
  - **Minimum rating**: Any, 1 to 5 stars.
  - **Include 18+**: shown only after the age confirmation (section 14).
  - *Apply* (shows the result count live) and *Clear all*.
- **Sort** (8): Popular this week (default), Latest updates, New releases, Best rated (a book needs 3 ratings to appear), Most followed, Most reads, Longest, Title A to Z.
- Empty result: *No titles match these filters.* with *Clear all filters*.

## 4. Book detail
```
┌──────────────────────────────┐
│ ←                    ⤴  ⋮    │
│ [   large cover   ]          │
│ Title                        │
│ by Pen Name                  │
│ Book 2 of Series Name  ►     │
│ ★ 4.3 (28)  120k words  40 ch│
│ Ongoing · Updated 3 Dec      │
│ [Genre][Genre] [tag][tag]…   │
│ ⚠ Content warnings: …        │
│ [  ▶ Start / Continue ch 12 ]│
│ [+ Follow] [🔖 Save] [⬇ Download]
│ Blurb (expandable)           │
│ ── Chapters (40) ── newest ↕ │
│ 1  Chapter title        ✓    │
│ 2  Chapter title        ✓    │
│ 13 Chapter title        🔒   │
│ ── Reviews ── write a review │
│ ── More from this series ──  │
└──────────────────────────────┘
```
- The big button says *Start reading* (nothing read), *Continue chapter N* (progress exists) or *Read again* (last chapter finished).
- Chapter list: number, title, part heading where the book has parts, date for the newest, a check for read chapters (every chapter at or before the saved position), a down-arrow icon for downloaded chapters, and a lock for locked chapters. Sort toggle (oldest first / newest first). Jump-to field.
- Locked chapters: see `09_PAID_CONTENT_AND_PLAY_POLICY.md`. The row is greyed with a lock. Tapping it shows the locked dialog (with the website link only if the server supplied `access.webAccess`).
- Overflow menu: Share, Report this book, Open on website.
- Series line opens the **Series page**; pen name opens the **Author page**; tags and genres open Browse with that filter.
- 404 behaviour: if the API returns *not found* (hidden, withdrawn, 18+ without confirmation, invitation-only without access) show *This title is not available.* and go back. Never reveal which reason applies.

## 5. Reader
Full screen. Details in `04_READER_SPEC.md`. Summary of what is on screen:
```
 tap middle toggles →  ┌─ top bar ───────────────────┐
                       │ ←  Title · Ch 12       ⚙  ☰ │
                       └─────────────────────────────┘
        Chapter 12                                     
        The Road North                                 
        Text text text text …                          
        (the chapter, scrolling)                       
                       ┌─ bottom bar ────────────────┐
                       │ ◀ prev   ▬▬▬●▬▬ 38%   next ▶│
                       │ Aa theme  🎧 listen  ⬇       │
                       └─────────────────────────────┘
```
- **End of chapter panel**: big *Next chapter* button, then *Rate this book*, *Comments (N)*, *Report*, and *Back to book*. When there is no next chapter: *You are up to date.* with *Follow* if not following, and a *Notify me* explanation.
- **Settings sheet (Aa)**: theme swatches (9), font (4), size slider (14 to 32), line spacing slider (1.3 to 2.4), width (narrow, standard, wide), toggles for justify, paragraph indent, bold text, tap-zones; reading mode (scroll or paged); brightness slider with *Use system brightness*; keep screen on; and *Reset to defaults*.
- **Chapter list sheet (☰)**: all chapters, current one highlighted, tap to jump, download state shown.
- **Listen sheet**: play/pause, previous/next paragraph, speed (0.75x to 2x), voice (from the device), sleep timer (off, 15, 30, 45, 60 minutes, end of chapter).

## 6. Library
Tabs: **Reading** (books with progress, most recent first), **Following**, **Saved**, **History**. Each row shows the cover, title, a progress bar, *N new chapters* badge (Following), and a quick *Resume* button. Long press: Remove from library / Stop following / Mark as read / Download. Signed-out users see a friendly sign-in prompt for Following and Saved and local history for Reading.
- Sorting: Recently read (default), Recently updated, Title.
- Sync: pull to refresh; changes made offline are queued (see `11_NOTIFICATIONS_AND_SYNC.md`).

## 7. Updates
A list of new chapters from followed books, newest first: cover, book title, chapter title, *time ago*, unread dot. Tapping opens that chapter in the reader. *Mark all as read* button. Empty: *Follow a story to hear about new chapters here.* The bottom-bar icon shows an unread count (cap 99+).

## 8. Series page and Author page
- **Series**: title, pen name, total words and chapters, genre chips, *Start with Book N* button, the books in order as result rows, and a note *Not yet on EIE: Book 3* when numbers are missing.
- **Author**: pen name, bio, their books as result rows.

## 9. Reviews and comments
- **Reviews**: average and a distribution; each review shows the five scores (overall, story, style, grammar, characters), text, date and a *Report* action. *Write a review* (signed in) has five star rows and an optional text up to 3000 characters. One review per reader per book; writing again edits it.
- **Comments** (per chapter): newest first, text up to 2000 characters, post box at the bottom (signed in), *Report* action on each. If the account is community-suspended show: *Commenting is turned off for your account.*

## 10. Report dialog
Reason text (required, up to 1200 characters), *Send report*, then *Thank you. A moderator will review it.* Rate limit message if the server says too many (5 per minute).

## 11. Sign in, create account, verify, reset
**Sign in**
- Fields: *Email or username*, *Password* (show/hide), *Sign in*. Links: *Forgot your password?* and *Create an account*.
- Errors, using the API's codes: wrong details, *Please verify your email first. Check your inbox.* (`email_not_verified`, with a *Resend email* button), *This account is not active.* (`account_inactive`), *Too many attempts. Try again in a few minutes.* (`rate_limited`).
- After sign-in: sync library, progress and alerts; register the push token; offer to keep or remove downloads if a different account signed in (see `09_...`).

**Create an account**
- Fields: first name, last name, email, username (3 to 32 characters: letters, numbers, dots, underscores, hyphens), password and confirm password (at least 12 characters with an uppercase letter, a lowercase letter and a number; not the same as the email or username), and a required checkbox *I accept the Terms and Privacy Policy* with both opening in a Custom Tab. Show the password rules as the reader types and show the strength as text, not only colour.
- Submit calls `POST /auth/register`. Two outcomes: **active** (the website creates the account at once; the app is signed in and goes to Home) or **verification required** (show *Check your email* with *Resend email* and *Open email app*).
- Errors: `email_taken` (*An account with this email already exists. Sign in or reset your password.*), `username_taken`, field errors from `validation_failed`, `rate_limited`.

**Verify email**
- The verification email links to `https://<site>/register/verify?token=...`. With the app installed the link opens the app (App Link), which calls `POST /auth/verify-email` and shows *Email verified. You can sign in.* Without the app it opens the website page, which already exists.
- *Resend email* calls `POST /auth/resend-verification` (limit 3 per hour).

**Forgot and reset password**
- *Forgot password*: email field, then *If that email has an account, we have sent a link.* (always the same message). Calls `POST /auth/forgot-password`.
- The email links to `https://<site>/reset-password?token=...`; with the app installed it opens the *Choose a new password* screen (new password and confirm, same rules), which calls `POST /auth/reset-password`. Success: *Your password has been changed. Sign in with your new password.* and every other signed-in device is signed out.
- Expired or used links show *This link has expired. Request a new one.* with a button.

**Bot protection:** register and forgot-password requests include a Google Play Integrity token (`integrityToken`) when the server asks for it (`/config` `features.requireIntegrity`); never show a CAPTCHA page.


## 12. More
Sign in or account card (name, email, *Sign out*), Downloads, Reading history, Settings, Help and support, About (version, licences), Privacy policy, Terms, *Delete my account* (opens the website page; see `08_AUTH_AND_SECURITY.md`).

## 13. Settings
- **Reading defaults** (same controls as the reader sheet).
- **Downloads**: Wi-Fi only (on by default), automatically download the next N chapters (0, 3, 5, 10), delete downloaded chapters after finishing (off), storage used per book with *Delete* for each book and *Delete all downloads*. A note under the list: *Downloads stay on this phone until you delete them, even if you sign out.*
- **Notifications**: new chapters on or off, quiet hours, per-channel link to Android settings.
- **Content**: show 18+ titles (needs confirmation).
- **Appearance**: app theme (match device, light, dark).
- **Data**: Clear image cache. *Sign out of all devices*.
- **About / Diagnostics**: app version, API version, server status, *Send feedback* (opens email with no personal data pre-filled).

## 14. 18+ gate
When the reader first turns on *Show 18+ titles* (Settings or the Filters sheet) show a dialog: *Some titles are for adults. Confirm you are 18 or older to show them.* with *I am 18 or older* and *Cancel*.
- **Signed in:** the app calls `PUT /me/adult-confirmation`; the website records the date on the reader's account, so it applies on every device and on the website, and the dialog is not shown again. Turning *Show 18+ titles* off later only hides them in the app (a display setting); it does not remove the confirmation.
- **Guest:** the confirmation is remembered on the device and sent as header `X-Adult-Confirmed: 1`. When the guest signs in, the app offers to save the confirmation to the account (one tap).
- Without a confirmation the server returns no 18+ titles and treats direct links to them as not found.


## 15. Deep links
- `https://<site>/books/<slug>` opens Book detail; `/books/<slug>/read/<n>` opens the reader at chapter n; `/books/series/<author>/<series>` opens a series page; `/register/verify?token=...` opens email verification; `/reset-password?token=...` opens the new-password screen. Verified Android App Links (see `10_WEBSITE_BACKEND_WORK.md` for `assetlinks.json`).
- A push notification opens the chapter directly.

## 16. Tablet and large screens
Use window size classes. Medium and expanded widths: Browse shows filters as a permanent side panel (like the website); Book detail uses two columns; the reader limits line length (the *width* setting) and centres the text.

## 17. Accessibility checklist (every screen)
Content descriptions on all icons and covers (*Cover of <title>*); headings marked; focus order logical; touch targets at least 48 dp; no text smaller than 12 sp except legal footers; supports bold-text and font-scale system settings; announcements for loading and error states; reader works with TalkBack by reading paragraph by paragraph; reduced-motion respected (no page-turn animation when system animations are off).

## 18. Copy rules
Short, calm, Australian English (colour, organise). No exclamation marks. Never mention prices, buying, credits or payment. See `16_BRANDING_AND_COPY.md` for the exact wording of the key messages.
