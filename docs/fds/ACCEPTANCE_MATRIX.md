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
| Deterministic `.fds` generation, escaping, CHID sanitization | `calculations/fds/eie_fds/generator.py` | `test_generator.py` (5 cases incl. quote-escaping, unsafe job-id) | pass; also manually generated a real `.fds` via CLI and inspected it | UNIT TESTED |
| Approval snapshot + hash re-check before execution | `src/lib/fds/canonical.ts`, `repository.ts::createQueuedJob`, `worker.py::_process_job` hash comparison | none automated (needs a live-DB integration test) | code review only | IMPLEMENTED, NOT TESTED |
| Provenance model / AI cannot self-certify CONTROLLED_DATABASE | `src/lib/fds/aiProposalPaths.ts` | `aiProposalPaths.test.ts` (5 cases; caught and fixed a real bug — see changelog) | pass | UNIT TESTED |
| AI proposal path allowlist (no arbitrary JSON Patch) | `aiProposalPaths.ts::ALLOWED_AI_SCALAR_PATHS` | `aiProposalPaths.test.ts` | pass | UNIT TESTED |
| AI provider abstraction, OpenAI-backed + offline mock fallback | `src/lib/fds/aiProvider.ts` | none automated (would need a live/mocked OpenAI call) | manual code review; reuses the same pattern as `src/lib/openai.ts` (existing, working feature) | IMPLEMENTED, NOT TESTED |
| Project/case authorization (fail closed) | `src/lib/fds/access.ts`, `caseSetup.ts` | none automated yet | manual code review; mirrors `src/lib/calculations/case-db.ts`'s existing, tested ownership predicate | IMPLEMENTED, NOT TESTED |
| Idempotent job creation (double-click / concurrent submit) | `repository.ts::createQueuedJob` (Prisma unique constraint + P2002 catch) | none automated (needs concurrency test) | code review; unique index confirmed present via `prisma migrate status`/schema | IMPLEMENTED, NOT TESTED |
| Race-free per-user quotas | `repository.ts::createQueuedJob` (Postgres advisory-lock transaction) | none automated | code review only | IMPLEMENTED, NOT TESTED |
| Cancellation (before claim, during run) | `repository.ts::requestCancellation`, `db.py::claim_next` (excludes cancelled QUEUED jobs), `runner.py` cancel_check loop | Python: none live; TS: none live | code review + read-only live-schema SQL smoke test confirmed the queries execute | IMPLEMENTED, NOT TESTED end-to-end |
| Worker crash/lease recovery | `FdsJob.leaseExpiresAt`, `db.py::claim_next` reclaim branch, `maxWorkerAttempts` cap | none (needs an actual killed-worker test) | code review only | IMPLEMENTED, NOT TESTED |
| Output-volume DoS protection | `runner.py::run_fds` checks `directory_size_bytes()` every heartbeat | none live (needs a real long-running fake process producing large output) | code review only | IMPLEMENTED, NOT TESTED |
| Process security (argv array, no shell, minimal env, taskkill process-tree) | `runner.py::run_fds`/`_minimal_env`/`_terminate_process_tree` | `test_runner.py` (POSIX only; **skipped on this Windows machine**) | pytest output | UNIT TESTED on POSIX only; **NOT TESTED on Windows, NOT TESTED against real FDS/MPI** |
| Artifact authorization (manifest-checked, no path traversal) | `src/lib/fds/localArtifacts.ts`, `calculations/fds/eie_fds/storage.py` | `localArtifacts.test.ts` (5 cases), `test_storage.py` (7 cases) | pass | UNIT TESTED |
| Executable provenance (hash, version) | `worker.py::run_worker_forever` hashes the configured executable at startup | none (no FDS binary available to hash) | — | BLOCKED (no FDS installed) |
| Worker SQL matches the real Prisma schema | `calculations/fds/eie_fds/db.py` | read-only live query against local Postgres (`claim_next`, `heartbeat`, `set_progress`, `cancellation_requested`) | ran successfully; **caught and fixed** a real `psycopg`/Prisma `DATABASE_URL` incompatibility bug in the process | INTEGRATION TESTED (read-only) |
| Full job lifecycle end-to-end (create → validate → approve → queue → claim → generate → run → postprocess → COMPLETE) | All of the above wired together | none | — | NOT TESTED (needs a live-DB integration test with a fake FDS executable; deferred, see limitations doc) |
| Real FDS 6.11.1 execution (Tests A–F: minimal case, portal-generated fire, invalid case, cancellation, timeout, output quota) | `runner.py`, `worker.py` | none | — | BLOCKED (no FDS installation in this environment) |
| Manual Smokeview validation of generated geometry | n/a | none | — | BLOCKED (no FDS/Smokeview installation) |
| Existing 13 calculation modules unaffected | No shared files modified except `prisma/schema.prisma` (additive only) and `src/app/calculations/page.tsx` (one new card, existing markup untouched) | Full existing `npm test` suite (115 tests) | `npm test`: 151/151 passing (115 pre-existing + 36 new), zero regressions | REGRESSION TESTED |
| `next build` succeeds with the new routes | — | `npm run build` | Exit 0; all `/api/fds/*` and `/calculations/fds-cfd*` routes listed in build output | BUILD VERIFIED |
| `tsc --noEmit` / `eslint` clean on new code | — | both run against `src/lib/fds`, `src/app/api/fds`, `src/components/fds`, `src/app/calculations/fds-cfd`, `src/app/calculations/page.tsx` | exit 0 | VERIFIED |
| Prisma schema valid, migration applied | `prisma/schema.prisma`, `prisma/migrations/20260910071601_add_fds_cfd_module` | `prisma validate`, `prisma migrate deploy`, `prisma generate` | all succeeded against the real local dev database | VERIFIED |
| Documentation updated (not describing Rev A behavior) | `docs/fds/ARCHITECTURE.md`, `LOCAL_DEVELOPER_RUNBOOK.md`, `KNOWN_LIMITATIONS_AND_TODOS.md`, this file, `REV_B_CHANGELOG.md`, `README.md` | — | — | DONE (a focused subset of the ~25 docs the source package listed — see `REV_B_CHANGELOG.md` for why) |

## What "done" does NOT mean here

Per the module's own governance rules: this is not production-ready. At
minimum, before any real engineer relies on it: install and configure real
FDS 6.11.1, run Tests A–F, run at least one full live-DB job through the
worker, load-test concurrent submissions against the quota/idempotency
logic, and do a manual Smokeview review of a generated case's geometry.
