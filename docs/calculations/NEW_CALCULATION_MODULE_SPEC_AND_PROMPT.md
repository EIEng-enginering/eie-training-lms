# Specification Prompt: Adding a New Calculation Module

**Purpose of this document**: a self-contained prompt, meant to be pasted into
a fresh AI session (ChatGPT, Claude, or an AI coding assistant) together with
the `eie_calculation_program.zip` bundle, to design and/or implement a brand
new calculation module that plugs into this codebase's existing calculation
platform. It is written the way `CALCULATION_MODULES_DEVELOPMENT_SPEC_PROMPT.md`
in this same directory was written -- as a brief for an AI that has not seen
this conversation and needs enough real, cited context to make good decisions,
not a step-by-step script to execute blindly.

Copy everything below this line into a new session, then fill in **Section 0**
with what the new module actually is before asking for a design or code.

---

## 0. Fill this in first -- what is the new module?

Before anything else, answer these questions (the rest of this prompt is
useless without them):

- **Domain / purpose**: what hazard or engineering question does this module
  answer? (e.g. "BLEVE consequence screening", "toxic gas dispersion and
  dose-effect", "flash-fire footprint", "VCE overpressure screening" -- note
  several of these are explicitly *not modelled anywhere in this codebase
  yet*, see section 5 below, so this may be filling a real, already-identified
  gap).
- **Inputs**: what does an engineer need to supply? (material properties,
  release conditions, geometry, meteorology, equipment data...)
- **Outputs**: what does the module need to report? (a screening distance, a
  probability, a risk contour, a time series...)
- **Methodology / basis**: what published standard, correlation, or method is
  this based on? Name it explicitly (e.g. "TNO Yellow Book", "API 521", "CCPS
  Guidelines for Consequence Analysis", a specific paper). **Do not invent a
  correlation or fabricate a methodology** -- if you (the AI) don't have a
  citable basis for a calculation, say so and stop, the same discipline this
  codebase already holds itself to (see section 5.4).
- **Does it stand alone, or does it need another module's output as an
  input?** (e.g. "needs release-flow-rates' mass flow rate", "needs QRA's
  event-tree/scenario structure", "needs gas-dispersion's downwind
  concentration contour"). This determines whether you're building a
  standalone leaf module (section 3) or an orchestrating module (section 4).
- **Who should be able to use it?** Student-visible, or trainer/admin-only by
  default (section 3.5)?

## 1. What you're picking up

This is the EIE Training LMS -- a Next.js 16 / TypeScript / Prisma /
PostgreSQL app with a `calculations` sub-area offering engineers a catalogue
of fire, explosion, dispersion, and process-safety screening tools. As of this
writing there are 14 registered calculation modules (see
`calculations/app/calculations/registry.py`) plus a separate, much larger
async FDS-CFD subsystem (`docs/fds/ARCHITECTURE.md`) that is architecturally
different (job queue, real solver process) and **not the pattern to follow
here** -- every module described in this document is a fast, synchronous,
single-shot calculation, and a new module should stay that way unless you
have an explicit reason (and the user's explicit sign-off) to do otherwise.

The zip you were given alongside this prompt contains the real, current
source for every layer described below:

```
calculations/app/calculations/      Python: the module framework + every registered module
calculations/tests/                 Python: this codebase's test conventions, per module
calculations/run_module.py          Python: standalone CLI entry point (same code path as the web app)
src/lib/calculations/               TypeScript: catalog, access/roles, persistence, per-module AI providers
src/components/calculations/        TypeScript: manual-entry forms and result workspaces, one pair per module
src/app/api/calculations/           TypeScript: the (mostly generic) API routes every module runs through
docs/calculations/                  This document and its sibling AI-assistance spec
docs/consequence/                   The architecture/audit/limitations docs for the one existing
                                     cross-module orchestrator (ConsequenceScenarioModule) and QRA
prisma/schema.prisma                The full DB schema, including CalculationProject/Case/Run
```

Read the real files, not just this summary -- this document cites exact
paths and line-level facts so you can verify everything yourself rather than
trusting a paraphrase.

## 2. The module contract (every module, no exceptions)

`calculations/app/calculations/base.py` defines the one interface every
calculation module implements:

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

- `key` is the stable machine identifier used everywhere (registry, TS
  catalog, access rules, result-workspace routing) -- pick it once, don't
  rename it later without grepping every reference.
- `input_schema()` returns a structured field-list description (name, label,
  type, required, default, help_text, and for `json`-typed fields, a nested
  default object) -- this is what both the generic auto-built form and any
  AI-assistance layer (section 6) derive their shape from. Look at
  `release_flow_rates.py` or `pool_fire_thermal_radiation.py` for a compact
  worked example, and `qra_module.py` for a large one.
- `validate(payload)` is the **sole authority** on whether an input is
  acceptable -- called server-side, never trusted from the browser alone.
  Every existing module's `execute()` already calls its own `validate()`
  internally (confirmed for all registered modules --
  `docs/consequence/EXISTING_MODULE_AUDIT.md`), which is why
  `engine.run_engine()` (section 4) calls `execute()` directly rather than
  `validate()` then `execute()` as two separate steps -- follow that same
  convention in a new module rather than inventing a different call order.
- `execute(payload, actor_name=...)` does the actual calculation and returns
  a plain `dict` -- there is **no shared output schema** across the 14
  existing modules (`docs/consequence/ARCHITECTURE.md` section 2 explains
  why: normalizing 14 bespoke output shapes into one was explicitly scoped
  out as separate, higher-risk work). Your new module's output dict can be
  whatever shape makes sense for its domain; a result-workspace UI component
  (section 3.3) is what turns it into something readable. If your `execute()`
  returns a top-level `warning`/`warnings` or `assumptions` key, `run_engine()`
  automatically lifts it into the shared result envelope's `warnings`/
  `assumptions` lists (`engine.py`'s `_extract_list` helper) -- useful for
  the honest-limitations discipline in section 5.4.
- `export_context(result)` returns whatever a PDF/report export needs from a
  completed result -- look at an existing module's implementation for the
  expected shape before inventing your own.

## 3. Registering a standalone module (the common case)

If your new module does not need another module's output as an input, this
is the whole checklist. (If it does, read section 4 first, then come back
here -- an orchestrating module still needs all of this too.)

### 3.1 Python: write the module, register it

1. Create `calculations/app/calculations/<your_module>.py` implementing
   `CalculationModule`. Reuse shared helpers rather than duplicating physics:
   `calculations/app/calculations/consequence/screening_kernels.py` already
   has source-term/discharge helpers used by `qra_module.py`,
   `fire_explosion_study_module.py`, and the orchestrator; check it before
   writing a new implementation of something it might already do.
2. Add one line to `REGISTERED_MODULE_SPECS` in
   `calculations/app/calculations/registry.py`:
   `("app.calculations.your_module", "YourModuleClass")`. This is the entire
   Python-side registration -- `MODULE_REGISTRY` is built by iterating this
   tuple at import time (`registry.py:44-47`).
3. Write tests under `calculations/tests/` following this codebase's existing
   per-module convention -- see any `test_<module>.py` file for the pattern
   (instantiate the module directly, or use `run_engine()` for an
   orchestration-flavoured test).

### 3.2 TypeScript: add the catalog entry

Add one entry to the `calculationModules` array in
`src/lib/calculations/catalog.ts`:

```ts
{
  slug: "your-module",         // used in the URL: /calculations/your-module
  key: "your-module-key",      // MUST exactly match the Python module's `key`
  label: "Short Nav Label",
  title: "Full Title",
  description: "One sentence, shown on the catalogue card.",
  demoInputs: { /* optional -- a pre-filled example payload for a "load demo" button */ },
},
```

That's it for the catalog -- `getCalculationModule`/`getCalculationModuleByKey`
(same file) and `calculationNavItems()` all derive from this one array.

### 3.3 TypeScript: the UI (manual form + result workspace)

You get a working page for free with **zero additional UI code**: the
generic auto-built form (driven straight off `input_schema()`) and
`GenericResultWorkspace` (`src/components/calculations/resultWorkspace.tsx`,
around line 1063) render any registered module by default. Ship the generic
path first, verify it works end-to-end in the real running app, and only
then decide whether a bespoke UI is worth building.

If you do want a bespoke UI (worth it for anything with a plot, a
multi-section form, or domain-specific review workflow -- every module more
complex than a handful of scalar fields has one):

- **Manual form**: create `src/components/calculations/YourModuleManualForm.tsx`
  following an existing one's shape (`props: { schema, values, onChange }`,
  optionally `onRunModel`/`running`/`runError` if you want the run button
  inside the form rather than the shared workbench chrome -- compare
  `JetFireManualForm.tsx`, which takes the run-button props, against
  `QRAManualForm.tsx`, which doesn't). Wire it into
  `src/components/calculations/CalculationWorkbench.tsx`: import it, and add
  a `module.key === "your-module-key"` gated render (see the existing
  `!loading && module.key === "qra"` line for the exact pattern).
- **Result workspace**: create `src/components/calculations/YourModuleResultWorkspace.tsx`
  (`props: { caseRecord }`), and add a `caseRecord.module.key === "your-module-key"`
  branch to `ResultWorkspace()` in
  `src/components/calculations/resultWorkspace.tsx` (around line 2331 --
  follow the exact same `if (...) { return <YourModuleResultWorkspace .../> }`
  pattern every other module uses there, placed before the final
  `GenericResultWorkspace` fallback).
- For a real plotted result (contour, transect, radiation footprint), don't
  reach for a charting library -- every existing plot in this codebase is a
  hand-built SVG component using shared `tickStep`/`ticksFor`/`finite`
  helpers and `.engineering-plot`/`.plot-axis-*` CSS classes (see
  `PoolFireContourPlot.tsx`, `JetFireContourPlot.tsx`, and the most recently
  added `QRARiskContourPlot.tsx` for three closely related worked examples).

### 3.4 API routes: usually nothing to add

`src/app/api/calculations/run/route.ts`, `.../schema`, `.../cases`, and
`.../runs/[runId]` are already generic across every `moduleKey` -- they call
`run_engine()`/the Python CLI bridge and `saveCalculationCaseRun` from
`src/lib/calculations/case-db.ts` (a real Prisma-backed
`CalculationProject`/`CalculationCase`/`CalculationRun` hierarchy, generic
across modules already -- confirmed in
`CALCULATION_MODULES_DEVELOPMENT_SPEC_PROMPT.md` section 3.4, still true).
**You do not need new API routes or new persistence code for a standard
module** -- only add a route if you're building an AI-assistance layer for
it (section 6), which does need its own `POST` endpoint per assistant.

### 3.5 Access control

New modules are **trainer/admin-only by default** --
`src/lib/calculations/roles.ts`'s `canAccessCalculationModuleForRole` grants
`ADMIN`/`SUPER_ADMIN`/`TRAINER` every module automatically, but a `STUDENT`
only sees whatever is explicitly listed in `STUDENT_CALCULATION_SLUGS`/
`STUDENT_CALCULATION_KEYS` (today, only `jet-fire`). Decide deliberately
whether your new module should be student-visible, and if so add both the
slug and the key to those two arrays -- don't assume either default.

## 4. Interfacing with other modules (orchestration)

If your new module needs another module's output as one of its own inputs
(e.g. a release rate feeding a dispersion or fire model, a dispersion
footprint feeding a toxic-effect model), **do not duplicate that other
module's physics**. The one existing precedent for chaining modules together
is `calculations/app/calculations/consequence_scenario_module.py`
(`ConsequenceScenarioModule`, registered as an ordinary `CalculationModule`
like any other -- it gets the same catalog/persistence/access support for
free). Its pattern, concretely:

1. **Every sub-call goes through `engine.run_engine(module_key, payload,
   actor_name=..., node_id=..., provenance=...)`** -- the exact same function
   a standalone run of that module goes through via `run_module.py`'s `run`
   command, so an orchestrated call and a standalone call of the same
   sub-module are provably running identical code
   (`consequence_scenario_module.py:22-27`). Never import another module's
   internals directly and call private functions -- always go through
   `run_engine()` against its public `key`.
2. **Build each sub-module's starting payload with `engine.schema_defaults(module)`**,
   then layer your own overrides on top
   (`consequence_scenario_module.py::_build_node_payload`, `engine.py:27-49`).
   `schema_defaults()` deep-copies each field's own declared default, so you
   never accidentally share/mutate another module's default objects across
   calls.
3. **Map a calculated upstream value onto a downstream field with
   `consequence/mappings.py`'s `apply_mapping`/`mapping_for`/`resolve_path`**,
   and record where the value came from with a provenance record like
   `_apply_mapped_value` builds (`consequence_scenario_module.py:79-110`):
   `{"type": "CALCULATED", "module": ..., "nodeId": ..., "outputPath": ...}`,
   demoted to `{"type": "ASSUMED_USER_APPROVED", ...}` if the scenario
   supplied an explicit override for the same field -- **the calculated
   value is never discarded when overridden, only shadowed** (kept in the
   provenance record's `supersedes` field), matching this codebase's general
   rule that a human override never erases the original calculation.
4. **Report what you didn't wire, don't silently skip it.** The orchestrator
   has a `NOT_IMPLEMENTED_OUTCOMES` tuple
   (`consequence_scenario_module.py:55-59`) explicitly naming outcome types
   its own development brief asked for but that have no registered model at
   all yet (flash fire, VCE, toxic dispersion) -- each one is always reported
   in the result with a clear reason, never left out. If your new module
   only wires some of the sub-calculations its domain implies, name what's
   missing the same explicit way.
5. **A sub-calculation that doesn't apply is `NOT_APPLICABLE` with a reason,
   not a validation error and not a silent guess.** The orchestrator's pool
   formation edge is liquid-phase only; a gas or flashing release reports
   `poolFire: NOT_APPLICABLE` with a stated reason rather than either
   crashing or fabricating a pool that doesn't exist
   (`consequence_scenario_module.py:14-20`).
6. **`input_schema()` for an orchestrating module should let the caller
   override any field of any sub-module it wires**, exposed as `*_overrides`
   JSON fields merged on top of that sub-module's own schema defaults (see
   `dispersion_overrides`/`jet_fire_overrides`/`pool_overrides` in
   `consequence_scenario_module.py:159-196`) -- don't re-declare every
   sub-module field individually in your own schema.

`docs/consequence/ARCHITECTURE.md`, `docs/consequence/EXISTING_MODULE_AUDIT.md`,
and `docs/consequence/POOL_FORMATION_MODEL_SCOPE.md` (all in the zip) document
this pattern's design decisions and open questions in much more depth --
read them before extending or re-deriving this pattern rather than
reinventing it.

If your new module instead needs to sit **downstream of QRA** specifically
(e.g. consuming an accepted scenario/event-tree structure), read
`docs/consequence/QRA_MODEL_AND_PLOTTING_GUIDE.md` and
`calculations/app/calculations/qra_module.py` directly first -- QRA's
internal data model (systems, inventories, event-tree branches, scenario
definitions, weather/population sets) is considerably richer than the
orchestrator's simple release-node chain, and is not itself wired through
`run_engine()` node-by-node the way `consequence_scenario_module.py` is.

## 5. Non-negotiable principles (carried over from every other phase of this project)

1. **Never fabricate a methodology, correlation, or numeric constant.** If a
   value isn't in a well-known physical constant table or a cited published
   method, it's a required user input, not a default. This applies to you
   (the AI doing the design/implementation) as much as it applies to any
   AI-assistance feature you might build into the module itself.
2. **State your basis.** Cite the standard/correlation/paper your module
   implements, in a module-level docstring, the same way every existing
   module's docstring or the `docs/consequence/` audit docs do.
3. **Provenance is real, not decorative**, if you add any AI-assistance
   layer (section 6): `AI_SUGGESTED_UNCONFIRMED` until an explicit human
   accept demotes it to `ASSUMED_USER_APPROVED`; the AI can never self-label
   its own guess `CONTROLLED_DATABASE`/`CALCULATED` -- only real application
   code (an actual lookup or calculation) may set those statuses.
4. **Say what's out of scope, explicitly, in a limitations doc** -- don't
   let a completion report overstate what was actually verified. Match the
   tone of `docs/fds/KNOWN_LIMITATIONS_AND_TODOS.md` and
   `docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md`.
5. **Every claim of "done" needs a real end-to-end run** through the actual
   running app (real browser, real login, real submitted case, real result
   on screen after a page reload) -- not just green unit tests. This
   project's track record is bugs found exactly this way that unit tests
   alone missed.
6. **Ask before big architecture decisions** -- present the tradeoff and a
   recommendation, don't just pick one silently for something consequential
   (e.g. "should this be a standalone module or wire into the
   orchestrator?", "should this get its own AI assistant?").

## 6. Optional: an AI-assistance layer for the new module

Not required for a first version -- ship the deterministic calculation and
its manual-entry form first, verify it end-to-end, then decide whether
natural-language input drafting is worth adding. If you do want one, QRA's
is the most complete worked example in this codebase today (materials,
whole-project drafting, and a structure-only event-tree/scenario assistant
that deliberately never proposes a probability):

- `src/lib/calculations/qraAiPrompts.ts` -- system-prompt constants, one per
  assistant, each explicit about what it may propose and what it must never
  invent for that specific domain.
- `src/lib/calculations/qraAiProvider.ts` -- zod response schemas (every
  optional field modelled as nullable, every property listed in `required`
  under OpenAI strict `json_schema` mode -- this exact gotcha has caused
  real bugs twice in this codebase; copy the pattern, don't rederive it), a
  `Mock*Provider` fallback for when `OPENAI_API_KEY` is unset, and a real
  `OpenAi*Provider` using the Responses API.
- `src/lib/calculations/qraProjectProposal.ts` /
  `qraEventTreeStructureProposal.ts` -- explicit field-allowlist row
  builders that turn an accepted AI proposal into a form row, with an audit
  note, never a spread of the AI's raw response object.
- `src/app/api/calculations/qra/ai/*/route.ts` -- one route per assistant,
  auth-gated the same way every other calculations API route is.
- The review UI pattern in `QRAManualForm.tsx` (a proposal list with
  per-item Accept/Reject, provenance recorded only on explicit accept) is
  reusable almost verbatim for a new module's own assistant.

`docs/calculations/CALCULATION_MODULES_DEVELOPMENT_SPEC_PROMPT.md` (this
directory) is the fuller brief for bringing AI-assistance to a module,
including the still-open question of a shared `EngineeringAiProvider`-style
abstraction versus one provider file per module -- read section 3.1 there if
you're building a second or third module's assistant and starting to feel
the duplication.

## 7. What "done" looks like for a new module

1. Registered in `registry.py` and `catalog.ts`, with a matching `key` in
   both.
2. `validate()` genuinely rejects bad input server-side; proven by trying to
   submit something invalid through the real running app, not just a unit
   test.
3. A real end-to-end run through the actual app: fill in the form (generic
   or bespoke), submit, see a real result, reload the page, see it persisted
   (via `case-db.ts` -- confirm a real `CalculationCase`/`CalculationRun` row
   exists, don't assume).
4. Python unit tests under `calculations/tests/` and, if any TypeScript logic
   was added beyond wiring (a bespoke result workspace, an AI provider), TS
   tests alongside it (`vitest`).
5. A short limitations note (section 5.4) -- what's scoped out, what's
   untested, what physical range the correlation is actually valid for.
6. If the module orchestrates other modules (section 4): confirm a
   standalone run of each sub-module still produces the exact same output as
   when it's called through your orchestration, for the same input --
   proving `run_engine()` is really the only path, not a reimplementation.
