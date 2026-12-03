# Pool-Formation Model — Scoping (not yet implemented)

Status: **scoping only — no code written.** This is the design pass
follow-up item 3 in `KNOWN_LIMITATIONS_AND_TODOS.md` explicitly requires
before a `release-flow-rates → poolFire` edge can be added: "Add a second
real edge once a pool-formation model exists... this is new physics work,
not a mechanical follow-up." Per the development prompt's own instruction
to present major decisions with Decision/Options/Recommendation before
writing code, this document does that; it does not implement anything.

## Why this doesn't already exist

Confirmed by direct reading (not assumed): `pool-fire-thermal-radiation`
(`pool_fire_thermal_radiation.py`) takes `pool_diameter_m` (or
`pool_length_m`/`pool_width_m`, or `pool_area_m2`) as a **direct user
input** — it has no concept of a release rate, inventory, or spill
duration at all. Nothing anywhere in this codebase computes a pool
size *from* a liquid release. `qra_module.py` and
`fire_explosion_study_module.py` both stop at `dispersion`/`jet_fire`/
`explosion` consequence modes — neither has a pool-fire mode, so this is a
genuinely new capability for the whole engine, not just the orchestrator.

## What already exists that's relevant (so this isn't built from nothing)

`oil_spill_dispersion.py`'s `_batch_contact_radius_m()`
(`oil_spill_dispersion.py:848-867`) already computes a marine slick's
physical area from a mass balance:

```python
physical_area_m2 = (mass_kg / density_kg_m3) / slick_thickness_m
physical_radius_m = math.sqrt(physical_area_m2 / math.pi)
```

(then adds a turbulent-diffusion term on top, which is marine-specific and
not relevant onshore). This confirms the core relationship — released
mass, liquid density, and an assumed/confined pool depth determine pool
area — is not a new idea in this codebase, just not exposed anywhere as a
reusable onshore/process-safety kernel. The plan below reuses this exact
mass-balance relationship rather than inventing a different one, and
explicitly does **not** duplicate the marine diffusion term (out of
scope, oil-spill-specific).

`pool-fire-thermal-radiation` also already accepts area directly:
`pool_shape="equivalent_area"` with `pool_area_m2` — it computes its own
equivalent diameter internally (`pool_fire_thermal_radiation.py:405-419`).
So a pool-formation kernel only needs to produce `pool_area_m2`; no
diameter conversion is needed on the calling side.

`release_flow_rates.py`'s `liquid_discharge()` (`release_flow_rates.py:
406-411`) returns both `mass_flow_kg_s` and `vol_flow_m3_s` — density
(`mass_flow_kg_s / vol_flow_m3_s`) is derivable from a liquid release
node's own output without needing a separate material/density input.

## Decision 1 — physics model

**Options:**
- **(A) Fixed-depth mass balance** (recommended): `pool_area_m2 =
  released_mass_kg / (density_kg_m3 * pool_depth_m)`, where
  `pool_depth_m` comes from either a user-specified bund/containment area
  or a user-specified assumed unconfined spreading depth (see Decision
  2). No time dependence — the pool is assumed to reach this size
  instantaneously for consequence-screening purposes, matching how every
  other node in this chain works (`release-flow-rates`,
  `gas-dispersion-screening`, `jet-fire-radiation` are all instantaneous/
  quasi-steady screening calculations, not transient simulations).
- **(B) Time-dependent spreading dynamics** (Briscoe & Shaw / Webber
  gravity-inertia-viscous spreading phases, or a burn-rate-balanced
  growing pool that reaches a dynamic equilibrium smaller than pure mass
  balance). Physically more realistic, especially for large unconfined
  spills where the pool burns/evaporates faster than it spreads.
- **(C) Do nothing / leave as a user-entered constant** — i.e. don't
  build a formation model at all; a scenario would have to state its own
  `pool_diameter_m` directly, same as running `pool-fire-thermal-radiation`
  standalone.

**Recommendation: (A).** Reasons:
- Matches the rigor level of every other consequence-screening kernel in
  this codebase — `estimate_source_term`, `run_dispersion_screening`,
  `run_jet_fire_screening`, `run_explosion_screening`
  (`consequence/screening_kernels.py`) are all closed-form/quasi-steady
  formulas honestly labeled as screening estimates, not transient physics.
  A spreading-dynamics model would be a disproportionate physics
  investment relative to how this whole subsystem is scoped (a proof-of-
  concept orchestrator, not new rigorous science — development prompt's
  own non-goals explicitly rule out "do not implement duplicate models in
  QRA" and "do not rebuild the whole QRA module").
- Option (C) fails the actual ask — item 3 is specifically about deriving
  pool size *from* a release, not passing that problem back to the user.
- Reason (A) is honest, not just convenient: this is the same conservative
  simplification used elsewhere in industry screening tools (assume a
  pool reaches its confined or minimum-depth extent), and it will be
  labeled exactly that plainly in the result, the same way
  `_screening_orifice_estimate()` is labeled `"Not a certified discharge
  model."`

**Impact of choosing (A):** the model will over- or under-estimate pool
size relative to reality in edge cases (very short releases that don't
reach the assumed depth before burning starts; very viscous fluids that
spread slower than the mass-balance implies) — this gets documented as an
honest limitation, not silently hidden, matching this session's pattern
for every other screening simplification so far.

## Decision 2 — confinement input

A pool's depth (and therefore area, for a given mass) depends entirely on
whether it's contained.

**Options:**
- **(A) Support both modes explicitly** (recommended): `"Bunded"` (user
  supplies a bund/containment `area_m2` and optional `wall_height_m` cap
  — pool area = the bund area directly if the mass balance would overflow
  it, otherwise `mass / (density * wall_height_m)` up to that cap) and
  `"Unconfined (assumed depth)"` (user supplies or overrides a default
  minimum spreading depth — a clearly labeled screening assumption, not a
  physical prediction).
- **(B) Unconfined only**, always using a single hardcoded default depth.
- **(C) Bunded only** — require the user to always state a containment
  area, refuse to model unconfined spread at all.

**Recommendation: (A).** Reasons:
- Mirrors `release-flow-rates`'s own established convention: explicit
  named modes, no silent basis-swap (`MODE_OPTIONS`, e.g. "Gas Leak /
  Restriction" vs "Liquid Leak / Restriction" vs "Auto") — the engineer
  picks which physical situation applies; the tool never guesses.
  Bunded and unconfined are genuinely different physical situations with
  different governing assumptions, not two ways of computing the same
  thing.
- Most real onshore/offshore facilities relevant to this portal's existing
  modules (QRA topsides, fire and explosion study FPSO/onshore facilities)
  have bunding or deck edges around liquid inventories, so bunded needs to
  be a first-class option, not an afterthought.
- A single hardcoded unconfined depth (option B) would be exactly the
  kind of "silent basis swap" the development prompt and this codebase's
  own conventions (e.g. `release-flow-rates`' reference-library gate:
  "the engine will not silently swap to another basis") explicitly warn
  against — so even the unconfined mode's depth must be a visible,
  overridable input with a documented default, not a buried constant.

**Open sub-decision, needs your input before implementation**: what
should the unconfined mode's *default* depth be? `oil_spill_dispersion.py`
defaults `assumed_slick_thickness_m` to `0.0001` m (0.1 mm) — appropriate
for a thin marine slick, clearly wrong for a viscous process liquid
pooling on a paved/graded surface (order 5-10 mm is a more typical
screening assumption in onshore consequence literature, e.g. CCPS
guidance ranges). This needs either a literature citation you're willing
to stand behind, or a decision to ship with no default (require the field,
forcing the engineer to state their own basis) — the second option is
more defensible given this document's own standard of "no silent basis
swap," at the cost of the field not being usable out of the box the way
every other overrides field in this orchestrator currently is.

## Decision 3 — where the density and mass come from

`ConsequenceScenarioModule`'s current schema (`release`, `meteorology`,
`dispersion_overrides`, `jet_fire_overrides`, `calculation_settings`) has
no material/density concept at all — `gas-dispersion-screening` and
`jet-fire-radiation` both derive what they need from composition
internally, so the orchestrator has never needed one. A pool-formation
edge needs liquid density and a total released mass, neither of which
`release-flow-rates` exposes directly for a plain restriction-mode liquid
release (density is derivable from its `mass_flow_kg_s`/`vol_flow_m3_s`
output — see above — but released *mass* needs an inventory and release
duration, which only exist as fields on `qra_module.py`'s/
`fire_explosion_study_module.py`'s own scenario models, not on
`release-flow-rates` itself for non-blowdown modes).

**Recommendation**: add a new `pool_overrides` field to
`ConsequenceScenarioModule`'s schema (mirroring the existing
`dispersion_overrides`/`jet_fire_overrides` pattern) carrying
`inventory_kg`, `release_duration_s`, `confinement_mode`, `bund_area_m2`,
`bund_wall_height_m`, `unconfined_depth_m`, and the pool-fire-specific
fields it needs to forward (`material_id`/`heat_of_combustion_kJ_kg` for
`user_fuel`, wind/ambient overrides). Density is derived from the release
node's own output, not re-entered. This exactly matches how
`consequence/screening_kernels.py::estimate_source_term()` already
resolves `inventory_kg`/`release_duration_s` for QRA/FEA (`released_mass_kg
= min(inventory_kg, mass_rate_kg_s * release_duration_s)`) — same
released-mass logic, reused rather than re-derived a third way.

## Decision 4 — where the kernel function lives

**Recommendation**: a new `estimate_pool_formation(...)` function in
`consequence/screening_kernels.py`, next to `estimate_source_term`/
`run_dispersion_screening`/`run_jet_fire_screening`/
`run_explosion_screening` — public, not a new registered
`CalculationModule` (a mass-balance area formula doesn't warrant its own
catalog entry, module version, or schema; it's a building block, exactly
like the four functions already there). This also means it's immediately
available to a *future* item extending `qra_module.py`/
`fire_explosion_study_module.py` with their own pool-fire consequence
mode — explicitly **not** part of this item's scope, but worth noting
this placement doesn't foreclose it, consistent with "one authoritative
implementation" rather than the orchestrator getting its own private copy.

## Decision 5 — wiring the new edge

`release-flow-rates → poolFire`, liquid-phase only. For a gas-phase (or
any non-liquid regime) release, `poolFire` reports `NOT_APPLICABLE` with a
clear reason ("release is gas-phase; no liquid pool forms") — not
`NOT_IMPLEMENTED` anymore, since it *is* implemented, it just doesn't
apply to this release. `NOT_IMPLEMENTED_OUTCOMES` in
`consequence_scenario_module.py` would drop the `poolFire` entry (it
currently reports `poolFire` as unconditionally not-implemented for every
scenario).

Hand-wired in `ConsequenceScenarioModule.execute()` via a new
`_run_pool_fire_node()` method, following the exact same pattern as
`_run_dispersion_node()`/`_run_jet_fire_node()` — **not** a generic DAG/
plugin framework. Three edges total after this (release→dispersion,
release→jetFire, release→poolFire, all siblings off one release node) is
still small enough to justify hand-wiring, per item 3's own stated
threshold ("only then consider whether a generic DAG/plugin registration
mechanism is actually warranted, rather than building it speculatively
now") — three hand-wired edges still doesn't meet that bar.

## What this explicitly does NOT do (non-goals, matching this document's own standard)

- No time-dependent spreading, no burn-rate-limited pool growth, no
  wind-driven elongation, no sloped-terrain/multi-surface modelling, no
  vaporization/flash-loss-before-pooling accounting. All would be
  captured under a single honest `"note"` field on the kernel's output,
  the same pattern `_screening_orifice_estimate()` already uses.
- Does **not** give `qra_module.py` or `fire_explosion_study_module.py` a
  pool-fire consequence mode — only the orchestrator gains one. Extending
  either of those modules is a separate, explicitly out-of-scope follow-up
  (noted above under Decision 4, not started).
- Does **not** build a generic DAG/plugin execution framework (Decision
  5).
- Does **not** attempt to reconcile this model's simplifying assumptions
  against `pool-fire-thermal-radiation`'s own >200 m screening diameter
  cap or its Babrauskas burning-flux assumptions — those stay exactly as
  they are; this model only produces the area/diameter *input* to that
  module, unchanged.

## If approved: rough implementation checklist (not started)

1. `estimate_pool_formation()` in `screening_kernels.py`, with unit tests
   covering both confinement modes, the overflow-to-bund-area case, and a
   zero/negative-mass edge case.
2. `pool_overrides` field on `ConsequenceScenarioModule`'s
   `input_schema()`; `validate()` extended for the new mode/field checks.
3. `_run_pool_fire_node()` wired for liquid-phase releases only;
   `NOT_APPLICABLE` reporting for gas-phase releases with a clear reason;
   `NOT_IMPLEMENTED_OUTCOMES` updated to drop `poolFire`.
4. Regression tests: existing dispersion/jet-fire behavior unaffected
   (same pattern as this session's `test_vessel_blowdown_override_still_
   blocks_downstream_after_the_default_change`-style guard), full suite +
   `preflight.py`.
5. Real end-to-end run through the running app: a liquid-phase scenario
   with both `"Bunded"` and `"Unconfined"` `pool_overrides`, confirming a
   real `pool-fire-thermal-radiation` result comes back with a
   `pool_area_m2` traceable to the release node's own computed mass.
6. Update `KNOWN_LIMITATIONS_AND_TODOS.md`: mark item 3 done (with the
   pool-formation model's own honest limitations listed, matching every
   other pass in that document), and only then reconsider whether
   `portal-catalogue.ts`'s description should mention the third edge.

## What's needed from you before implementation starts

1. Sign off on Decisions 1-5 above (or redirect any of them).
2. A ruling on the open sub-decision in Decision 2: a specific default
   unconfined pool depth you're willing to stand behind (with its basis),
   or a decision to ship with no default and require the field.
