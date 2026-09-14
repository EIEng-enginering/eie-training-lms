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
"BLOCKED, no FDS installed" — see the updated `ACCEPTANCE_MATRIX.md`.

**Update, a later session:** the module was then run through the real
running app: signed in as the seeded trainer account in an actual browser
session, with `npm run fds:worker` started as its own standalone process
(not called directly). A case was created via `POST /api/fds/cases`, a job
submitted via `POST /api/fds/jobs`, and the live worker process claimed and
ran it through real FDS to `COMPLETE` automatically. Also confirmed for
real: an invalid scenario (disallowed fuel) rejected with a clear 422; a
job cancelled *while real FDS was actively running* was correctly
terminated (`taskkill` process-tree kill, no orphaned `fds.exe`) — the
first real test of cancellation against a live solver run, not a fake
executable; artifact download; the AI interpretation endpoint's mock
fallback. This found and fixed a fourth real bug: `__main__.py`'s
`validate` command returned Python's snake_case mesh field names instead
of the camelCase `MeshEstimate` shape, crashing every real job submission
with `TypeError: Cannot convert undefined to a BigInt` — invisible to
every prior test because none of them submitted a job through the actual
HTTP route. See `REV_B_CHANGELOG.md` for detail.

One caveat on "through the browser": the workflow was driven by calling
the real API routes via `fetch()` from the page's own JavaScript context
(same session cookies, same origin, same CSRF posture a real click would
have) rather than literal simulated mouse clicks and keystrokes into the
React form — an attempt to do the latter ran into the browser automation
tool's synthetic input events not reliably updating React's controlled
`useState` for text inputs (a tooling friction issue, not observed to be
an application bug: the DOM value updated but React's onChange never
fired). Page loads/navigation and server-rendered content (the AI
assistant panel, scenario form, policy limits, job list, artifact list)
were all confirmed correct via real page renders. Actually typing into the
scenario form fields and clicking "Approve and queue simulation" with a
real mouse click has still not been done.

**Update, a further session:** added spatial slice-field visualization
(an animated temperature heatmap with a time slider, parsing FDS's binary
`.sf` output -- see `calculations/fds/eie_fds/slice_reader.py`). Verifying
it end-to-end in the production build found two more real bugs, both now
fixed: `EIE_FDS_JOB_ROOT=./storage/fds-jobs` (the previously-documented
default) resolves against `process.cwd()`, which is the repo root under
`next dev` but is `.next/standalone/` for a production/standalone build
(Next's `server.js` `chdir()`s into its own directory on startup) --
every artifact download 500'd in production until this was switched to an
absolute path, matching the precedent `PRIVATE_UPLOAD_DIR`/
`CERTIFICATE_STORAGE_DIR` already set. Separately, `npm run build`
snapshots `.env` into `.next/standalone/.env` at build time, so editing
`.env` and restarting the standalone server silently kept serving stale
values until `scripts/start-standalone.js` was changed to re-sync `.env`
on every start. Neither of these affected `next dev`, which is why they
went unnoticed through every earlier browser-driven test in this project
(all of which ran against dev mode) until the switch to production mode.

It still does **not** mean the module is production-ready: only three
end-to-end job scenarios have been run for real (a tiny synthetic case, the
portal's example fixture, and the browser-submitted case above), not under
concurrent load, and not with a second worker process running
simultaneously.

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
- **AI proposals are scalar-only in the structured `PRESCRIBED_SURFACE_FIRE`
  mode**, matching the package's own V1 scope
  (`src/lib/fds/aiProposalPaths.ts`'s `ALLOWED_AI_SCALAR_PATHS`). The AI
  cannot propose new obstructions/openings/devices/slices in that mode — the
  manual JSON editors in the UI are the only way to add those. This no
  longer describes the module as a whole: the new `RAW_FDS_TEXT` scenario
  mode (see below) lets the AI author a full FDS input body, by explicit
  user decision to relax the "AI never writes the file" guarantee for that
  mode specifically.
- **Visualization is time-series charts, one animated slice heatmap, and
  now local Smokeview integration** (HRR/device readings via Plotly; a 2D
  temperature-field contour with a time slider parsed from FDS's binary
  `.sf` slice output, see `calculations/fds/eie_fds/slice_reader.py`; and,
  new, an "Open in Smokeview" button plus an AI-directed
  describe-what-you-want-to-see render, see `src/lib/fds/smokeview.ts` and
  `docs/fds/REV_B_CHANGELOG.md`). The in-browser slice viewer still only
  shows a single requested plane per SLCF and no 3D rendering; full 3D
  exploration and arbitrary cutting planes require the real Smokeview
  desktop app via the new integration, which is local-only (no server-side
  GUI on a real Azure deployment) and has no camera-angle control (see the
  Smokeview integration notes below for why).
- **Smokeview integration has no camera-angle control.** `SETVIEWPOINT`
  (Smokeview's scripting command for camera presets) requires a viewpoint
  already saved in a case-specific `.ini` file; there is no universal
  built-in "front/side/top" preset name to script against, and the `.ini`
  format for hand-authoring a new one is a large, undocumented, versioned
  state dump not meant to be hand-crafted. The AI-directed render therefore
  only chooses *what data and what simulated time* to show, using
  Smokeview's default camera view; a user wanting a specific angle must use
  "Open in Smokeview" and navigate manually. Revisit if precise
  AI-directed camera framing is wanted later — it would need reverse-
  engineering the `.ini` viewpoint record format from a real saved file,
  the same way the `.sf` binary format was verified in this project.

## RAW_FDS_TEXT scenario mode: AI-authored FDS input, not fire-only

By explicit user decision, the structured `PRESCRIBED_SURFACE_FIRE`-only
scope above is no longer the whole story. A second scenario type,
`RAW_FDS_TEXT`, lets the AI author a full FDS namelist input body directly
(`src/lib/fds/scenarioSchema.ts`'s `FdsScenarioSchema` is now a
discriminated union on `scenarioType`), so the module can model things the
structured schema can't at all — e.g. a pure gas-dispersion release with no
combustion and mass-fraction/LFL contour output, which is what prompted
this mode's existence.

This intentionally drops the "AI never writes the .fds file" guarantee that
held everywhere else in this project, but keeps every other control:

- The AI's text is never passed through to the solver verbatim. It is
  parsed into structured namelist groups
  (`calculations/fds/eie_fds/fds_namelist.py`, a hand-written tokenizer —
  no third-party Fortran-namelist dependency, consistent with this
  package's stdlib-only design), every group/key/value is checked against
  an explicit allowlist and policy limits
  (`calculations/fds/eie_fds/raw_validation.py`, `policy.json`'s `rawFds`
  block), and only the *validated, parsed* structure is re-serialized into
  the final text by this project's own writer. `&HEAD` (CHID/TITLE) is
  always injected by the application, never accepted from the AI, since
  every downstream consumer (manifest generation, artifact resolution,
  HRR/steps CSV postprocessing, Smokeview integration) assumes CHID came
  from `safe_chid(job_id)`.
- The human-approval gate still applies, at coarser granularity: a raw
  scenario carries one provenance record at path `/rawFdsText`, which an AI
  draft always sets to `AI_SUGGESTED_UNCONFIRMED`; the UI requires an
  explicit "I have read the FDS input above and approve it" confirmation
  (which flips it to `ASSUMED_USER_APPROVED`) before `Validate` will pass —
  reusing the same `requiredForRun` + `AI_SUGGESTED_UNCONFIRMED` hard-error
  check the structured path has always had.

Explicit v1 scope limits for this mode, not yet addressed:

- **Not every structured-mode safety heuristic has a raw-mode equivalent.**
  Hard resource/safety limits (cell count, simulation time, HRRPUA, group
  counts), the namelist-group allowlist, and `SAFE_ID_RE` ID-injection
  safety all apply. Geometry-plausibility heuristics like the structured
  path's GAUGE HEAT FLUX surface-adjacency check
  (`validation.py::_near_a_surface`) do not — a raw-mode device with that
  quantity is not checked for surface adjacency at all. Extend
  `raw_validation.py` if this is needed later.
- **No animated slice-field visualization for raw-mode jobs.** The
  in-browser slice viewer relies on `<chid>_<mesh>_<n>.sf` file numbering
  matching the structured generator's own deterministic `&SLCF` emission
  order (`postprocess.py::write_slice_artifacts`'s docstring), which
  raw-mode input doesn't have. Raw-mode jobs still get HRR/device CSV
  results, raw artifact downloads, and the Smokeview "Open in Smokeview"
  button; only the AI-directed "describe what you want to see" Smokeview
  render is unavailable (it also depends on a structured `scenario.slices`
  list — see `src/app/api/fds/jobs/[id]/smokeview/render/route.ts`).
- **Multi-`&MESH` (multiple mesh blocks) is parsed and policy-checked but
  not verified against a real multi-mesh FDS run.** Every real FDS
  execution verified in this project so far (see below) has been
  single-mesh; `raw_validation.py`'s summed cell-count/representative-
  dx-dy-dz handling for several `&MESH` blocks is untested against the
  real solver.
- **No dry-run/syntax-check against the real `fds.exe` before queuing.**
  This codebase found no documented FDS flag for syntax-check-only
  execution; raw-mode validation is entirely this project's own parser +
  allowlist, not a call into the real solver. A raw scenario that passes
  validation can still fail at real FDS execution time for reasons this
  parser can't catch (e.g. a physically invalid but syntactically fine
  parameter combination) — same as it always could for a hand-edited
  structured scenario, but worth naming explicitly here since the surface
  area of "things the AI could plausibly get subtly wrong" is much larger
  in this mode.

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
