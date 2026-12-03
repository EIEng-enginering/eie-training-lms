# FDS CFD Module — Local Developer Runbook

## Prerequisites

- The main LMS local setup already done (`README.md`'s "Local setup"):
  Postgres running, `.env` configured, `npm run prisma:generate` done.
- `CALCULATION_PYTHON` set (or `python`/`python3` on PATH) — same
  interpreter the existing calculation modules use. It must have
  `psycopg[binary]` installed in addition to `calculations/requirements.txt`
  if you intend to run the worker with it (see below); it does **not** need
  psycopg just to use the web app's validate/preview/AI-assistant features.
- The official NIST FDS 6.11.1 Windows executable, if you want to actually
  run a simulation (not required to develop/test everything else in this
  module).

## One-time setup

```powershell
npm run prisma:migrate   # only if you haven't already applied the FdsJob/FdsJobEvent migration
npm run prisma:generate
```

Add to `.env`:

```env
FDS_EXECUTABLE_PATH=C:\path\to\fds.exe
EIE_FDS_JOB_ROOT=./storage/fds-jobs
EIE_FDS_POLICY_FILE=./calculations/fds/policy.json
```

`FDS_EXECUTABLE_PATH` can stay blank while you work on anything other than
actually running a simulation — the web app (schema editing, AI assistant,
validate, preview, case/job listing) does not need it. Only
`npm run fds:worker` requires it.

## Running the web app

```powershell
npm run dev
```

Sign in as a TRAINER or ADMIN/SUPER_ADMIN account (students cannot open this
module — see `docs/fds/ARCHITECTURE.md`), then visit `/calculations/fds-cfd`.

Without `OPENAI_API_KEY` set, the AI Case Assistant panel returns a mock
response explaining it isn't configured; everything else (manual scenario
editing, validate, preview, approve & queue, job status, cancellation,
artifact download once a job completes) works without it.

## Running the Python test suite

```powershell
npm run fds:test
```

Equivalent to:

```powershell
cd calculations/fds
& $env:CALCULATION_PYTHON -m pytest tests -v
```

## Running the worker

The worker is a separate, long-running process — it is not started by
`npm run dev` and does not run inside a Next.js request.

```powershell
npm run fds:worker
```

This requires `psycopg` to be importable by `CALCULATION_PYTHON` (or
whichever interpreter you pass via `-PythonPath`). If it's missing:

```powershell
& "$env:CALCULATION_PYTHON" -m pip install -r calculations\fds\requirements.txt
```

The worker polls PostgreSQL every `EIE_FDS_POLL_SECONDS` (default 2s) for
`QUEUED` jobs (or abandoned jobs whose lease expired), claims one, validates
it, generates the `.fds` input, runs FDS, post-processes the result, and
loops. Stop it with Ctrl+C.

## Manually exercising the full pipeline without FDS installed

You can verify everything up to (but not including) the actual solver run
using the CLI directly:

```powershell
cd calculations/fds
& $env:CALCULATION_PYTHON -m eie_fds.cli validate examples\scenario.prescribed-pool-fire.json policy.json
& $env:CALCULATION_PYTHON -m eie_fds.cli generate examples\scenario.prescribed-pool-fire.json policy.json out.fds
```

The second command writes a real, deterministic `.fds` file you can open in
a text editor (or Smokeview, if you have FDS installed) to inspect.

## Where things live

| What | Where |
|---|---|
| Prisma models | `prisma/schema.prisma` (`FdsJob`, `FdsJobEvent`) |
| Shared policy limits | `calculations/fds/policy.json` (read by both Python and TS) |
| Python worker package | `calculations/fds/eie_fds/` |
| Python tests | `calculations/fds/tests/` |
| TS lib | `src/lib/fds/` |
| API routes | `src/app/api/fds/` |
| UI | `src/components/fds/`, `src/app/calculations/fds-cfd/` |
| Job artifacts (gitignored) | `storage/fds-jobs/<job-id>/{input,output,processed,logs}/` |
