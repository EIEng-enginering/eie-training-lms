# Functional Status For Review

Generated for independent ChatGPT review on 2026-08-04.

## Offline Scope

This project is the local/offline EIE Training LMS master source at:

```text
D:\Code\Website3
```

No Azure deployment, remote Git push, DNS update, live PayPal transaction, or online website update has been performed.

## Current Branch And Commits

Current branch:

```text
offline-customer-payments-update
```

Recent local commits:

```text
b461b34 Add local database and build helpers
8f412c0 Harden offline customer payments and accounts
e16cfa2 Add ChatGPT project specification prompt
e3e2044 Establish offline master baseline
```

## Local Database Setup

A portable PostgreSQL runtime was downloaded and extracted into an ignored local folder:

```text
.local-postgres/
```

This folder is not included in the review ZIP.

Local database:

```text
DATABASE_URL=postgresql://eie_training:eie_training@localhost:5432/eie_training?schema=public
```

Applied migrations:

```text
20260430000000_init
20260804000000_customer_payment_hardening
```

Seed results:

```text
Users: 3
Courses: 1
Modules: 8
Products: 7 active
```

Seed accounts:

```text
SUPER_ADMIN: superadmin@eietraining.local / ChangeMe123!
TRAINER: trainer@eietraining.local / ChangeMe123!
STUDENT: student@eietraining.local / ChangeMe123!
```

These are local development accounts only and must be changed before production.

## Local Database Helpers

Start local PostgreSQL:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-local-postgres.ps1
```

Stop local PostgreSQL:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\stop-local-postgres.ps1
```

## Completed Offline Verification

The following checks passed locally:

```text
Prisma schema validate: passed
Prisma migrate deploy: passed
Prisma seed: passed
Prisma generate: passed
ESLint: passed
TypeScript tsc --noEmit: passed
Vitest: passed, 70 tests
Production build: passed in a C: build mirror
```

The production build was run from a C: mirror because the D: filesystem returns `EISDIR` for Node `readlink` calls on normal files, which breaks Next build tooling on `D:\Code\Website3`.

Build mirror used:

```text
C:\Users\Admin\.codex\visualizations\2026\08\04\019fca19-8df9-7222-80fa-5f3e47ff473f\Website3-build-mirror
```

The build completed successfully there.

## Local Running App Smoke Checks

Built app started locally on:

```text
http://localhost:3100
```

Health check:

```text
/api/health -> 200 {"ok":true,"service":"eie-training",...}
```

Public pages checked:

```text
/ -> 200
/courses -> 200
/pricing -> 200
/login -> 200
/register -> 200
/forgot-password -> 200
```

Protected pages checked while unauthenticated:

```text
/dashboard -> 307 login redirect
/admin -> 307 login redirect
/trainer -> 307 login redirect
```

Seeded student login smoke test:

```text
student@eietraining.local login -> success
/dashboard with student session -> 200
```

Bank-transfer integration smoke test:

```json
{
  "productType": "COURSE",
  "orderStatus": "PAID",
  "paymentStatus": "PAID",
  "before": 0,
  "afterFirst": 1,
  "afterSecond": 1
}
```

This means a local bank-transfer order could be created, approved by super-admin, marked paid, and granted one enrolment. Repeating approval did not duplicate the enrolment.

## Major Changes Already Implemented

### Account And Authentication Hardening

- Added `AccountStatus` enum:
  - `PENDING_VERIFICATION`
  - `INVITED`
  - `ACTIVE`
  - `SUSPENDED`
  - `DISABLED`
- Added `User.accountStatus`.
- Added `User.lastLoginAt`.
- Public registration now creates a `STUDENT` account in `PENDING_VERIFICATION`.
- Registration trims names, normalises email to lowercase, requires strong password and terms/privacy acceptance.
- Login blocks inactive, invited, suspended, disabled and unverified accounts.
- Public registration does not accept role input.
- Admin-created user role escalation is limited so only `SUPER_ADMIN` can create non-student users.

### Token Security

- Added `src/lib/tokens.ts`.
- Verification and password-reset tokens are generated with random bytes.
- Tokens are stored as SHA-256 hashes.
- Token records include `consumedAt`.
- Verification and reset flows reject consumed or expired tokens.
- Reset flow invalidates other outstanding reset tokens.

### Payment And Access Hardening

- Checkout bypass is disabled by default and ignored in production.
- Product purchase creation rejects inactive products and unpublished courses/modules.
- PayPal order creation records PayPal provider order ID.
- PayPal capture finalisation checks:
  - local order belongs to current user
  - PayPal order ID matches local payment record
  - PayPal status is completed
  - local order reference/custom ID matches
  - capture exists
  - currency is AUD
  - amount matches local order total
- PayPal success page passes current user ID into capture verification.
- PayPal cancellation only cancels the current user’s pending PayPal order.
- Bank-transfer approval checks the order is a bank-transfer order.
- Payment finalisation is idempotent for already-paid orders.
- Repeat bank-transfer approval does not duplicate enrolments.

### Access Control

- `canAccessCourse` and `canAccessModule` no longer grant access to every signed-in user.
- Access is based on:
  - active enrolments
  - admin/super-admin role
  - trainer assignment
  - preview module status
- Course enrolments grant course-level access.
- Module enrolments grant module-level access.

### Local Development

- Added portable PostgreSQL start/stop scripts.
- Added local build-mode escape hatch in `next.config.ts`:
  - normal output remains `standalone`
  - `NEXT_OUTPUT_MODE=default` can be used for local compile checks if standalone output fails on a filesystem
- Added ESLint ignores for local PostgreSQL runtime files.
- Updated README setup notes.

## Known Constraints And Not Yet Fully Verified

### PayPal Sandbox Credentials Missing

`.env` currently has no PayPal sandbox client ID or client secret.

Therefore these have not been manually verified against PayPal sandbox:

- actual server-side PayPal order creation
- buyer approval at PayPal
- PayPal capture API response
- real PayPal cancel return
- PayPal amount/currency mismatch handling against live sandbox payloads

The code path is implemented and should be reviewed.

### PayPal Webhook Not Implemented

The current hardening focused on server-side success/capture finalisation and local bank-transfer flow. A PayPal webhook endpoint still needs independent review and likely implementation if required for launch resilience.

Expected future route:

```text
src/app/api/paypal/webhook/route.ts
```

### Super Admin Invitation Workflow Not Complete

Admin user creation currently still accepts an initial password. The specification prefers an invitation/set-password workflow for admin-created users. This remains a recommended follow-up.

### Refund Policy Not Fully Implemented

Refund/access revocation policy needs business confirmation and implementation review.

### Build Path Note

Build succeeds from the C: mirror. Build fails directly on `D:\Code\Website3` because Node `readlink` returns `EISDIR` for regular files on that filesystem. This appears environmental.

## Files Deliberately Excluded From Review ZIP

The export excludes:

- `.env`
- `.env.backup-*`
- `.git/`
- `node_modules/`
- `.next/`
- `out/`
- `.azure-artifacts/`
- `.local-postgres/`
- `.local-installers/`
- `storage/`
- `.logs/`
- `.codex-logs/`
- ZIP files
- private uploads
- local database files
- local development emails
- build mirror output

## Reviewer Focus

Please focus on whether the source code now supports paying customers safely, especially:

- registration/account state correctness
- token security
- login redirects
- privilege escalation prevention
- checkout calculation trust boundary
- PayPal capture verification
- payment idempotency
- bank-transfer approval
- access-control correctness
- protected content/file access
- exam/certificate privacy
- missing tests
- launch blockers
