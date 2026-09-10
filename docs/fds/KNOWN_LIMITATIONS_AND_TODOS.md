# Known Limitations and TODOs — AI-Assisted FDS Fire CFD Module

Honest status as of this integration pass. Do not treat anything in this
file as "will be fixed automatically" — each item needs deliberate follow-up
work. See `ACCEPTANCE_MATRIX.md` for the full requirement-by-requirement
status and `docs/fds/ARCHITECTURE.md` for how the pieces fit together.

## Blocking for any real simulation

- **No FDS 6.11.1 installation was available in this environment.** The
  Python worker, generator, validator, and parser are unit-tested against
  fixtures and a fake-executable harness (skipped on this Windows machine —
  see `calculations/fds/tests/test_runner.py`), but the actual solver has
  never been run. Test A–F in `docs/fds/TEST_AND_ACCEPTANCE_PLAN.md` are
  **NOT TESTED**. Set `FDS_EXECUTABLE_PATH` and run `npm run fds:worker`,
  then submit a job from the UI, to close this gap.

## Scope simplifications versus the full master-prompt spec

- **DRAFT → AWAITING_APPROVAL is collapsed into one step.** The UI's
  "Approve and queue simulation" button both approves and queues in a single
  API call (`POST /api/fds/jobs`). There is no separate case-review page
  showing "exact approved case summary" before commit, and no `DRAFT` /
  `AWAITING_APPROVAL` `FdsJobStatus` value is ever actually used even though
  both exist in the enum. If a genuine two-step review flow is wanted later,
  the schema already supports it (`FdsJob.approvedAt`/`approvedByUserId` are
  separate from `createdAt`/`createdByUserId`) — only the API/UI need to
  gain a real intermediate step.
- **The AI case assistant is single-shot, not a running conversation.** Each
  call to `/api/fds/ai/case-draft` is independent; `DraftCaseRequest`
  accepts a `conversation` field in the original package's design but the
  UI does not thread prior turns through it. Multi-turn refinement works by
  re-describing the case with the current scenario as context, not by the
  assistant remembering earlier exchanges.
- **AI proposals are scalar-only**, matching the package's own V1 scope
  (`src/lib/fds/aiProposalPaths.ts`'s `ALLOWED_AI_SCALAR_PATHS`). The AI
  cannot propose new obstructions/openings/devices/slices — the manual JSON
  editors in the UI are the only way to add those.
- **Visualization is charts only** (HRR and device time series via Plotly).
  No slice/contour rendering, no Smokeview integration — matching the master
  prompt's own V1 scope ("Do not make a full browser Smokeview clone a V1
  requirement").

## Verified gaps versus Rev A's own audit list, now fixed

These were checked against the Rev A package's audit findings during this
integration and fixed — see individual commit messages for detail:

- 22.1 (validate/preview contract mismatch) — fixed; all endpoints take the
  scenario object directly.
- 22.3 (strict Python parser) — fixed; bool-as-number and non-finite values
  now rejected (`models.py::_strict_float`).
- 22.5/22.7 (cancellation races, conditional state transitions) — fixed;
  `repository.ts::requestCancellation` uses two conditional `updateMany`
  calls with affected-row-count checks, and `db.py::claim_next` now also
  excludes `cancellationRequestedAt IS NOT NULL` from the QUEUED branch.
- 22.6 (idempotency) — fixed; `repository.ts::createQueuedJob` catches
  Prisma `P2002` on the `[createdByUserId, idempotencyKey]` unique
  constraint.
- 22.9 (output-volume DoS) — fixed; `runner.py` now checks output directory
  size every heartbeat interval, not only after the process exits.
- 22.10 (fire/open-boundary overlap) — fixed; was previously unchecked in
  Rev A's `validation.py` despite the audit requiring it.
- 22.12 (SPEC_ID on non-species quantities) — fixed.
- section 15 (AI cannot label its own guess as trusted) — fixed;
  `AI_SUGGESTED_UNCONFIRMED`/`CONTROLLED_DATABASE`/`CALCULATED` all demote
  to `ASSUMED_USER_APPROVED` on accept, not just the first of those (this
  was itself a bug introduced and then caught by
  `aiProposalPaths.test.ts` during this pass — see `REV_B_CHANGELOG.md`).
- Worker crash/lease recovery (section 23) — implemented (`leaseExpiresAt`
  column, `claim_next()` reclaims abandoned jobs, `maxWorkerAttempts` caps
  retries) but **not tested under an actual worker crash** — only unit- and
  live-schema-verified for the happy path. Simulating a real crash (kill -9
  a worker mid-RUNNING, confirm another worker reclaims it after the lease
  expires) has not been done.

## Not implemented / deferred

- **Real Azure execution** (Container Apps Jobs, Batch). Only the local
  single-worker-polls-Postgres design exists. The `FdsJob` schema is
  designed to not require changes for this later (see `ARCHITECTURE.md`),
  but no Azure-side code exists.
- **Multi-worker safety has not been load-tested.** `FOR UPDATE SKIP LOCKED`
  in `claim_next()` should make concurrent workers safe in principle, but
  no test actually ran two worker processes against the same queue.
- **DB-integration tests** (create → validate → approve → queue → worker
  claims → generate → fake-run → postprocess → COMPLETE, end-to-end against
  a real database) were not written. The Python test suite is unit-level
  only; a live read-only SQL smoke test confirmed `db.py`'s queries execute
  correctly against the real schema (see `REV_B_CHANGELOG.md`), but no test
  inserts a job and drives it through the full worker lifecycle.
- **GAUGE HEAT FLUX surface-adjacency check
  (`validation.py::_near_a_surface`) is a conservative geometric heuristic**,
  not a verified match to FDS's exact IOR sign convention. It should be
  checked against real FDS/Smokeview output (docs' WP39-equivalent manual
  Smokeview validation) before being trusted for production heat-flux
  results.
- **No rate limiting beyond the per-user queued/running job quotas**
  (`maxQueuedJobsPerUser`/`maxRunningJobsPerUser` in `policy.json`). There is
  no additional HTTP-level rate limit on `/api/fds/validate` or
  `/api/fds/preview`, which spawn a Python subprocess per call.
- **`npm run azure:package`** has not been updated to account for the new
  `calculations/fds/` directory or `EIE_FDS_JOB_ROOT`. Before any Azure
  deployment of this module, verify the package script still excludes
  `storage/` (it already should, generically) and decide whether
  `calculations/fds/` ships with the app package or is deployed separately
  alongside the worker.
