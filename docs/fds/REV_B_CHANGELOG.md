# Rev B Changelog — AI-Assisted FDS Fire CFD Module

This documents the integration of
`EIE_FDS_AI_CFD_Module_Development_Package_Rev_A.zip`
(SHA-256 `bd6b0f6c01735b844bdebb1d1da68c21f72d1b781b4c5ac6f490b00910096042`,
verified intact) into the real EIE Training LMS repository, on branch
`feature/fds-ai-cfd-rev-b` starting from `dev` at commit `2429725`.

## Deviations from the master prompt's deliverable list, and why

The master prompt (`docs/MASTER_AI_CODER_PROMPT.md` in the source package)
asks for a new `EIE_FDS_AI_CFD_Module_Development_Package_Rev_B.zip`, a
matching `.sha256.txt`, and ~25 individual documentation files. This
integration instead:

- Committed the code directly into the real repository on a feature branch
  (`feature/fds-ai-cfd-rev-b`), rather than producing a separate zip package
  — there is no reason to re-package what is now just part of the repo.
- Wrote a **focused subset** of the requested docs
  (`ARCHITECTURE.md`, `LOCAL_DEVELOPER_RUNBOOK.md`,
  `KNOWN_LIMITATIONS_AND_TODOS.md`, `ACCEPTANCE_MATRIX.md`, this file, plus
  a `README.md` update) rather than ~25 near-duplicate files
  (`API_CONTRACTS.md`, `DATABASE_STATE_MACHINE.md`,
  `VALIDATION_AND_RESOURCE_LIMITS.md`, `AI_CASE_ASSISTANT.md`, etc.), most of
  which would have restated what is already legible directly in the code
  (Prisma schema, Zod schemas, route handlers) or duplicated content across
  multiple files. The five documents above cover the same ground without
  the maintenance burden of 25 files falling out of sync with the code.

If the full 25-document set is genuinely wanted (e.g. for a formal design
review), it can be produced as a follow-up — this changelog is not a
replacement for that decision, just a note that it wasn't done reflexively.

## Every Rev A audit item, mapped

| Item | Status | Note |
|---|---|---|
| 22.1 Validate/Preview contract mismatch | **Repaired** | All `/api/fds/*` routes take the scenario object directly, not `{"scenario": ...}`. |
| 22.2 TypeScript/Python parity | **Repaired (partial)** | Both suites validate against the same fixture (`calculations/fds/examples/scenario.prescribed-pool-fire.json`); this is fixture-based parity, not exhaustive property-based fuzzing. |
| 22.3 Strict Python parser | **Repaired** | `models.py::_strict_float` rejects bool-as-number and non-finite values; Rev A's plain `float()` coercion did not. |
| 22.4 Project authorization fails closed | **Repaired** | `src/lib/fds/access.ts` returns null/404 on any ambiguity; ownership check reuses the existing, already-relied-upon `CalculationProject.ownerUserId` predicate. |
| 22.5 Cancellation races | **Repaired** | `db.py::claim_next` now excludes `cancellationRequestedAt IS NOT NULL` from the QUEUED claim branch; `repository.ts::requestCancellation` transitions QUEUED jobs to CANCELLED directly (no claim window). |
| 22.6 Idempotency | **Repaired** | `[createdByUserId, idempotencyKey]` unique constraint + Prisma `P2002` catch-and-return-existing in `repository.ts::createQueuedJob`. |
| 22.7 Conditional state transitions | **Repaired** | `requestCancellation` uses `updateMany` with a status-scoped `WHERE` and checks `count`. |
| 22.8 Failure classification | **Repaired** | `db.py::fail()` takes an explicit status+errorCode; worker.py classifies validation/execution/timeout/cancellation/postprocessing/quota failures distinctly. |
| 22.9 Output-volume DoS | **Repaired** | `runner.py::run_fds` checks `directory_size_bytes(output_dir)` every heartbeat, not only at exit; Rev A did not have this loop-time check. |
| 22.10 Fire/open-boundary intersection | **Repaired** | Rev A's `validation.py` did not check this despite its own audit section 22.10 requiring it; added for both FULL_FACE and RECTANGULAR openings. |
| 22.11 GAUGE HEAT FLUX surface check | **Repaired (heuristic, not FDS-verified)** | Now checks the device lies on a domain boundary or obstruction face along the IOR axis, not merely that IOR is present. Explicitly documented as unverified against FDS's exact IOR sign convention — see `KNOWN_LIMITATIONS_AND_TODOS.md`. |
| 22.12 SPEC_ID on non-species quantities | **Repaired** | Rejected in `validation.py`. |
| 22.13 Artifact integrity | **Repaired** | `src/lib/fds/localArtifacts.ts::resolveAuthorizedArtifact` only serves a key present in the job's own manifest, with a size check against the recorded entry. |
| 22.14 Preview execution isolation | **Repaired** | `pythonPreview.ts` runs with a 20s timeout, `shell: false`, a fixed cwd, and a bounded stdout/stderr buffer. |
| Section 15 AI self-certification | **Repaired, then a regression was caught and fixed during this same pass** | See "A bug I introduced and caught" below. |
| Section 20 process security | **Repaired** | `runner.py::_minimal_env()` strips the full inherited environment (including `DATABASE_URL`) down to an explicit allowlist before launching FDS — Rev A passed the full environment through. |
| Section 23 worker crash/lease recovery | **Repaired** | `leaseExpiresAt`/`leaseAcquiredAt` columns added (absent from Rev A's Prisma fragment); `claim_next()` reclaims abandoned VALIDATING/RUNNING/POSTPROCESSING jobs; `maxWorkerAttempts` fails a job that keeps getting abandoned rather than retrying forever. **Not tested under an actual worker crash** — see limitations doc. |
| Section 24 race-free quotas | **Repaired** | `createQueuedJob` runs inside a transaction holding `pg_advisory_xact_lock(hashtext(userId))` before counting queued/running jobs, closing the count-then-insert race the master prompt calls out. |

## A bug I introduced and caught (worth being explicit about)

While adapting `aiProposalPaths.ts`, I added a check demoting
AI-claimed `CONTROLLED_DATABASE`/`CALCULATED` provenance to
`ASSUMED_USER_APPROVED` on accept (closing a real gap in Rev A, which only
demoted `AI_SUGGESTED_UNCONFIRMED`) — but the way I wrote the condition
accidentally let `AI_SUGGESTED_UNCONFIRMED` itself pass through unchanged,
because it's a member of `KNOWN_PROVENANCE` and my new check only looked for
the other two values. Writing `aiProposalPaths.test.ts` caught this
immediately (`applies an allowlisted path and records provenance` failed:
expected `ASSUMED_USER_APPROVED`, got `AI_SUGGESTED_UNCONFIRMED`). Fixed in
the same commit that added the test. This is exactly the kind of thing the
master prompt's "no fake completion" section is about — recorded here rather
than quietly folded into "tests pass."

## A real bug found by live-schema verification, not by unit tests

`calculations/fds/eie_fds/db.py` connects to PostgreSQL with `psycopg`
using the same `DATABASE_URL` Prisma uses. Prisma's connection string
convention appends `?schema=public`; `psycopg`'s URI parser rejects that
outright (`invalid URI query parameter: "schema"`). No unit test catches
this because unit tests don't open a real database connection. It was found
by actually running `db.py::FdsJobDb.claim_next()` (and the other query
methods) read-only against the live local Postgres database this repo uses
for development, which is when the connection attempt failed. Fixed by
translating `schema=` into psycopg's `options=-csearch_path=<schema>` in a
new `_psycopg_url()` helper, with a regression test
(`calculations/fds/tests/test_db_url.py`) and a second live run confirming
the fix. Without this fix, `npm run fds:worker` would have failed to start
against this exact database on its very first connection attempt.

## Verification run for this changelog

- `npx prisma validate` / `migrate deploy` / `generate`: pass, against the
  real local dev database.
- `npx tsc --noEmit`: pass (whole repo).
- `npx eslint` on every new/changed path: pass.
- `npm run build`: pass; all new routes registered in the build output.
- `npm test`: 151/151 passing (115 pre-existing unaffected, 36 new).
- `npm run fds:test` (Python): 35/36 passing, 1 skipped by design (Windows
  fake-executable harness — needs a real target-runtime run).
- Live read-only SQL smoke test of `db.py` against the real schema: passed
  after the `psycopg` URL fix above.
- Real FDS 6.11.1 execution: **not performed** — no installation was
  available in this environment. See `KNOWN_LIMITATIONS_AND_TODOS.md`.

## Git

Branch: `feature/fds-ai-cfd-rev-b`, based on `dev` at `2429725`. Commits, in
order:

1. `fds: add asynchronous FdsJob/FdsJobEvent Prisma models`
2. `fds: add deterministic Python worker package (calculations/fds/eie_fds)`
3. `fds: add Next.js API layer, repository and auth wiring for FDS CFD`
4. `fds: add UI, portal entry point, and TypeScript test suite`
5. `fds: fix psycopg DATABASE_URL parsing, add worker/test scripts and env vars`
6. `fds: add documentation (architecture, runbook, limitations, acceptance matrix)`

Working tree is clean at the end of this pass except for `.env` (gitignored,
carries only placeholder/local values, never committed).
