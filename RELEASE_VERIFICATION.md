# Release Verification

Date/time: 2026-09-09 Australia/Perth

Starting commit: `6414a018525f9492c869aa15b8831f45aed57e25`
Current HEAD: `6414a018525f9492c869aa15b8831f45aed57e25`

Commits created: none. The repository started with broad uncommitted work, so per-package commits were deferred to avoid mixing unrelated pre-existing changes into repair commits.

## Work Packages

- WP00 security dependency minimums: dependency floors applied; audit remains red.
- WP01 calculation authorization: implemented at the data-access layer and covered by Trainer A/B/Admin tests.
- WP02 slide progress atomicity: implemented and covered by mocked transaction tests.
- WP03 legacy calculation API cleanup: implemented; no legacy `/api/cases` calls remain in calculation source paths.
- WP04 Python runtime/Azure packaging: implemented; Python preflight passes against explicit Python 3.12 interpreter.
- WP05 Prisma calculation persistence: schema/migration/store/importer implemented; migration not applied to a live database in this run.
- WP06 TypeScript/ESLint: TypeScript clean; ESLint remains red on calculation UI React/compiler lint debt.
- WP07 production deployment checks: implemented; staged Azure package structural verification passes.
- WP08 final regression: evidence captured with unresolved release blockers below.

## Dependency Versions

- `next@16.3.3`
- `react@19.2.8`
- `react-dom@19.2.8`
- `next-auth@5.0.0-beta.32`
- `@auth/prisma-adapter@2.11.3`
- `nodemailer@7.0.13`

Python calculation runtime lock is in `calculations/requirements.txt`. The verification venv used Python `3.12.14`; `CoolProp==7.1.0` and `SALib==1.5.2` were installed along with their transitive packages.

## Migrations

- `20260909090000_calculation_prisma_persistence`

Existing untracked/pre-existing migration folders remain present:

- `20260816090000_enhanced_course_presentation`
- `20260817011000_course_book_pdf_downloads`

## Automated Gates

- `npm ci`: FAIL earlier in WP00 due Windows EPERM unlink on native optional dependency files under `node_modules`; local dependencies were repaired afterward.
- `npm audit --audit-level=low`: FAIL. 18 vulnerabilities remain: 2 low, 4 moderate, 12 high. Notable unresolved path: Nodemailer advisories through `next-auth`/`@auth/core`, with no fix available in the reported tree.
- `npm test`: PASS. 23 test files, 112 tests.
- `npx tsc --noEmit`: PASS. Zero TypeScript errors.
- `npx eslint .`: FAIL. 147 problems remain: 112 errors and 35 warnings, mostly calculation React hook/compiler rules and image warnings. Grouped JSON output: `review-exports/eslint-wp06.json`.
- `npm run build`: PASS under Next.js 16.3.3.
- `npm run calculations:preflight -- -PythonPath "C:\Code\Website(cal)\.test-venv\Scripts\python.exe"`: PASS. Python 3.12.14, `pip check` clean, 13 expected modules listed, every schema loaded, and `gas-dispersion-screening` ran successfully.
- `npx prisma validate`: PASS.
- `npx prisma generate`: FAIL twice due Windows EPERM renaming `node_modules/.prisma/client/query_engine-windows.dll.node`. The WP05 implementation uses Prisma raw SQL and does not depend on generated calculation delegates.

## Manual Role/Security Matrix

Browser/manual role smoke tests were not run in this session.

Automated data-layer equivalent:

- Trainer A can list/read/mutate only Trainer A calculation project/case/run/upload/export/history.
- Trainer A receives not-found behavior for Trainer B project/case/run/upload/export/history.
- Trainer A cannot update, status-transition, clone, upload to, or append a run to Trainer B's case.
- Admin can access Trainer A and Trainer B calculation objects.

## LMS Smoke Matrix

Not manually completed:

- login/logout;
- student protected route behavior;
- purchased/enrolled course access;
- slide rendering;
- exam attempt and marking;
- AI exam draft/admin publication flow;
- certificate owner/admin/trainer download access;
- checkout/payment pages;
- admin/trainer dashboards;
- browser calculation create/run/save/reopen/export/upload flows.

Automated or build-level coverage completed:

- slide progress route transaction/sequence behavior;
- calculation data-layer authorization;
- production build route compilation;
- staged standalone boot;
- public health response safety.

## Azure Package

- Azure app package: `.azure-artifacts/app/eie-training-app-wp07.zip`
- Stage verification: PASS.
- Required files present: `server.js`, `web.config`, `calculations/run_module.py`, `calculations/requirements.txt`, `calculations/preflight.py`.
- Forbidden paths absent: `.env`, `storage`, calculation `.env`, calculation venvs, calculation local storage, Python bytecode/cache artifacts.
- Staged standalone boot: PASS on `http://127.0.0.1:3210`.
- `/api/health`: returned HTTP 500 degraded because no `DATABASE_URL` was set in the staged environment. Client response was safe and contained only `ok:false`, `status:"degraded"`, safe component names, timestamp, service, and `requestId`; detailed Prisma diagnostics stayed in server logs.

## Known Limitations

- High severity: `npm audit` remains red.
- Medium severity: `npx eslint .` remains red on pre-existing calculation UI lint debt.
- High severity until verified on a real database: Prisma calculation migration has not been applied to empty/staging/one-behind databases.
- Medium severity: manual LMS/browser smoke matrix has not been executed.
- Medium severity: calculation PDF/XLSX/DOCX/GeoJSON exports remain visibly unsupported where no real generated file exists.
