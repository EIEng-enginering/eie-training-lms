# Consequence Modelling Engine — Architecture Proposal (Phase 1B)

Status: **proposal, not yet implemented.** Grounded entirely in
`EXISTING_MODULE_AUDIT.md` (read that first — every claim about current
behavior here is sourced from it, not re-derived). This document defines
the engine/orchestration abstraction, canonical units, shared result
contract, scenario contract, module mapping, provenance, versioning, and
error-state design for Phase 1 (release-flow → gas-dispersion → jet-fire),
and flags the decisions that need your confirmation before any code is
written, per the development prompt's own instruction to present major
architecture decisions with Decision/Options/Recommendation before
implementing them.

## The headline finding: Phase 1 may need zero physics-code changes

The audit found that `release-flow-rates`, `gas-dispersion-screening`, and
`jet-fire-radiation` already declare exactly the input/output fields the
first chain needs, with matching units:

- `release-flow-rates` outputs `mass_flow_kg_s` (kg/s).
- `gas-dispersion-screening` requires `mass_rate_kg_s` (kg/s) as a plain
  user-entered input today — there is nothing to change to make it accept
  an *upstream-supplied* kg/s value instead; it's the same field.
- `jet-fire-radiation` already has a `mass_flow_source="entered_mass_flow"`
  path that takes `mass_flow_kg_s` (kg/s) directly, bypassing its own
  internal (hardcoded-methane) screening-orifice estimate entirely.

No unit conversion is needed for this chain (kg/s → kg/s → kg/s
throughout), and none of the three modules' own source code needs to
change to participate — the orchestrator only needs to call them with the
right values in the right fields. This is deliberate: it means Phase 1 can
prove the whole architecture (engine abstraction, provenance, persistence,
error states) while touching **zero validated physics equations**, which
is exactly what development prompt §32/§51 asks for ("do not rewrite
validated engineering equations merely to make code look more
consistent"). Everything new lives in new files.

## 1. Engine abstraction: one authoritative execution path

**Decision: add `run_engine()` inside the existing Python registry module,
and make `run_module.py`'s `run` command call it — not the other way
round.**

New file `calculations/app/calculations/engine.py`:

```python
def run_engine(
    module_key: str,
    payload: dict,
    *,
    actor_name: str,
    node_id: str | None = None,   # set by the orchestrator; None for a standalone run
) -> EngineeringCalculationResult:
    module = get_module_runner(module_key)      # reuses registry.py, unchanged
    validated = module.validate(payload)          # same contract every module already implements
    raw_result = module.execute(validated, actor_name=actor_name)
    return EngineeringCalculationResult.wrap(
        module_key=module_key,
        module_version=module.version,
        inputs=payload,
        normalized_inputs=validated,
        outputs=raw_result,             # the module's own bespoke shape, untouched
        node_id=node_id,
    )
```

`run_module.py`'s `run` command (currently ~line 111-135) is refactored to
call `run_engine()` and adapt its return value to the exact same stdout
JSON envelope it emits today — **the CLI's external contract (stdin/stdout
shape, exit codes) does not change**, so `runner.ts`, `preflight.py`, and
every existing caller keep working unmodified. This satisfies development
prompt §6 (no HTTP-internally, one authoritative path) using the pattern
`qra_module.py` already proves works (in-process instantiate-and-call) —
just formalized as a real function instead of ad-hoc
`SomeModule().execute(...)` calls scattered across `qra_module.py` and
`fire_explosion_study_module.py`.

**Why not fix `qra_module.py`'s existing bypasses in this phase?**
`_estimate_source_term()` instantiating `ScreeningThermo`/`FlowCalculator`
directly instead of going through `ReleaseFlowRatesModule`, and
`fire_explosion_study_module.py` depending on `qra_module`'s private
underscore functions, are real problems the audit found — but neither is
in the Phase 1 critical path (release-flow → gas-dispersion → jet-fire),
and touching `qra_module.py` risks the QRA pipeline for a phase whose
stated goal is "architectural proof, not claiming every phenomenon is
complete" (§11). **Recommendation: leave both as documented, tracked
follow-up work in `KNOWN_LIMITATIONS_AND_TODOS.md`, not part of Phase 1.**
Confirm you agree before I proceed, since deferring a known duplication is
itself a judgment call worth your sign-off.

## 2. Shared result contract

Adopting the shape from the development prompt near-verbatim (it's
correct), as a frozen dataclass in `engine.py`:

```python
@dataclass(frozen=True)
class EngineeringCalculationResult:
    module_key: str
    module_version: str
    inputs: dict                # exactly what the caller passed in
    normalized_inputs: dict      # post-validate() shape
    outputs: dict                # the module's own execute() return value, untouched
    warnings: list[str]          # best-effort extracted from outputs["warning"|"warnings"] if present
    assumptions: list[str]       # best-effort extracted from outputs["assumptions"] if present
    validity: dict                # {"applicable": bool, "reason": str|None} -- see §7 (error states)
    provenance: dict              # populated by the ORCHESTRATOR, not by run_engine() itself -- see §5
    metadata: dict                # {"timestamp": iso8601, "actor": str, "node_id": str|None}
```

Because the audit found **two genuinely different existing output shapes**
(the 3-module "standard envelope" vs. pool-fire/smoke's flat dict vs. every
other module's bespoke shape), `outputs` stays exactly what each module's
`execute()` already returns — this wrapper adds a layer *around* the
existing output, it does not normalize or flatten it. That is deliberate:
normalizing 13 different bespoke shapes into one is real, separate,
higher-risk work (§32 again) and is not needed for Phase 1's three-node
chain to work or to be inspectable.

TS mirror type goes in a new `src/lib/calculations/engine.ts` (not
`case-db.ts` — keep the DB-write concerns separate from this transport
contract), field-for-field, checked by a contract test that fails if a
field is added to one side and not the other (mirrors how
`src/lib/fds/scenarioSchema.parity.test.ts` already keeps the FDS TS/Python
shapes in sync — same pattern, new pair of files).

## 3. Canonical units (scoped to what Phase 1 actually needs)

The development prompt's §8/§9 ask for a full canonical variable
dictionary across the whole catalogue eventually. Building that now for
all 13 modules is over-scoping Phase 1 (most of those modules' variables
aren't touching each other yet). **Proposal: start the dictionary with
only the variables that actually cross a module boundary in Phase 1**,
recorded in `calculations/app/calculations/consequence/units.py` as a
small table, extended only when a new chain is added:

| canonical name | SI unit | source module fields (confirmed by audit) |
|---|---|---|
| `massFlowRate` | kg/s | `release-flow-rates.mass_flow_kg_s` → `gas-dispersion-screening.mass_rate_kg_s`, `jet-fire-radiation.mass_flow_kg_s` |
| `pressure` | Pa (abs) | `release-flow-rates.P1_bar_a`/`P2_bar_a` (bar(a) — convert ×1e5 for storage, not needed cross-module in Phase 1 since nothing downstream consumes pressure yet) |
| `windSpeed` | m/s | already m/s in both `gas-dispersion-screening.wind_speed_m_s` and `jet-fire-radiation.wind_speed_m_s` — not currently mapped between them (each is user-entered independently); flag as a **second** integration opportunity (share one weather input across nodes) but not required for Phase 1's data-flow proof |
| `holeDiameter` | m | `release-flow-rates.d_mm` (mm, module-internal only, not crossing a boundary in Phase 1) |

No conversion function is needed for the actual Phase 1 data flow (kg/s
throughout, confirmed above) — the units table exists so the *next*
integration (wiring shared weather across dispersion and jet-fire, or a
pressure/temperature handoff into a future two-phase release node) has
somewhere to register its canonical unit rather than each future node
picking one ad hoc.

## 4. Scenario contract — `ConsequenceScenario`

Full set of top-level section *names* from development prompt §7, defined
now as optional/mostly-empty typed sections (so a later phase adding a new
outcome type is additive, not a breaking schema change — §30), but only
`scenarioIdentity`, `material`, `release`, `meteorology`, and
`calculationSettings` are actually populated/consumed in Phase 1:

```python
@dataclass
class ConsequenceScenario:
    scenario_identity: ScenarioIdentity              # title, description, case reference
    facility: FacilitySection | None = None           # unused in Phase 1
    equipment: EquipmentSection | None = None          # unused in Phase 1
    material: MaterialSection                          # fuel/composition -- feeds release-flow-rates
    release: ReleaseSection                             # feeds release-flow-rates' mode-specific fields
    meteorology: MeteorologySection                     # wind_speed_m_s, stability_class -- feeds gas-dispersion & jet-fire
    ignition: IgnitionSection | None = None             # unused in Phase 1 -- see §6 branching note below
    population: PopulationSection | None = None         # unused in Phase 1
    calculation_settings: CalculationSettingsSection     # which nodes to run, thresholds
    # ... remaining §7 sections declared as None-typed placeholders, not implemented
```

This is a plain dataclass tree stored as one `Json` payload — see §5,
there is no new Prisma model for it.

## 5. Persistence: extend Case/Run, add zero new tables

**This is the most consequential decision in this document — confirm it
explicitly.**

**Decision: the Consequence Scenario orchestrator is registered as a
14th `CalculationModule`**, exactly like the existing 13, not a new
subsystem:

```python
class ConsequenceScenarioModule(CalculationModule):
    key = "consequence-scenario"
    version = "v0.1.0"
    def input_schema(self): ...      # describes the ConsequenceScenario shape
    def validate(self, payload): ...  # structural checks + per-node applicability (§7 below)
    def execute(self, payload, *, actor_name):
        # walks the 2-edge chain (release-flow -> gas-dispersion -> jet-fire),
        # calling run_engine() for each applicable node, building the
        # node/edge result list, never calling run_module.py or HTTP.
        ...
    def export_context(self, result): ...
```

Registered in `registry.py`'s `REGISTERED_MODULE_SPECS`, added to
`catalog.ts`'s `calculationModules` (new slug — proposed `consequence`,
confirm you're happy with that URL segment), added to
`preflight.py`'s `EXPECTED_MODULE_KEYS`.

**Why this, over a bespoke new subsystem:** it means Phase 1 needs **zero**
new Prisma tables, **zero** new API routes, and **zero** new persistence
code — `saveCalculationCaseRun` already accepts arbitrary `inputs`/`output`
JSON, `CalculationCase.moduleSlug="consequence"` groups scenario cases the
same way `moduleSlug="jet-fire"` already groups jet-fire cases today, and
the existing case-history UI, workflow-status field, and role-access gate
all work immediately with no new code. This is the literal reading of
development prompt §43 ("first establish whether current Case/Run metadata
and JSON result fields can support the first integration phase cleanly")
— the audit's answer is **yes**, they can, because both are already `Json`
columns.

`outputPayload` for a `consequence` run stores:

```json
{
  "nodes": [
    {"nodeId": "release", "moduleKey": "release-flow-rates", "moduleVersion": "v1.0.0", "status": "COMPLETE", "result": { /* exact standalone-shaped EngineeringCalculationResult */ }},
    {"nodeId": "dispersion", "moduleKey": "gas-dispersion-screening", "moduleVersion": "v1.0.0", "status": "COMPLETE", "result": {...}},
    {"nodeId": "jetFire", "moduleKey": "jet-fire-radiation", "moduleVersion": "v1.0.0", "status": "COMPLETE", "result": {...}},
    {"nodeId": "poolFire", "moduleKey": "pool-fire-thermal-radiation", "status": "NOT_APPLICABLE", "reason": "no pool-forming release path in this scenario"},
    {"nodeId": "vce", "moduleKey": null, "status": "NOT_IMPLEMENTED", "reason": "no VCE model registered yet"}
  ],
  "summary": { "dominantOutcome": "JET_FIRE", "warnings": [...] }
}
```

Each node's `result` is the **exact same shape** a standalone run of that
module produces — satisfying development prompt §24 ("open the underlying
calculation... prefer reusing the existing calculation case/run system") —
the existing per-module result renderer can be reused to display a node
in-place, no new renderer needed for Phase 1.

**Access**: propose gating the new `consequence` slug the same way
`fds-cfd` is gated (trainer/admin/super-admin only, not student — the
existing `STUDENT_CALCULATION_SLUGS` allowlist in `roles.ts` already
defaults to deny-by-omission, so this requires no code change, just
confirm you agree it should stay off the student allowlist).

## 6. Module input/output mapping (the 2 Phase-1 edges)

New file `calculations/app/calculations/consequence/mappings.py`, a plain
list, not a generic query language (§12: "typed, testable, explicit"):

```python
@dataclass(frozen=True)
class VariableMapping:
    from_module: str
    from_path: str          # dotted path into the upstream EngineeringCalculationResult.outputs
    to_module: str
    to_path: str             # dotted path to set in the downstream module's payload
    canonical_unit: str      # from units.py's table

CHAIN_MAPPINGS = (
    VariableMapping("release-flow-rates", "module_result.outputs.mass_flow_kg_s",
                     "gas-dispersion-screening", "mass_rate_kg_s", "massFlowRate"),
    VariableMapping("release-flow-rates", "module_result.outputs.mass_flow_kg_s",
                     "jet-fire-radiation", "mass_flow_kg_s", "massFlowRate"),
)
```

Each mapping is independently unit-testable (given a fixed upstream
result, assert the exact downstream payload value) — this is what makes
§34's acceptance test ("standalone and integrated calls use the same
engine") checkable in CI, not just by manual inspection.

## 7. Provenance and error states

Provenance on a mapped-in value, per development prompt §20's exact
example:

```json
"mass_rate_kg_s": {
  "value": 7.24,
  "unit": "kg/s",
  "provenance": {"type": "CALCULATED", "module": "release-flow-rates", "nodeId": "release", "outputPath": "module_result.outputs.mass_flow_kg_s"}
}
```

`type: "CALCULATED"` here is set by the orchestrator's own trusted code
(it just ran that module), matching the existing FDS-CFD rule that only
application code — never the AI, and here not even a downstream module —
may assign `CALCULATED`/`CONTROLLED_DATABASE`. A human-entered scenario
field (e.g. wind speed) instead carries `{"type": "USER_SUPPLIED"}`. AI
involvement in scenario construction (§21/§22, deferred — no AI work is
in scope for Phase 1) would carry `AI_SUGGESTED_UNCONFIRMED` exactly like
every other AI-touched field in this codebase already does.

Per-node status enum (§28), stored per node in `outputPayload.nodes[]`:
`COMPLETE`, `FAILED`, `BLOCKED` (an upstream dependency failed), `
NOT_APPLICABLE` (scenario doesn't call for this node — e.g. no pool
formation), `NOT_IMPLEMENTED` (no model registered at all — VCE, toxic,
BLEVE, etc., per the audit's "not modelled anywhere yet" list). A `FAILED`
node does not raise out of `ConsequenceScenarioModule.execute()` — the
orchestrator catches per-node exceptions, records `FAILED` with the
error detail, and continues to whatever nodes don't depend on the failed
one, satisfying §28's explicit requirement.

`validity.applicable` (the `EngineeringCalculationResult` field from §2):
Phase 1's three modules have **no existing explicit applicability-range
signal** in their `validate()` methods (confirmed by the audit — the real
range checks that exist, e.g. pool-fire's 200 m diameter cap, live inline
in helper functions, not exposed as a queryable "is this applicable"
check). For Phase 1, `run_engine()` sets `validity.applicable=false` only
when `validate()`/`execute()` raises — it cannot yet detect "ran
successfully but outside the correlation's real physical range" for these
three modules, because that information doesn't exist in a checkable form
yet. **This is a real, honest limitation to carry into
`KNOWN_LIMITATIONS_AND_TODOS.md`, not something Phase 1 can silently
paper over.**

## 8. Versioning and reproducibility

`EngineeringCalculationResult.module_version` is read straight from
`module.version` (already a plain string on every module) — no semver
parsing/comparison is attempted, because the audit found 2 of 13 modules
(`pool-fire`, `smoke`) use a non-semver `"1.0-screening"` string. A
`consequence` scenario run's `outputPayload` freezes each node's
`moduleVersion` string as-observed at run time (§26) — reproducibility
means "the stored string still matches", not "the stored string still
parses as the same semver".

## 9. What Phase 1 does **not** build (explicit, matching §51)

- No DAG/graph execution framework — the 2-edge chain is hand-wired in
  `ConsequenceScenarioModule.execute()`. `VariableMapping` and per-node
  status are typed and centralized (§30's "avoid if/else spaghetti"
  concern is addressed structurally) but there is no generic graph
  traversal engine yet — not needed for 2 edges, and building one now
  would be speculative for phenomena that don't exist as modules yet.
- No branching/ignition-probability model (§14/§15) — Phase 1's scenario
  either has a release that disperses/burns or it doesn't; no immediate-
  vs-delayed-ignition branch logic.
- No frequency ledger, no receptor model, no geospatial contours, no event
  tree — all explicitly deferred per §51's non-goals list.
- No new UI beyond what's needed to prove the chain runs and is
  inspectable (§23's "Integrated Consequence Analysis" workspace is a
  later phase; Phase 1's acceptance test in §48 can be satisfied via the
  existing generic calculation-run UI plus direct API/test verification,
  not a bespoke new page).

## 10. Decisions requiring your explicit confirmation before I write code

| # | Decision | Recommendation |
|---|---|---|
| 1 | `run_engine()` lives inside `calculations/app/calculations/engine.py`; `run_module.py`'s `run` command is refactored to call it, external CLI contract unchanged | Proceed as described |
| 2 | Do not fix `qra_module.py`'s release-flow bypass or `fire_explosion_study_module.py`'s private-function coupling in this phase | Defer, document in KNOWN_LIMITATIONS |
| 3 | Orchestrator is a 14th registered `CalculationModule` (`consequence-scenario`), reusing Case/Run persistence, not a new subsystem | Proceed as described |
| 4 | New URL slug: `consequence` | Confirm the name, or propose another |
| 5 | Access: trainer/admin/super-admin only, same as `fds-cfd`, not student-accessible | Confirm |
| 6 | No new Prisma tables/migrations in Phase 1 | Proceed as described |
| 7 | No physics-code changes to `release_flow_rates.py`/`gas_dispersion_screening.py`/`jet_fire_radiation.py` | Proceed as described |

Once you've confirmed or amended these, Phase 1C (the `run_engine()`
implementation) is the next concrete step.
