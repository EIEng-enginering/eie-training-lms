# Specification Prompt: Bringing the Other Calculation Modules Up to the FDS-CFD Standard

**Purpose of this document**: this is a self-contained prompt, meant to be pasted
into a fresh AI coding session (Claude Code or equivalent) to drive the next
phase of development on this codebase. It is written the way the original
FDS-CFD master prompt was written — as a brief for an AI that has not seen
this conversation and needs enough context, constraints, and worked examples
to make good decisions on its own, not a step-by-step script to execute
blindly.

Copy everything below this line into a new session.

---

## 1. What you're picking up

This is the EIE Training LMS — a Next.js 16 / TypeScript / Prisma / PostgreSQL
app with a `calculations` sub-area offering engineers a catalogue of fire and
process-safety screening tools. There are **14 calculation modules** today:

- **13 synchronous modules**, registered in
  `calculations/app/calculations/registry.py` (Python) and mirrored in
  `src/lib/calculations/catalog.ts` (TS front-end metadata): `jet-fire`,
  `smoke`, `pool-fire`, `gas-dispersion`, `module-explosion`, `qra`,
  `eera-tr`, `oil-spill`, `hazid`, `fire-explosion-study`, `leak-frequency`,
  `release-flow`, `monte-carlo`.
- **1 async module**, `fds-cfd` (AI-Assisted FDS Fire CFD) — a much larger,
  much more recently built subsystem covering the full NIST FDS solver, with
  its own async job queue, a standalone Python worker process, and a real AI
  assistant. See `docs/fds/ARCHITECTURE.md`,
  `docs/fds/KNOWN_LIMITATIONS_AND_TODOS.md`, and
  `docs/fds/REV_B_CHANGELOG.md` before touching anything — that module is the
  **reference implementation** for the patterns this prompt asks you to bring
  to the other 13.

### The gap this work addresses

The 13 synchronous modules are architecturally simple: each is a Python class
implementing `calculations/app/calculations/base.py`'s `CalculationModule`
contract —

```python
class CalculationModule(ABC):
    key: str
    version: str
    title: str
    warning: str
    def input_schema(self) -> list[dict[str, Any]]: ...
    def validate(self, payload: dict[str, Any]) -> dict[str, Any]: ...
    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]: ...
    def export_context(self, result: dict[str, Any]) -> dict[str, Any]: ...
```

— invoked synchronously from a Next.js route (`/api/calculations/run`, via
`calculations/run_module.py`) with a plain HTML form built from
`input_schema()`. There is **no AI assistance anywhere in this path**: no
natural-language case drafting, no AI-proposed field values, no
diagnose-and-fix for a bad run, none of it. A user fills in a form by hand,
submits, and gets a result.

By contrast, `fds-cfd` now has (all verified against the real running app,
not just unit-tested):

- An AI case-drafting assistant that proposes explicit, schema-constrained
  field changes from a plain-language description
  (`src/lib/fds/aiProvider.ts::draftFdsCase`,
  `src/lib/fds/aiProposalPaths.ts`'s allowlist-gated accept path).
- A second scenario mode where the AI can author much more open-ended raw
  input text, still never trusted directly — parsed, allowlist/policy
  checked, and **re-serialized by the application's own writer** before it
  ever reaches the solver (`calculations/fds/eie_fds/fds_namelist.py`,
  `raw_validation.py`).
- A "Fix with AI" loop that takes real validation errors (or a real solver
  failure's error code/log tail) and asks the AI to propose a correction,
  reusing the exact same request/response shapes and review UI as a fresh
  draft (`src/app/api/fds/ai/case-draft-raw/route.ts`,
  `src/app/api/fds/jobs/[id]/diagnose/route.ts`).
- A hard rule, enforced in code: every AI-proposed value is
  `AI_SUGGESTED_UNCONFIRMED` until a human explicitly accepts it (which
  demotes it to `ASSUMED_USER_APPROVED`), and anything still
  `AI_SUGGESTED_UNCONFIRMED` and `requiredForRun` blocks the job from ever
  being queued (`calculations/fds/eie_fds/validation.py:280-282`, mirrored in
  `src/lib/fds/serverValidation.ts`).
- A deterministic re-validation step server-side (never trust the browser's
  own check) and, for the job-queue path, a second re-validation by the
  worker itself right before execution.

**The goal of this phase is not to rebuild these 13 modules as async jobs
like FDS-CFD** — they're fast, synchronous, single-shot calculations and
should stay that way; there is no long-running solver process to manage.
The goal is to bring the *AI-assistance and safety-architecture pattern*
across: natural-language input drafting, a constrained AI-proposal review
step, and a diagnose-and-fix loop for a bad result — implemented in a way
that fits the synchronous request/response shape these modules actually
have.

## 2. Non-negotiable principles (carried over from FDS-CFD, don't relitigate these)

1. **The AI never writes a result directly.** It proposes structured field
   values against each module's own `input_schema()`; a deterministic
   Python `validate()` call (already exists per-module) is the sole
   authority on whether an input is acceptable, called server-side, not
   trusted from the browser.
2. **Provenance is real, not decorative.** Every AI-touched field needs a
   status (`AI_SUGGESTED_UNCONFIRMED` → `ASSUMED_USER_APPROVED` on explicit
   accept), and a required field that's still unconfirmed must hard-block
   submission. Port `src/lib/fds/contracts.ts`'s `ProvenanceStatus` union and
   the demotion logic in `src/lib/fds/aiProposalPaths.ts` rather than
   reinventing it — the shape is intentionally the same across whatever
   modules adopt this.
3. **The AI cannot self-certify a trusted source.** It can't label its own
   guess `CONTROLLED_DATABASE`/`CALCULATED` and have that stick — only
   real application code (an actual lookup) may set those; an AI claim of
   either is demoted to `ASSUMED_USER_APPROVED` on accept, exactly as
   `aiProposalPaths.ts::acceptedProvenanceStatus` already does.
4. **Every claim of "done" needs a real end-to-end run**, not just green
   unit tests — actually submit a real natural-language description through
   the real running app, actually accept/load the AI's proposal, actually
   run the calculation, and look at the real result. This project's entire
   track record (see `docs/fds/REV_B_CHANGELOG.md`) is bugs found by doing
   exactly this that unit tests alone would have missed (a camelCase/
   snake_case mismatch, a Windows MAX_PATH crash, a stale-worker race, an
   OpenAI strict-schema `required` omission — none of these were caught by
   tests).
5. **Ask before big architecture decisions**, the same way this project's
   earlier sessions did (structured-vs-raw scenario authoring, migration
   strategy, etc.) — present the tradeoff and a recommendation, don't just
   pick one silently for something this consequential.

## 3. Concrete workstreams

Treat these as a menu, not a mandatory checklist to execute end-to-end in
one pass — scope a plan with the user before writing code, per your own
planning process. Prioritization is explicitly the user's call, not yours to
assume.

### 3.1 A shared AI-assistance layer, not 13 copies of `aiProvider.ts`

`src/lib/fds/aiProvider.ts` is FDS-specific (its schemas are the FDS
scenario shape). Before writing anything, decide and confirm with the user:
should there be one generic `EngineeringAiProvider`-style abstraction
parameterized by each module's `input_schema()` (auto-derive the JSON
schema/prompt from the schema each module already declares), or a
per-module provider file mirroring FDS's approach? The former is more work
up front and less duplication; the latter is what this codebase has
precedent for. Either way, reuse `src/lib/openai.ts`'s existing OpenAI
client conventions (`OPENAI_API_KEY`, `responses.create`, strict
`json_schema` mode) — and reuse the **exact fix already shipped** for the
strict-mode "every property must be in `required`; model optional fields as
nullable" gotcha (`aiProvider.ts`'s `sourceId` handling is the template).

### 3.2 Natural-language input drafting, per module

For each module you take on: read its `input_schema()` (this is already a
structured field-list description — it's the natural starting point for an
AI system prompt describing what it may propose), write a system prompt
analogous to `FDS_CASE_SYSTEM_RULES` naming that module's specific
domain constraints (what fields must never be silently invented — e.g. for
`pool-fire`, don't invent `material_id`/burning-rate-model choices; for
`qra`, don't invent risk-acceptance criteria), and wire a
`draftFdsCase`-equivalent endpoint returning `{ assistantMessage,
fieldProposals, questions, assumptions, warnings }` against that module's
schema. The review/accept UI pattern in `FdsCaseWorkspace.tsx` (proposal
list with per-field Accept buttons, provenance recorded on accept) is
reusable almost verbatim — it's not FDS-specific in its logic, only in its
current wiring.

### 3.3 Diagnose-and-fix for a failed/wrong result

Not every one of these 13 modules can meaningfully "fail" the way an FDS
solver run can crash mid-execution — most either succeed or reject the
input outright via `validate()`. But `execute()` can still throw, or
produce a result the user says looks wrong. Decide per-module whether a
diagnose flow is worth building (likely yes for the more complex ones —
`qra`, `monte-carlo`, `fire-explosion-study`; possibly not worth it for
simple ones), and if you build it, reuse the pattern from
`src/app/api/fds/jobs/[id]/diagnose/route.ts`: feed the AI the real error
and the actual input that produced it, get back the same
draft/proposal shape a fresh draft would return, load it into the same
review UI.

### 3.4 Case history / persistence: already resolved, use the live path

Confirmed by reading the actual route code (don't re-litigate this): the
generic `/api/calculations/run` endpoint
(`src/app/api/calculations/run/route.ts`) already calls
`saveCalculationCaseRun` from `src/lib/calculations/case-db.ts` — a real
Prisma-backed Project/Case/Run hierarchy (`CalculationProject`,
`CalculationCase`, generic across `moduleKey`/`moduleSlug`, not
FDS-specific) — for every module already. `src/lib/calculations/store.ts`
(flat JSON files under `storage/calculations/<runId>.json`) is legacy: only
two places still reference it (`case-db.ts`, only to reuse
`getCalculationStoreDir()` for an unrelated file-upload path, and
`src/app/calculations/page.tsx`'s dashboard, which labels that section
"Older loose JSON files. New saves go through the project, case, and run
store."). So the reason only `jet-fire` (5 cases) and `fds-cfd` (4 cases)
have real `CalculationCase` rows in the local database today is simply that
nobody has exercised the other 11 modules for real yet — not a persistence
fork you need to resolve. Build case-history/AI-assistance work against
`case-db.ts` directly; no audit needed here.

### 3.5 Don't lose the existing safety rail: students vs. trainers

`AGENTS.md` (read it) and `src/lib/fds/access.ts`'s own comments establish
that not every module is open to every role today — e.g. `fds-cfd` is deliberately
trainer/admin-only, and the catalogue may show a module to students without
letting them open it. Check each module's current access rule
(`src/lib/calculations/access.ts`) before assuming AI-assistance should be
exposed the same way everywhere.

## 4. What "done" looks like for one module

Not "the code compiles and tests pass." For each module you bring up to
this standard, before reporting it complete:

1. Real natural-language description → real AI draft → real accept flow →
   real `validate()` call → real `execute()` call, all through the actual
   running app (browser or direct HTTP against the real dev/prod server),
   not a mocked provider.
2. The provenance/require-confirmation gate actually blocks submission when
   you leave a required AI-suggested field unconfirmed — prove it by trying
   to submit without accepting, and watching it get rejected.
3. Whatever case-history mechanism you decided is authoritative (3.4) is
   the one actually written to, and the result is visible back in the UI
   after a real page reload — not just returned in the initial response.
4. Unit tests for the new prompt/schema-building code (the strict-mode
   nullable-field gotcha most of all), and — if a diagnose flow was
   built — a test that a real bad input actually reaches it.
5. `docs/calculations/` (create this directory if you build anything
   documentation-worthy) gets an honest limitations note for that module,
   matching the tone of `docs/fds/KNOWN_LIMITATIONS_AND_TODOS.md` — what's
   scoped out, what's untested, what's a known gap. Do not write a
   completion doc that overstates what was actually verified.

## 5. Explicit non-goals for this phase

- Do not turn any of these 13 modules into async job queues. They're fast;
  keep them synchronous.
- Do not modify `fds-cfd` as part of this work unless a shared abstraction
  (3.1) genuinely requires touching `aiProvider.ts`'s exported types — and
  if so, treat that as a deliberate, called-out refactor, not a side effect.
- Do not fabricate module-specific domain knowledge (burning-rate models,
  risk-acceptance criteria, evacuation-time methodologies, etc.) into a
  system prompt without a citation to how that module's own Python code
  already computes it — the system prompt should describe what the AI may
  propose and what it must never invent, grounded in the actual
  `input_schema()`/`execute()` logic, not general fire-engineering
  knowledge you happen to already have.

## 6. Where to start

Ask the user which module(s) to prioritize and which open question from
section 3.1 they want resolved first — do not assume "all 13" or pick the
shared-vs-per-module abstraction question yourself. Then scope a concrete
plan for just that module (or the shared layer, if that's the answer)
before writing code.
