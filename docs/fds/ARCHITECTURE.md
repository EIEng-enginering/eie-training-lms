# AI-Assisted FDS Fire CFD Module — Architecture

Integration of the supplied `EIE_FDS_AI_CFD_Module_Development_Package_Rev_A.zip`
into the real EIE Training LMS repository. This document describes how it
actually connects to the existing app, not the generic reference design the
package shipped with.

## Why a separate execution class

The existing ~13 calculation modules follow:

```
Next.js UI -> Next.js API -> Python child process -> JSON -> Prisma
```

and complete in seconds. FDS simulations run for minutes to hours and need a
CFD solver, not a quick script. Running that inside an HTTP request handler
would block the web tier and has no way to report progress or be cancelled.
So FDS gets its own execution class:

```
Next.js UI
   |
Next.js API (src/app/api/fds/*)         <- validate/preview/submit/cancel
   |
PostgreSQL: FdsJob / FdsJobEvent         <- queued, worker-claimed job state
   |
standalone Python worker process        <- calculations/fds/eie_fds/worker.py
   |  (started separately: npm run fds:worker; not spawned by Next.js)
   |
official NIST FDS 6.11.1 executable
   |
isolated job directory (storage/fds-jobs/<job-id>/)
   |
deterministic post-processor -> resultSummary + artifactManifest (JSON in Postgres)
```

The existing 13 modules are unaffected: `calculations/app/calculations/`
(synchronous registry) and `calculations/fds/` (this module) are entirely
separate Python packages with separate `requirements.txt` files, and
`src/lib/calculations/*` is untouched.

## Where FDS cases live

Rather than inventing parallel project/case concepts, FDS cases are
`CalculationCase` rows tagged `moduleSlug: "fds-cfd"` inside the existing
`CalculationProject` container (`src/lib/fds/caseSetup.ts`). This means
project ownership (`CalculationProject.ownerUserId`) is the same
authorization anchor used by every other calculation module — a trainer owns
projects, and owns every case (including FDS cases) inside them.

`FdsJob` is the async-execution analog of `CalculationRun`/`CalculationResult`
for this module specifically (`prisma/schema.prisma`). It was not
merged into the `CalculationRun` model because a run there is a single
synchronous request/response record; a job here has a multi-stage lifecycle,
a worker lease, cancellation, and progress — different enough to warrant its
own model rather than overloading an existing one.

## Authorization

`src/lib/fds/access.ts` defines a narrower gate than the general calculation
portal (`src/lib/calculations/access.ts`): **TRAINER / ADMIN / SUPER_ADMIN
only**. Unlike Jet Fire, there is no student allowance at all for FDS in V1
(per `AGENTS.md` / the module's governance requirements) — the module still
appears in the calculation portal catalogue for students as "view only" (not
hidden), matching the requirement that locked models stay visible.

Every API route calls `getFdsApiUser()` first and fails closed (403) on a
missing session or disallowed role. Job/case lookups additionally scope to
`fdsCaseOwnershipWhere()` (admin sees all; trainer sees only projects they
own) — an unauthorized or nonexistent job/case both return 404, never a
distinguishable 403, so a client cannot use the API to probe which ids exist.

## The trust boundary: canonical scenario → hash → worker re-validation

1. The browser builds a `FdsScenario` (typed in `src/lib/fds/contracts.ts`,
   validated by the strict Zod schema in `src/lib/fds/scenarioSchema.ts`).
2. `POST /api/fds/jobs` re-validates server-side
   (`src/lib/fds/serverValidation.ts` for resource/policy limits, then the
   Python validator via `runFdsPython("validate", ...)` for the full
   structural/physics checks) before ever touching the database.
3. On success, the exact scenario is canonicalized
   (`src/lib/fds/canonical.ts::stableJsonStringify`, a recursive-key-sort
   `JSON.stringify`) and hashed (SHA-256). Both the canonical text and the
   hash are stored on the `FdsJob` row, alongside a copy stored as
   `approvedScenarioHash` at the moment of creation (submission *is*
   approval in this V1 — there is no separate "draft, then approve" UI step
   yet; see `KNOWN_LIMITATIONS_AND_TODOS.md`).
4. The worker (`calculations/fds/eie_fds/worker.py`), when it claims the job,
   **re-hashes the exact stored canonical text** and refuses to run if it
   does not match `scenarioHash`/`approvedScenarioHash` byte-for-byte. It
   does not re-serialize the JSON itself for this comparison — see the
   comment in `canonical.ts` for why (JS and Python do not format numbers
   identically, so only comparing against the one stored string, never
   regenerating it, keeps the hash meaningful).
5. Only after that hash check, and after independently re-running the same
   deterministic `validate_scenario()` the web tier already ran, does the
   worker call `generate_fds()` to produce the `.fds` text and launch the
   real FDS executable.

The AI assistant (`src/lib/fds/aiProvider.ts`) never participates in any of
this for the structured `PRESCRIBED_SURFACE_FIRE` scenario type — it only
ever returns a JSON proposal list (`src/lib/fds/aiProposalPaths.ts`
restricts what paths can be written and what provenance status an accepted
AI proposal can carry), which the browser applies to the *editable*
scenario before step 1 runs again.

`FdsScenario` is a discriminated union on `scenarioType`
(`src/lib/fds/contracts.ts`). The second member, `RAW_FDS_TEXT`, lets the
AI author a full FDS namelist body directly — by explicit user decision, a
deliberate relaxation of the paragraph above for that mode only. The trust
boundary above still holds unchanged (steps 2–5: hash, re-validate,
worker re-hash), but step 2's "full structural/physics checks" become
`calculations/fds/eie_fds/raw_validation.py::validate_raw_fds_text`
instead of `validate_scenario`: it parses the raw text with a hand-written
namelist tokenizer (`fds_namelist.py`), checks every group/key/value
against an explicit allowlist (`policy.json`'s `rawFds` block) and the same
resource limits, and re-serializes the validated structure itself — the
bytes that reach `fds.exe` are always ones this project's own writer
produced, never the AI's raw text passed through verbatim. See
`docs/fds/KNOWN_LIMITATIONS_AND_TODOS.md` for what raw-mode validation
deliberately does not yet check.

## Two Python interpreters, one shared dependency surface

- `src/lib/fds/pythonPreview.ts` (validate/preview, request-time) reuses
  `CALCULATION_PYTHON` — the same interpreter the existing synchronous
  modules use — because `eie_fds/__main__.py` only imports the stdlib-only
  `models`/`validation`/`generator` modules.
- `calculations/fds/eie_fds/worker.py` (the standalone long-running process)
  additionally needs `psycopg[binary]` (see `calculations/fds/requirements.txt`)
  because it is the one place in this repository where Python talks to
  PostgreSQL directly — every other calculation module is deliberately
  DB-agnostic; only Next.js/Prisma touches the database elsewhere. That is a
  documented, deliberate deviation made so the worker can claim/heartbeat/
  lease jobs without round-tripping through the web tier for every state
  transition. It means `DATABASE_URL` must be provisioned to wherever the
  worker process runs.

## Storage

Job artifacts (`.fds` input, FDS `.out`/`.csv`/`.smv`/log output, the
generated result summary and artifact manifest) live under
`EIE_FDS_JOB_ROOT` (default `storage/fds-jobs/`, gitignored, matching
`PRIVATE_UPLOAD_DIR`/`CERTIFICATE_STORAGE_DIR`), never inside the deployed
app package. Only summary/metadata (mesh, HRR/device extrema, hashes,
timestamps) is written into PostgreSQL — raw CFD output stays on disk/blob
storage behind `src/lib/fds/localArtifacts.ts`'s manifest-checked resolver.

## Azure migration path (not built yet)

The design keeps `FdsJob`/`FdsJobEvent` and the API layer independent of how
a job actually gets executed. Today "the worker" is a single local Python
process polling Postgres. The lease/heartbeat fields
(`workerId`/`leaseAcquiredAt`/`leaseExpiresAt`/`attemptCount`) exist
specifically so this can later be replaced by multiple workers, or by an
Azure Container Apps Job pulling from the same table, without changing the
`FdsJob` schema or the Next.js-facing API contract. That replacement has not
been built or tested — see `KNOWN_LIMITATIONS_AND_TODOS.md`.
