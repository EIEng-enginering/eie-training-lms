# Known Limitations and TODOs — AI-Assisted FDS Fire CFD Module

Honest status as of this integration pass. Do not treat anything in this
file as "will be fixed automatically" — each item needs deliberate follow-up
work. See `ACCEPTANCE_MATRIX.md` for the full requirement-by-requirement
status and `docs/fds/ARCHITECTURE.md` for how the pieces fit together.

## Real FDS 6.11.1 execution: now verified

An earlier draft of this document said no FDS installation was available.
That changed mid-session: a real FDS 6.11.1 install
(`C:\Program Files\firemodels\FDS6\bin\fds.exe`, confirmed revision
`FDS-6.11.1-0-gff928db-release`) was provided and used to run the module's
full production code path end-to-end — not a bypass: a real `FdsJob` row was
inserted into the local dev database, `db.py`'s real `claim_next()` SQL
claimed it, and `worker.py`'s real `_process_job()` re-validated it,
regenerated the `.fds` input, and launched the real solver. Result:
`COMPLETE`, exit code 0, `peakHrr` 506.6 kW against a prescribed
500 kW/m²×1m² fire, 15 artifacts recorded, 121 seconds of real wall-clock
FDS execution. All test rows and files were deleted afterward. See
`REV_B_CHANGELOG.md` for the three real bugs this run found and fixed
(MPI runtime not on PATH, SMOKE3D causing a solver crash on a real domain
size, and Windows MAX_PATH being crossed by a deeply-nested job directory).

This substantially changes the acceptance status versus the original
"BLOCKED, no FDS installed" — see the updated `ACCEPTANCE_MATRIX.md`. It
does **not** mean the module is production-ready: only two scenarios have
been run for real (a tiny synthetic case, and the portal's one example
fixture), through a hand-rolled test script and one manual DB-row
integration test, not through the actual browser UI, not under concurrent
load, and not via the standalone `npm run fds:worker` process (the
integration test called the worker's functions directly rather than
starting that process and letting it poll). Doing a real end-to-end run
by actually clicking through `/calculations/fds-cfd` in a browser, with
`npm run fds:worker` running as its own process, has not been done.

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
- **DB-integration tests are not automated / repeatable.** The full
  lifecycle (create → validate → approve → queue → worker claims →
  generate → run real FDS → postprocess → COMPLETE) was exercised once,
  manually, via a throwaway script (see `REV_B_CHANGELOG.md`) — it is not a
  pytest test that runs in CI or on demand, because it needs a real
  Postgres connection, a real FDS installation, and takes ~2 minutes of
  wall-clock time per run. Turning it into a proper (optional, opt-in)
  integration test — e.g. gated behind an `EIE_FDS_INTEGRATION_TEST=1` env
  var and skipped otherwise — would be worthwhile follow-up work.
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
