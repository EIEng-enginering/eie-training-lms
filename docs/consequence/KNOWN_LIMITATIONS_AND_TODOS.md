# Consequence Modelling Engine — Known Limitations and TODOs

Honest status as of Phase 1 (release-flow → gas-dispersion/jet-fire) plus
nine follow-up passes: (1) `qra_module.py`'s gas-phase source-term bypass
fix, (2) extracting a shared `consequence/screening_kernels.py` so
`fire_explosion_study_module.py` no longer depends on `qra_module.py`'s
private functions — which also surfaced and fixed a real, pre-existing
jet-fire mass-flow bug shared by both modules, (3) changing
`ConsequenceScenarioModule`'s own `release` field default to
`"Auto (Regime-Detected)"`, (4) a documented decision to keep
`jet-fire-radiation`'s internal screening-orifice duplicate rather than
remove it, (5) adding `consequence` to `portal-catalogue.ts`'s browse
grid, (6) a real third edge: `release-flow-rates → poolFire`, backed by a
new `estimate_pool_formation()` kernel, (7) closing two gaps a self-audit
found in pass 6's own work: the `poolFire` edge wasn't registered in the
typed mapping table, and its `pool_area_m2` didn't support case overrides
the way every other mapped value does, (8) giving `qra_module.py` and
`fire_explosion_study_module.py` their own pool-fire consequence mode,
reusing the same shared kernel rather than a third independent
implementation, and (9) closing a gap pass 8 itself left behind: the new
pool-fire settings weren't reachable from either module's actual manual
entry form (see below).
Read alongside `EXISTING_MODULE_AUDIT.md` (what was found) and
`ARCHITECTURE.md` (what was designed and why). Nothing in this file should
be treated as "will be fixed automatically" — each item needs deliberate
follow-up work.

## What Phase 1 actually built and verified

- `calculations/app/calculations/engine.py::run_engine()` — the one
  authoritative execution path. `calculations/run_module.py`'s `run`
  command now calls it internally; its external stdin/stdout JSON contract
  is unchanged (verified by direct CLI invocation, not just unit tests).
- `ConsequenceScenarioModule` (`consequence-scenario`, slug `consequence`)
  — registered as an ordinary 14th `CalculationModule`, reusing the
  existing Project/Case/Run persistence, role access (trainer/admin/
  super-admin only, same default-deny as every module not on the student
  allowlist), and catalogue listing. No new Prisma tables, no new API
  routes.
- Two real edges wired: `release-flow-rates → gas-dispersion-screening`
  and `release-flow-rates → jet-fire-radiation`, both sourced from one
  release node (siblings, not a series chain).
- **Zero changes to the physics in `release_flow_rates.py`,
  `gas_dispersion_screening.py`, or `jet_fire_radiation.py`** — confirmed
  possible because all three already declared compatible fields/units
  (kg/s throughout).
- Provenance recorded per mapped value (`CALCULATED` from the upstream
  module/node/output path, or `ASSUMED_USER_APPROVED` with the calculated
  value preserved if a scenario override was supplied — development
  prompt section 25).
- Per-node status states implemented and tested: `COMPLETE`, `FAILED`,
  `BLOCKED` (a release failure blocks both downstream siblings without
  raising out of the whole scenario), `NOT_APPLICABLE` (a node disabled via
  `calculation_settings`, or — as of follow-up pass 6 — `poolFire` on a
  non-liquid release or an unconfigured `pool_overrides`), `NOT_IMPLEMENTED`
  (reported explicitly for `flashFire`/`vce`/`toxicDispersion` — never
  silently omitted; `poolFire` graduated out of this list in pass 6).
- 21 unit tests across `test_engine.py`, `test_mappings.py`,
  `test_consequence_scenario_module.py`, all passing against the real
  registered modules (not mocks) — including the section-34 acceptance
  test that a node's result carries the exact `moduleKey`/`moduleVersion`
  a standalone run of that module reports.
- `calculations/preflight.py` updated and passing with the new module
  registered — deploy-time schema coverage now includes it.

**Follow-up pass 1**: `qra_module.py`'s gas-phase source-term estimate now
also goes through `run_engine("release-flow-rates", ...)` (a new, purely
additive `"Auto (Regime-Detected)"` mode on `release_flow_rates.py`, proven
numerically identical to QRA's previous direct call), closing one of the
two real bypasses the audit found. See the next section for exactly what
is and isn't covered by this (the liquid-phase branch is deliberately
still unfixed).

**Follow-up pass 2**: `qra_module.py`'s private, underscore-prefixed
screening functions (`_estimate_source_term`, `_run_dispersion_screening`,
`_run_jet_fire_screening`, `_run_explosion_screening`) are now thin
QRA-specific adapters over a new shared, public module,
`calculations/app/calculations/consequence/screening_kernels.py`
(`estimate_source_term`, `run_dispersion_screening`,
`run_jet_fire_screening`, `run_explosion_screening`). Both `qra_module.py`
and `fire_explosion_study_module.py` now call these public kernels — the
latter no longer imports `qra_module.py`'s private functions at all
(closing follow-up item 2 below). `QRAMaterial` and `HazardousMaterial`
needed no changes: the kernels accept anything satisfying the
`ScreeningMaterial`/`ScreeningWeatherCase` structural `Protocol`s, which
both models already do field-for-field.
`test_cross_module_source_term_equivalence.py` proves both modules now get
numerically identical source-term output (gas and liquid phase) for
equivalent inputs — the actual point of the extraction, not just a style
cleanup.

While porting `_run_jet_fire_screening`, a real, pre-existing bug in
**both** modules was found and fixed, not a side effect introduced by the
refactor: `JetFireRadiationModule`'s own schema default for
`mass_flow_source` is `"screening_orifice"`, which makes it discard
whatever `mass_flow_kg_s` is passed in and recompute its own estimate from
`hole_diameter_mm`/`upstream_pressure_bar` — two fields neither module's
jet-fire payload ever set, so they silently fell back to *that* schema's
generic defaults (10 mm / 10 barg), unrelated to the real scenario's hole
size, pressure, or computed release rate. The kernel now explicitly forces
`mass_flow_source="entered_mass_flow"` so the module actually uses
`source_term["mass_rate_kg_s"]`, which is what both modules always
intended. Verified two ways: `tests/test_screening_kernels_jet_fire.py`
pins the fix against a reconstruction of the old (buggy) payload shape,
and a real end-to-end QRA run through the running app showed a live
scenario using its actual computed mass rate (1.51 kg/s) to drive a 15.36 m
jet-fire threshold radius — previously that scenario's jet-fire radius
would have been computed from a generic 10 mm/10 barg screening estimate
instead, regardless of the scenario's real 6 inch valve / 35 barg basis.
A real end-to-end `fire-explosion-study` run (both a gas- and a
liquid-phase scenario, via the real running app and real Python
execution, not just unit tests) also completed successfully post-refactor
with non-zero, physically sensible jet-fire/dispersion/explosion outputs
for both phases.

**Follow-up pass 3**: `ConsequenceScenarioModule`'s `release` field now
defaults to `{"mode": "Auto (Regime-Detected)"}` instead of
`{"mode": "Gas Leak / Restriction"}`. This is safe as the default because
`auto_path_discharge_fast()`'s three possible branches (gas, liquid,
screening two-phase/flashing) all return a `mass_flow_kg_s` key, so the
mapping this orchestrator relies on
(`module_result.outputs.mass_flow_kg_s`) still resolves regardless of
which phase is detected — unlike `"Vessel Blowdown"`, which was never the
default and still correctly reports the dispersion/jet-fire nodes as
`BLOCKED` (confirmed unaffected by
`test_vessel_blowdown_override_still_blocks_downstream_after_the_default_change`).
A scenario can still force a specific mode by overriding `release.mode`.
Verified both ways (gas- and liquid-phase, no `mode` override supplied) by
`test_consequence_scenario_module.py`'s new tests, and by two real
end-to-end runs through the running app: a pure-methane gas scenario
correctly auto-detected `"choked gas"` and completed all three nodes, and
a water/liquid scenario correctly auto-detected `"liquid"` and completed
the release node. Note: release-flow-rates' *own* schema default
composition (a heavier 10-component mix, not the orchestrator's concern)
flashes to `"screening two-phase / flashing"` at its own default P/T
rather than a clean gas phase — pre-existing behavior, unrelated to this
change, and still resolves the mapping correctly since that branch also
returns `mass_flow_kg_s`.

**Follow-up pass 6**: a real second edge, `release-flow-rates → poolFire`,
closing follow-up item 3. Scoped first in
`docs/consequence/POOL_FORMATION_MODEL_SCOPE.md` (Decisions 1-5), then
implemented per that scoping's checklist. New public kernel
`consequence/screening_kernels.py::estimate_pool_formation()` — a
fixed-depth mass-balance estimate (`pool_area_m2 = released_mass_kg /
(density_kg_m3 * depth_m)`), reusing the same core relationship
`oil_spill_dispersion.py`'s `_batch_contact_radius_m()` already applies to
marine slicks, without that function's marine-specific turbulent-diffusion
term. Two explicit confinement modes, no silent default between them:
`"bunded"` (pool area = the stated `bund_area_m2`; depth capped at
`bund_wall_height_m` if given, flagging `bund_overflow` if the uncapped
depth would exceed it) and `"unconfined"` (depth = a caller-supplied
`unconfined_depth_m` — **deliberately no built-in default**, per your own
explicit direction when this was scoped: every credible default is
surface/fluid-dependent enough that picking one would be exactly the kind
of unstated assumption this codebase's other screening kernels avoid).

Wired into `ConsequenceScenarioModule` as a new `pool_overrides` field
(mirroring `dispersion_overrides`/`jet_fire_overrides`) and a
`run_pool_fire` flag on `calculation_settings` (default `true`), hand-wired
via a new `_run_pool_fire_node()` method — still no DAG/plugin framework;
three hand-wired edges off one release node doesn't meet the threshold
item 3 itself named for building one. `poolFire` only applies to a
release whose `release-flow-rates` output includes a liquid volumetric
flow (`vol_flow_m3_s`) — a more robust signal than the `regime` string,
since `"Liquid Leak / Restriction"` mode doesn't always populate `regime`.
A gas-phase or two-phase/flashing release, or a liquid release with no
`pool_overrides.confinement_mode` configured, reports `poolFire` as
`NOT_APPLICABLE` with a clear reason — never a validation error and never
silently skipped. `poolFire` has graduated out of `NOT_IMPLEMENTED_OUTCOMES`
entirely (it's implemented now, not just added to the list).
`MODULE_VERSION` bumped to `v0.2.0` for this real capability addition.

Density is derived from the release node's own liquid-discharge output
(`mass_flow_kg_s / vol_flow_m3_s`) rather than re-entered — the
orchestrator still has no material/density concept of its own, unlike
`qra_module.py`/`fire_explosion_study_module.py`. Released mass reuses the
exact same `min(inventory_kg, mass_flow_kg_s * release_duration_s)` logic
`estimate_source_term()` already uses for QRA/FEA, via new
`inventory_kg`/`release_duration_s` fields on `pool_overrides`.
`pool_shape="equivalent_area"` + `pool_area_m2` is used to hand off to
`pool-fire-thermal-radiation`, which already computes its own equivalent
diameter internally — no diameter conversion needed on the calling side.

30 new unit tests (11 for `estimate_pool_formation()` covering both
confinement modes, the bund-overflow case, and validation errors; 8 for
the orchestrator's new `poolFire` node covering gas-phase/unconfigured
`NOT_APPLICABLE`, bunded/unconfined `COMPLETE`, a missing-bund-area
`FAILED` node that doesn't corrupt the rest of the scenario, the
`run_pool_fire` disable flag, and invalid `confinement_mode` raising at
validation) — full suite (56 tests) and `preflight.py` pass. Verified
end-to-end through the real running app: a bunded liquid scenario (water,
8 barg/20°C, 40 m² bund) completed with `pool_area_m2 = 40` (the bund
footprint) and a `7.14 m` equivalent diameter; an unconfined liquid
scenario (10 mm assumed depth) completed with a real mass-balance
`pool_area_m2 = 122.8 m²`; a gas-phase scenario correctly reported
`poolFire` as `NOT_APPLICABLE` with the expected reason.

**Still explicitly out of scope, matching the scoping document's own
non-goals**: no time-dependent spreading dynamics, no burn-rate-limited
pool growth, no wind-driven elongation, no sloped-terrain modelling; still
no generic DAG/plugin execution framework. (QRA and Fire and Explosion
Study gaining their own pool-fire mode, named here as a deferred
follow-up when this pass landed, is now done — see follow-up pass 8.)

**Follow-up pass 7**: a self-audit against the development prompt (§12,
§25) found two real gaps in pass 6's own `poolFire` edge, both fixed here.

*Gap 1 — the edge wasn't registered.* `consequence/mappings.py`'s
`CHAIN_MAPPINGS` documents the `dispersion`/`jetFire` edges as typed,
testable `VariableMapping` records; `poolFire`'s density/mass derivation
was hand-written inline in `_run_pool_fire_node()` instead, with no
registry entry. Fixed by adding a third `CHAIN_MAPPINGS` entry
(`release-flow-rates → pool-fire-thermal-radiation`, `to_path=
"pool_area_m2"`). Since `pool_area_m2` is computed from **two** upstream
fields (`mass_flow_kg_s` and `vol_flow_m3_s`) via
`estimate_pool_formation()`, not a literal one-field passthrough like the
other two edges, `VariableMapping` gained a new `derived: bool = False`
field — `True` on this entry, documenting that a caller must not
`resolve_path()` `from_path` and expect it to equal `to_path`'s value the
way it can for the other two. `test_mappings.py` now asserts 3 registered
edges and that exactly the pool-fire one is marked `derived`.

*Gap 2 — no override support.* `pool_area_m2`'s provenance was a
hard-coded `CALCULATED` dict with no override-shadowing logic, unlike
`mass_rate_kg_s`/`mass_flow_kg_s`, which both support a scenario
overriding the calculated value while the original calculation is
preserved (`ASSUMED_USER_APPROVED` + `supersedes`, development prompt
§25 — "never erase the original calculation"). Fixed by routing
`pool_area_m2` through the same `_apply_mapped_value()` helper the other
two edges already use, instead of a hand-built dict — no new override
logic was needed, just reusing what already existed.
`test_pool_area_m2_override_preserves_the_calculated_value_in_provenance`
pins this, and it was verified live through the running app: a scenario
overriding `pool_overrides.pool_area_m2` to `12.5` (with a reason,
"measured spill footprint on site") produced a `pool-fire-thermal-
radiation` result actually using `12.5`, while provenance still recorded
the original mass-balance calculation (`122.81 m²`) under `supersedes`,
not erased.

Full suite (59 tests, 4 new) and `preflight.py` pass.

**Follow-up pass 8**: `qra_module.py` and `fire_explosion_study_module.py`
both gain a `pool_fire` consequence mode, reusing a new
`consequence/screening_kernels.py::run_pool_fire_screening()` kernel
rather than a third independent implementation — the same discipline as
every other consequence mode both modules already share
(`run_dispersion_screening`, `run_jet_fire_screening`,
`run_explosion_screening`).

`estimate_source_term()` now also reports `density_kg_m3` (only ever
populated for a liquid-phase source term — the density already computed
internally for the `liquid_discharge()` call, simply exposed rather than
re-derived by every caller). `run_pool_fire_screening()` raises `ValueError`
for a gas/two-phase source term (`density_kg_m3` absent) rather than
producing a meaningless pool, delegates the actual area/depth calculation
to `estimate_pool_formation()` (unchanged, the same kernel
`consequence_scenario_module.py`'s `poolFire` edge uses), then calls
`run_engine("pool-fire-thermal-radiation", ...)` with
`pool_shape="equivalent_area"` and the computed `pool_area_m2`.

Threshold-to-radius resolution reuses `pool-fire-thermal-radiation`'s own
2D wind-tilted contour search (`people_criterion_set="people_user"` with
one caller-supplied level) rather than reimplementing it — `radius_m` is
the maximum distance across that contour's polyline, a conservative
envelope since the AGA/Thomas tilt correlation makes the flame (and
therefore the contour) asymmetric downwind, not a circle. Fuel selection
matches follow-up item 4's precedent for jet-fire's screening_orifice:
the module's own validated, locked `"diesel_large_pool"` burning-rate
model (NISTIR 6546) is used regardless of the material's real identity,
since neither `QRAMaterial` nor `HazardousMaterial` carry burning-flux or
Babrauskas constants — only `heat_of_combustion_kJ_kg` is overridden from
the material's `lower_heating_value_mj_kg` when known. An honest,
pre-existing-pattern limitation, not a new one: a non-diesel liquid's
burning flux is still screened using the diesel correlation.

Both modules' wiring mirrors their existing per-mode pattern exactly:
`QRAConsequenceSettings` gained `enable_pool_fire_screening` (default
`False`, unlike the other three modes — pool fire needs a confinement
basis with no sensible default, so enabling it with nothing configured
would just warn every run) plus `pool_fire_threshold_kw_m2` and the same
four confinement fields `ConsequenceScenarioModule`'s `pool_overrides`
already has; `FireExplosionScenario` gained the identical five fields
directly (matching its existing `jet_fire_threshold_kw_m2`/
`explosion_overpressure_threshold_kpa` per-scenario pattern), and
`"pool_fire"` was added to `VALID_CONSEQUENCE_MODES`. A non-liquid source
term or an unconfigured `confinement_mode` produces a warning, not a
crash or a silently-skipped mode — matching this codebase's established
"never fake missing capability, never crash the whole scenario for one
mode" discipline. `qra_module.py`'s `_dominant_radius()`/
`_individual_vulnerability_by_mode()` needed **zero changes** — both were
already generic over `mode_results`, confirmed by
`test_pool_fire_participates_in_dominant_radius_like_every_other_mode`.
`fire_explosion_study_module.py` needed the usual per-mode plumbing
(`pool_fire_result` in the results template, a `pool_fire_rows` list
alongside `dispersion_rows`/`jet_fire_rows`/`explosion_rows`, the matching
summary-card/metric/log-line additions, `export_context()`) since that
module's row/summary construction isn't as generic as QRA's.

13 new tests (6 for `run_pool_fire_screening()` — both confinement modes,
a stricter threshold never giving a smaller radius, gas-phase rejection,
invalid confinement mode; 7 for QRA's mode wiring; 6 for Fire and
Explosion Study's) plus regression coverage that `estimate_source_term()`'s
new `density_kg_m3` field didn't change any existing behavior. Full suite
(78 tests) and `preflight.py` pass. Verified end-to-end through the real
running app: a QRA scenario with a liquid material and bunded pool-fire
screening enabled produced a real `pool_fire` consequence result
(`pool_area_m2=40`, `radius_m≈15.4`) alongside its existing `jet_fire`
result for the same scenario; a Fire and Explosion Study scenario with
unconfined pool-fire screening produced a real result
(`pool_area_m2≈157`, `radius_m≈24.6`) and correctly became the scenario's
`dominant_mode`.

**Follow-up pass 9**: pass 8's own settings were fully functional through
the API but unreachable through either module's actual manual-entry form
— a gap found by checking `src/components/calculations/QRAManualForm.tsx`
and `FireExplosionStudyManualForm.tsx` directly rather than assuming
"backend done" meant "feature done." Both modules' `consequence_modes`
field was already free-text/comma-separated, so a user could already type
`pool_fire` as a mode with no code change — but `enable_pool_fire_screening`,
`pool_fire_threshold_kw_m2`, and the three confinement fields weren't in
either form's field list, so a user could select the mode but not
configure or enable it without editing raw JSON.

Fixed by adding the same fields both modules' backends already accept:
`QRAManualForm.tsx` gained a checkbox and five inputs (one `<select>` for
confinement mode, matching this file's existing `facility_type`/
`study_purpose` select pattern; four number inputs) in the "Consequence
Model Setup" section, next to the existing jet-fire/explosion threshold
fields. `FireExplosionStudyManualForm.tsx` gained four entries in its
existing `[key, label].map(...)` numeric-field array plus one `<select>`
next to the existing `review_status`/`provenance_mode` selects; the
"Add manual scenario" button's default row object was also updated so a
newly-added scenario has the same fields as an edited one.

Verified with `tsc --noEmit` (clean) and live through the real running
app (rebuilt via `next build`, not just the pure-Python re-sync shortcut
used for backend-only changes, since this is a frontend change): the new
QRA checkbox toggled correctly, the new confinement `<select>` and number
inputs updated React state correctly, and a full click-through run
(Run model → results page) saved a real run with
`enable_pool_fire_screening: true`, `pool_fire_confinement_mode: "bunded"`,
`pool_fire_bund_area_m2: "40"`, `pool_fire_bund_wall_height_m: "0.6"` in
its persisted inputs — confirming the form, not just the API, now drives
this feature end to end. The Fire and Explosion Study form's new fields
were confirmed to render and default correctly (confinement `<select>`
defaults to `""`, matching the backend's "no default, require the field"
convention) via the same rebuild.

(Incidental finding during this verification, not a regression: the
`dev` Next.js server on this machine intermittently stalls at "Loading
calculation inputs..." for a module page — confirmed on `jet-fire`, a
module untouched by any pass in this document, so it's a pre-existing
environment quirk, not something introduced here. The `prod` standalone
build did not exhibit it. Not investigated further as out of scope for
this pass.)

## Explicit non-goals this phase, per the development prompt's own scope

- No DAG/graph execution framework — three edges (dispersion, jet fire,
  and — as of follow-up pass 6 — pool fire) are hand-wired in
  `ConsequenceScenarioModule.execute()`. A real generic orchestrator is
  deferred until there are enough edges to justify one.
- No branching/ignition-probability model, no frequency ledger, no
  receptor model, no geospatial contours, no event tree.
- No new UI beyond the existing generic calculation-run page
  (`/calculations/consequence`, via the ordinary `catalog.ts`-driven
  route) — no bespoke "Integrated Consequence Analysis" workspace, no
  node-by-node visual tree. The scenario's JSON-blob input fields
  (`release`, `meteorology`, etc.) are edited the same way `qra`'s/
  `hazid`'s JSON fields already are today.
- Not added to `portal-catalogue.ts`'s marketing/browse grid — reachable
  by direct URL and the generic `/api/calculations/run` API, not yet
  discoverable from the calculations landing page.
- **`qra_module.py`'s gas-phase release bypass is fixed** (as of the
  follow-up pass after Phase 1): `_estimate_source_term()` now calls
  `run_engine("release-flow-rates", ..., mode="Auto (Regime-Detected)")`
  instead of instantiating `ScreeningThermo`/`FlowCalculator` directly.
  `"Auto (Regime-Detected)"` is a new, purely additive
  `release-flow-rates` mode (existing modes' behavior unchanged) that
  exposes the exact same phase-detection dispatch QRA's blowdown
  simulation already used internally
  (`FlowCalculator.auto_path_discharge_fast`), now available as a
  first-class standalone mode too. Proven numerically identical to the
  old direct call for the gas-phase case by
  `calculations/tests/test_release_flow_rates_auto_mode.py` and
  `calculations/tests/test_qra_source_term.py`, and verified end-to-end
  through the real running app (a live QRA run's "Immediate ignition jet
  fire" scenario row showed a real mass rate flowing into a real jet-fire
  radiation result).
  - **The liquid-phase branch is deliberately still unfixed** —
    `release-flow-rates`'s own "Liquid Leak / Restriction" mode always
    derives liquid density from its own composition flash, while QRA has
    always used the material record's stated `liquid_density_kg_m3` (or a
    650.0 fallback) directly. Routing liquid materials through the module
    would silently change QRA's liquid-phase numeric results — a genuine
    physics decision, not a mechanical bypass fix, and explicitly left for
    a separate, deliberate decision rather than folded into this pass.
- `fire_explosion_study_module.py`'s coupling to `qra_module`'s private
  underscore-prefixed functions is **fixed** (follow-up pass 2, above) —
  both modules now depend on the shared, public
  `consequence/screening_kernels.py` instead.
- `jet-fire-radiation`'s and `smoke-fire-visibility`'s independent
  duplicate implementations of release-rate/burning-flux physics are
  **not fixed** — `jet-fire-radiation`'s duplicate is simply *bypassed* by
  the shared kernel (which forces `mass_flow_source="entered_mass_flow"`),
  not removed from the module itself. This is now a settled decision, not
  just deferred scope — see follow-up item 4, below: the duplicate is a
  legitimate, catalog-advertised standalone-mode fallback, deliberately
  kept.
- `pool-fire-thermal-radiation`'s and `smoke-fire-visibility`'s
  non-standard `"1.0-screening"` version-string format is documented, not
  changed.

## Real, honest gaps in what Phase 1 can detect or represent

- **No applicability-range signal exists on any of the three wired
  modules.** `run_engine()`'s `validity.applicable` is only ever set to
  `false` when `execute()` raises — it cannot detect "ran successfully but
  the inputs are outside the correlation's real physical range" (e.g. a
  Reynolds number outside a valid regime), because none of the three
  modules expose that as a queryable check today (confirmed by the audit
  — the real range checks that do exist, e.g. pool-fire's 200 m diameter
  cap, live inline in private helper functions, not through `validate()`
  as a reusable signal).
- **`normalized_inputs` on `EngineeringCalculationResult` is not truly
  normalized** — no registered module's `execute()` returns its
  post-`validate()` normalized payload separately from its result, so this
  field is currently just an echo of the raw payload passed in. A future
  phase wanting real normalized-value provenance would need each module's
  `execute()`/`validate()` to expose that, which is a larger, module-by-
  module change.
- **Only `mass_flow_kg_s` is mapped.** Pressure, temperature, and
  composition are not threaded from `release-flow-rates` into
  `gas-dispersion-screening`/`jet-fire-radiation` even though both
  downstream modules have their own independent (and potentially
  inconsistent) versions of some of these — e.g. wind speed is now shared
  via `meteorology`, but ambient temperature/pressure are not.
- **`ConsequenceScenarioModule`'s `release` field only exercises
  `release-flow-rates`'s "Gas Leak / Restriction" mode well.** Other
  modes (Vessel Blowdown, Two-Phase/Flashing, Liquid Leak, ISO 5167) are
  reachable by overriding `release.mode`, but only Vessel Blowdown was
  actually tested against the chain (it correctly reports `BLOCKED` with a
  clear reason, since its output has no single `mass_flow_kg_s`) — the
  liquid/two-phase modes' output shapes were not individually verified
  against the mapping.

## Follow-up work, roughly in priority order

1. ~~Fix `qra_module.py`'s `release-flow-rates` bypass~~ — **done**, gas
   phase only (see above). Decide whether to also route the liquid-phase
   branch through the module, which requires first deciding whether
   `release-flow-rates`'s "Liquid Leak / Restriction" mode should accept
   an optional density override (matching QRA's existing convention)
   rather than always deriving density from its own flash — a genuine
   physics-behavior decision, not a mechanical follow-on to the fix above.
2. ~~Give `fire_explosion_study_module.py` a stable, non-private API to
   depend on instead of `qra_module`'s underscore-prefixed functions~~ —
   **done** (follow-up pass 2, above); also fixed a real shared jet-fire
   mass-flow bug found while doing it.
3. ~~Add a second real edge once a pool-formation model exists
   (`release-flow-rates → poolFire`)~~ — **done** (follow-up pass 6,
   above). Scoped first in `docs/consequence/POOL_FORMATION_MODEL_SCOPE.md`
   (Decisions 1-5, signed off), then implemented: new
   `estimate_pool_formation()` kernel, `pool_overrides` field, hand-wired
   `_run_pool_fire_node()`. The generic DAG/plugin question this item
   itself raised is still answered "no" — three hand-wired edges doesn't
   meet that bar. QRA and Fire and Explosion Study gaining their own
   pool-fire mode, named here as a deferred follow-up, is now **done**
   too (follow-up pass 8, above). **Still not done**: no time-dependent
   spreading dynamics (explicit non-goal of the scoping document, not a
   gap to close later without a fresh decision).
4. ~~Decide whether `jet-fire-radiation`'s internal
   `_screening_orifice_estimate()` duplicate should be removed~~ —
   **decided: kept, not removed.** `jet-fire-radiation` is registered as
   its own standalone catalog module
   (`src/lib/calculations/catalog.ts`), and its own advertised value
   proposition there is *"Hole, pressure, height, wind, and direction are
   enough to run"* — i.e. exactly the `screening_orifice` path (the
   module's own schema default for `mass_flow_source`), which lets a user
   get a jet-fire screening result with no upstream release-flow-rates
   run at all. Removing the function would break that standalone
   capability outright, not just tidy up code, contradicting the
   development prompt's own non-goal against altering a validated
   standalone module's behavior without necessity (section 32). No code
   change made; this closes the decision, not the underlying limitation.
   **Honest, still-open limitation, unchanged by this decision**:
   `_screening_orifice_estimate()` hardcodes methane properties and a
   15 °C ambient temperature regardless of the user's actual fuel
   selection (`EXISTING_MODULE_AUDIT.md`'s original finding) — a
   standalone jet-fire-radiation user screening a non-methane fuel via
   `screening_orifice` mode gets a mass-flow estimate that silently
   ignores their chosen fuel's real molecular weight/heat-capacity ratio.
   This is pre-existing behavior, not introduced by any pass in this
   document, and fixing it (parameterizing the screening estimate by the
   selected fuel) would be a genuine physics improvement to a standalone
   module — a separate, deliberate task, not bundled into this decision.
5. ~~Add `consequence` to `portal-catalogue.ts`~~ — **partly done**: the
   catalogue-listing half is done (card added under "Fire and Explosion
   Modelling", honest proof-of-concept description naming what is and
   isn't wired, matching the module's own `MODULE_WARNING`; version and
   description updated again in follow-up pass 6 to mention pool fire).
   Verified live: `MODULES` count on `/calculations` went from 13 to 14,
   the new card renders with the correct category/version/description,
   and "Open module" navigates to `/calculations/consequence` and loads
   the module. Access is unaffected by this change — role-gating is
   entirely controlled by `canAccessCalculationModuleForRole()`
   (`src/lib/calculations/roles.ts`), independent of the catalogue entry,
   and `consequence-scenario` is still not on the student allowlist (same
   trainer/admin/super-admin default-deny as before). **Still not done**:
   designing the bespoke "Integrated Consequence Analysis" workspace named
   in the development prompt section 23 — the module is still reachable
   only through the generic JSON-field calculation-run page, matching
   Phase 1's explicit non-goal against bespoke UI. Item 3's gate on this
   (a second real edge worth advertising) is now satisfied — there are
   three real edges as of follow-up pass 6 — but building that bespoke
   workspace has not been requested and has not started.
6. ~~Consider whether `ConsequenceScenarioModule` itself should offer
   `release.mode = "Auto (Regime-Detected)"` as its own default~~ —
   **done** (follow-up pass 3, above). The output-shape risk named in the
   original wording of this item turned out not to apply: all three of
   Auto mode's possible branches return `mass_flow_kg_s`, so the mapping
   this orchestrator depends on was never actually at risk from this
   change.
