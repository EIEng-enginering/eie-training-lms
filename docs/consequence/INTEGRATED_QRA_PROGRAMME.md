# Integrated Consequence, QRA, Risk Mapping and ChatGPT Engineering Assistant Programme

Status: **in progress. Phases 0-5 complete and verified. Phases 6-10+ not
started.** This is a living document — update it in the same commit as
the code it describes, matching the discipline established in
`KNOWN_LIMITATIONS_AND_TODOS.md` for the prior consequence-engine work.

## Source of this programme

This work is driven by a development specification package supplied by
the user: `EIE_Integrated_Consequence_QRA_AI_Development_Spec_Rev_A_20260915.zip`
(20+ documents: `MASTER_CODING_PROMPT.md`, `CURRENT_STATE_AND_GAPS.md`,
`TARGET_ARCHITECTURE.md`, `PHASED_IMPLEMENTATION_PLAN.md`, subsystem specs
for QRA, model orchestration/DAG, event-tree/frequency, receptors/
vulnerability, geospatial risk mapping, the two ChatGPT assistants,
API/service, database, provenance, materials/units, UI/UX, reporting,
security/OpenAI integration, plus JSON schemas and non-authoritative
starter contracts). That package was itself built from this repository's
own `docs/consequence/` handoff, read and reconciled against the live
repository before any code was written — no divergence was found; the
package's assumed baseline matched the real repository exactly at commit
`1c2c28b`.

The package's own `PHASED_IMPLEMENTATION_PLAN.md` states its governing
rule for how this work must proceed, and this document follows it:

> The coding AI must not implement all phases in one uncontrolled change.
> Complete, verify and document each phase before the next.

Read `docs/consequence/ARCHITECTURE.md`, `EXISTING_MODULE_AUDIT.md`, and
`KNOWN_LIMITATIONS_AND_TODOS.md` first — they cover everything built
before this programme started (Phase 1 of the original 60-section
consequence-engine prompt, plus nine follow-up passes). This document
covers only what this *new*, larger programme adds on top of that
foundation.

## Phase 0 — Repository audit and baseline (done)

- Branch `feature/fds-ai-cfd-rev-b`, working tree clean at the time this
  programme began.
- Baseline: 78 Python tests green (`python -m unittest discover -s
  tests` from `calculations/`), `preflight.py` green (14 registered
  modules), `tsc --noEmit` clean.
- `AGENTS.md` read: strict TypeScript, server-side permission checks,
  Prisma migrations for DB changes, prefer small tested changes.
- `OPENAI_API_KEY` confirmed present in the environment (name checked
  only, not the value) — Phases 6/7 (ChatGPT assistants) are not blocked
  on missing credentials when reached.
- No divergence found between the supplied spec package's assumed
  baseline and the real repository.

## Phase 1 — Shared consequence-scenario service (done)

### What was built

New module: `calculations/app/calculations/consequence/scenario_service.py`.

Before this phase, `qra_module.py`'s `_evaluate_scenario_modes()` and
`fire_explosion_study_module.py`'s `_consequence_results_for_scenario()`
each independently called `consequence/screening_kernels.py`'s
`run_dispersion_screening()`/`run_jet_fire_screening()`/
`run_explosion_screening()`/`run_pool_fire_screening()` and each
re-implemented the same call-and-error-handling logic around them —
confirmed identical apart from cosmetic naming by direct line-by-line
comparison of both functions before refactoring (this was the actual,
verified duplication, not an assumed one). `scenario_service.py` extracts
that shared logic into four functions —
`evaluate_dispersion_outcome()`, `evaluate_jet_fire_outcome()`,
`evaluate_explosion_outcome()`, `evaluate_pool_fire_outcome()` — each
returning a uniform `OutcomeOutput(status, result, reason)` with
`status` in `{"COMPLETE", "FAILED", "NOT_APPLICABLE"}`. Both `qra_module.py`
and `fire_explosion_study_module.py` now call these instead of the raw
kernel functions directly; each keeps its own pre-existing external
result-dict shape (`mode_results["dispersion"]` vs
`dispersion_result`, etc. — deliberately NOT unified, see Decision 1
below) by doing its own thin field mapping from the shared function's
uniform output.

**No physics changed.** `scenario_service.py`'s functions are thin
wrappers that call the exact same `screening_kernels.py` functions that
were already being called directly — which themselves call
`run_engine()`, the one authoritative execution path. Nothing bypasses
that.

**A real, tested improvement was bundled in, documented not hidden**:
`evaluate_dispersion_outcome()`, `evaluate_jet_fire_outcome()`, and
`evaluate_explosion_outcome()` now catch `ValueError` and return a
`FAILED` outcome instead of letting the exception propagate — before this
pass, only pool-fire had this handling in either module (confirmed by
reading both functions' source before changing them); a dispersion,
jet-fire, or explosion engine failure inside a QRA or Fire and Explosion
Study run would previously crash the whole scenario evaluation instead of
degrading gracefully with a warning, unlike the orchestrator
(`ConsequenceScenarioModule`), which has always treated a failed node as
`FAILED`-with-warning, never a crash. This closes that inconsistency.
Verified by `test_consequence_outcome_failure_handling.py`, which mocks a
kernel failure and confirms the sibling outcome (e.g. `jet_fire` when
`dispersion` fails) still completes — the scenario degrades gracefully,
exactly matching the "one failed node must not corrupt the whole
scenario" principle already established elsewhere in this codebase.

### Decision 1 — `ConsequenceScenarioModule` is NOT migrated onto this service (yet)

Per the master prompt's own instruction (§24 of `MASTER_CODING_PROMPT.md`
in the spec package) to write a decision record for exactly this kind of
choice:

**Current behaviour**: `ConsequenceScenarioModule`'s three node methods
(`_run_dispersion_node`, `_run_jet_fire_node`, `_run_pool_fire_node`)
call `run_engine()` directly, building each downstream module's payload
via `_build_node_payload()` + a single typed `VariableMapping` from
`consequence/mappings.py`, with per-field override-and-provenance
handling via `_apply_mapped_value()`. `qra_module.py`/
`fire_explosion_study_module.py` instead call `screening_kernels.py`'s
higher-level functions, which build a *fuller* payload derived from a
real `Material` record (composition rows, fuel selection, thresholds) —
something the orchestrator's scenario schema has no equivalent of at all
(no material/density concept, confirmed in this codebase's own prior
documentation).

**Options considered**:
1. Force the orchestrator to also call `scenario_service.py`'s
   functions, by synthesizing a fake `Material` from the release node's
   own composition.
2. Give the orchestrator's scenario schema a real `Material` field
   (mirroring QRA/FEA), then migrate it onto the shared service.
3. Leave the orchestrator as-is for this phase; only unify QRA and Fire
   and Explosion Study, which had *real*, *provably identical*
   duplication.

**Recommendation**: Option 3, adopted.

**Reason**: The orchestrator's payloads to `gas-dispersion-screening`/
`jet-fire-radiation`/`pool-fire-thermal-radiation` are *deliberately*
different today (no composition/fuel data, since orchestrator scenarios
have no material concept) — Option 1 would silently change the
orchestrator's actual physics payload (adding composition-aware fields
it never sent before), which is exactly the kind of undocumented
behavior change this programme's own rules forbid. Option 2 is a real,
useful piece of future work, but it is a scenario-schema change with its
own migration/test/UI impact — a separate decision, not a safe rider on
a "pure" duplication-removal refactor. Option 3 removes the actual,
verified duplication (QRA and FEA's identical logic) with zero risk to
the orchestrator, and is consistent with this session's established
practice of not bundling an unrelated, riskier change into a
low-risk refactor.

**Migration impact**: None for this phase. The orchestrator is
unaffected — confirmed live (see Verification below).

**Test plan**: Regression suite for QRA/FEA (all pre-existing tests
pass, values numerically unchanged, verified live through the real
app); new unit tests for `scenario_service.py` itself; a new integration
test proving the failure-handling improvement.

**Rollback strategy**: `scenario_service.py` is additive and isolated;
reverting the two `import`/call-site edits in `qra_module.py` and
`fire_explosion_study_module.py` restores the prior direct-kernel-call
behavior exactly, with no schema/migration to undo.

**Revisit condition**: If a future phase gives the orchestrator's
scenario a real material concept (Decision Option 2), re-evaluate
whether it should then also consume `scenario_service.py`.

### Verification

- 93 Python tests pass (was 78; +13 `scenario_service.py` unit tests, +2
  failure-handling integration tests), `preflight.py` green.
- Regression proof, not just "tests pass": the exact same QRA scenario
  (liquid material, bunded pool-fire, jet-fire) run through the real
  running app before and after the refactor produced byte-for-byte
  identical results (`jet_fire.radius_m = 59.792789`,
  `pool_fire.radius_m = 15.356273660679665`,
  `pool_fire.pool_area_m2 = 40`). The exact same Fire and Explosion Study
  scenario (unconfined pool-fire) likewise produced byte-for-byte
  identical results (`radius_m = 24.568456041524534`,
  `pool_area_m2 = 157.14346136193473`).
- The orchestrator, unchanged by this phase, was re-run live and still
  completes its release→dispersion/jetFire/poolFire chain correctly
  (confirmed `COMPLETE`/`NOT_APPLICABLE`/`NOT_IMPLEMENTED` node states as
  expected for a gas-phase scenario).

## Phase 2 — Canonical contracts, units and applicability (done)

### What was built

Three new modules in `calculations/app/calculations/consequence/`:

**`canonical_variables.py`** — a `CanonicalVariable` registry covering
the full minimum variable list `MASTER_CODING_PROMPT.md`/
`MATERIAL_UNITS_PROPERTY_SPEC.md` specify (pressure absolute/gauge,
temperature, mass, flows, hole/pool geometry, density, molecular weight,
weather, LFL/UFL, concentration, heat flux, overpressure, toxic dose,
probability, frequency, coordinates — 34 entries), each with a
definition, dimension, SI unit, allowed input units, conversion notes,
and — only where a real, verified connection exists — producer/consumer
modules. Six real, tested unit-conversion functions
(`bar_gauge_to_pa_absolute`, `celsius_to_kelvin`, `mm_to_m`, etc.) extract
a pattern that was independently duplicated, with the *exact same magic
numbers* (`1.01325`, `273.15`, `1000.0`/`1e5`), across six existing files
— confirmed by `grep` before writing the module, not assumed.
`ARCHITECTURE.md` section 3 had proposed this exact file (`units.py`)
during Phase 1 of the original consequence-engine work and explicitly
deferred building it until a second real integration existed to justify
it; that integration (the pool-formation edge) now exists.

**`applicability.py`** — formalizes the `VALID`/`VALID_WITH_WARNING`/
`OUTSIDE_RECOMMENDED_RANGE`/`NOT_APPLICABLE`/`NOT_IMPLEMENTED` vocabulary
from `MODEL_ORCHESTRATION_AND_DAG_SPEC.md` section 10 and the supplied
`consequence_node_result.schema.json`, as a real typed `Applicability`
dataclass. Wired into `scenario_service.py`'s `OutcomeOutput` (new
`applicability` field): a `COMPLETE` outcome gets `VALID`, a
`NOT_APPLICABLE` pool-fire outcome (wrong phase / unconfigured
confinement) gets `NOT_APPLICABLE` with the matching reason, a `FAILED`
outcome gets `None` (execution itself did not complete, so no
applicability judgement is possible).

**`spatial.py`** — a `SpatialGeometry`/`CoordinateSpace` contract
matching the supplied `spatial_geometry.schema.json` exactly (including
`to_dict()`'s camelCase field names, ready for eventual JSON/TypeScript
interchange), ahead of the Phase 5 geospatial subsystem.

### Decision record — what this phase deliberately does NOT claim

**`applicability.py` does not add real range-checking.**
`docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md` already documented,
before this phase, that none of the wired physics modules expose a
queryable "is this input inside my correlation's valid range" signal.
Inventing arbitrary range thresholds to make `OUTSIDE_RECOMMENDED_RANGE`/
`VALID_WITH_WARNING` look implemented would be exactly the kind of
fabricated engineering basis `RISKS_DECISIONS_NON_GOALS.md` item 1
forbids. `VALID` on a `COMPLETE` outcome carries the same, already-honest
caveat `engine.py::run_engine()`'s pre-existing `validity.applicable`
field has always carried (true only when "the call succeeded", not
"verified within a validated range") — this phase restates that existing
limitation under the new vocabulary, it does not remove it. Real
per-correlation range data is separate, deliberate future engineering
work, one module at a time.

**`canonical_variables.py`'s `producer_modules`/`consumer_modules` are
only ever populated for `massFlowRate` and `poolArea`** — the two
variables actually registered in `consequence/mappings.py`'s
`CHAIN_MAPPINGS` today (`test_producer_consumer_claims_are_only_made_for_the_two_real_mapped_edges`
pins this). Every other one of the 34 registered variables is computed
internally by one or more existing modules under its own local field
name, honestly recorded in each entry's `notes`, without asserting a
cross-module data flow that does not exist.

**No existing validated physics module was edited to use the new
conversion functions.** `MATERIAL_UNITS_PROPERTY_SPEC.md` section 6:
"Do not immediately replace all existing modules... migrate
progressively." `release_flow_rates.py`, `jet_fire_radiation.py`,
`gas_dispersion_screening.py`, `pool_fire_thermal_radiation.py`, and
`smoke_fire_visibility.py` still each compute `barg -> Pa(a)`/
`degC -> K`/`mm -> m` inline exactly as before. Migrating a validated
module's internals onto the shared helpers is a separate, deliberate,
individually-regression-tested change per module — not bundled into
building the registry itself.

**`spatial.py` has no real producer.** No registered module currently
outputs anything spatially richer than a scalar radius/distance. This is
scaffolding for Phase 5, not a claim that directional footprints exist.

**Python/TypeScript contract parity is deferred, not built speculatively.**
`PHASED_IMPLEMENTATION_PLAN.md`'s Phase 2 lists "establish Python/
TypeScript contract parity where needed." None of Phase 2's three new
modules have a real TypeScript consumer yet — the consequence subsystem's
UI is still the generic JSON-field calculation-run page (an explicit
Phase 1 non-goal, never revisited). Building unused TypeScript mirror
types now, with no real consumer to keep them honest against, would be
exactly the kind of speculative-ahead-of-need infrastructure this
codebase has consistently avoided (e.g. the DAG-framework decision in
Phase 1's `KNOWN_LIMITATIONS_AND_TODOS.md` history). Revisit when Phase 5
(risk-map UI) or Phase 6/7 (ChatGPT assistants) introduces the first real
TypeScript consumer of any of these contracts.

### Verification

- 27 new tests (15 `canonical_variables.py`, 5 `applicability.py`, 7
  `spatial.py`) — including tests that pin the conversion functions
  against the *exact* inline arithmetic already present in
  `release_flow_rates.py`, `jet_fire_radiation.py`, and
  `gas_dispersion_screening.py`, not just round-trip self-consistency.
- Full suite: 120 tests pass, `preflight.py` green.
- The exact same QRA regression scenario used to verify Phase 1
  (liquid material, bunded pool-fire) was re-run live through the real
  running app after Phase 2's changes: **byte-for-byte identical**
  results (`jet_fire.radius_m = 59.792789`,
  `pool_fire.radius_m = 15.356273660679665`,
  `pool_fire.pool_area_m2 = 40`) — confirming the new `applicability`
  field is genuinely additive and changed nothing observable.

## Phase 3 — Event-tree and frequency ledger integration (done)

### What was built

New module: `calculations/app/calculations/consequence/frequency_ledger.py`.

Before this phase, `qra_module.py`'s `_scenario_frequency_components()`
and the scenario-row assembly loop in `execute()` already computed every
factor `EVENT_TREE_FREQUENCY_SPEC.md` section 8 asks a frequency ledger to
expose — `leak_frequency_per_year * event_tree_probability_product *
weather_multiplier` was already the exact formula producing
`weather_conditioned_frequency_per_year`, and `branch_trace`/
`frequency_conditioning_trace` already carried every factor's name, value,
and `source_ref` — confirmed by reading `_scenario_frequency_components()`
and the assembly loop directly before writing anything, not assumed. This
phase does not change that arithmetic. It adds:

- `FrequencyFactor` / `FrequencyLedger` — typed, schema-matching
  dataclasses for the ledger contract (`ledgerId`, `releaseCaseId`,
  `baseFrequencyPerYear`, `factors[]`, `outcomeFrequencyPerYear`,
  `formula`, `warnings[]`).
- `qra_scenario_row_to_frequency_ledger(scenario_row)` — a pure adapter
  that reads QRA's already-computed scenario-row fields and represents
  them in the standardized ledger shape. Zero new arithmetic.
- `reconcile_ledger(ledger)` — genuine verification, not a restatement:
  multiplies `base_frequency_per_year` by every factor's value and checks
  the product matches `outcome_frequency_per_year` within tolerance,
  returning human-readable warnings (never raising — a mismatch is a
  data-quality finding for human review, per
  `EVENT_TREE_FREQUENCY_SPEC.md` section 10).
- `check_branch_group_probabilities(branches)` — groups event-tree
  branches by `(tree_name, branch_group)` and checks each group sums to
  ~1.0, per `EVENT_TREE_FREQUENCY_SPEC.md` section 4. Returns warnings
  only, never blocks a run — a deliberately non-exhaustive group is valid
  QRA usage, not an error this function can distinguish from a real
  mistake; a human must judge that.

`qra_module.py` wiring is two additions: `_scenario_frequency_rows()`
seeds its `warnings` list with `check_branch_group_probabilities(...)`
over the run's event-tree branches, and each `scenario_row` gets a
`frequency_ledger` dict attached (via the adapter) immediately before
being appended, with only genuine reconciliation-mismatch warnings (the
`"does not reconcile"` ones) promoted to the run-level `warnings` list —
the routine, expected-by-design occupancy-exclusion note (see below) stays
scoped to the ledger and does not pollute run-level warnings once per
scenario row.

**Occupancy is deliberately excluded from the ledger's `factors`.**
`_scenario_frequency_components()`'s `conditioning_trace` includes an
`occupancy` entry labelled "occupancy factor applied to exposure and PLL
only" — confirmed by direct reading that `weather_conditioned_frequency`
(the ledger's `outcome_frequency_per_year`) is computed *without*
multiplying by the occupancy factor at all; occupancy only enters later,
in the per-population-point `conditional_fatalities` calculation. Including
it as a ledger *factor* would misrepresent it as having contributed to the
frequency number when it demonstrably did not
(`EVENT_TREE_FREQUENCY_SPEC.md` section 9: "physical event frequency
excludes occupancy"). The adapter surfaces it instead as an explicit
`warnings` entry, so it stays visible without being misclassified.

**No new double-counting fix was needed.** Confirmed by direct reading
that `_individual_vulnerability_by_mode()` already aggregates sibling
outcomes (e.g. jet fire and flash fire from the same release) by taking
the maximum, not summing — the double-counting prevention
`EVENT_TREE_FREQUENCY_SPEC.md` section 7 asks for already existed. This
phase formalizes/exposes the frequency arithmetic in a standard contract;
it does not fix a bug that was never there.

### Decision record — strictly additive, adapter-only

**Current behaviour**: QRA's frequency arithmetic already correctly
excludes occupancy from physical event frequency and already prevents
outcome double-counting via max-not-sum aggregation.

**Options considered**:
1. Refactor `_scenario_frequency_components()` itself to build and return
   a `FrequencyLedger` directly, replacing its existing return shape.
2. Add a pure adapter (`qra_scenario_row_to_frequency_ledger()`) that
   reads the already-assembled `scenario_row` and produces a ledger
   alongside the existing fields, with zero changes to the existing
   arithmetic or return shape.

**Recommendation**: Option 2, adopted.

**Reason**: The existing arithmetic is correct and already verified in
production use; rewriting `_scenario_frequency_components()`'s internals
to natively emit the new contract would risk the exact kind of
unnecessary, high-blast-radius change this programme's own rules
disfavor (§ "least disruption to historical calculations") for a phase
whose actual goal is exposing an audit trail, not changing frequency
values. Option 2 gets the same auditable contract with a rollback that is
a two-line revert and zero risk to any historical run's frequency number.

**Migration impact**: None. `scenario_row["frequency_ledger"]` is a new
key; no existing key changed shape or value.

**Test plan**: New unit tests for the module in isolation
(`test_frequency_ledger.py`, using a scenario-row fixture copied
field-for-field from `qra_module.py`'s real shape, confirmed by reading
`execute()` before writing the fixture); full existing regression suite;
live regression proof through the real running app (see Verification).

**Rollback strategy**: Reverting the two-line import/wiring change in
`qra_module.py` and deleting `frequency_ledger.py` restores prior
behavior exactly — no schema/migration to undo.

### Verification

- 16 new tests (`test_frequency_ledger.py`) — including
  `check_branch_group_probabilities()` tests for a summing-to-one group, a
  non-summing group, and independent reconciliation across multiple
  `(tree, branch_group)` keys, plus adapter tests against a real-shaped
  scenario row proving occupancy exclusion, factor completeness, and both
  the reconciling and deliberately-mismatched cases.
- Full suite: 136 tests pass, `preflight.py` green.
- Live regression proof: the exact same QRA scenario used for Phase 1/2
  verification was re-run live through the real running app (runId 24).
  The persisted `frequency_ledger` on the real scenario row has the
  expected shape, and its factors' product
  (0.0000304 × 0.05 × 0.85 × 0.1 × 0.45 × 0.25) reconciles exactly to
  `outcomeFrequencyPerYear` (1.4535000000000002e-8) — genuine, real-data
  confirmation, not just synthetic fixtures. The run's top-level
  `warnings` contained no spurious per-row occupancy noise, and
  `check_branch_group_probabilities()` produced no warnings against the
  demo data's real event-tree branches, confirming they already sum to
  1.0 as expected.

### Self-audit — what Phase 3 deliberately does NOT claim

`PHASED_IMPLEMENTATION_PLAN.md`'s Phase 3 task list also names "add
event-tree visualization data contract" and `EVENT_TREE_FREQUENCY_SPEC.md`
section 10 lists seven project-level reconciliation checks; this phase
built two of them (branch-group-probability summation via
`check_branch_group_probabilities()`, and ledger arithmetic reconciliation
via `reconcile_ledger()`). Rechecked against the real repository before
starting Phase 4:

- **Physical-outcome applicability is already connected to event-tree
  branches** — not newly built, confirmed pre-existing: `_evaluate_scenario_modes()`
  only populates `mode_results` for outcomes that reach `COMPLETE`; a
  `NOT_APPLICABLE`/`FAILED` outcome is excluded from `mode_results` (and
  surfaced as a warning) before `_dominant_radius()`/
  `_individual_vulnerability_by_mode()` ever see it, so an inapplicable
  physical outcome cannot contribute frequency-weighted risk. This was
  true before this programme started.
- **Duplicate-scenario / unallocated-frequency / probability-leakage
  detection** (the other five items in `EVENT_TREE_FREQUENCY_SPEC.md`
  section 10) are deliberately deferred, not built. `EVENT_TREE_FREQUENCY_SPEC.md`
  itself only asks the architecture to "provide project-level checks" —
  it does not mandate a delivery phase — and correctly detecting
  overlapping-scenario frequency overcounting requires reasoning about
  `scenario.applies_to_system`/`applies_to_hole_size_classes` filter
  overlap across every scenario pair, a genuinely new piece of arithmetic
  logic, not a reporting adapter over existing values like this phase's
  other two checks. Building it now, untested against any real multi-
  scenario overlap case, risks exactly the kind of speculative,
  not-yet-needed complexity this programme has consistently deferred
  (matching Phase 2's `spatial.py` decision). Revisit when a real project
  with overlapping scenario definitions surfaces the need.
- **The event-tree visualization data contract is deferred**, for the
  same reason Phase 2 deferred TypeScript mirrors of `spatial.py`: the
  consequence/QRA subsystem's UI is still the generic JSON-field
  calculation-run page (no event-tree diagram UI exists to consume such a
  contract yet), and `EVENT_TREE_FREQUENCY_SPEC.md`'s own body text never
  mentions visualization at all — only the phase-plan's terse task list
  does. Revisit when Phase 5 (risk-map UI) or a dedicated event-tree UI
  introduces a real consumer.
- **Schema conformance checked**: `frequency_ledger.py`'s `to_dict()`
  output was compared field-by-field against the supplied
  `schemas/frequency_ledger.schema.json` — exact match (`ledgerId`,
  `releaseCaseId`, `baseFrequencyPerYear`, `factors[].{name,value,
  sourceRef,branchGroup,notes}`, `outcomeFrequencyPerYear`, `formula`,
  `warnings`, `additionalProperties: false`).

## Phase 4 — Receptor/vulnerability modernization (done)

### What was built

Two new modules in `calculations/app/calculations/consequence/`:

**`receptors.py`** — a common `Receptor` contract answering
`CURRENT_STATE_AND_GAPS.md` item 4 ("No common receptor model shared with
the consequence engine") and `TARGET_ARCHITECTURE.md`'s shared-type list
(`Receptor` alongside `FrequencyLedger`, `ConsequenceFootprint`, etc.).
`RECEPTOR_CLASSES` covers all 12 types `RECEPTOR_VULNERABILITY_SPEC.md`
section 2 lists (individual point, worker group, outdoor population
point, outdoor population area, public/residential polygon, occupied
building, equipment item, temporary refuge, muster point/area, escape
route, helideck, lifeboat station — the spec's "point/area" and
"point/area" combined bullets are split into distinct classes since
geometry kind is a real, separate fact worth keeping explicit). The
`Receptor` dataclass carries every field spec section 3 asks for
(geometry/elevation via `spatial.py`'s existing `CoordinateSpace`,
receptor class, population/occupancy, indoor/outdoor fraction, protection
factors, source/provenance, review state). `review_state`/
`provenance_type` reuse the exact vocabulary already defined in
`DATA_PROVENANCE_AND_REVIEW_SPEC.md` sections 8 and 2, not an invented
one. `qra_population_point_to_receptor()` adapts QRA's existing
`QRAPopulationPoint` into this contract for traceability — pure
representation, confirmed to add no new computation.

**`vulnerability.py`** — a `VulnerabilityOutcome` contract formalizing the
four-way split `RECEPTOR_VULNERABILITY_SPEC.md` section 1 demands
("Do not treat a consequence radius as equivalent to fatality
probability"): consequence (physical footprint, already existed),
exposure (distance/population/indoor fraction, already existed),
vulnerability (probability of harm given exposure — now a named,
swappable contract) and risk (frequency × vulnerability, already
existed) — confirmed by reading `_scenario_frequency_rows()` before
writing this module that QRA's real code already kept these four
concepts numerically distinct; this phase names that separation, it does
not invent it. `legacy_radius_screening_vulnerability()` is
`qra_module.py`'s pre-existing `_vulnerability()` +
`_individual_vulnerability_by_mode()` extracted verbatim — identical
formula (`peak * ratio**0.7` falloff), identical per-mode peak values
(jet_fire 0.95, explosion 0.85, dispersion 0.75, default 0.60) — now
explicitly labelled `method="SCREENING_LEGACY"`, per
`RECEPTOR_VULNERABILITY_SPEC.md` section 10's instruction to keep the
existing generic radius-based method available as a clearly labelled
screening/legacy method rather than silently reinterpreting historical
runs. `qra_module.py`'s `_individual_vulnerability_by_mode()` is now a
two-line delegating wrapper around the shared function; no other call
site changed.

`thermal_dose_vulnerability()`, `blast_overpressure_vulnerability()` and
`toxic_dose_vulnerability()` are real, callable, tested functions with the
signatures `RECEPTOR_VULNERABILITY_SPEC.md` sections 4-6 describe
(heat-flux/duration; peak-overpressure/impulse; toxic dose/dose-basis),
each honestly returning `status="NOT_IMPLEMENTED"` with a reason. See
Decision below.

### Decision — thermal/blast/toxic vulnerability methods are `NOT_IMPLEMENTED`, not invented

**Current behaviour**: QRA's only vulnerability method is the generic
radius-based screening falloff (now `SCREENING_LEGACY`). No thermal-dose,
blast-overpressure or toxic-dose probit/fatality correlation exists
anywhere in this codebase — confirmed by `grep`ping the whole
`calculations/` tree for "probit" before writing this module: the only
hit is a definition-note on the `toxicDose` canonical variable
(`canonical_variables.py`, Phase 2), not an implementation.

**Options considered**:
1. Implement TNO Green Book / CCPS-style probit correlations now, using
   commonly published coefficients.
2. Build the interface (signature + contract) with an honest
   `NOT_IMPLEMENTED` outcome, and stop there for this phase.

**Recommendation**: Option 2, adopted.

**Reason**: This is the master prompt's own definition of a genuine
external blocker — "unavailable proprietary correlation needed for new
physics." `RECEPTOR_VULNERABILITY_SPEC.md` sections 4-6 explicitly ask
for "approved" models; no project-approved reference or dataset has been
supplied to this programme. Picking published probit coefficients
unilaterally, without an approved reference tying them to this project's
methodology, is exactly the fabricated engineering basis
`RISKS_DECISIONS_NON_GOALS.md` item 1 forbids — a wrong-but-confident
fatality model is worse than an honest `NOT_IMPLEMENTED`, per this
programme's own governing rule ("never lower engineering quality to
finish faster").

**Migration impact**: None. No existing call site invokes these
functions; QRA continues using `SCREENING_LEGACY` exactly as before.

**Test plan**: `test_vulnerability.py` pins the extracted legacy formula
against the exact numbers `qra_module.py` produced before extraction, and
asserts each hazard-specific method returns `NOT_IMPLEMENTED` with a
non-null reason rather than a fabricated number.

**Rollback strategy**: `vulnerability.py`/`receptors.py` are additive;
reverting the import and the two-line body of
`_individual_vulnerability_by_mode()` in `qra_module.py` restores the
prior inline implementation exactly.

**Revisit condition**: When an approved thermal/blast/toxic probit
correlation (or project-specific validated threshold set) is supplied,
implement the corresponding function for real and wire it in as an
additional selectable method alongside `SCREENING_LEGACY` — never
replacing it silently for historical runs.

### Decision — file location deviates from the spec package's non-authoritative starter file plan

The spec package's own `IMPLEMENTATION_FILE_PLAN.md` suggests
`calculations/app/calculations/qra/receptors.py` and
`.../qra/vulnerability.py` (a QRA-only subpackage). This phase places
both under `calculations/app/calculations/consequence/` instead, for
consistency with every other shared contract built this programme
(`scenario_service.py`, `frequency_ledger.py`, `spatial.py`,
`applicability.py`) and because `CURRENT_STATE_AND_GAPS.md` item 4 and
`TARGET_ARCHITECTURE.md` both frame the receptor model as shared with the
consequence engine, not QRA-private — a `qra/` location would misstate
that. `README_FIRST.md`/`PACKAGE_MANIFEST.json` mark the starter
contracts and file plan as non-authoritative scaffolding, not a
mandatory layout.

### Verification

- 29 new tests (15 `test_vulnerability.py`, 14 `test_receptors.py`),
  including a test that pins `legacy_radius_screening_vulnerability()`
  against the literal formula `qra_module.py` used before extraction.
- Full suite: 165 tests pass, `preflight.py` green.
- Live regression proof: the same QRA project used for Phase 1-3
  verification was re-run live through the real running app (new run 25,
  same inputs as run 24). Compared field-by-field against run 24's
  stored output: `dominant_radius_m`, `conditional_expected_fatalities`,
  `annual_pll_contribution_per_year`, the full `population_impacts` array
  (including a real non-zero vulnerability value,
  `0.46224201267203857`, at a jet-fire-affected population point),
  `max_individual_risk_per_year`, the full risk grid's summed value, and
  `frequency_ledger` all matched **exactly** — confirming the vulnerability
  extraction changed no historical or new calculation result.

## Phase 5 — Geospatial risk-map subsystem, first slice (done)

`GEOSPATIAL_RISK_MAPPING_SPEC.md` is the largest single-phase spec in
this programme (coordinate systems, plot-plan calibration, contour
topology upgrade, directional footprints, full map/layer UI, multiple
export formats). This phase deliberately builds the smallest real,
testable, high-value slice — the pieces the master prompt itself names
as mandatory and that do not depend on a map UI that does not exist yet
— and honestly defers the rest. See the decision record below for what
was left out and why.

### What was built

**Baseline regression tests for the existing contour algorithm.**
`GEOSPATIAL_RISK_MAPPING_SPEC.md` section 7: "The current QRA source has
`_risk_contour_segments()` using a marching-squares-style grid-cell
interpolation. Preserve/regression-test this behavior initially. Refactor
... only after baseline tests exist." No such tests existed before this
phase (confirmed by `grep` across `tests/`). `test_qra_risk_contours.py`
pins the existing, unchanged implementation across every marching-squares
case that actually occurs (empty cell, full cell, a clean split, a
single-corner cut, the ambiguous saddle case, and independent segments
across adjacent cells) — real regression coverage now exists ahead of any
future refactor, as the spec requires.

**Default contour levels extended to match the spec's standard set.**
`GEOSPATIAL_RISK_MAPPING_SPEC.md` section 6 specifies default levels
`1E-3 .. 1E-7`. `GRID_CONTOUR_LEVELS` only had four
(`1e-6, 1e-5, 1e-4, 1e-3}` — missing `1e-7`). Fixed to the full five-level
set. This is not cosmetic: live-verified against the real demo project
(see Verification), its maximum individual risk (`2.08e-7`/yr) was below
every one of the old four levels, so the QRA risk-contour map was
silently producing **zero** contour segments for this project before this
fix — a real, previously-invisible gap this one-line change closes.

**`consequence/risk_point_breakdown.py`** — a `RiskPointBreakdown`
contract matching the supplied `schemas/risk_point_breakdown.schema.json`
exactly, and `compute_risk_point_breakdown(scenario_rows, x_m, y_m)`, a
pure function that recomputes, from already-computed QRA scenario rows,
exactly which scenarios/hazards/equipment/weather cases contribute
individual risk at a point — reusing Phase 4's
`legacy_radius_screening_vulnerability()` for the same distance-to-
vulnerability arithmetic the risk grid itself already uses. This answers
`GEOSPATIAL_RISK_MAPPING_SPEC.md` section 11 ("map-point interrogation")
and the master prompt's own named-mandatory requirement — "risk-map point
attribution mandatory — must trace to stored numerical contribution data,
never inferred from the image" — with real stored-data traceability, not
visual inference. `qra_module.py` wires this in for exactly one point per
run: the grid's own peak individual-risk location (found by the new,
read-only `_grid_location_of_max_value()` helper), attached as
`risk_grid.risk_point_breakdown_at_max_individual_risk`. See Decision
below for why this is one point per run, not every grid cell.

**Coordinate-space metadata.** `risk_grid.coordinate_space` now carries
Phase 2's `spatial.py::LOCAL_XY` constant (`{"type": "LOCAL_XY", "crs":
null, "origin": null, "plantNorthDegrees": null}`), honestly stating what
was always true — QRA has no georeferencing today — per
`GEOSPATIAL_RISK_MAPPING_SPEC.md` section 5's "project CRS/local
coordinate metadata" requirement and section 2's "never guess a CRS from
raw numbers."

### Decision — this phase scopes to point-attribution + contour baseline, and defers the rest

**Current behaviour**: QRA already computes a numerical risk grid and
contour segments; there is no map UI, no plot-plan/raster support, no
contour topology (line strings/polygons), and no directional consequence
footprints anywhere in this codebase.

**Options considered**:
1. Build the full `GEOSPATIAL_RISK_MAPPING_SPEC.md` scope in this phase:
   CRS transforms, plot-plan calibration workflow, contour line-string/
   polygon stitching, directional footprints, the full map/layer UI,
   PNG/SVG/PDF/GeoJSON/KML export.
2. Build only the pieces the master prompt names as mandatory
   ("risk-map point attribution... must trace to stored numerical
   contribution data") plus the spec's own explicit prerequisite
   (baseline contour tests before any contour refactor), and record the
   rest as a documented, reasoned deferral.

**Recommendation**: Option 2, adopted.

**Reason**: Most of Option 1's scope is either blocked by a missing
upstream capability or is genuine, large, UI-facing work with no real
consumer yet in this codebase — building it speculatively would repeat
exactly the anti-pattern this programme has consistently avoided
(Phase 2's `spatial.py`, Phase 4's receptor/vulnerability deferrals).
Specifically:
- **Directional footprints** (section 9) are blocked, not merely
  deferred: no registered consequence module outputs anything spatially
  richer than a scalar radius (confirmed in Phase 2's `spatial.py`
  docstring, rechecked here — still true). There is nothing to make
  directional yet.
- **Contour topology upgrade** (section 8: line strings, closed
  rings/polygons, disconnected islands, deterministic stitching) is a
  real, substantial geometry algorithm in its own right. Attempting it in
  the same pass as writing the *first* regression tests for the existing
  algorithm — with no tests yet proving the current segment output is
  even fully understood — would violate section 7's own explicit
  sequencing rule.
- **Plot-plan calibration, raster backgrounds, the map/layer UI, and
  export formats** all require a real map-rendering surface that does
  not exist in this codebase today (confirmed by reading
  `QRAResultWorkspace.tsx`: risk-grid data is shown as a plain data
  table, not a map). Building calibration/export/layer-control code with
  no map to plug into is speculative-ahead-of-need infrastructure, the
  exact thing this programme's `spatial.py`/Phase 2 decision record
  already established as out of scope until a real consumer exists.
- **Point attribution**, by contrast, is explicitly named mandatory by
  the master prompt, has a supplied authoritative schema
  (`risk_point_breakdown.schema.json`), and is answerable today purely
  from already-stored scenario-row data with zero new physics or UI
  dependency — the right-sized piece for this phase.

**Migration impact**: None. All three changes (contour levels, coordinate
metadata, breakdown field) are additive; no existing field's value or
shape changed (confirmed live, see Verification).

**Test plan**: `test_qra_risk_contours.py` (marching-squares baseline +
the new contour-level set), `test_risk_point_breakdown.py` (contract
shape + real attribution arithmetic); full regression suite; live
before/after comparison through the real running app.

**Rollback strategy**: Each change is independently revertible —
`GRID_CONTOUR_LEVELS` is a one-line constant, `risk_point_breakdown.py`
is additive and unused elsewhere, `coordinate_space`/
`risk_point_breakdown_at_max_individual_risk` are two dict keys in
`execute()`'s `risk_grid` output with no other reader yet.

**Revisit condition**: A real map UI (section 10's layer controls,
section 11's click-to-interrogate) is the natural trigger for the next
geospatial slice — contour topology stitching, plot-plan calibration,
and export formats all become real, testable-against-a-consumer work
once that UI exists. Directional footprints require a physics-side
change to at least one consequence module first (Phase 2's `spatial.py`
revisit condition, unchanged).

### Verification

- 18 new tests (10 `test_qra_risk_contours.py`, 8
  `test_risk_point_breakdown.py`).
- Full suite: 183 tests pass, `preflight.py` green.
- Live regression proof: the same QRA project used for Phase 1-4
  verification was re-run live through the real running app (new run 26,
  same inputs as run 24/25). Every pre-existing field compared
  field-by-field matched **exactly**: `dominant_radius_m`,
  `conditional_expected_fatalities`, the full `population_impacts`
  array, `max_individual_risk_per_year`, the summed risk grid, and the
  full `x_grid_m`/`y_grid_m` arrays.
- The new fields were confirmed live, not just against synthetic
  fixtures: `contour_levels_per_year` now includes `1e-7`; the real demo
  project's contour segment count went from **0** (old 4-level set,
  confirmed too coarse for this project's actual risk magnitude) to
  **12** (new 5-level set) — a genuine, previously-hidden gap closed, not
  a cosmetic change. `risk_point_breakdown_at_max_individual_risk`
  contains real, traceable numbers at the grid's peak-risk cell: a
  `totalIndividualRiskPerYear` of `2.0767756872925962e-7` (matching
  `max_individual_risk_per_year`'s `2.0767756872925964e-7` to within
  floating-point summation-order rounding — the breakdown independently
  re-sums each contributing scenario row rather than reading the
  accumulated grid cell, so a last-digit difference from
  floating-point non-associativity is expected, not a discrepancy), a
  63.6%/36.4% jet-fire/explosion hazard split, 16 real contributing
  scenario rows correctly ranked by contribution, and 12 real
  `calculationRefs` tracing back to the underlying frequency records.

## Phases 6-10+ — not started

Everything from `PHASED_IMPLEMENTATION_PLAN.md`'s Phase 6 onward (the two
ChatGPT assistants, batch/performance, reporting/review workflow, and new
physical models) has not been started. None of it is claimed complete.
This section will be updated, phase by phase, as work proceeds — each
phase gets its own dated entry here with what was built, what decision
records were written, and how it was verified, matching this document's
Phase 1-5 entries.
