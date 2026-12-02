# 02. Product requirements

## 1. Purpose
EIE Books is the phone reader for the EIE Books & Web Novels library. Readers browse, follow and read stories and books on their phone with the comfort of a dedicated web-novel reader, and everything stays in step with the website: the same library, the same place in each book, the same alerts.

## 2. Who uses it
| Person | What they want |
|---|---|
| **Casual reader (guest)** | Browse, search and read free public chapters without an account |
| **Regular web-novel reader** | A shelf of followed stories, a "continue reading" button, a badge when a new chapter appears, reading at night, reading offline on a train |
| **Reader who bought a book on the website** | Open the book in the app and read every chapter they own, with no purchase steps in the app |
| **Invited reader** | Open an invitation-only title that the administrator invited their email address to |
| **Author / administrator** | (Out of scope for the app.) They manage books on the website only |

## 3. Scope

### In scope
- Browse and search the catalogue with the same genres, tags and filters as the website.
- Book page: cover, blurb, genres, tags, content warnings, series, ratings, reviews, chapter list.
- Reader: chapter reading with full typography controls and nine themes.
- Library: Reading, Following, Saved; continue reading; new-chapter badges.
- Reading progress sync with the website (chapter and position within the chapter).
- Offline: download chapters or whole books that stay on the phone and open with no connection until the reader deletes them, even after signing out.
- Listen aloud (text to speech) with a sleep timer.
- Chapter alerts: an in-app Updates list and push notifications for followed books.
- Community, read-and-write: rate and review a book (five scores), comment on a chapter, report content.
- Account: create an account, verify the email, sign in, forgot and reset password, sign out, signed-in devices; link to the website only for deleting the account.
- 18+ content gate: confirmed once on the reader's account (guests confirm on the device).
- Light, dark and the other reading themes; English (Australian) text.

### Out of scope (never in the app)
- Buying books, buying or spending credits, prices, coupons, refunds, wallets or any payment screen. Locked chapters may link to the website where Google's rules allow it (server controlled); the app never takes payment.
- Anything for authors: writing, uploading, scheduling, earnings, payouts, moderation.
- E-book file downloads (PDF/EPUB) from the app. The app reads chapters; file downloads stay on the website.
- Direct database access of any kind.

### Possible later (not in the first release)
- Account-wide bookmarks and highlights (needs new website tables).
- Reading statistics and streaks.
- Tablet two-pane layout polish, Wear OS, Android Auto for listening.
- Home-screen widget showing "continue reading".

## 4. Features, with priority
MUST = needed for the first release. SHOULD = in the first release if time allows. COULD = later.

| # | Feature | Priority |
|---|---|---|
| F1 | Home with Continue Reading, New Updates, Popular this week, New releases, Best rated, genre shelves | MUST |
| F2 | Browse with search, genre (several at once), tags include/exclude, status, format, series position, minimum words, minimum rating, 8 sorts | MUST |
| F3 | Book detail with cover, blurb, genres, tags, warnings, series, rating, reviews, chapter list, Start / Continue button | MUST |
| F4 | Chapter reader: scroll mode, themes, font, size, spacing, width, justify, indent, bold, brightness, keep screen on, immersive | MUST |
| F5 | Save and restore reading position (chapter + permille offset), instantly and across devices | MUST |
| F6 | Library tabs: Reading, Following, Saved; follow and save buttons | MUST |
| F7 | Create an account, verify email, sign in with the website account (email or username + password), forgot and reset password, sign out, signed-in devices | MUST |
| F8 | Guest mode: browse and read public free chapters without an account | MUST |
| F9 | 18+ gate confirmed once on the account (guests: on the device) and filter | MUST |
| F10 | Locked chapter display with the server-controlled website link (no prices, no payment) | MUST |
| F11 | Offline chapters and books that stay until the reader deletes them, auto-download next N, storage manager | MUST |
| F12 | Updates tab and push notifications for new chapters of followed books | MUST |
| F13 | Paged reading mode (swipe/tap page turn) | SHOULD |
| F14 | Listen aloud with sentence highlighting and sleep timer | SHOULD |
| F15 | Rate and review (overall, story, style, grammar, characters + text) | SHOULD |
| F16 | Chapter comments (read and post) | SHOULD |
| F17 | Report a book, chapter, comment or review | SHOULD |
| F18 | Series page and author page | SHOULD |
| F19 | Reading history | SHOULD |
| F20 | Deep links: opening `https://<site>/books/<slug>` and `/books/<slug>/read/<n>` in the app | SHOULD |
| F21 | Auto-scroll with speed control | COULD |
| F22 | Volume-key scrolling | COULD |
| F23 | Share a book link | COULD |
| F24 | Home-screen widget | COULD |

## 5. User stories (with the behaviour that makes each one done)

**Reading**
- As a reader I open a book and tap *Continue* and land at the exact line where I stopped, even if I last read on the website.
- As a reader I change the theme, font, size and spacing and the change applies to the open chapter at once and to every chapter afterwards.
- As a reader I read in bed at night with a very dark theme and a dimmed screen without touching the system brightness.
- As a reader I tap the right edge to go on and the middle to show or hide the controls.
- As a reader at the end of a chapter I see *Next chapter* first, then rate, comment and report.
- As a reader on a train I download the next 10 chapters on Wi-Fi and read with no signal.
- As a reader who signs out I keep the books I downloaded and can still read them with no connection until I delete them.
- As a new reader I create an account in the app, get my email verified if the website requires it, and can reset a forgotten password without leaving the app.

**Discovering**
- As a reader I filter to *LitRPG*, require the tag *Dungeon*, exclude *Dark*, and sort by *Latest updates*.
- As a reader I find all books in a series in order and see *Book 1* clearly.
- As a reader I search by title, author or keyword.

**Library and alerts**
- As a reader I follow a story and my phone tells me when a new chapter is released.
- As a reader my *Following* shelf shows a badge with how many chapters I have not read.
- As a reader I remove a book from my library and it disappears on the website too.

**Account and rules**
- As a signed-in reader my library and position are the same on the website and the app.
- As a reader of an 18+ book I confirm once on my account that I am an adult, and 18+ titles then show on every device I sign in on and on the website.
- As an invited reader I can open an invitation-only book only while signed in with a verified account on the invited email.
- As a reader of a locked chapter I see that it is locked and, where the server allows, a link to the website to get access; I never see a price or a payment form in the app.

## 6. Non-functional requirements
| Area | Requirement |
|---|---|
| Performance | Cold start to Home content under 2.0 s on a mid-range 2021 phone; open a cached chapter under 400 ms; reader scroll at 60 fps; no jank when changing font size |
| Offline | Library list, book pages already opened, and downloaded chapters all work with no network; progress and shelf changes are queued and sent later |
| Size | APK/AAB download under 25 MB without bundled fonts beyond the four reader fonts |
| Compatibility | Android 8.0 (API 26) and above; phones from 5 to 7 inch; tablets must work (no crash, sensible layout) |
| Accessibility | WCAG 2.2 AA for colour contrast in every theme except where a theme is intentionally low contrast (Night, Slate), which must still be at least 4.5:1 for body text; TalkBack complete; supports font scale to 200% |
| Privacy | No advertising ID, no cross-app tracking, no location, no contacts. Crash reports and minimal usage metrics only (see `13_RELEASE_AND_OPERATIONS.md`) |
| Languages | English (Australian). All text in `strings.xml` so translation is possible later |
| Reliability | Never lose a reading position; never show a blank screen; every network failure shows a message and a retry |
| Data use | Cover images are cached on disk; chapters load as text only; no auto-play of anything; a *Wi-Fi only downloads* setting |

## 7. Success measures (for the owner)
- A reader can install, browse and start reading as a guest in under one minute.
- Continue Reading opens at the saved position in under one second when cached.
- Fewer than 1 percent of sessions end in a crash.
- Reading position and library on the phone match the website within 30 seconds of a change when online.
