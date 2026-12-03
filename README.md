# EIE Training

This local project is the offline master source for the EIE Training website/LMS in `C:\Users\Admin\OneDrive - Enhance Integration Engineering\Company\008 WebSite\03 Website training\Offline`. Keep development offline until the owner explicitly asks to package, publish, push, or deploy changes. See `OFFLINE_MASTER.md` before doing any online update work.

EIE Training is a professional LMS for Enhance Integration Engineering Pty Ltd. This Phase 1 build uses Next.js App Router, TypeScript, Tailwind CSS, PostgreSQL, Prisma, Auth.js credentials authentication, PayPal checkout, manual bank transfer approval, AI-assisted exam generation, secure slide viewing, and branded PDF certificate generation.

## Stack

- Next.js 16 with App Router
- TypeScript strict mode
- Tailwind CSS
- PostgreSQL
- Prisma ORM
- Auth.js credentials authentication
- PayPal REST checkout flow
- OpenAI Responses API structured JSON output
- PDF certificate generation with `pdf-lib`

## What’s included

- Public marketing site: `/`, `/courses`, `/courses/[slug]`, `/pricing`, `/preview`, `/about`, `/contact`
- Auth flows: register, email verification, login, forgot password, reset password
- Student dashboard: courses, modules, secure lesson viewer, exam flow, progress, purchases, certificates, profile
- Admin dashboard: courses, modules, uploads, products, payments, bank transfers, exams, AI exam generation, users, coupons, announcements, reports, settings
- Trainer dashboard shell and assigned-course view
- Secure PPTX upload storage with extracted slide text rendering for Phase 1
- Branded certificate PDF generation and public certificate verification route
- Seed data for initial users, Process Safety Engineering course, modules, products, and sample exam
- AI-Assisted FDS Fire CFD module (`/calculations/fds-cfd`, trainers/admins only): AI case assistant, deterministic
  scenario validation, official NIST FDS execution via a separate worker process. See `docs/fds/ARCHITECTURE.md`.

## Local setup

1. Copy `.env.example` to `.env`.
2. Set `DATABASE_URL` to a PostgreSQL database.
3. Optionally set SMTP, PayPal sandbox, PayPal webhook, and OpenAI keys.
4. Install dependencies:

```bash
npm install
```

5. Generate Prisma client:

```bash
npm run prisma:generate
```

6. Run the initial migration and seed:

```bash
npm run prisma:migrate
npm run prisma:seed
```

7. Start the app:

```bash
npm run dev
```

## Suggested local Postgres via Docker

```yaml
services:
  eie-postgres:
    image: postgres:16
    restart: unless-stopped
    environment:
      POSTGRES_DB: eie_training
      POSTGRES_USER: eie_training
      POSTGRES_PASSWORD: eie_training
    ports:
      - "5432:5432"
    volumes:
      - eie_postgres_data:/var/lib/postgresql/data

volumes:
  eie_postgres_data:
```

Example `DATABASE_URL`:

```env
DATABASE_URL=postgresql://eie_training:eie_training@localhost:5432/eie_training?schema=public
```

## Local Portable PostgreSQL

This offline workspace can also run a portable PostgreSQL instance from `.local-postgres/`, which is ignored by Git:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-local-postgres.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\stop-local-postgres.ps1
```

The local `.env` can point to:

```env
DATABASE_URL=postgresql://eie_training:eie_training@localhost:5432/eie_training?schema=public
```

## Seed accounts

- Super-admin: `superadmin@eietraining.local` / `ChangeMe123!`
- Trainer: `trainer@eietraining.local` / `ChangeMe123!`
- Student: `student@eietraining.local` / `ChangeMe123!`

Change these immediately outside local development.

## Environment notes

- Self-registration creates active student accounts with both an email address and a unique username. Registered users can sign in with either email address or username and are sent to the public front page after login. The registration page requires acceptance of the inline development-use terms and does not require program email verification.
- Student calculation access shows the full calculation catalogue for awareness, but only the Jet Fire model can be opened and run. Trainers, admins, and super-admins retain the wider calculation catalogue according to their normal authorization rules.
- In local development, outbound emails are written to `storage/dev-emails/` only when `ENABLE_DEV_EMAIL=true`. Production SMTP variables are still required for password reset, invitations, and any legacy verification-resend flows.
- Uploaded PowerPoint files are stored under `PRIVATE_UPLOAD_DIR`.
- Certificate PDFs are stored under `CERTIFICATE_STORAGE_DIR`.
- PayPal checkout requires sandbox or live credentials. PayPal webhook reconciliation also requires `PAYPAL_WEBHOOK_ID`; do not set `PAYPAL_WEBHOOK_VERIFICATION_BYPASS=true` outside isolated local tests.
- AI exam generation falls back to draft placeholder questions if `OPENAI_API_KEY` is not set.
- Server Action uploads are configured to allow PowerPoint uploads up to 50 MB.
- `TEST_CHECKOUT_BYPASS=true` marks local purchases as paid immediately and grants access without PayPal or bank transfer approval. It is now disabled by default and is ignored in production.
- Admin-created users are invited and must set their own password from a single-use invitation link.
- PayPal development should use sandbox credentials with `PAYPAL_ENV=sandbox`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_MERCHANT_ID`, `PAYPAL_WEBHOOK_ID`, and `PAYPAL_CURRENCY=AUD`.
- Public checkout currently supports active course and module products only. Bundles, subscriptions, team licences, coupons, and refund initiation remain disabled for public operation until those workflows are separately completed and tested.
- The customer payment hardening migrations add account states, consumed token tracking, provider payment identifiers, provider events, bank-transfer review fields, pending-purchase idempotency, and invitation tokens. Run `npm run prisma:migrate` against the local development database before manual testing these flows.
- Calculation routes require Python 3.12 with `calculations/requirements.txt` installed. Production must set `CALCULATION_PYTHON`; local development may leave it unset only when `python`/`python3` is available on PATH. Verify with `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\test-calculation-runtime.ps1`.

## Tests and verification

Run:

```bash
npm run lint
npm run test
npm run build
```

On local Windows filesystems, `npm run build` applies a small Next.js compatibility patch before building. The patch handles Windows `readlink` behaviour and normalises trace-exclusion paths so private `storage` content is not copied into `.next/standalone`.

If you only need a compile check without standalone output, use:

```powershell
$env:NEXT_OUTPUT_MODE = "default"
npm.cmd run build
Remove-Item Env:\NEXT_OUTPUT_MODE
```

Keep the normal `npm run build` path for Azure packaging because `scripts/build-azure-package.ps1` expects `.next/standalone`. The production build uses webpack for the current Windows packaging workflow.

For final local standalone validation, build normally, copy `.next/static` and `public` as required by the packaging process, then run:

```powershell
node .next\standalone\server.js
```

Do not use `next start` as the final standalone validation because this project uses `output: "standalone"`.

For the FDS CFD module's Python test suite (separate from `calculations/requirements.txt` -- see
`docs/fds/ARCHITECTURE.md`):

```powershell
npm run fds:test
```

## Azure App Service deployment

This training LMS is designed to run on Azure App Service with:

- a Windows App Service plan
- a Node runtime such as `NODE:22LTS`
- a PostgreSQL database
- persistent storage paths outside the deployed app package
- a provisioned Python 3.12 calculation runtime when calculation routes are enabled

Recommended App Service storage settings:

```env
PRIVATE_UPLOAD_DIR=D:\home\data\eie-training\private
CERTIFICATE_STORAGE_DIR=D:\home\data\eie-training\certificates
CALCULATION_PYTHON=D:\home\python312\python.exe
```

The application package stages `calculations/` source and dependency declarations, excluding virtual environments, caches, `.env` files, and local result storage. Before deployment, install `calculations/requirements.txt` into the interpreter referenced by `CALCULATION_PYTHON` and run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\test-calculation-runtime.ps1
```

For Windows App Service, the preferred deployed calculation runtime path is:

```env
CALCULATION_PYTHON=D:\home\data\eie-training\python312\python.exe
```

Create the runtime package from the verified local Python 3.12 calculation environment:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-azure-python-runtime.ps1 `
  -PythonPath "C:\Code\Website(cal)\.test-venv\Scripts\python.exe"
```

Upload and extract `.azure-artifacts\python-runtime\eie-training-python312.zip` into `D:\home\data\eie-training\python312`, then set `CALCULATION_PYTHON` to the path above.

Build the Azure application package:

```powershell
npm run db:deploy
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-azure-package.ps1 `
  -PrismaDatabaseUrl "postgresql://..."
```

To deploy calculations as a self-contained Windows App Service package, build with the verified local Python 3.12 calculation environment included:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-azure-package.ps1 `
  -IncludePythonRuntime `
  -PythonPath "C:\Code\Website(cal)\.test-venv\Scripts\python.exe" `
  -PrismaDatabaseUrl "postgresql://..."
```

If the runtime has already been staged and verified, reuse it without rebuilding:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-azure-package.ps1 `
  -IncludePythonRuntime `
  -PythonRuntimeSource ".azure-artifacts\python-runtime\stage"
```

For a one-package deployment where the Python runtime is included inside `wwwroot`, set the App Service setting:

```env
CALCULATION_PYTHON=D:\home\site\wwwroot\python312\python.exe
```

Use `npm run db:deploy` for production migrations. Do not run `prisma migrate dev` against production databases.

Build the Azure storage package with rewritten absolute slide paths. By default this packages runtime private storage only: `modules`, `course-books`, `seed`, and certificates. Offline/source folders such as `storage/private/imports`, `storage/private/offline-backup`, and development emails are intentionally excluded to reduce upload size and hosting cost.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-azure-storage-package.ps1 `
  -TargetPrivateDir "D:\home\data\eie-training\private" `
  -TargetCertificateDir "D:\home\data\eie-training\certificates"
```

To package every private source/import folder as well, add `-IncludeOfflineSourceStorage`. Use that only for a private archive, not for the normal production website upload.

Clone the current Prisma data set into a new PostgreSQL database:

```powershell
$env:SOURCE_DATABASE_URL = $env:DATABASE_URL
$env:TARGET_DATABASE_URL = "postgresql://..."
$env:TARGET_PRIVATE_UPLOAD_DIR = "D:\home\data\eie-training\private"
$env:TARGET_CERTIFICATE_STORAGE_DIR = "D:\home\data\eie-training\certificates"
$env:RESET_TARGET = "true"
npm run db:clone
```

Health verification endpoint:

```text
/api/health
```

## Import a course from a structured source document

The project includes reusable importers for book-style `.docx` sources and PowerPoint `.pptx` training decks.

### Import from `.docx`

Example:

```bash
npm run import:course -- --source "C:\path\to\source.docx" --course-title "Fire and Explosion Study" --course-price-aud 3495.00 --module-price-aud 495.00
```

What it does:

- reads the `.docx` heading structure
- creates or updates a published course
- creates modules from the top-level chapter headings
- generates text-backed slide images for each module so the lesson viewer works immediately
- creates an active whole-course product and active module products
- automatically provisions a course exam plus module exams for every imported module
- generates draft question sets from slide text and teacher notes; an administrator must review and publish questions before students can use the assessment

### Import from `.pptx`

Example:

```bash
npm run import:course:pptx -- --source "C:\path\to\source.pptx" --course-title "Process Safety Basics" --course-price-aud 3495.00 --module-price-aud 495.00
```

With optional description overrides:

```bash
npm run import:course:pptx -- --source "C:\path\to\source.pptx" --course-title "QRA, Consequence Modelling and Emergency Decision-Making Basis" --course-short-description "Plain-English QRA training for engineers, HSE leaders, and technical safety teams." --course-description "Full course blurb here..." --course-price-aud 3495.00 --module-price-aud 495.00
```

What it does:

- inspects the presentation for top-level chapter or section divider slides
- merges consecutive continuation divider slides such as `Chapter 4 (1/2)` and `Chapter 4 (2/2)` into a single module
- creates or updates a published course
- creates modules from the detected top-level sections
- renders the full slide deck once through local PowerPoint and reuses the real slide images in the module lesson viewer
- keeps the source `.pptx` private while exposing only the protected lesson viewer routes
- creates an active whole-course product and active module products
- automatically provisions a course exam plus module exams for every imported module
- generates draft question sets from slide text and teacher notes; an administrator must review and publish questions before students can use the assessment

### Import additional `.pptx` chapter decks into an existing course

Example:

```bash
npm run import:course:modules:pptx -- --course-slug "fire-explosion-assessment-fea" --source "C:\path\to\Chapter-02.pptx" --source "C:\path\to\Chapter-03.pptx"
```

What it does:

- appends one or more standalone `.pptx` chapter decks to an existing published course
- derives the module title from the first slide of each deck
- sorts the course modules into numeric chapter order after import
- renders each deck through local PowerPoint and publishes secure slide-viewer assets
- creates or updates module products for the appended modules
- regenerates the full course assessment and all module assessments so the new modules immediately receive question sets

Current scope:

- the `.docx` importer is designed for structured heading-based documents
- the `.pptx` importer is designed for decks that use chapter, section, part, or module divider slides
- direct `.pptx` uploads are still supported per-module through the admin uploader
- the first imported module is marked as the public preview module

If you need to backfill exams for courses or modules that were already created before automatic provisioning was added, run:

```bash
npm run exams:sync
```

This sync now does two things:

- provisions any missing course or module exam shells
- regenerates published multiple-choice and true/false question sets for every published exam

## Important implementation notes

- Original PowerPoint files are never linked publicly from the student UI.
- The Phase 1 upload pipeline accepts Office Open XML `.pptx` presentations only. Legacy `.ppt` files must be converted before upload.
- Local checkout bypass is intended for testing only and should be disabled in production.
- The structured AI exam generator in the admin area still saves AI-generated questions as draft for review.
- Imported/uploaded lesson content can also produce draft question sets from the extracted slide text and teacher notes, with admin review and publication required before students see the assessment.
- The Phase 1 lesson rendering pipeline keeps the original PPTX private and serves protected rendered slide images plus extracted slide notes through private JSON-backed lesson content.
- Bank transfer orders stay pending until an admin approves the payment.
- Exam scores are recorded automatically, explanations are shown after submission, and certificates are only issued after an admin approves an attempt.
- Published training pages are currently open to any signed-in account so attempts stay attributable to a learner record during rollout.

## Books & Web Novels

Open `/books` for the fiction catalogue. Readers use the existing EIE account
for their library, downloads and community activity. Independent authors apply
at `/dashboard/author`; admins review applications and new titles at
`/admin/books`. To launch free, deploy the new Prisma migrations and leave
`ENABLE_FICTION_COMMERCE=false` with every commerce switch off in Fiction
moderation (paid chapter locks, credit packs, paid e-books and payout records
are separate switches).

For a disposable loopback-only PostgreSQL database with a name ending in
`_fiction`, apply migrations then run the optional catalogue fixture:

```bash
FICTION_FIXTURE_PASSWORD='<local-only password>' node --env-file=.env --import tsx scripts/seed-fiction-preview.ts
```

The fixture creates four sample titles and test-only logins that use the
password you supply. Use a fresh
`_fiction` database for `scripts/check-fiction-ledger.ts`. That check also
requires `ENABLE_FICTION_COMMERCE=true` locally and exercises the existing
order, transfer and enrolment functions before restoring the free configuration.

Author uploads are stored beneath the existing private upload directory.
Manuscript imports show a preview of the proposed chapters and parts, which the
author confirms or discards. DOCX, Markdown and EPUB imports preserve
paragraphs, italics, bold, bold italics and scene breaks; long chapters are
split at paragraph breaks. Set chapters and editions before submitting a
finished e-book. Run `npx vitest run src/lib/fiction` for the fiction tests;
set `FICTION_TEST_DATABASE_URL` to an empty migrated `_fiction` database to
include the database authorisation tests.

**Book monitoring and invitation-only books (super admin).** Open
`/admin/books/monitor` (SUPER_ADMIN only). It lists every title with chapter
reads (7 / 30 days and total), distinct readers, library adds, followers and
rating, with search, sort, bulk actions and a CSV download. Ticked books can be
hidden (`visibility = INVITE_ONLY`: invisible to everyone except invited
readers and administrators, and removed from lists, search, series pages,
sitemap and cover downloads) and readers can be invited or removed by email;
an invited reader must sign in with a verified account on that address. Every
change is written to the audit log. Reads are recorded per reader, chapter and
day in `FictionRead` (signed-in readers by account, anonymous readers by a
salted daily hash; no IP address is stored). This needs migration
`20261204000000_fiction_visibility_monitoring`.

**Genres, tags and browse.** Authors choose one main genre and up to two more
from a fixed list, and 3 to 10 tags (suggested from a list; a new tag is tidied
to one spelling and waits for approval, and shows as a browse filter once three
books use it) plus content warnings from a fixed checklist. The lists live in
the `FictionTerm` table and are seeded from `src/lib/fiction/taxonomy.ts` the
first time they are used, so no manual seed step is needed. A SUPER_ADMIN manages
them at `/admin/books/taxonomy`: add, rename, merge (rewrites every book and keeps
the old spelling as an alias), approve, hide or remove; every change is audited.
`/books/browse` has a filter panel (genres, tags to include and to leave out,
status, format, series position, words, rating), eight sorts (default popular this
week; best rated needs 3 ratings), removable filter chips and result rows;
`/books/series/<author>/<series>` lists one series in order. This needs migration
`20261205000000_fiction_taxonomy`. To move an existing library onto the standard
lists, build the ChatGPT pack with `scripts/export-taxonomy-pack.mts <out.zip>`,
then run `node --import tsx scripts/retag-books.mts --answers <returned.zip>` (a
dry run that writes `retag_review.html`, `.csv` and `.md`; without `--answers` it
uses keyword rules only) and add `--apply` after review.
`scripts/export-complete-review-pack.mts <cover_manifest_all.json> <out.zip>
[--blurbs <blurb answers zip>]` builds the larger pack that also reviews every
title (working labels get a proposed title, never applied without
`--apply-titles`) and covers (existing covers are checked from thumbnails; books
without one get a new cover named `<id>-<slug>.png`, which
`scripts/import-book-covers.mts` imports). `retag-books.mts --answers` reads its
`review_batch_NN.json` files and reports titles and cover decisions too.

**Bulk library tools (local `_fiction` databases only, all refuse any other
database).** `scripts/bulk-load-books.mts` loads the curated book list
(`docs/book-library/final_books.json`; `ONLY=slug1,slug2` reloads single
books), `scripts/fix-chapter-order.mts` removes duplicated chapters and labels
companion notes, `scripts/import-book-covers.mts` imports covers from a zip,
`scripts/export-blurb-briefs.mts` builds the pack that ChatGPT uses to write
blurbs and `scripts/import-book-blurbs.mts` loads its answers. Each import
script is a dry run unless `--apply` is given.
`scripts/export-book-review-pack.mts` builds the complete pack for every book
(detailed briefs, a whole-book text scan for repeated books, and the prompt that
asks ChatGPT for blurbs, taglines, tags, title suggestions and a
`duplicates_report.json`). `import-book-blurbs.mts` reads the returned zip
(`blurbs_*.json` and `duplicates_*.json`), writes a review page, and with
`--apply` saves blurbs (`--apply-tags` also replaces tags). Repeated-book
findings and title suggestions are reported only and never applied automatically.

The chapter reader (`/books/<slug>/read/<n>`) offers nine themes (Match
device, Paper, Sepia, Sage, Slate, Forest dark, Night, Black and High
contrast), four system typefaces, text size, line spacing, margins, justify,
paragraph indents and bolder text. Settings live in the first-party
`eie-fiction-reader` cookie (path `/books`), so the server renders the chosen
theme with no flash; guests follow the device light or dark setting. On phones
the reader shows an auto-hiding top bar and a bottom bar (previous, contents,
progress and next). Tap zones and swipes are off until the reader switches
them on. Left and Right arrow keys change chapter on a keyboard.

Future paid sales require both the environment switch and the matching admin
capability switch. Configure prices per title. Enable author earnings and payouts
separately. Keep live payments disabled until sandbox and deployment checks
are complete. The fiction policies at `/books/policy` are drafts.

## Mobile API for the Android app (EIE Books)

The Books section has a JSON API for the native Android app at `/api/mobile/v1` (39 operations plus two the app already calls, `updates/read-one` and `downloads/status`). It reuses the same access rules as the website (`src/lib/fiction/access.ts` and `core.ts`), so a reader gets exactly what the website would show them.

Setup steps added by this feature:

1. `npx prisma migrate deploy` applies `20261206000000_mobile_api_v1`. It is additive only: `User.adultConfirmedAt`, two columns on `FictionShelf`, and the `Mobile*` tables.
2. Set `MOBILE_JWT_SECRET` (32+ random characters) in your `.env` or hosting settings. Without it the sign-in endpoints refuse to work. See the mobile block in `.env.example` for every setting.
3. A signed-in reader's 18+ confirmation is now also stored on the account (`adultConfirmedAt`), and the website treats it as confirmed.
4. Run `node --import tsx scripts/mobile-api-smoke.mts http://localhost:3000` against a running site to walk the whole reader journey (it creates one throwaway reader: local or staging only).

Details, error codes, runbook and the list of deviations from the original contract: `docs/mobile-api/MOBILE_API.md`. The contract itself: `docs/mobile-api/spec/openapi_mobile_v1.yaml`. Tests: `src/lib/mobile/*.test.ts` (database tests need `FICTION_TEST_DATABASE_URL`).
