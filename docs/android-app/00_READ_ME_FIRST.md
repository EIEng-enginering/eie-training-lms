# EIE Books for Android: developer pack

This pack tells a developer (or ChatGPT acting as one) everything needed to build **EIE Books**, an Android phone app for **reading** the books and web novels in the EIE Books & Web Novels library, in the style of a web-novel reader.

It was written from the real website code (Next.js, Prisma, PostgreSQL), so the data rules, limits and behaviour are the website's actual ones, not guesses.

## The five rules that shape everything

1. **Reading only, no payments.** The app lets people discover, follow, download and read books. It never sells anything, shows a price, takes a payment, or handles credits, wallets or payouts. All money is handled on the website. Chapters that are locked on the website show a lock; where Google's rules allow it, a link takes the reader to the website to get access (see `09_PAID_CONTENT_AND_PLAY_POLICY.md`). Everything else about access is decided by the server.
2. **Same data as the website.** The app shows the same books, chapters, covers, genres, tags, series, ratings, reviews, libraries, reading progress and alerts as the website. It must not keep its own copy of the truth.
3. **The app never connects to the database.** The PostgreSQL database stays private on the server. The app talks to the website over HTTPS through a new, versioned **mobile API** (`/api/mobile/v1`). See `07_API_CONTRACT.md`. That API does not exist yet; building it on the website is a separate piece of work described in `10_WEBSITE_BACKEND_WORK.md`. Readers create their account, verify their email, reset their password and confirm they are 18 or older **inside the app**, using the same account and the same rules as the website.
4. **The server decides who may read what.** Public books, invitation-only books, 18+ books, scheduled chapters and paid chapters are all decided by the server. The app only displays what the API returns and never tries to work out access itself.
5. **A web-novel reader feel that works online and offline.** Scrolling chapter reader, a "continue reading" shelf, new-chapter badges, follow, quick next-chapter, nine reading themes, adjustable type, listen aloud, and **downloads that stay on the phone and are readable with no connection until the reader deletes them**, even after signing out. See `04_READER_SPEC.md` and `09_PAID_CONTENT_AND_PLAY_POLICY.md`.

## What is in this pack

| File | What it is |
|---|---|
| `DECISIONS.md` | The four decisions that override the first version of the pack (read this first) |
| `01_PROMPT_TO_PASTE.txt` | The opening message to give ChatGPT |
| `02_PRODUCT_REQUIREMENTS.md` | Scope, users, features (must/should/could), user stories |
| `03_SCREENS_AND_UX.md` | Every screen, its states, wireframes, navigation |
| `04_READER_SPEC.md` | The chapter reader in detail (text format, themes, fonts, gestures, progress, listen aloud) |
| `05_ARCHITECTURE_AND_TECH.md` | Recommended stack, modules, offline design, build setup |
| `06_DATA_MODEL.md` | The website's real data model and how the app models it |
| `07_API_CONTRACT.md` | Every mobile API endpoint with example requests and responses |
| `openapi_mobile_v1.yaml` | The same API as an OpenAPI 3 file (generate the client from it) |
| `08_AUTH_AND_SECURITY.md` | Sign-in, tokens, storage, privacy, age gate, abuse limits |
| `09_PAID_CONTENT_AND_PLAY_POLICY.md` | How locked chapters, the website link, offline downloads and Google Play's payment rules fit together |
| `10_WEBSITE_BACKEND_WORK.md` | What must be added to the website for the app to work |
| `11_NOTIFICATIONS_AND_SYNC.md` | Push alerts, library and progress sync, offline queue |
| `12_TEST_PLAN_AND_ACCEPTANCE.md` | Acceptance criteria, test matrix, performance budgets |
| `13_RELEASE_AND_OPERATIONS.md` | Google Play release, versioning, monitoring, support |
| `14_PHASED_DELIVERY_PLAN.md` | Nine milestones, each with a ready-to-paste ChatGPT prompt |
| `15_OPEN_QUESTIONS_AND_DEFAULTS.md` | Decisions still open, each with the default to build if nobody answers |
| `16_BRANDING_AND_COPY.md` | Colours, fonts, names, and the wording of key messages |
| `data/` | Reader themes, reader defaults, the genre/tag/warning lists, sample API responses, a sample chapter |

## How to use it with ChatGPT

1. Start a new ChatGPT chat (a Project works best so the files stay available) and attach every file in this zip.
2. Paste `01_PROMPT_TO_PASTE.txt` as your first message.
3. Work through `14_PHASED_DELIVERY_PLAN.md` one milestone at a time, pasting that milestone's prompt. Do not ask for the whole app in one go.
4. The first milestone builds against **sample data and a mock server**, so the app can be developed before the website API exists. The real API is built on the website in parallel (the person maintaining the website can do this from `10_WEBSITE_BACKEND_WORK.md`).
5. After each milestone, build and run the code in Android Studio and check it against the acceptance criteria in `12_TEST_PLAN_AND_ACCEPTANCE.md` before moving on.

## What ChatGPT must deliver in the end

- A complete Android Studio project (Kotlin, Jetpack Compose) that builds with `./gradlew assembleDebug` and `./gradlew bundleRelease`.
- Unit tests and instrumented UI tests for the reader, the offline cache and the sign-in flow.
- A README with setup, build variants (dev, staging, production), and how to point the app at a different server.
- A signed Android App Bundle (`.aab`) recipe for Google Play (the keystore itself stays with the owner).

## Things to be honest about

- ChatGPT cannot run Android Studio, so every milestone needs a human to build, run and report errors back.
- The website's mobile API has to be written and deployed before the app can show real data. Until then use the mock server.
- Google Play has rules about digital content, payments and links to outside payment. As of the research behind this pack, Google's external-link programs were described for the US, UK and EEA and no Australian program was found. The website link for locked chapters is therefore **off by default and switchable from the server**. Read `09_PAID_CONTENT_AND_PLAY_POLICY.md` and Google's current pages before the first submission.
