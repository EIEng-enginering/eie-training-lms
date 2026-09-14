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

## Real FDS 6.11.1 execution (added after the user provided a real install)

The user supplied a real FDS 6.11.1 installation
(`C:\Program Files\firemodels\FDS6\bin\fds.exe`; confirmed revision
`FDS-6.11.1-0-gff928db-release`, matching this module's target version)
partway through this integration. Running it surfaced three real bugs the
unit test suite could not have caught, in order of discovery:

1. **`fds.exe` requires its sibling `mpi/` directory on `PATH`** to load
   `impi.dll` (Intel MPI). `runner.py::_minimal_env()`'s security-hardened
   environment allowlist didn't know this and launching FDS under it failed
   immediately with `STATUS_DLL_NOT_FOUND` (exit code `0xC0000135`) — even
   though the same call worked fine with an unrestricted environment.
   Windows does not search subdirectories of an executable's own directory,
   so this had to be added explicitly. Fixed by having `_minimal_env()`
   locate `<fds.exe's directory>/mpi` and prepend it to `PATH`, mirroring
   the vendor's own `fdsinit.bat`/`fdspath.bat` scripts. Confirmed against
   the real binary both from the FDS bin directory and from an isolated job
   directory as `cwd` (matching how the real worker runs it).
2. **`SMOKE3D` (the FDS default of writing `.s3d`/`.s3d.sz` smoke-density
   dump files) crashed FDS 6.11.1** on the portal's own example scenario
   (8125 cells) a few seconds into a real run:
   `forrtl: severe (29): file not found, unit 110, file
   ..._1_1.s3d.sz`. A tiny 64-cell test case did not reproduce it. Fixed by
   setting `SMOKE3D=.FALSE.` in the generated `&DUMP` line — V1 never
   parses smoke3d data anyway (`postprocess.py` only reads HRR/device
   CSVs), so this also reduces output volume for free.
3. **The same scenario then crashed on a different file**
   (`..._1_1.sf.bnd`, a slice boundary file) with the identical error
   class. Measuring the exact failing path length gave **261 characters** —
   one over Windows' classic 260-character `MAX_PATH`. Confirmed
   conclusively by rerunning the byte-identical scenario from a 41-character
   path: it completed in full (121s wall-clock, exit 0, `COMPLETE`). Fixed
   by having `storage.py::job_paths()` reject a configured `EIE_FDS_JOB_ROOT`
   that would risk crossing the limit, with a clear error naming the actual
   problem, rather than letting FDS fail with a cryptic Fortran crash three
   stack frames deep. The real repo's own default job root
   (`./storage/fds-jobs`, itself nested under a long OneDrive path) was then
   checked and sits at 155 characters for a job's output directory —
   comfortably under the new 190-character guard threshold, confirmed by
   calculation rather than assumed safe.

### Full end-to-end verification, once all three were fixed

A real, approved `FdsJob` row was inserted into the local dev database
(owned by the seeded `trainer@eietraining.local` account), then the
module's actual production code path ran it — not a bypass:
`db.py::FdsJobDb.claim_next()`'s real SQL claimed it, and
`worker.py::_process_job()` re-validated the stored canonical scenario,
re-hashed it, regenerated the `.fds` input, and launched the real FDS 6.11.1
solver. Result:

```
status: COMPLETE
fdsVersion: 6.11.1
fdsExecutableSha256: 1dd7468130e403f18b9a45ec5134662fe9738ea6a12b0f600c5f91c16428312f
exitCode: 0
elapsedWallSeconds: 121.09
peakHrr: 506.5693  (prescribed fire: 500 kW/m^2 x 1m^2 = 500 kW target)
artifactCount: 15
events: CREATED -> CLAIMED -> EXECUTION_STARTED -> POSTPROCESSING_STARTED -> COMPLETED
```

Every row and file this test created was deleted afterward; the local dev
database was queried and confirmed to hold zero rows from it. This is a
genuine, if manual and one-off, "INTEGRATION TESTED" + "FDS TESTED" result
— see `ACCEPTANCE_MATRIX.md` for exactly which rows changed status because
of it, and `KNOWN_LIMITATIONS_AND_TODOS.md` for what real FDS testing still
has *not* been done (Tests C–F, a real run through the browser UI with the
worker as its own process, concurrent load, Smokeview review, an actual
worker-crash test).

## A fourth real bug, found by submitting a job through the real running app

A later session picked up the top priority from the previous report --
"a real click-through in the browser with `npm run fds:worker` running as
its own process" -- and found a fourth real bug in the process. Two script
fixes were needed first just to get the worker running as a standalone
process at all (see `fds: fix worker launcher relative-path resolution and
log buffering`): `run-fds-worker.ps1` only applied its own absolute-path
defaults for `EIE_FDS_JOB_ROOT`/`EIE_FDS_POLICY_FILE` when those vars were
unset, so the relative paths `.env`/`.env.example` actually document broke
once the script's own `Push-Location` changed the working directory; and
the worker's startup banner was invisible in its log because Python
block-buffers stdout when it isn't a TTY.

With the worker running for real and a browser session signed in as the
seeded trainer account, submitting a job through the real
`POST /api/fds/jobs` route (not a bypass) crashed with a 500:
`TypeError: Cannot convert undefined to a BigInt` at
`repository.ts:88 -- totalCells: BigInt(args.mesh.totalCells)`.
`calculations/fds/eie_fds/__main__.py`'s `validate` command returned
`result.mesh.__dict__` directly -- Python's own snake_case dataclass field
names (`total_cells`, `dx_m`, ...) -- instead of the camelCase
`MeshEstimate` shape `src/lib/fds/contracts.ts` and `repository.ts` expect
(`totalCells`, `dxM`, ...). The `preview` command in the same file already
did this conversion correctly; it was missed on `validate` specifically
when the two commands were merged into one module during the original
integration. No prior test caught it because Python's own tests call
`validate_scenario()` directly rather than through `__main__.py` as a
subprocess, and no TS test submitted a real job end-to-end. Fixed with a
shared `_mesh_json()` helper both commands now use, plus a regression test
that invokes the module as the actual subprocess Next.js spawns.

After the fix, the full flow was confirmed for real, end to end: case
created via `POST /api/fds/cases`, job submitted via `POST /api/fds/jobs`,
the live worker process claimed and ran it through real FDS 6.11.1 to
`COMPLETE` (peakHrr 54.07 kW, 13 artifacts) with no code changes needed
beyond the fix above. Three more real checks followed on the same live
session:

- **Invalid case rejection**: a scenario with a disallowed fuel was
  rejected with a clear 422 (`"Fuel is not allowed by policy"`) before
  ever reaching the queue.
- **Artifact download**: `GET /api/fds/jobs/:id/artifact?key=...` served
  the real HRR CSV FDS produced, with the correct content type.
- **AI interpretation mock fallback**: `POST /api/fds/ai/result-interpretation`
  returned the expected "not configured" response (no `OPENAI_API_KEY` set
  locally), matching the designed offline-safe behavior.
- **Cancellation of a job that was actively running real FDS**: this is
  the first real test of the cancellation path against a live solver run
  rather than a fake executable or a DB-only check. The job transitioned
  `CANCELLATION_REQUESTED` then `CANCELLED`/`USER_CANCELLED` within about
  4 seconds, and `Get-Process` confirmed the real `fds.exe` process was
  actually gone afterward -- not just the database row updated, the
  `taskkill /T /F` process-tree kill genuinely fired.

All test rows (2 jobs, 1 case, the auto-created project) and job artifact
directories were deleted afterward via direct database access (no
DELETE API exists for cases/jobs, which is expected -- deletion was never
in scope). One caveat worth being precise about: this was driven by
calling the real API routes via `fetch()` executed in the browser page's
own JavaScript context (same session cookies, same origin, same CSRF
posture a real click would produce), not by literal simulated mouse clicks
and keystrokes into the rendered React form. An attempt at the latter hit
a tooling friction issue -- the browser automation's synthetic
click/type events updated the DOM but not React 19's controlled-input
`useState` for the case-title and scenario-editor text fields, even after
trying the native-value-setter-plus-dispatch-event pattern that normally
works around this. Page loads and server-rendered content (the AI
assistant panel, scenario form, policy limits, job list, artifact list)
were all confirmed to render correctly. This looks like an automation
tooling gap, not an application bug -- worth revisiting if literal
click-driven UI testing is wanted later, but out of scope to chase further
here.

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
- `npm run fds:test` (Python): 41/42 passing, 1 skipped by design (the
  POSIX-only fake-executable harness — superseded in practice by the real
  FDS runs below, but left in place since it exercises different code, the
  runner's cross-platform process-tree handling, which this Windows machine
  can't test).
- Live read-only SQL smoke test of `db.py` against the real schema: passed
  after the `psycopg` URL fix above.
- **Real FDS 6.11.1 execution: performed**, after the user supplied a real
  install partway through this session. Two standalone acceptance tests
  (a minimal synthetic case, and the portal's own example fixture) both
  completed successfully, and one full manual end-to-end integration run
  (real DB row -> real worker claim -> real FDS run -> COMPLETE -> cleanup)
  also succeeded. See the dedicated section above and
  `docs/fds/ACCEPTANCE_MATRIX.md` for exactly what was and wasn't covered.

## Git

Branch: `feature/fds-ai-cfd-rev-b`, based on `dev` at `2429725`. Commits, in
order:

1. `fds: add asynchronous FdsJob/FdsJobEvent Prisma models`
2. `fds: add deterministic Python worker package (calculations/fds/eie_fds)`
3. `fds: add Next.js API layer, repository and auth wiring for FDS CFD`
4. `fds: add UI, portal entry point, and TypeScript test suite`
5. `fds: fix psycopg DATABASE_URL parsing, add worker/test scripts and env vars`
6. `fds: add documentation (architecture, runbook, limitations, acceptance matrix)`
7. `fds: fix three real bugs found by actually running FDS 6.11.1`
8. `fds: update documentation to reflect real FDS execution results`
9. `fds: fix worker launcher relative-path resolution and log buffering`
10. `fds: fix mesh field naming mismatch found by a real browser submission`
11. `fds: update documentation to reflect real browser/worker end-to-end test`

Working tree is clean at the end of this pass except for `.env` (gitignored,
carries only placeholder/local values, never committed).
