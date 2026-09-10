# Codex Repair Log

Starting commit: `6414a018525f9492c869aa15b8831f45aed57e25`

## WP00 - Security Dependency Minimums

Status: dependency minimums applied; verification has pre-existing red checks.

Files changed:
- `package.json`
- `package-lock.json`

Dependency versions installed:
- `next@16.3.3`
- `eslint-config-next@16.3.3`
- `react@19.2.8`
- `react-dom@19.2.8`
- `next-auth@5.0.0-beta.32`
- `@auth/prisma-adapter@2.11.3`
- resolved `@auth/core@0.41.3`
- existing direct `nodemailer@7.0.13`

Verification:
- `npm ci`: FAIL. Windows EPERM unlink on native optional dependency files in `node_modules`; local `node_modules` was repaired afterward with exact package reinstalls.
- `npm audit`: FAIL. The reviewed Auth.js fail-open critical line is removed, but 18 remaining audit findings persist: 2 low, 4 moderate, 12 high. These match the review baseline category of remaining toolchain/Nodemailer advisories and require a separate dependency-review package.
- `npm test`: PASS. 20 test files, 101 tests.
- `npx tsc --noEmit`: FAIL. Known calculation TypeScript failures remain in `CSEMEMManualForm.tsx`, `LeakFrequencyManualForm.tsx`, Plotly scene declarations, and `case-db.ts`.
- `npx eslint .`: FAIL. 162 problems, 126 errors and 36 warnings, concentrated in temporary scripts and calculation React/compiler lint issues.
- `npm run build`: FAIL. Webpack/CSS compile now succeeds under `next@16.3.3`; build fails in TypeScript on the same known calculation errors as `tsc`.

Notes:
- `scripts/patch-next-windows-readlink.ps1` is still required; `npm run build` invokes it and reports the Next.js Windows patch as already applied.
- No manual Trainer A / Trainer B / Admin security smoke test was performed in WP00; calculation authorization is covered by WP01.
- No Prisma migration was created in WP00.
- Commit was deferred because the repository had substantial pre-existing uncommitted changes, including prior edits in `package.json`; staging a clean WP00-only commit needs careful separation from that dirty baseline.

Remaining known issue:
- High severity: WP01 calculation authorization has not yet been applied.

## WP01 - Calculation Authorization / IDOR Fix

Status: implemented at the current SQLite calculation store boundary.

Files changed:
- `src/lib/calculations/access.ts`
- `src/lib/calculations/case-db.ts`
- `src/lib/calculations/case-db.test.ts`
- `src/app/api/calculations/projects/route.ts`
- `src/app/api/calculations/run/route.ts`
- `src/app/api/calculations/runs/[runId]/route.ts`
- `src/app/api/calculations/history/route.ts`
- `src/app/api/calculations/exports/[exportId]/route.ts`
- `src/app/api/calculations/uploads/[uploadId]/route.ts`
- `src/app/api/calculations/cases/[caseId]/route.ts`
- `src/app/api/calculations/cases/[caseId]/clone/route.ts`
- `src/app/api/calculations/cases/[caseId]/status/route.ts`
- `src/app/api/calculations/cases/[caseId]/uploads/route.ts`
- `src/app/calculations/page.tsx`
- `src/app/calculations/[slug]/page.tsx`
- `src/app/calculations/cases/[caseId]/page.tsx`
- `src/app/calculations/projects/[projectId]/page.tsx`

Tests/security checks:
- `npx vitest run src/lib/calculations/case-db.test.ts`: PASS. Trainer A cannot list, read, mutate, clone, append runs to, upload to, download uploads/exports for, or see module history for Trainer B's case. Admin can access Trainer A and Trainer B calculation objects.
- `npm test`: PASS. 21 test files, 103 tests.
- `npx tsc --noEmit`: FAIL. Remaining failures are the known calculation UI/declaration baseline: manual form API arity issues and missing `plotly.js-dist-min` declarations.

Manual security test result:
- Browser/manual role smoke was not run. Equivalent Trainer A vs Trainer B vs Admin coverage was added at the data-access layer where the authorization policy is enforced.

Notes:
- The legacy loose JSON run fallback was removed from `/api/calculations/runs/[runId]`; trainers can no longer read unowned legacy run files through that endpoint.
- `/calculations` no longer lists loose JSON runs for trainers because those records do not carry trusted owner metadata. Admins still see the legacy list for compatibility.
- No Prisma migration was created in WP01.
- Commit remains deferred because the repository started with broad pre-existing uncommitted work; a clean per-WP commit would need index separation from that dirty baseline.

Remaining known issue:
- High severity: WP02 slide progress validation/transactionality has not yet been applied.

## WP02 - Slide Progress Validation and Atomicity

Status: implemented.

Files changed:
- `src/app/api/modules/[moduleId]/progress/route.ts`
- `src/app/api/modules/[moduleId]/progress/route.test.ts`

Tests/security checks:
- `npx vitest run src/app/api/modules/[moduleId]/progress/route.test.ts`: PASS. Covers new learner slide 2 conflict with zero mutation, slide 1 success, slide 2 after slide 1 success, duplicate slide 1, completed final slide with cumulative time, out-of-range slide zero mutation, and no-access 403 zero mutation.
- `npm test`: PASS. 22 test files, 109 tests.
- `npx tsc --noEmit`: FAIL. Remaining failures are the known calculation UI/declaration baseline: manual form API arity issues and missing `plotly.js-dist-min` declarations.

Notes:
- Progress sequence validation now happens inside `prisma.$transaction` before `SlideProgress` is created.
- The accepted slide event and `ModuleProgress` aggregate update are written in the same transaction.
- No Prisma migration was created in WP02.
- Commit remains deferred because the repository started with broad pre-existing uncommitted work.

Remaining known issue:
- Medium severity: WP03 legacy calculation API cleanup has not yet been applied.

## WP03 - Legacy Calculation API Cleanup

Status: implemented.

Files changed:
- `src/components/calculations/portal-api.ts`
- `src/components/calculations/FireExplosionStudyManualForm.tsx`
- `src/components/calculations/HAZIDManualForm.tsx`
- `src/components/calculations/CSEMEMManualForm.tsx`
- `src/components/calculations/LeakFrequencyManualForm.tsx`
- `src/components/calculations/CSEMEMResultWorkspace.tsx`
- `src/components/calculations/QRAResultWorkspace.tsx`
- `src/components/calculations/ProcessSafetyMonteCarloLabResultWorkspace.tsx`
- `src/components/calculations/OilSpillResultWorkspace.tsx`

Tests/security checks:
- `rg '/api/cases' src/components/calculations src/app/calculations src/app/api -g '*.ts' -g '*.tsx'`: PASS. No legacy `/api/cases/` strings remain in these user-facing source paths.
- `npm test`: PASS. 22 test files, 109 tests.
- `npx tsc --noEmit`: FAIL. Remaining failures are the known missing `plotly.js-dist-min` declaration errors only.

Notes:
- `portal-api.ts` now exposes explicit helpers for `getCase`, `attachCaseFile`, `getCaseExports`, `downloadCaseExport`, and local-placeholder Q&A.
- CSEMEM and Leak Frequency dataset import/delete controls are visibly disabled with unavailable messaging; no fake empty dataset list or fake import/delete success remains.
- JSON and CSV result buttons now download actual stored export records via `/api/calculations/exports/[exportId]`.
- PDF, XLSX, DOCX, and GeoJSON buttons are disabled or labelled unavailable where no real generated export exists.
- No Prisma migration was created in WP03.
- Commit remains deferred because the repository started with broad pre-existing uncommitted work.

Remaining known issue:
- High severity: WP04 Python runtime/Azure packaging has not yet been applied.

## WP04 - Python Runtime and Azure Packaging

Status: implemented with deployment preflight passing against the explicit local Python 3.12 verification interpreter.

Files changed:
- `src/lib/calculations/runner.ts`
- `src/lib/calculations/runner.test.ts`
- `calculations/app/calculations/registry.py`
- `calculations/preflight.py`
- `calculations/requirements.in`
- `calculations/requirements.txt`
- `calculations/README.md`
- `.env.example`
- `README.md`
- `package.json`
- `scripts/build-azure-package.ps1`
- `scripts/test-calculation-runtime.ps1`

Dependency versions installed for the calculation verification runtime:
- `CoolProp==7.1.0`
- `SALib==1.5.2`
- `matplotlib==3.11.1`
- `multiprocess==0.70.19`
- `contourpy==1.3.3`
- `cycler==0.12.1`
- `dill==0.4.1`
- `fonttools==4.64.0`
- `kiwisolver==1.5.1`
- `pyparsing==3.3.2`

Tests/security checks:
- `npx vitest run src/lib/calculations/runner.test.ts`: PASS. 1 test file, 3 tests.
- `npx vitest run src/lib/calculations/runner.test.ts src/lib/calculations/case-db.test.ts src/app/api/modules/[moduleId]/progress/route.test.ts`: PASS. 3 test files, 11 tests.
- `npm test`: PASS. 23 test files, 112 tests.
- `npm run calculations:preflight -- -PythonPath "C:\Code\Website(cal)\.test-venv\Scripts\python.exe"`: PASS. Python 3.12.14, `pip check` clean, all 13 expected modules listed, every schema loaded, and `gas-dispersion-screening` representative run succeeded.
- `npx tsc --noEmit`: FAIL. Remaining failures are the known missing `plotly.js-dist-min` declaration errors only.
- PowerShell parse check for `scripts/build-azure-package.ps1` and `scripts/test-calculation-runtime.ps1`: PASS.

Notes:
- Production no longer falls back to the developer-specific Python path. `CALCULATION_PYTHON` must be set in production or the calculation bridge fails with a client-safe configuration message.
- Local development may use the portable `python`/`python3` fallback or `CALCULATION_PYTHON_DEV_FALLBACK`.
- Registry import failures now stop startup/preflight instead of silently removing modules from `MODULE_REGISTRY`.
- Azure packaging now stages `calculations/` while excluding `.env`, virtual environments, caches, bytecode, local result storage, and temporary files.
- Full Azure package creation was not run because `.next/standalone` is absent while the known WP06 Plotly TypeScript failure still prevents a complete build.
- No Prisma migration was created in WP04.
- Commit remains deferred because the repository started with broad pre-existing uncommitted work.

Remaining known issue:
- High severity: WP05 Prisma calculation persistence has not yet been applied.

## WP05 - Prisma Calculation Persistence

Status: implemented at the calculation metadata/record layer; full database migration execution was not run because no local Postgres migration target was exercised in this work package.

Files changed:
- `prisma/schema.prisma`
- `prisma/migrations/20260909090000_calculation_prisma_persistence/migration.sql`
- `src/lib/calculations/case-db.ts`
- `src/lib/calculations/case-db.test.ts`
- `src/app/calculations/page.tsx`
- `src/app/calculations/[slug]/page.tsx`
- `src/app/calculations/cases/[caseId]/page.tsx`
- `src/app/calculations/projects/[projectId]/page.tsx`
- `src/app/api/calculations/projects/route.ts`
- `src/app/api/calculations/run/route.ts`
- `src/app/api/calculations/runs/[runId]/route.ts`
- `src/app/api/calculations/history/route.ts`
- `src/app/api/calculations/exports/[exportId]/route.ts`
- `src/app/api/calculations/uploads/[uploadId]/route.ts`
- `src/app/api/calculations/cases/[caseId]/route.ts`
- `src/app/api/calculations/cases/[caseId]/clone/route.ts`
- `src/app/api/calculations/cases/[caseId]/status/route.ts`
- `src/app/api/calculations/cases/[caseId]/uploads/route.ts`
- `scripts/import-calculation-sqlite-to-prisma.ts`
- `package.json`

Migration created:
- `20260909090000_calculation_prisma_persistence`

Tests/security checks:
- `npx prisma validate`: PASS.
- `npx prisma format`: PASS.
- `npx vitest run src/lib/calculations/case-db.test.ts`: PASS. Trainer A/B/Admin authorization coverage still passes on the async data-layer API.
- `npm test`: PASS. 23 test files, 112 tests.
- `npx tsc --noEmit`: FAIL. Remaining failures are the known missing `plotly.js-dist-min` declaration errors only.
- `rg "CREATE TABLE|PRAGMA|node:sqlite|DatabaseSync|journal_mode|calculations.db" src scripts calculations prisma ...`: PASS for runtime app source. Table creation now appears in Prisma migrations; `node:sqlite` appears only in the one-time import script.

Notes:
- Calculation projects, cases, inputs, runs, results, workflow events, upload/export metadata, and audit events now have Prisma/PostgreSQL schema models with integer IDs preserved.
- Attachment/export bytes remain filesystem objects under `CALCULATION_STORE_DIR`; metadata/authorization relationships are in the database schema.
- `src/lib/calculations/case-db.ts` now defaults to Prisma raw SQL so it does not depend on regenerated Prisma model delegates during this locked Windows session.
- A one-time SQLite importer was added. It opens the old DB read-only, preserves integer IDs and run `publicId` values, resets sequences, writes a report, and does not delete the old DB.
- `prisma generate` was attempted twice and failed both times with Windows EPERM renaming `node_modules/.prisma/client/query_engine-windows.dll.node`; schema validation succeeded and the implementation avoids generated calculation delegates.
- Commit remains deferred because the repository started with broad pre-existing uncommitted work.

Remaining known issue:
- Medium severity: WP06 TypeScript/ESLint cleanup remains, starting with the Plotly declaration error.

## WP06 - TypeScript and ESLint Release Gates

Status: partially implemented. TypeScript is green; ESLint remains red on pre-existing calculation-component React/compiler lint debt.

Files changed:
- `src/types/plotly.js-dist-min.d.ts`
- `.gitignore`
- `eslint.config.mjs`
- `src/app/calculations/[slug]/page.tsx`
- `src/app/calculations/[slug]/results/[runId]/page.tsx`
- `src/lib/calculations/case-db.ts`

Tests/checks:
- `npx tsc --noEmit`: PASS. Zero TypeScript errors.
- `npx eslint .`: FAIL. 147 problems remain: 112 errors and 35 warnings, concentrated in calculation React components and site image warnings. A JSON copy of the grouped output is in `review-exports/eslint-wp06.json`.
- `npx vitest run src/lib/calculations/case-db.test.ts`: PASS. 1 test file, 2 tests.

Notes:
- Added a narrow `plotly.js-dist-min` declaration instead of loosening TypeScript.
- Renamed calculation page locals from `module` to `moduleDef`.
- Narrowly ignored disposable `scripts/_tmp-*.js` plus Python bytecode/cache artifacts in ESLint, and added matching `.gitignore` patterns.
- The remaining ESLint errors pre-date this package and are primarily `react-hooks/set-state-in-effect`, `react-hooks/rules-of-hooks`, `react-hooks/preserve-manual-memoization`, and a few calculation-result explicit typing issues. They should be fixed component-by-component with behavior checks, not hidden globally.
- Commit remains deferred because the repository started with broad pre-existing uncommitted work.

Remaining known issue:
- Medium severity: ESLint is still red on pre-existing calculation UI hook/compiler cleanup.

## WP07 - Production Deployment Checks

Status: implemented; Azure package structural preflight passed.

Files changed:
- `package.json`
- `README.md`
- `src/app/api/calculations/schema/route.ts`
- `src/app/api/calculations/run/route.ts`
- `src/app/api/health/route.ts`
- `scripts/build-azure-package.ps1`
- `scripts/verify-azure-stage.ps1`

Tests/checks:
- `npx tsc --noEmit`: PASS.
- `npm test`: PASS. 23 test files, 112 tests.
- PowerShell parse check for `scripts/build-azure-package.ps1` and `scripts/verify-azure-stage.ps1`: PASS.
- `npm run build`: PASS under `next@16.3.3`; standalone output was produced.
- `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-azure-package.ps1 -SkipBuild -OutputZipPath ".azure-artifacts\app\eie-training-app-wp07.zip"`: PASS. Created `.azure-artifacts/app/eie-training-app-wp07.zip`.
- Stage verification inside the packager: PASS. Required `server.js`, `web.config`, `calculations/run_module.py`, `calculations/requirements.txt`, and `calculations/preflight.py` were present; `.env`, `storage`, calculation venvs, calculation `.env`, calculation local storage, and Python bytecode/cache artifacts were absent.

Notes:
- Added `db:deploy` as `prisma migrate deploy` and documented it as the production migration command.
- Schema route now uses `getCalculationApiUser()` so calculation schema access is DB-revalidated like the other calculation endpoints.
- Calculation schema/run errors and public health failures now log details server-side with `requestId` and return stable client-safe messages.
- `npm run db:deploy` was not executed against a database in this package; no production database target was provided.
- Commit remains deferred because the repository started with broad pre-existing uncommitted work.

Remaining known issue:
- Medium severity: WP08 final regression remains; ESLint red state from WP06 is still unresolved.

## WP08 - Final Regression and Release Evidence

Status: evidence captured; release remains blocked by audit, ESLint, unapplied Prisma migration verification, and manual smoke tests.

Files changed:
- `RELEASE_VERIFICATION.md`
- `CODEX_REPAIR_LOG.md`

Tests/checks:
- `npm audit --audit-level=low`: FAIL. 18 vulnerabilities remain: 2 low, 4 moderate, 12 high.
- `npm run build`: PASS.
- Azure app package with stage verification: PASS. Created `.azure-artifacts/app/eie-training-app-wp07.zip`.
- Staged standalone boot: PASS on `http://127.0.0.1:3210`.
- Staged `/api/health`: returned client-safe degraded response because `DATABASE_URL` was not configured in the staged environment.

Notes:
- `RELEASE_VERIFICATION.md` records dependency versions, migration names, automated checks, manual test gaps, Azure package result, and unresolved release blockers.
- No commit was created because the repository started and remains broadly dirty.

Remaining known issue:
- High severity: release is not ready until audit findings, ESLint findings, Prisma migration deploy verification, and manual LMS smoke checks are resolved.

## Hotfix - Jet Fire Form Blank After Refresh

Status: implemented and deployed to Azure App Service.

Files changed:
- `src/components/calculations/CalculationWorkbench.tsx`
- `src/components/calculations/JetFireManualForm.tsx`
- `src/components/calculations/calc-scoped.css`

Tests/checks:
- `npx tsc --noEmit`: PASS.
- `npm run build`: PASS.
- `npm run azure:package`: PASS. Created `.azure-artifacts/app/eie-training-app.zip`.
- Azure package structural verification: PASS. Required `server.js`, `web.config`, `calculations/run_module.py`, `calculations/requirements.txt`, and `calculations/preflight.py` were present; `.env`, `storage`, calculation venvs, calculation `.env`, calculation local storage, and Python bytecode/cache artifacts were absent.
- Local production browser smoke on `http://localhost:3022/calculations/jet-fire`: PASS. The Jet Fire page initially showed loading, then kept the methane input card visible after the schema timeout window.
- Local production browser Run model smoke: PASS. Created and opened Jet Fire result run `5`.
- Live `https://training.eieng.com.au/api/health`: PASS. HTTP 200 with application, database, and storage healthy.
- Live unauthenticated `https://training.eieng.com.au/calculations/jet-fire`: PASS. HTTP 307 to `/login`.

Notes:
- Added a Jet Fire-only fallback so the methane card renders from built-in demo/default inputs if `/api/calculations/schema` fails or stalls.
- Added a schema load timeout so the page does not remain indefinitely blank/loading.
- Stabilized the calculation form `onChange` callback to reduce avoidable effect churn in the Jet Fire form.
- Replaced Jet Fire `<summary>` content with valid inline markup to reduce hydration risk after refresh.
- Azure deployment completed successfully with deployment id `324c7d944fec4f3ab8b324f9546a3cfc`.
- Deployed package SHA256: `2DE591170C92DC79E830F254A15288B933B2D855E10D7DE4C2F8FE9651EBDCC8`.
- Commit remains deferred because the repository started and remains broadly dirty.

Remaining known issue:
- Medium severity: the underlying schema service can still be slow in local production if the calculation Python environment is not warmed/configured; Jet Fire now remains usable via fallback while that is investigated separately.
