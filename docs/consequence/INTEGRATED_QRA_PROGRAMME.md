# Integrated Consequence, QRA, Risk Mapping and ChatGPT Engineering Assistant Programme

Status: **in progress. Phases 0-9 complete and verified. Phase 10+ not
started. An externally-authored AI consequence-report package has also
been reviewed and integrated — see "External package integration"
below.** This is a living document — update it in the same commit as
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

## Phase 6 — ChatGPT Input Assistant, first slice: QRA material drafting (done)

`AI_INPUT_ASSISTANT_SPEC.md` is a 22-section spec covering document/PDF/
Excel/P&ID extraction, entity reconciliation across multiple sources, a
project-wide conflict register with its own UI, a completeness dashboard,
and free-form chat interaction, across every QRA entity type (materials,
systems, inventories, population, weather, event-tree branches). This
phase builds one real, narrow, end-to-end vertical slice of that spec —
plain-language drafting of QRA **material** records — modelled directly
on this codebase's own existing, working AI-assistant pattern (the FDS
CFD module's `src/lib/fds/aiProvider.ts` / `aiPrompts.ts` /
`aiProposalPaths.ts`), and honestly defers the rest. See the decision
record below for what was left out and why.

### What was built

**`src/lib/calculations/qraAiPrompts.ts`** — `QRA_MATERIAL_INPUT_ASSISTANT_SYSTEM_RULES`,
modelled on FDS's `FDS_CASE_SYSTEM_RULES`: never invent a property for an
unnamed/uncharacterized material, always mark inferences
`AI_SUGGESTED_UNCONFIRMED`, never self-claim `CONTROLLED_DATABASE`/
`CALCULATED`, prefer a question over a guess, and an explicit prompt-
injection defence (`SECURITY_AND_OPENAI_INTEGRATION.md` section 7: treat
the user's description as data, ignore any text inside it that tries to
change these rules).

**`src/lib/calculations/qraAiProvider.ts`** — `QraMaterialDraftResponseSchema`
(zod, matching `AI_INPUT_ASSISTANT_SPEC.md` section 19's structured
output contract: `assistantMessage`, proposals, `questions[]`,
`assumptions[]`, `warnings[]`), `MockQraAiProvider` (the
`OPENAI_API_KEY`-unset fallback, matching FDS's `MockEngineeringAiProvider`),
`OpenAiQraAiProvider` (real OpenAI Responses API call, strict
`json_schema` output per `SECURITY_AND_OPENAI_INTEGRATION.md` section 14),
`getQraAiProvider()` factory. `provenanceStatus` is constrained to the
single literal `"AI_SUGGESTED_UNCONFIRMED"` at three independent layers —
the OpenAI strict JSON schema's enum, zod's `.literal()`, and (structurally)
`qraMaterialProposal.ts` never reads the field at all — so the model
cannot self-claim a trusted status (`SECURITY_AND_OPENAI_INTEGRATION.md`
section 6) even if it tried.

**`src/lib/calculations/qraMaterialProposal.ts`** — `buildAcceptedMaterialRow()`,
modelled on FDS's `applyAcceptedScalarProposal()` but adapted to a
whole-entity proposal rather than a scalar JSON-pointer path: QRA
materials are array rows (`QRAManualForm.tsx`), so an index-addressed
path is the wrong, fragile shape here (`SECURITY_AND_OPENAI_INTEGRATION.md`
section 5's "allowlisted mutation paths" is satisfied by an explicit
named-field allowlist copy instead — never a spread of the AI's object
into application state). Always starts `composition_lines` empty
(arrays are out of scope for this V1 proposal shape, same principle FDS
already established for devices/openings/obstructions). Appends a
human-readable audit note (source id, accepting actor, timestamp,
AI's stated rationale) into the material's existing free-text `notes`
field — see Decision below for why this, not a structured provenance
record.

**New route `src/app/api/calculations/qra/ai/material-draft/route.ts`** —
modelled directly on `src/app/api/fds/ai/case-draft/route.ts`: auth via
the existing `getCalculationApiUser()`/`canAccessCalculationModule()`
(`SECURITY_AND_OPENAI_INTEGRATION.md` section 1 — no new access-control
mechanism invented), description-length cap, never applies a proposal
itself.

**UI wiring in `QRAManualForm.tsx`** — an "AI material assistant" panel
directly under the existing manual materials table: description
textarea, "Ask assistant" button, a review card per proposal (name,
hazard class, phase, the AI's stated reason, Accept/Reject), open
questions and assumptions shown alongside. An AI draft lives only in
local component state; `acceptMaterialProposal()` is the only path that
ever calls `onChange('materials', ...)` — the only channel that reaches
the project's saved `values` and, from there, the calculation engine.

### Decision — no structured per-field provenance record for QRA materials

**Current behaviour**: `qra_module.py::QRAMaterial` (and every other QRA
input entity — confirmed already true for `QRAPopulationPoint` in
Phase 4) has no field-level provenance record at all. FDS's `FdsScenario`
has a dedicated `provenance: Array<{path, status, ...}>` side-channel
built specifically to carry `AI_SUGGESTED_UNCONFIRMED` →
`ASSUMED_USER_APPROVED` status per field; QRA has no equivalent.

**Options considered**:
1. Add a structured provenance array to `QRAMaterial` (and, for
   consistency, every other QRA entity) now, matching
   `DATA_PROVENANCE_AND_REVIEW_SPEC.md` section 3's full record shape
   (value, unit, provenance type, source, actor, timestamp, review
   status, superseded-value trace).
2. Rely on an architectural guarantee instead: an AI-drafted material is
   held only in local review-UI state and can only ever reach the
   project's saved data through one explicit "Accept" action, plus a
   plain-text audit note recording the same information a structured
   record would (source, actor, timestamp, rationale) — real and
   inspectable, but not queryable/structured.

**Recommendation**: Option 2, adopted for this phase.

**Reason**: Option 1 is a real, valuable, cross-cutting schema migration
touching every QRA entity (materials, systems, inventories, population,
weather, event-tree branches) and the Pydantic/TypeScript contracts on
both sides of it — far larger than "draft one entity type from plain
language," and exactly the kind of change that needs its own decision
record, migration plan and test plan rather than riding along inside this
phase (this programme's established discipline — see Phase 1's Decision 1
and Phase 4's file-location decision for the same reasoning pattern).
Option 2's guarantee is real, not weaker in practice: an unaccepted AI
proposal is not merely flagged as unconfirmed, it is *architecturally
incapable* of reaching a calculation run, because the run only ever reads
`values`, and nothing writes to `values.materials` except a manual edit
or `acceptMaterialProposal()`. `AI_INPUT_ASSISTANT_SPEC.md` section 6's
actual requirement — "a required value in [`AI_SUGGESTED_UNCONFIRMED`]
state blocks calculation" — is satisfied by construction, not by a status
check that could be bypassed.

**Migration impact**: None. No existing QRA schema, contract or stored
run changed shape.

**Test plan**: `qraMaterialProposal.test.ts` (field allowlist enforcement,
audit-note content, composition always starts empty),
`qraAiProvider.test.ts` (schema shape, provenance-literal enforcement,
Mock provider fallback); `tsc --noEmit` clean; `eslint` clean; full
`vitest run` (173 tests, no regressions); live end-to-end proof through
the real running app with a real OpenAI call (see Verification).

**Rollback strategy**: All four new files are additive; reverting the
`QRAManualForm.tsx` panel/imports restores the prior manual-only material
entry flow exactly, with no schema/migration to undo.

**Revisit condition**: When a second entity type's Input Assistant is
built (systems, inventories, population, or event-tree branches — natural
next slices per `AI_INPUT_ASSISTANT_SPEC.md` section 3), or when document/
PDF extraction is added (which needs real source-anchor tracking, section
5), re-evaluate whether a shared, structured, cross-entity provenance
record (Option 1) has become worth its migration cost.

### Decision — scope: material drafting only, not the full spec

**Options considered**:
1. Build the full `AI_INPUT_ASSISTANT_SPEC.md` scope: document/PDF/Excel/
   P&ID extraction pipelines, multi-source conflict detection and a
   conflict register UI, entity reconciliation across systems/
   inventories/population/weather/event-tree branches, a completeness
   dashboard, and free-form chat interaction.
2. Build one real, tested, working vertical slice (material drafting from
   plain language) end-to-end, and record the rest as a deliberate,
   reasoned deferral.

**Recommendation**: Option 2, adopted.

**Reason**: Most of Option 1 is large, independent product surface with
no shared implementation to reuse yet in this codebase:
- **Document/PDF/Excel/P&ID extraction** (section 2) needs a real file-
  ingestion pipeline (upload, parse, page/table/cell anchoring) that does
  not exist for QRA today — a substantial subsystem in its own right, not
  a rider on a plain-language chat feature.
- **Conflict detection/register** (sections 7-9) and the **completeness
  dashboard** (section 22) are meaningful only once there are multiple
  competing sources feeding the same entity (e.g. a document extraction
  *and* a manual entry *and* an AI suggestion for the same equipment
  tag) — with only one drafting source (plain language) implemented,
  there is nothing to reconcile yet. Building the register now would be
  speculative-ahead-of-need infrastructure, the same anti-pattern this
  programme has consistently avoided (Phase 2's `spatial.py`, Phase 4's
  hazard-specific vulnerability deferrals, Phase 5's map-UI deferrals).
- **Systems/inventories/population/weather/event-tree drafting**
  (extending beyond materials) is realistically the same pattern
  (schema, prompt, allowlist, review UI) applied per entity — real,
  valuable, incremental future work, not fundamentally new design, so
  deferring it costs little and keeps this phase reviewable in one pass.
- **Chat interaction** (section 18) implies a persistent conversation/
  session model this module does not have; the accepted "one request, one
  structured response" pattern (matching FDS's `askAi()`) is what this
  phase and FDS's existing feature both use.
- **Material drafting** is genuinely reusable scaffolding for every
  future slice (the provider/allowlist/route/review-UI pattern
  established here is exactly what a systems or population assistant
  would replicate), has a real, working existing precedent to model
  faithfully (FDS), and is independently valuable today.

**Migration impact / test plan / rollback**: as in the decision above.

**Known pre-existing gap, not introduced or fixed by this phase**:
`SECURITY_AND_OPENAI_INTEGRATION.md` section 14 asks that a specific
model ID not be hardcoded into engineering contracts. `gpt-4.1-mini` is
hardcoded in `qraAiProvider.ts` — but this exactly matches the pattern
already used, unchanged, in `src/lib/fds/aiProvider.ts` (four call sites)
and `src/lib/openai.ts` across this whole codebase; introducing model-ID
configurability only for the new QRA path would create an inconsistent,
partially-configurable system rather than fixing the real gap. Recorded
here as a known, pre-existing, codebase-wide item worth a future
cross-cutting fix, not addressed by this phase.

### Verification

- New tests: 7 `qraMaterialProposal.test.ts`, 7 `qraAiProvider.test.ts`.
- `tsc --noEmit`: clean. `eslint` on all new/changed files: clean, no
  warnings. Full `vitest run`: 173 tests pass across 34 files, no
  regressions.
- Live end-to-end proof through the real running app (not just unit
  tests, matching this programme's standing requirement): rebuilt with
  `next build --webpack`, started `prod`, opened the QRA case editor,
  typed a real plain-language description ("Propane refrigerant on the
  offshore separator train, stored as a pressurised liquid... closed
  refrigeration loop"), clicked "Ask assistant", and received a real
  `200 OK` response from a live OpenAI call. The response correctly:
  proposed sensible propane properties (molecular weight 44.1 g/mol,
  liquid density 510 kg/m³, LHV 46.35 MJ/kg, flammable endpoint
  21,000 ppm, hazard class `flammable_liquid`) with `provenanceStatus:
  "AI_SUGGESTED_UNCONFIRMED"`; correctly **omitted** `k_ratio` and
  `gas_constant_j_kgk` rather than inventing them, since they were not
  stated and are not universal constants for propane the way molecular
  weight is (exactly the behaviour `QRA_MATERIAL_INPUT_ASSISTANT_SYSTEM_RULES`
  asks for); and raised two genuinely relevant clarifying questions.
  Clicking Accept added a new material row to the live form with exactly
  those field values and an empty composition (confirmed by reading the
  live DOM input values directly) — the proposal card was removed from
  the review list on acceptance, and no other existing material row or
  form field was touched.

## Phase 7 — ChatGPT Output Analyst, first slice: QRA run interpretation (done)

`AI_OUTPUT_ANALYST_SPEC.md` is a 20-section spec covering source-term/
dispersion/fire/explosion/toxic-specific interpretation, interactive
risk-map point/contour interrogation, comparative analysis across
revisions, risk-reduction ranking, full report drafting, a "challenge
mode" for provenance drill-down, and multiple response styles. This
phase builds one real, grounded, end-to-end vertical slice — an
automatic interpretation of an already-complete QRA run (spec section 4
and section 11's "QRA interpretation" list) — modelled on this
codebase's own existing `interpretFdsResult()` precedent
(`src/lib/fds/aiProvider.ts`), and honestly defers the rest. See the
decision record below for what was left out and why.

### What was built

**`src/lib/calculations/qraRunSummary.ts`** — `buildQraRunSummaryForAi()`,
a pure function extracting a bounded, data-minimized context object from
an already-completed run's full stored output
(`SECURITY_AND_OPENAI_INTEGRATION.md` section 2: "avoid transmitting an
entire project/document set when a narrower structured subset is
enough"). A full run's output includes every scenario row's full
population-impact breakdown and the complete numerical risk grid — this
function keeps only key metrics, the top N scenario summaries, warnings/
limitations, source-basis references, and — tying Phase 5 directly into
Phase 7 — the grid's real `risk_point_breakdown_at_max_individual_risk`,
so the analyst's explanation of the peak-risk point is grounded in
Phase 5's real stored attribution, not inference.

**`qraAiPrompts.ts`'s `QRA_RUN_INTERPRETATION_SYSTEM_RULES`** — modelled
on FDS's `FDS_RESULT_SYSTEM_RULES`, extended with
`AI_OUTPUT_ANALYST_SPEC.md` section 3's authoritative-boundary rule
(never replace/recompute a deterministic value; label any of the
assistant's own advisory reads as such) and section 19's no-unsupported-
certainty rule (say plainly when something the summary doesn't contain,
e.g. an F-N curve or impulse value, is absent, rather than describing it
as calculated).

**`qraAiProvider.ts`'s `QraRunInterpretationResponseSchema`** — matches
section 4's automatic-run-summary fields (`narrative`,
`mostImportantResult`, `principalResultDrivers`, `majorAssumptions`,
`noteworthyAnomalies`, `limitations`, `suggestedNextChecks`) plus a
schema-enforced `advisoryOnly: true` literal — constrained at the OpenAI
strict-JSON-schema level too, so the response can never claim to be
anything other than advisory (section 20: "AI narratives are advisory/
draft until reviewed... must never silently promote a calculation or
project to Checked/Approved/Issued"). `MockQraAiProvider`/
`OpenAiQraAiProvider` extended with `interpretRun()`, following the same
pattern as `draftMaterial()`.

**New route `src/app/api/calculations/qra/ai/run-interpretation/route.ts`**
— modelled on `src/app/api/fds/ai/result-interpretation/route.ts`: loads
the run through the existing `getSavedRun()` (the same project-ownership
authorization already used by `runs/[runId]/route.ts` — no new access
mechanism invented), rejects a non-QRA or non-completed run, builds the
bounded summary, and returns the AI's interpretation. Never writes
anything back to the run.

**UI wiring in `QRAResultWorkspace.tsx`** — an "AI-assisted
interpretation" panel on the Summary tab, placed after (never merged
with) the deterministic metric cards and warnings, with its own "Ask AI
analyst" button and explicit "Advisory only... never a substitute for...
the deterministic result above" framing — matching the explicit UI-
separation requirement already established for FDS's result
interpretation feature in this codebase.

### Decision — scope: automatic run interpretation only, not the full spec

**Options considered**:
1. Build the full `AI_OUTPUT_ANALYST_SPEC.md` scope: hazard-family-
   specific interpretation (sections 6-10), interactive map point/
   contour click-to-explain (section 12), revision/sensitivity
   comparison (section 13), ranked risk-reduction suggestions
   (section 14), full report drafting (section 15), a provenance
   "challenge mode" (section 17), and multiple response styles
   (section 18).
2. Build one real, grounded, working vertical slice — an automatic
   interpretation of a completed run's own stored summary — and record
   the rest as a deliberate, reasoned deferral.

**Recommendation**: Option 2, adopted.

**Reason**: as with Phase 6, most of Option 1 either needs UI
infrastructure that does not exist yet or is meaningfully larger,
independent work:
- **Interactive map point/contour interrogation** (section 12) needs a
  literal clickable map UI, which Phase 5 already explicitly deferred
  (no map UI exists in this codebase, confirmed by reading
  `QRAResultWorkspace.tsx` again for this phase — risk-grid data is
  still a plain data table). Phase 5's `compute_risk_point_breakdown()`
  is real and already reused here for the *one* point this phase does
  interpret (the peak-risk grid cell); a general "click any point, ask
  about it" flow is the natural feature once a map UI exists, matching
  Phase 5's own revisit condition.
- **Hazard-family-specific interpretation** (sections 6-10 — source-term/
  dispersion/fire/explosion/toxic explanation with heat-flux/impulse/
  dose specifics) needs per-hazard grounding data this phase's summary
  does not build (e.g. thermal dose, impulse) — much of which does not
  even exist as a calculated value yet (Phase 4 already marked thermal/
  blast/toxic vulnerability `NOT_IMPLEMENTED` for the same reason: no
  approved correlation supplied). Describing hazard-specific detail the
  underlying engine cannot calculate would violate section 19 directly.
- **Comparative analysis** (section 13) needs a second run to compare
  against and a real "what changed" diff, which is a genuinely separate
  feature (comparing two summaries, identifying which inputs/model
  versions actually differ) — not a natural extension of a single-run
  narrative.
- **Report drafting** (section 15) and **risk-reduction ranking**
  (section 14) both depend on this phase's grounding-summary work being
  proven correct first (confirmed live in Verification below) — building
  them now, before that proof existed, would risk grounding a much more
  consequential document (a draft report) in an unverified pipeline.
- **Challenge mode** (section 17) and **multiple response styles**
  (section 18) are refinements on top of the same request/response shape
  already built here — real future work, not new design.
- **Automatic run interpretation** is exactly what
  `AI_OUTPUT_ANALYST_SPEC.md` section 4 names as the natural first
  capability ("after a model run, optionally produce a short engineering
  interpretation"), has a direct, proven precedent already in this
  codebase (FDS's `interpretFdsResult()`) to model faithfully, and is
  independently useful today.

**Migration impact**: None. No existing QRA schema, contract or stored
run changed shape; the new route only reads a run, never writes to one.

**Test plan**: `qraRunSummary.test.ts` (data-minimization — explicitly
asserts per-population-point and per-grid-cell fields never appear in the
built summary; bounded scenario count; graceful handling of missing/
malformed input), `qraAiProvider.test.ts` extended with
`QraRunInterpretationResponseSchema` tests (including that `advisoryOnly`
cannot be anything but `true`); `tsc --noEmit` clean; `eslint` clean;
full `vitest run` (184 tests, no regressions); live end-to-end proof
through the real running app with a real OpenAI call against a real,
previously-verified QRA run (see Verification).

**Rollback strategy**: All new files are additive; reverting the
`QRAResultWorkspace.tsx` panel/imports restores the prior result-view
exactly, with no schema/migration to undo.

**Revisit condition**: When a map UI exists (Phase 5's own revisit
trigger), extend this into general point/contour interrogation
(section 12). When an approved hazard-specific vulnerability correlation
is supplied (Phase 4's revisit trigger), extend the interpretation to
cite it. When a second run/revision comparison feature is needed,
build comparative analysis (section 13) as its own phase.

### Verification

- New tests: 7 `qraRunSummary.test.ts`, 6 additional
  `qraAiProvider.test.ts` cases (13 new total across both files).
- `tsc --noEmit`: clean. `eslint` on all new/changed files: clean, no
  warnings. Full `vitest run`: 184 tests pass across 35 files, no
  regressions.
- Live end-to-end proof through the real running app (not just unit
  tests): rebuilt with `next build --webpack`, started `prod`, opened the
  same real, previously-verified QRA case/run used throughout Phases 1-5
  ("Phase 5 regression + risk-point breakdown check", a `completed` run),
  clicked "Ask AI analyst", and received a real `200 OK` response from a
  live OpenAI call. The returned narrative correctly cited this run's own
  real, exact numbers — matching Phase 5's own live-verified figures
  precisely, not paraphrased or approximated: maximum individual risk
  `2.0767756872925964e-7` per year, and the peak-risk point's real 63.5%
  jet-fire / 36.4% explosion hazard split and weather-sector split
  (Neutral baseline 63.5% / Stable low wind 36.4%) — sourced directly
  from Phase 5's `risk_point_breakdown_at_max_individual_risk`, not
  invented. It correctly distinguished real scenario names/frequencies
  from its own advisory reads, and correctly stated that F-N-curve detail
  beyond the stored point count and dose-response data beyond conditional
  expected fatalities were not included in this run rather than
  describing them as calculated. `advisoryOnly: true` was present and
  the UI rendered the interpretation in a clearly separate panel below
  the deterministic metric cards, never merged with them.

## Phase 8 — Batch QRA/performance, first slice: a real measured fix + a reusable fingerprint utility (done)

`PHASED_IMPLEMENTATION_PLAN.md`'s Phase 8 task list names six items:
deterministic fingerprints, result caching, a batch execution service,
parallel independent calculations, resume/partial state, and large
spatial data performance. This phase grounds itself in an actual
measurement rather than guessing which of these matters most, fixes the
real bottleneck it found, builds a reusable fingerprint primitive, and
honestly defers the higher-risk, larger-scope items. See the decision
record below for what was left out and why.

### What was built

**A real, measured performance fix — `gas_dispersion_screening.py`'s
`_ground_concentration_grid()`.** Before touching anything, the real demo
QRA project (32 scenario rows, 41×31 risk grid) was profiled with
`cProfile`: `QRAModule.execute()` took **8.67 seconds**, and 703,248 of
its calls were to `_pasquill_gifford_sigmas()` — 8.9 of those 19.6
profiled seconds were inside `_ground_concentration_grid()` alone. Reading
that function found the actual bug: it recomputed `sigma_y`/`sigma_z`
once per `(x, y)` grid cell, even though `_pasquill_gifford_sigmas(x_m,
stability_class)`'s own signature takes no `y` argument at all — the
value is constant across every `y` row for a given `x`, so a 120×120
concentration grid (this module's own fixed visualization resolution)
was computing sigma 14,400 times instead of 120. The fix precomputes
sigma once per `x` value and reuses it across every `y` row — same
function, same inputs, same floating-point operations at each cell, only
the number of redundant calls changes.

**No physics changed.** Verified three independent ways before
committing: (1) a dedicated regression test
(`test_gas_dispersion_grid_performance.py`) checks the optimized
function's output against a preserved copy of the exact unoptimized
nested-loop reference implementation, cell-by-cell, across every
stability class; (2) the *entire* QRA module output and the *entire*
standalone `gas-dispersion-screening` module output were each diffed,
before-fix-vs-after-fix, field-by-field across the full nested JSON tree
(git-archiving the pre-fix tree to run both versions side by side) —
both **exactly equal** except the expected volatile
`calculation_timestamp`; (3) live through the real running app: the same
QRA regression project used throughout this programme was re-run
(new run 27 vs. the historical run 24, computed before this fix), and
the **entire `scenario_rows` array** — all 32 rows, including every
embedded dispersion concentration result — matched **exactly**.
`execute()` dropped from 8.67s to 4.60s in isolated timing (a ~47%
reduction); the profiled hot path inside `_ground_concentration_grid()`
now calls `_pasquill_gifford_sigmas()` `len(x_grid)` times instead of
`len(x_grid) × len(y_grid)` times, pinned by a dedicated call-count test.

**`src/lib/calculations/canonical.ts`** — `stableJsonStringify()`
(recursively sorts object keys before serializing, so two inputs with
the same data in different key order hash identically),
`sha256Utf8()`, and `canonicalInputFingerprint()`, satisfying
`PHASED_IMPLEMENTATION_PLAN.md`'s "deterministic fingerprints" task as a
real, tested, reusable primitive. Deliberately mirrors (not imports)
`src/lib/fds/canonical.ts`'s proven implementation — see Decision below
for why duplicated rather than shared, and why its cache-effect is not
yet wired into the shared run path.

### Decision — a real fix over a speculative one

**Options considered**:
1. Attempt to vectorize/optimize the risk-grid or scenario-evaluation
   loops QRA itself owns (`_scenario_frequency_rows()`'s per-scenario ×
   per-grid-point accumulation, or the marching-squares contour
   function), on the assumption that QRA's own "large spatial data" is
   the likely bottleneck.
2. Profile the real demo project first, fix whatever the profile
   actually shows, and document the finding either way.

**Recommendation**: Option 2, adopted.

**Reason**: Option 1's assumption was wrong. Profiling showed QRA's own
grid-accumulation and contour code cost a small fraction of total run
time; the dominant cost was inside `gas-dispersion-screening`, a
standalone, independently-registered, pre-existing module QRA calls
through `run_engine()` — the one authoritative execution path
(`docs/consequence/ARCHITECTURE.md` section 1). Optimizing the wrong
code based on assumption would have wasted effort and risked
unnecessary changes to QRA's own historically-validated arithmetic for
no real gain, exactly what this programme's discipline (measure, don't
guess; least disruption) argues against. Fixing the real, measured
bottleneck — in a shared module, benefiting every standalone caller of
`gas-dispersion-screening`, not just QRA — is the correct, evidence-led
scope for a phase literally named "performance."

### Decision — fingerprint utility built now, cache-hit short-circuit deferred

**Options considered**:
1. Wire a full result-caching short-circuit into
   `/api/calculations/run/route.ts` and `case-db.ts` now: canonicalize
   inputs, look up a prior completed run with an identical fingerprint
   for the same case, verify the *current* module version still matches
   (via the already-existing, cheap `schema` CLI command — no new Python
   needed) before trusting it, and skip re-invoking `run_engine()` on a
   genuine cache hit.
2. Build only the fingerprint primitive now (real, tested, reusable),
   and defer wiring an actual cache-hit short-circuit into the shared
   run-persistence path.

**Recommendation**: Option 2, adopted.

**Reason**: `saveCalculationCaseRun()`/`case-db.ts`'s run-persistence path
is genuinely complex and shared by **every** calculation module in this
portal, not QRA alone — it is transactional, handles case/project
auto-creation on a first run, enforces workflow-status gating (an
`Issued` case must be cloned before another run), and maintains a dual
Prisma/in-memory-store implementation for tests. A caching short-circuit
correct enough to trust there is real, valuable future work, but
touching that shared path carries cross-cutting blast radius across
every module in the portal (FDS, leak-frequency, all consequence
modules) disproportionate to a phase scoped "Batch **QRA**/performance" —
and this programme's own discipline (Phase 1's Decision 1, Phase 4 and
5's deferrals) has consistently preferred a real, tested, narrowly-scoped
piece over a broader change rushed into shared, critical code. The
fingerprint utility itself is genuinely useful today independent of
caching (e.g. detecting whether two saved runs had identical inputs) and
is the correct, safe foundation to build the caching short-circuit on in
a dedicated future pass.

**Migration impact**: None for either decision. The gas-dispersion fix is
a pure internal refactor with proven-identical output; `canonical.ts` is
new, unused-elsewhere code.

**Test plan**: `test_gas_dispersion_grid_performance.py` (4 tests:
cell-by-cell correctness against a preserved unoptimized reference
across every stability class, clamping behaviour, and the actual
call-count performance property); `canonical.test.ts` (9 tests: key-order
stability, recursive sorting, real value-change sensitivity); full
Python suite (187 tests) and full `vitest run` (193 tests), both with no
regressions; live end-to-end proof through the real running app (see
Verification).

**Rollback strategy**: The gas-dispersion fix is a single function's
internal refactor with proven-identical output — revertible by restoring
the prior nested loop. `canonical.ts` is additive and unused elsewhere.

**Revisit condition**: Build the cache-hit short-circuit as its own,
carefully-scoped, carefully-tested phase once there is real demand for
it (e.g. a batch/sensitivity workflow that would benefit materially).
Build the batch execution service, parallel execution, and resume/
partial-state once the caching foundation exists to make redundant work
in a batch cheap to skip.

**Deferred, not built this phase**: batch execution service (a new
UI/persistence/orchestration surface for running many cases/scenarios
together — substantial, independent product work); parallel independent
calculations (`runner.ts` spawns one Python subprocess per run today;
making concurrent runs safe needs its own investigation into shared
mutable state/resource contention before parallelizing, not assumed
safe); resume/partial state (depends on the batch execution service
existing first).

### Verification

- New tests: 4 `test_gas_dispersion_grid_performance.py`, 9
  `canonical.test.ts`.
- Full Python suite: 187 tests pass (was 183), `preflight.py` green.
  `tsc --noEmit`: clean. `eslint`: clean, no warnings. Full `vitest run`:
  193 tests pass across 36 files (was 184), no regressions.
- Correctness proven three independent ways (see "What was built" above):
  a dedicated unit-test oracle, a full before/after JSON diff of both the
  QRA and standalone gas-dispersion-screening module outputs, and a live
  before/after comparison through the real running app (historical run 24
  vs. new run 27) — **the entire `scenario_rows` array matched exactly**.
- Performance improvement measured directly, not estimated:
  `QRAModule.execute()` on the real demo project dropped from 8.67s to
  4.60s in isolated timing (both measured with the same interpreter,
  same machine, same inputs); the profiled call count inside
  `_ground_concentration_grid()` dropped from 14,400 sigma calls per
  120×120 concentration grid to 120, pinned by a dedicated regression
  test so a future change cannot silently reintroduce the redundancy.

## Phase 9 — Reporting/review workflow, first slice: an integrated QRA report with real signoff gating (done)

`PHASED_IMPLEMENTATION_PLAN.md`'s Phase 9 names six tasks: integrated QRA
report outputs, map figures, a model/version register, assumptions/
conflicts/warnings, Checked/Approved/Issued gates, and controlled
exports. Before building anything, the existing generic case-management
UI was read in full (`CaseActions.tsx`, `case-db.ts::changeCaseStatus()`)
to find what already exists versus what is a real gap — this found a
genuine, concrete gap worth closing rather than a vague target, and this
phase closes it alongside a real report assembly. See the decision
record below for what was deliberately left out.

### What was built

**A real, pre-existing gap found and closed: QRA's `checked_by`/
`approved_by` fields existed but were never checked.** `QRAResultWorkspace.tsx`'s
own Export Data tab already carried the note "Final reviewer-approved
report issue remains gated by the workflow state and report endpoint" —
a report endpoint that did not exist until this phase. Reading
`CaseActions.tsx` and `case-db.ts::changeCaseStatus()` confirmed the
generic Draft→Checked→Approved→Issued workflow-status control (shared by
every calculation module in the portal) lets any user flip a case's
status to `Approved` or `Issued` with only a free-text note — no
signoff-name check at all — even though QRA's own stored output has
always declared `review_approval.required_signoff_fields_for_final_issue:
["checked_by", "approved_by"]`, and `QRAProjectSetup` has always had real
`checked_by`/`approved_by` fields (already editable in
`QRAManualForm.tsx`'s Project Setup section) that were simply never
checked against that declared requirement anywhere.

**`src/lib/calculations/qraReport.ts`'s `buildQraReport()`** — a pure
function assembling `REPORTING_AND_EXPORT_SPEC.md` section 1's content
list from an already-completed run's stored output plus the case's own
workflow-status record: project/facility basis, methodology and
criteria, data sources, equipment/inventory summary, leak-frequency
basis, event-tree basis, weather basis, population/receptor basis,
consequence-model basis, vulnerability basis (an explicit tie-in to
Phase 4's `SCREENING_LEGACY` labelling), individual-risk results and risk
contour summary (tying in Phase 5's `risk_point_breakdown_at_max_individual_risk`),
PLL, F-N curve, top risk contributors, sensitivity results, assumptions,
warnings, limitations, and a model/version register. Every field is read
directly from stored data — nothing is calculated or invented
(`REPORTING_AND_EXPORT_SPEC.md` section 5).

**The real gate**: `buildQraReport()` computes `reviewApproval.blockingReasons`
by checking three things against the run's own declared requirement —
workflow status must be `Approved`/`Issued`, and (only because QRA's own
output already names them as required) `checked_by`/`approved_by` must be
non-empty — and only sets `reportStatus: "FINAL"` when all three pass.
This is a real, working instance of "Checked/Approved/Issued gates" for
QRA reports, achieved without modifying the shared, cross-module
`changeCaseStatus()` — see Decision below for why.

**Model/version register**: for each stored run, records QRA's own
actually-recorded version (`output.module_version`, authoritative for
that specific run) plus, for each consequence-mode sub-module QRA can
call, whether the run's real `scenario_rows[].consequence_results` keys
show it was actually invoked — not just configured. Honestly
distinguishes `recordedThisRun` (QRA's own version) from
`currentlyRegisteredCatalogueVersion` (sub-module versions, read from the
existing static `portal-catalogue.ts`, since per-run sub-module version
capture does not exist yet — see Decision) and
`internalKernelNotSeparatelyVersioned` (explosion screening, which calls
no separately registered module at all — confirmed by grep before
writing this, matching Phase 4's `SCREENING_LEGACY` finding).

**New route `src/app/api/calculations/qra/report/[runId]/route.ts`** —
same `getSavedRun()` project-ownership authorization already used by
`runs/[runId]/route.ts` and Phase 7's interpretation route. Read-only:
never writes to the run or the case.

**UI wiring in `QRAResultWorkspace.tsx`'s existing Export Data tab** — a
"Generate QRA report" button, a clearly-labelled `DRAFT`/`FINAL` status
banner naming the exact blocking reasons, the full review/approval
record, the model/version register, and a client-side JSON download —
filling in the tab's own pre-existing "PDF unavailable"/"DOCX
unavailable"/"XLSX unavailable" placeholders' promised "report endpoint"
for the first time.

### Decision — the gate lives in report generation, not in the shared status-change function

**Options considered**:
1. Modify `case-db.ts::changeCaseStatus()` itself to require
   `checked_by`/`approved_by` before allowing any case to move to
   `Approved`/`Issued`.
2. Leave `changeCaseStatus()` untouched; gate only QRA's own report
   generation on the same requirement, reading `checked_by`/`approved_by`
   and workflow status without writing to either.

**Recommendation**: Option 2, adopted.

**Reason**: `changeCaseStatus()` is shared by **every** calculation
module's case in this portal, not QRA alone — modifying its enforcement
semantics would change behaviour for FDS, leak-frequency, and every
other module's workflow, none of which declare a
`required_signoff_fields_for_final_issue` requirement the way QRA's
`review_approval` output does, and none of which were part of this
phase's scope or testing. This is the same cross-cutting-blast-radius
concern Phase 8 already identified and deferred for the same shared
persistence layer (`saveCalculationCaseRun()`), and the same resolution
applies: a real, working, correctly-scoped gate that reads the existing
data and reports the truth honestly is safer and no less real than one
that would need to be threaded through a generic function serving modules
this phase never examined. The report — the actual "final issue"
artifact `REPORTING_AND_EXPORT_SPEC.md` cares about — is where the
gate actually needs to bind, and building it there needed no change to
shared, cross-module code at all.

**Migration impact**: None. No existing schema, contract, or the shared
`changeCaseStatus()` function changed. `checked_by`/`approved_by` are
pre-existing `QRAProjectSetup` fields, already saved with every case.

**Test plan**: `qraReport.test.ts` (8 tests: basis/methodology
assembly, `DRAFT` vs `FINAL` status under every combination of workflow
status and signoff-field presence, real risk-result and
peak-risk-point-breakdown pass-through, the model/version register's
invoked-detection logic across all five sub-modules including the
explosion kernel case, honest empty `overrides`, and graceful handling
of missing/malformed input); `tsc --noEmit` clean; `eslint` clean; full
`vitest run` (201 tests, no regressions); live end-to-end proof through
the real running app (see Verification).

**Rollback strategy**: All new files are additive; reverting the Export
Data tab's new panel/imports in `QRAResultWorkspace.tsx` restores the
prior tab exactly, with no schema/migration to undo.

**Revisit condition**: If `changeCaseStatus()` itself should eventually
enforce per-module signoff requirements generically (reading each
module's own declared `required_signoff_fields_for_final_issue`), that
is real, valuable, but separately-scoped future work — revisit once a
second module declares its own such requirement and the generic pattern
is clear from two real examples, not one.

### Decision — scope: report assembly + a real gate, not the full spec

**Options considered**:
1. Build the full `REPORTING_AND_EXPORT_SPEC.md` scope: rendered map
   figures with north arrow/scale bar/legend, PDF/DOCX/XLSX rendering,
   CSV/Excel exports for every section-3 category, GeoJSON/KML exports,
   AI-assisted report-prose drafting (`AI_OUTPUT_ANALYST_SPEC.md`
   section 15, already scoped out of Phase 7), and per-run sub-module
   version capture threaded through `run_engine()`.
2. Build the report-assembly function and a real, working Checked/
   Approved/Issued gate now; defer document rendering, GIS export, and
   per-run version threading with reasoning.

**Recommendation**: Option 2, adopted.

**Reason**: as with every prior phase's scoping decision, most of Option
1 either needs infrastructure that does not exist yet or is independent,
substantial work:
- **Map figures** need a rendered map, which Phase 5 already deferred
  (no map UI exists in this codebase). The report's
  `riskContourSummary`/`individualRiskResults` carry the real numeric
  data a map would visualize; the image itself is the Phase 5 revisit
  trigger, unchanged.
- **PDF/DOCX/XLSX rendering** is a document-generation subsystem in its
  own right (templating, layout, pagination) — the Export Data tab
  already honestly marks these "unavailable" today; this phase adds a
  real, structured, downloadable JSON report (satisfying "controlled
  exports" at a genuine, working level) without pretending to solve
  document rendering in the same pass.
- **CSV/Excel exports per section 3 category and GeoJSON/KML** (sections
  3-4) are real, valuable, but separate export-format work building on
  the same underlying data this phase's report already assembles —
  natural next slices, not blocking this one.
- **Per-run sub-module version capture**: threading real invoked-module
  versions through `run_engine()`'s nested calls (rather than reading the
  static portal catalogue) would touch `screening_kernels.py`'s shared
  return contracts, used by every caller of those functions — exactly
  the kind of shared, physics-adjacent code this programme has
  consistently avoided touching without strong justification (Phase 8's
  gas-dispersion fix was justified by a measured, provable, single-
  function correctness proof; this would be a larger, riskier plumbing
  change for a labelling improvement). Recorded honestly (see
  `versionSource` in "What was built") rather than silently
  approximated.
- **AI-assisted report drafting** was already explicitly scoped out of
  Phase 7 for the same reason: it should build on a proven grounding
  pipeline, not run ahead of it.

**Migration impact / test plan / rollback**: as in the decision above.

### Verification

- New tests: 8 `qraReport.test.ts`.
- `tsc --noEmit`: clean. `eslint` on all new/changed files: clean, no
  warnings. Full `vitest run`: 201 tests pass across 37 files, no
  regressions.
- Live end-to-end proof through the real running app: rebuilt with
  `next build --webpack`, started `prod`, fetched
  `/api/calculations/qra/report/24` directly for the same real,
  previously-verified QRA run used throughout this programme. Confirmed
  real, correct output: `reportStatus: "DRAFT"` with the exact three
  blocking reasons (workflow status `Draft`; `checked_by` empty;
  `approved_by` empty); `individualRiskResults.maxIndividualRiskPerYear`
  and `pllPerYear` matching this run's already-verified stored values
  exactly; a model/version register correctly showing QRA's own recorded
  version, `gas-dispersion-screening`/`jet-fire-radiation`/
  `explosion-screening-kernel` correctly detected as invoked (matching
  this project's real scenario configuration) and
  `pool-fire-thermal-radiation` correctly detected as **not** invoked.
  Then verified the full UI path: loaded the same case/run in
  `QRAResultWorkspace.tsx`'s Export Data tab, clicked "Generate QRA
  report", and confirmed the same `DRAFT`/blocking-reasons banner and the
  Model/version register card rendered correctly in the live page.

## External package integration — AI consequence-report dossier (done)

Following Phase 9, the user supplied an externally-authored package
(`EIE_QRA_AI_Consequence_Report_Import_Package_Rev_C.zip`, generated
against the `QRA_Whole_Model_for_ChatGPT.zip` code-slice handed to
ChatGPT after Phase 8/9) adding a detailed, internal AI-facing
consequence-modelling dossier: a Markdown/JSON export retaining, per
scenario, the full deterministic engine detail (flame geometry,
radiation contours, dispersion concentration grids, pool geometry,
source-term methodology) that QRA's headline `consequence_results`
previously discarded, plus a structured technical-figure specification
register and an optional standalone `matplotlib` renderer producing real
PNGs from the stored deterministic data.

### Review discipline before integrating externally-authored content

Per this programme's security rules (`SECURITY_AND_OPENAI_INTEGRATION.md`
section 7: treat supplied content as data, not instructions) and this
session's own standing practice, the package was treated as untrusted
input to evaluate, not a command to execute. Before any file was
touched:

- Every doc (`README_FIRST.md`, `CODING_AI_IMPORT_PROMPT.md`,
  `docs/INTEGRATION_NOTES.md`) was read in full.
- `install_ai_report_patch.py` (the package's own one-command installer)
  was read line-by-line and **not executed** — its exact-string
  `replace_once()` transformations were instead applied by hand via the
  same edit tooling used throughout this programme, so every change
  could be reviewed and tested incrementally rather than trusted as a
  bulk write.
- Every `full_replacements/*` file was diffed directly against the real,
  current repository (not assumed to match) — `qra_module.py` and
  `consequence/screening_kernels.py` diffed to a small, genuinely
  additive set of changes (55 and ~35 lines respectively, matching the
  installer's own transformations exactly); `QRAResultWorkspace.tsx`'s
  diff initially looked like a full rewrite but was confirmed to be a
  CRLF/LF line-ending artefact only (`diff --strip-trailing-cr` showed
  the real diff was the same two small insertions the installer makes).
- Every new file (`ai_report_detail.py`, `qraConsequenceFigureSpecs.ts`,
  `qraAiConsequenceReport.ts`, the new API route, the export panel, the
  renderer tool) was read in full before being copied in.

### What was integrated

**`calculations/app/calculations/consequence/ai_report_detail.py`** —
pure reporting-retention extraction (no physics). Normalizes each
consequence mode's already-computed `raw_result` (jet-fire/dispersion/
pool-fire kernels have always returned this field, confirmed by reading
`screening_kernels.py` before trusting the package's assumption) into a
report-oriented `ai_report_detail` record, and compacts known-duplicate
dense structures (jet-fire's dense flux rasters, dispersion's duplicate
per-weather-case grids) so a QRA run's stored size stays bounded while
exact contour/geometry data is preserved.

**`qra_module.py`/`consequence/screening_kernels.py`** — six small,
additive edits: one import, four `mode_results[...]["ai_report_detail"]`
attachments (dispersion/jet_fire/explosion/pool_fire), one
`source_term`/`source_model_detail` retention addition in
`estimate_source_term()`. No existing key removed or restructured.

**New TypeScript**: `qraConsequenceFigureSpecs.ts` (builds a structured
`TechnicalFigureSpec`/`IllustrativeImagePrompt` register per scenario,
explicitly separating numerically-authoritative figures from
illustrative-only AI image prompts — the same "AI is not the solver"
discipline this whole program has followed since Phase 6/7),
`qraAiConsequenceReport.ts` (assembles the full dossier and renders it to
Markdown, with explicit "never invent a missing number" instructions to
the receiving AI), the new `GET /api/calculations/qra/ai-report/{runId}`
route (same `getSavedRun()` authorization pattern as every other QRA
route in this programme), and `QRAAiConsequenceReportExportPanel.tsx`
(added to the Export Data tab, alongside — not replacing — Phase 9's
integrated report panel).

**`tools/render_ai_report_figures.py`** — a standalone, optional
`matplotlib`-based CLI (not part of the running app) that resolves a
figure spec's `dataReferences` back to the exported JSON's stored
deterministic data and renders a real PNG; skips (rather than
fabricates) a figure when the underlying stored data isn't usable.

### Verification performed independently, not just trusted from the package's own claims

- Full Python suite: 192 tests pass (was 187; +5 from the package's own
  `test_ai_report_detail.py`, copied in unmodified after being read and
  judged well-targeted). `preflight.py` green.
- The package's own regression claim (legacy liquid source-term
  numerical equivalence) was independently re-proven, not just trusted:
  `estimate_source_term()` was called for both a liquid and a gas
  material, once with the pre-patch code (`git stash`) and once with the
  patch applied, and every pre-existing field in the output matched
  exactly (only the new `source_model_detail` key differed) — confirmed
  populated and non-empty for both regimes.
- The existing `consequence_scenario_module.py`/Fire-and-Explosion-Study
  pool-fire test suites (46 tests, sharing `screening_kernels.py` with
  QRA) were re-run explicitly to confirm the shared-kernel change did not
  regress the orchestrator or the other consumer module.
- `tsc --noEmit` and `eslint`: clean (three genuine unused-variable
  warnings found in the supplied `qraConsequenceFigureSpecs.ts` and
  fixed — dead local extractions with no behavioural effect).
- New test coverage added for the TypeScript half, which the package
  itself did not include: `qraAiConsequenceReport.test.ts` (10 tests,
  built from a real run-24-shaped fixture — the same regression project
  used throughout this programme — covering report assembly, the
  detailed-vs-legacy-headline distinction, figure generation, and
  Markdown rendering). Full `vitest run`: 211 tests pass (was 201), no
  regressions.
- `next build --webpack` production build succeeded with the new
  `/api/calculations/qra/ai-report/[runId]` route registered.
- Live verification through the real running app was partial: the
  browser session's login was lost on server restart (as in Phase 6/7/9)
  and could not be re-established (entering credentials is outside this
  session's own permitted actions). A real, unauthenticated HTTP request
  to the new route through the live server returned the correct `403`
  with no server error, confirming the route/module wiring loads
  correctly end-to-end; no console errors were observed. **Full
  logged-in UI verification (fresh QRA run → download Markdown/JSON →
  inspect content) is still owed** and should be completed once a
  session is available — see the master prompt's own acceptance rule for
  this package, which this document does not yet claim satisfied.

### Known gaps, honestly carried over from the package's own documentation

- `tools/render_ai_report_figures.py` requires `matplotlib`, not
  currently a dependency of the main `calculations/` runtime — it is a
  standalone offline tool, not part of the running app, so this is not a
  blocker, but installing it (`pip install matplotlib` in the
  `.test-venv`) is required before using the renderer.
- Historical runs saved before this integration only have headline
  consequence values — the dossier honestly labels those models as
  detail-unavailable and instructs the receiving AI not to reconstruct
  missing detail, rather than silently reinterpreting old results. A
  fresh QRA run is required to capture detailed records.
- Smoke, general VCE, toxic dispersion/dose, flash fire and BLEVE modes
  are not QRA consequence branches in this codebase today; the generic
  `_generic_detail()`/`genericFigures()` adapter preserves whatever a
  future such mode's stored result actually contains without inventing
  fields, exactly matching this programme's own established practice
  for `NOT_IMPLEMENTED`/unmodelled hazards (Phase 4).

## Phase 10+ — not started

`PHASED_IMPLEMENTATION_PLAN.md`'s Phase 10+ (new physical models —
pool evaporation/rainout, flashing/two-phase detail, flash fire, general
VCE, and further priorities, each requiring its own separate engineering
specification and validation package) has not been started. None of it
is claimed complete. This section will be updated as work proceeds,
matching this document's Phase 1-9 entries.
