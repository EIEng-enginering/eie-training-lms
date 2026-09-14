# Acceptance Matrix — AI-Assisted FDS Fire CFD Module

Statuses used: **IMPLEMENTED**, **UNIT TESTED**, **INTEGRATION TESTED**,
**FDS TESTED**, **NOT TESTED**, **BLOCKED**, **FUTURE WORK** — see
`docs/fds/KNOWN_LIMITATIONS_AND_TODOS.md` for the reasoning behind every
non-green row.

| Requirement | Implementation | Test | Evidence | Status |
|---|---|---|---|---|
| Canonical scenario schema (TS) | `src/lib/fds/scenarioSchema.ts` (strict Zod) | `scenarioSchema.test.ts` (9 cases) | `npm test` | UNIT TESTED |
| Canonical scenario schema (Python) | `calculations/fds/eie_fds/models.py`/`validation.py` | `test_models.py`, `test_validation.py` (18 cases) | `npm run fds:test` | UNIT TESTED |
| TS/Python schema parity | Both read `calculations/fds/examples/scenario.prescribed-pool-fire.json` | `scenarioSchema.test.ts` + `test_validation.py` both assert against the same fixture | both suites pass | UNIT TESTED (not exhaustive fuzz-parity) |
| Strict rejection: bool-as-number, NaN/Infinity, wrong types, unknown fields | `models.py::_strict_float`, `scenarioSchema.ts` `.strict()` | both suites | pass | UNIT TESTED |
| Resource/policy limits (cells, sim time, devices, slices, obstructions, openings, HRRPUA, output intervals) | `src/lib/fds/serverValidation.ts`, `calculations/fds/eie_fds/validation.py` | `serverValidation.test.ts`, `test_validation.py` | pass | UNIT TESTED |
| Fire/open-boundary overlap rejection | `validation.py::validate_scenario` (FULL_FACE + RECTANGULAR) | `test_fire_on_full_face_open_boundary_is_rejected` | pass | UNIT TESTED |
| GAUGE HEAT FLUX surface-adjacency check | `validation.py::_near_a_surface` (heuristic) | `test_heat_flux_*` | pass | UNIT TESTED; **not verified against real FDS IOR semantics** |
| SPEC_ID restricted to species quantities | `validation.py`, `scenarioSchema` implicitly via allowlist | `test_spec_id_rejected_for_non_species_quantity` | pass | UNIT TESTED |
| Deterministic `.fds` generation, escaping, CHID sanitization | `calculations/fds/eie_fds/generator.py` | `test_generator.py` (5 cases incl. quote-escaping, unsafe job-id) | pass; also generated real `.fds` files, ran them through actual FDS 6.11.1, and confirmed the solver accepted them without parse errors | UNIT TESTED + FDS TESTED |
| Approval snapshot + hash re-check before execution | `src/lib/fds/canonical.ts`, `repository.ts::createQueuedJob`, `worker.py::_process_job` hash comparison | two manual live integration runs (one DB-row bypass, one through the real `POST /api/fds/jobs` route) | worker re-hashed the stored canonical text and matched before running FDS, both times; the second run exercised `stableJsonStringify`'s actual TS implementation (not a hand-duplicated copy) since it went through the real route | INTEGRATION TESTED (twice, manually; not an automated/repeatable test — see limitations doc) |
| Provenance model / AI cannot self-certify CONTROLLED_DATABASE | `src/lib/fds/aiProposalPaths.ts` | `aiProposalPaths.test.ts` (5 cases; caught and fixed a real bug — see changelog) | pass | UNIT TESTED |
| AI proposal path allowlist (no arbitrary JSON Patch) | `aiProposalPaths.ts::ALLOWED_AI_SCALAR_PATHS` | `aiProposalPaths.test.ts` | pass | UNIT TESTED |
| AI provider abstraction, OpenAI-backed + offline mock fallback | `src/lib/fds/aiProvider.ts` | none automated (would need a live/mocked OpenAI call) | manual code review; reuses the same pattern as `src/lib/openai.ts` (existing, working feature) | IMPLEMENTED, NOT TESTED |
| Project/case authorization (fail closed) | `src/lib/fds/access.ts`, `caseSetup.ts` | none automated yet | manual code review; mirrors `src/lib/calculations/case-db.ts`'s existing, tested ownership predicate | IMPLEMENTED, NOT TESTED |
| Idempotent job creation (double-click / concurrent submit) | `repository.ts::createQueuedJob` (Prisma unique constraint + P2002 catch) | none automated (needs concurrency test) | code review; unique index confirmed present via `prisma migrate status`/schema | IMPLEMENTED, NOT TESTED |
| Race-free per-user quotas | `repository.ts::createQueuedJob` (Postgres advisory-lock transaction) | none automated | code review only | IMPLEMENTED, NOT TESTED |
| Cancellation (before claim, during run) | `repository.ts::requestCancellation`, `db.py::claim_next` (excludes cancelled QUEUED jobs), `runner.py` cancel_check loop | Live: submitted a real job through the real API, cancelled it via `POST /api/fds/jobs/:id/cancel` while the real FDS solver was actively running | Job transitioned `CANCELLATION_REQUESTED` (worker had already claimed it) then `CANCELLED`/`USER_CANCELLED` within ~4s; the real `fds.exe` process was confirmed terminated (`Get-Process` showed none running) -- the process-tree `taskkill` path, not just the DB state transition | FDS TESTED (the "during run" path against a live solver; "before claim" still only unit/code-reviewed) |
| Worker crash/lease recovery | `FdsJob.leaseExpiresAt`, `db.py::claim_next` reclaim branch, `maxWorkerAttempts` cap | none (needs an actual killed-worker test) | code review only | IMPLEMENTED, NOT TESTED |
| Output-volume DoS protection | `runner.py::run_fds` checks `directory_size_bytes()` every heartbeat | none live (needs a real long-running fake process producing large output) | code review only | IMPLEMENTED, NOT TESTED |
| Process security (argv array, no shell, minimal env, taskkill process-tree) | `runner.py::run_fds`/`_minimal_env`/`_terminate_process_tree` | `test_runner.py` (POSIX only; skipped on this Windows machine), `test_runner_env.py` (Windows, 4 cases) | pytest output; **also confirmed live** twice: (1) a hardened, allowlisted environment successfully launched real FDS 6.11.1 from an isolated job directory, once the FDS-required `mpi/` directory was added to `PATH`; (2) `_terminate_process_tree`'s `taskkill /T /F` was exercised for real by cancelling a job mid-run through the live app -- the real `fds.exe` process was confirmed gone afterward, not just the DB row updated | UNIT TESTED + FDS TESTED (argv array / no-shell / minimal-env / isolated-cwd / taskkill-process-tree-kill all confirmed against the real binary on Windows) |
| Artifact authorization (manifest-checked, no path traversal) | `src/lib/fds/localArtifacts.ts`, `calculations/fds/eie_fds/storage.py` | `localArtifacts.test.ts` (5 cases), `test_storage.py` (7 cases), `test_storage_max_path.py` (2 cases) | pass | UNIT TESTED |
| Executable provenance (hash, version) | `worker.py::run_worker_forever`/`_process_job` hashes the configured executable and records `fdsVersion`/`fdsExecutableSha256` | live integration run (see below) | `fdsExecutableSha256` recorded as `1dd74681...` for the real fds.exe; `fdsVersion` recorded as `6.11.1` | FDS TESTED |
| Worker SQL matches the real Prisma schema | `calculations/fds/eie_fds/db.py` | read-only live query, **then a full live insert→claim→process→verify→cleanup run** against local Postgres | both ran successfully; the read-only pass **caught and fixed** a real `psycopg`/Prisma `DATABASE_URL` incompatibility bug | INTEGRATION TESTED |
| Full job lifecycle end-to-end (create → validate → approve → queue → claim → generate → run → postprocess → COMPLETE) | All of the above wired together | **Two** independent full runs: (1) a manual DB-row integration script bypassing HTTP, (2) a real job submitted through the actual running app (`POST /api/fds/jobs`) and claimed by a standalone `npm run fds:worker` process | Run 1: `status=COMPLETE`, `exitCode=0`, `fdsVersion=6.11.1`, `peakHrr=506.6` (kW, matching the prescribed 500 kW/m²×1m² fire), 15 artifacts, 121s wall-clock. Run 2 (found and fixed a real bug first -- see changelog): `status=COMPLETE`, `fdsVersion=6.11.1`, `peakHrr=54.07` kW, 13 artifacts, plus a real artifact download and a real AI-interpretation call (mock fallback) both confirmed working through the live app. All test data deleted afterward, DB confirmed empty of it both times. | INTEGRATION TESTED (twice, manually — still not an automated/repeatable/CI test; see limitations doc) |
| Real FDS 6.11.1 execution (Tests A–F: minimal case, portal-generated fire, invalid case, cancellation, timeout, output quota) | `runner.py`, `worker.py`, `generator.py` | Test A (minimal synthetic case), Test B (the portal's own example fixture), a real invalid-fuel submission (Test C's spirit), and a real cancellation of a running job (Test D) all run for real | Test A: exit 0, "FDS completed successfully", peak HRR 54.07 kW. Test B: exit 0 (after two real bugs found and fixed — SMOKE3D crash, MAX_PATH crash), peak HRR 506.6 kW. Invalid fuel: rejected with a clear 422 before ever reaching FDS (this confirms the deterministic validator's rejection path, not FDS's own preflight rejection of a malformed `.fds` file — those are different failure points; see notes). Cancellation: a job cancelled while FDS was actively running transitioned to `CANCELLED`/`USER_CANCELLED` and the real solver process was confirmed terminated. Tests E (timeout) and F (output quota) were **not** run against the real solver — unit-tested only. | Tests A/B/D: FDS TESTED. Test C: TESTED at the API-validation layer, **not** at FDS's own preflight-rejection layer. Tests E/F: UNIT TESTED, **NOT FDS TESTED** |
| Manual Smokeview validation of generated geometry | n/a | none | The two live runs produced `.smv` files (Smokeview-readable) but were not opened in Smokeview to visually confirm geometry/vents/devices match the intended scenario. | NOT TESTED |
| Existing 13 calculation modules unaffected | No shared files modified except `prisma/schema.prisma` (additive only) and `src/app/calculations/page.tsx` (one new card, existing markup untouched) | Full existing `npm test` suite (115 tests) | `npm test`: 151/151 passing (115 pre-existing + 36 new), zero regressions | REGRESSION TESTED |
| `next build` succeeds with the new routes | — | `npm run build` | Exit 0; all `/api/fds/*` and `/calculations/fds-cfd*` routes listed in build output | BUILD VERIFIED |
| `tsc --noEmit` / `eslint` clean on new code | — | both run against `src/lib/fds`, `src/app/api/fds`, `src/components/fds`, `src/app/calculations/fds-cfd`, `src/app/calculations/page.tsx` | exit 0 | VERIFIED |
| Prisma schema valid, migration applied | `prisma/schema.prisma`, `prisma/migrations/20260910071601_add_fds_cfd_module` | `prisma validate`, `prisma migrate deploy`, `prisma generate` | all succeeded against the real local dev database | VERIFIED |
| Documentation updated (not describing Rev A behavior) | `docs/fds/ARCHITECTURE.md`, `LOCAL_DEVELOPER_RUNBOOK.md`, `KNOWN_LIMITATIONS_AND_TODOS.md`, this file, `REV_B_CHANGELOG.md`, `README.md` | — | — | DONE (a focused subset of the ~25 docs the source package listed — see `REV_B_CHANGELOG.md` for why) |

## What "done" does NOT mean here

Per the module's own governance rules: this is not production-ready, even
though real FDS 6.11.1 has now genuinely run this module's code end-to-end
successfully, twice, including once through the real running app with a
real standalone worker process. Specifically still outstanding before any
real engineer relies on it:

- Tests E and F (timeout, output-quota) against the real solver — only
  unit-tested so far. (Test D/cancellation and the API-layer half of Test C
  are now real-FDS-tested; see the table above.)
- Literally clicking through the React scenario-builder form with a mouse
  and keyboard (this session's browser automation could reliably drive the
  real API routes via `fetch()` from the page context, and confirmed every
  page renders correctly, but hit tooling friction getting simulated
  keystrokes to update React's controlled-input state for the manual
  scenario editor specifically).
- Load-testing concurrent submissions against the quota/idempotency logic.
- A manual Smokeview review of a generated case's geometry/vents/devices.
- A real worker-crash/lease-recovery test (kill a worker mid-run, confirm
  another worker reclaims the job).
- Turning the manual integration runs into an automated, repeatable test.
