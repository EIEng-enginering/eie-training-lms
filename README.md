# EIE Training

This local project is the offline master source for the EIE Training website/LMS in `D:\Code\Website3`. Keep development offline until the owner explicitly asks to package, publish, push, or deploy changes. See `OFFLINE_MASTER.md` before doing any online update work.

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

## Local setup

1. Copy `.env.example` to `.env`.
2. Set `DATABASE_URL` to a PostgreSQL database.
3. Optionally set SMTP, PayPal, and OpenAI keys.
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

- If SMTP is not configured, outbound emails are written to `storage/dev-emails/`.
- Uploaded PowerPoint files are stored under `PRIVATE_UPLOAD_DIR`.
- Certificate PDFs are stored under `CERTIFICATE_STORAGE_DIR`.
- PayPal checkout requires sandbox or live credentials.
- AI exam generation falls back to draft placeholder questions if `OPENAI_API_KEY` is not set.
- Server Action uploads are configured to allow PowerPoint uploads up to 50 MB.
- `TEST_CHECKOUT_BYPASS=true` marks local purchases as paid immediately and grants access without PayPal or bank transfer approval. It is now disabled by default and is ignored in production.
- Customer registration creates a pending account until the verification email link is used. Local verification and password-reset emails are written to `DEV_EMAIL_OUTPUT_DIR` when SMTP is not configured.
- PayPal development should use sandbox credentials with `PAYPAL_ENV=sandbox`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_MERCHANT_ID`, and `PAYPAL_CURRENCY=AUD`.
- The customer payment hardening migration adds account states, consumed token tracking, and provider payment identifiers. Run `npm run prisma:migrate` against the local development database before manual testing these flows.

## Tests and verification

Run:

```bash
npm run lint
npm run test
npm run build
```

On local Windows filesystems that cannot create the junctions used by Next.js standalone output, use this compile check instead:

```powershell
$env:NEXT_OUTPUT_MODE = "default"
npm.cmd run build
Remove-Item Env:\NEXT_OUTPUT_MODE
```

Keep the normal `npm run build` path for Azure packaging because `scripts/build-azure-package.ps1` expects `.next/standalone`.

## Azure App Service deployment

This training LMS is designed to run on Azure App Service with:

- a Windows App Service plan
- a Node runtime such as `NODE:22LTS`
- a PostgreSQL database
- persistent storage paths outside the deployed app package

Recommended App Service storage settings:

```env
PRIVATE_UPLOAD_DIR=D:\home\data\eie-training\private
CERTIFICATE_STORAGE_DIR=D:\home\data\eie-training\certificates
```

Build the Azure application package:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-azure-package.ps1 `
  -PrismaDatabaseUrl "postgresql://..."
```

Build the Azure storage package with rewritten absolute slide paths:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-azure-storage-package.ps1 `
  -TargetPrivateDir "D:\home\data\eie-training\private" `
  -TargetCertificateDir "D:\home\data\eie-training\certificates"
```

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
- generates published question sets from slide text and teacher notes so the assessments open immediately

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
- generates published question sets from slide text and teacher notes so the assessments open immediately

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
- Imported/uploaded lesson content can also produce immediately published question sets from the extracted slide text and teacher notes, with admin regeneration available per exam.
- The Phase 1 lesson rendering pipeline keeps the original PPTX private and serves protected rendered slide images plus extracted slide notes through private JSON-backed lesson content.
- Bank transfer orders stay pending until an admin approves the payment.
- Exam scores are recorded automatically, explanations are shown after submission, and certificates are only issued after an admin approves an attempt.
- Published training pages are currently open to any signed-in account so attempts stay attributable to a learner record during rollout.
