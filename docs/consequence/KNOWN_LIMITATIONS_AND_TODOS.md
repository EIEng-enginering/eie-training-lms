# Consequence Modelling Engine — Known Limitations and TODOs

Honest status as of Phase 1 (release-flow → gas-dispersion/jet-fire) plus
five follow-up passes: (1) `qra_module.py`'s gas-phase source-term bypass
fix, (2) extracting a shared `consequence/screening_kernels.py` so
`fire_explosion_study_module.py` no longer depends on `qra_module.py`'s
private functions — which also surfaced and fixed a real, pre-existing
jet-fire mass-flow bug shared by both modules, (3) changing
`ConsequenceScenarioModule`'s own `release` field default to
`"Auto (Regime-Detected)"`, (4) a documented decision to keep
`jet-fire-radiation`'s internal screening-orifice duplicate rather than
remove it, and (5) adding `consequence` to `portal-catalogue.ts`'s browse
grid (see below).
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
  `calculation_settings`), `NOT_IMPLEMENTED` (reported explicitly for
  `poolFire`/`flashFire`/`vce`/`toxicDispersion` — never silently omitted).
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

## Explicit non-goals this phase, per the development prompt's own scope

- No DAG/graph execution framework — the two edges are hand-wired in
  `ConsequenceScenarioModule.execute()`. Adding a third edge (e.g. a future
  pool-fire node) means writing that node's method by hand, not
  registering a plugin — a real generic orchestrator is deferred until
  there are enough edges to justify one.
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
3. Add a second real edge once a pool-formation model exists
   (`release-flow-rates → poolFire`), replacing that `NOT_IMPLEMENTED`
   stub — and only then consider whether a generic DAG/plugin
   registration mechanism (development prompt section 30) is actually
   warranted, rather than building it speculatively now. **Still blocked**:
   no pool-formation model exists anywhere in this codebase today —
   `pool-fire-thermal-radiation` takes `pool_diameter_m` as a direct user
   input, it does not derive a pool area from a liquid release rate/
   duration. Building one is new physics work (its own audit/design/
   validation), explicitly out of scope for a mechanical follow-up pass —
   deliberately skipped past in favor of item 6 (below) rather than
   started without a separate scoping discussion.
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
   Modelling", `v0.1.0`, honest proof-of-concept description naming what
   is and isn't wired, matching the module's own `MODULE_WARNING`).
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
   Phase 1's explicit non-goal against bespoke UI. That remains gated on
   there being a second real edge worth building a custom workspace
   around (item 3, still blocked).
6. ~~Consider whether `ConsequenceScenarioModule` itself should offer
   `release.mode = "Auto (Regime-Detected)"` as its own default~~ —
   **done** (follow-up pass 3, above). The output-shape risk named in the
   original wording of this item turned out not to apply: all three of
   Auto mode's possible branches return `mass_flow_kg_s`, so the mapping
   this orchestrator depends on was never actually at risk from this
   change.
