# Existing Calculation Module Audit (Phase 1A)

Produced ahead of building a shared Consequence Modelling Engine that lets
modules call each other without duplicating physics (see the development
prompt this audit was commissioned under). Every fact below was verified by
reading the actual source — no fact in this document is inferred or
assumed. File:line references are given wherever practical so a claim can
be re-checked against the live code, which will drift; treat this as a
snapshot as of 2026-09-14, not an evergreen source of truth.

## Executive summary — the four findings that matter most for design

1. **`release_flow_rates.py` is the only module doing real gas/liquid
   discharge physics off a proper composition-based thermo flash
   (`ScreeningThermo`, Peng-Robinson EOS) — and it is bypassed, not called,
   by every other module that needs a mass flow rate.**
   - `jet_fire_radiation.py`'s `_screening_orifice_estimate()`
     (`jet_fire_radiation.py:949-1016`) re-implements the identical
     choked/subcritical ideal-gas orifice formulas found in
     `release_flow_rates.FlowCalculator.gas_discharge`
     (`release_flow_rates.py:415-433`) — but hardcodes methane, 15°C, and
     `Cd=0.62` regardless of the user's actual fuel/composition entered
     elsewhere on the same form.
   - `smoke_fire_visibility.py`'s `liquid_orifice_release()` (lines 220-239)
     re-implements `release_flow_rates.FlowCalculator.liquid_discharge`'s
     exact functional form with its own hardcoded diesel density/Cd
     constants (lines 36-37).
   - `qra_module.py`'s `_estimate_source_term()` (lines 827-871)
     instantiates `release_flow_rates.ScreeningThermo`/`FlowCalculator`
     **directly** (lines 833-834) rather than calling the registered
     `ReleaseFlowRatesModule.execute()` — it never runs that module's own
     `validate()`/`input_schema()` contract at all.
2. **`smoke_fire_visibility.py` also independently re-implements pool
   burning-flux physics** (`pool_source_term()`, lines 201-217:
   `M_INF*(1-exp(-K_BETA*d))`) that is the same functional form and near-
   identical constants as `pool_fire_thermal_radiation.py`'s
   `"babrauskas_user_constants"` branch (line 665) — a second hardcoded
   copy, not a shared call.
3. **`qra_module.py` and `fire_explosion_study_module.py` already prove
   in-process module composition works and is the pattern already in use**
   — both call `GasDispersionScreeningModule().execute()` and
   `JetFireRadiationModule().execute()` directly as Python objects in the
   same process (no HTTP, no subprocess), and those calls go through the
   real `validate()` path. The gap is that this composition is informal
   (ad-hoc instantiate-and-call, `fire_explosion_study_module.py` even
   reaches into `qra_module`'s *private* underscore-prefixed functions —
   `qra_module.py:16-21` imported by `fire_explosion_study_module.py`) —
   there is no shared, stable, registry-driven entry point for it, and
   `explosion` screening inside QRA is QRA's own simplified kernel, not a
   call to the registered `CSEMEMExplosionModule`.
4. **The Project → Case → Run persistence layer is already generic across
   modules and already stores arbitrary JSON input/output** —
   `CalculationRun.requestPayload`/`outputPayload` are `Json` columns
   (`prisma/schema.prisma:1096-1116`), input is already versioned
   (`CalculationInput`, bumped only when the JSON actually changes), and
   `moduleVersion` is already a stored column. **There is no existing
   mechanism, anywhere in the schema or in `case-db.ts`, for one run's
   output to feed another run's input** — `CalculationCase.clonedFromCaseId`
   is the only cross-case link that exists, and it is exclusively a
   same-module case-duplication feature (confirmed by reading
   `cloneCase()`, `case-db.ts:1206-1282`), never cross-module data flow.

## Execution path (shared by every module)

- **Python-side single entry point**: `calculations/run_module.py`, a
  stateless CLI with four commands — `list`, `schema <key>`, `defaults
  <key>`, `run <key>` (payload via stdin as `{"inputs": {...}, "actor":
  "..."}`). Every invocation is a fresh `python run_module.py ...` process;
  one JSON document out, process exits. Exit codes: `0` success, `1`
  business error (still emits `{"ok": false, "error": ..., "validationError":
  ...}` on stdout), `2` usage error.
- **TS-side bridge**: `src/lib/calculations/runner.ts::runCalculationPython`
  spawns that CLI (`CALCULATION_PYTHON` interpreter, 180s timeout, no
  output-size cap). `src/lib/fds/pythonPreview.ts` is a deliberately
  mirrored but materially different bridge for the `fds-cfd` module (`-m`
  module invocation vs script path, 20s timeout, 4MB output cap, different
  stdin shape) — **the two bridges are not unified today**, each hand-rolls
  its own `spawn()` call against the same interpreter-resolution helper.
- **API route**: `src/app/api/calculations/run/route.ts` does auth +
  role/module-access gating, then passes the request body's `inputs`
  through to Python **completely unvalidated on the TS side** (only a
  typeof-object check, line 35) — all real validation happens inside
  Python's `validate()`, called from within `run_module.py`'s `run`
  command. The route only trusts `parsed.ok`/`parsed.result` from Python's
  JSON response.
- **Deploy-time coverage**: `calculations/preflight.py` hardcodes the exact
  list of 13 registered module keys and asserts `run_module.py list`
  returns exactly that list, then calls `schema` for every key and one full
  `run` (`gas-dispersion-screening` only) as a representative smoke test.
  It drives coverage entirely by shelling out to `run_module.py`'s existing
  four commands — **a new orchestration entry point separate from those
  four commands would not be exercised by preflight without an explicit
  addition to `preflight.py`.**

## Per-module facts

Columns: **calculates** (1-2 sentences) · **inputs** (schema summary) ·
**outputs** (shape summary) · **internal equations of note** ·
**dependencies / duplication** · **frequency or consequence** ·
**version string** · **`validate()` depth**.

### `release-flow-rates` (`ReleaseFlowRatesModule`, `release_flow_rates.py:793`)

- **Calculates**: 5 modes — liquid orifice discharge, gas critical/
  subcritical orifice discharge, two-phase HEM/HDI flashing flow, ISO 5167
  metering-orifice flow, transient vessel-blowdown mass/energy balance.
  Built on a real Peng-Robinson EOS phase-flash (`ScreeningThermo`, line
  148) — this is the only module in the whole catalogue doing
  composition-based thermodynamics rather than a fixed-fluid screening
  correlation.
- **Inputs**: `mode`, `P1_bar_a`, `T1_C`, `P2_bar_a`, `d_mm`, `D_mm`, `Cd`,
  `C_iso`, `vessel_volume_m3`, `initial_liquid_fill_fraction`,
  `bd_diameter_mm`, `bd_downstream_bar_a`, `heat_input_kw`, `sim_time_s`,
  `blowdown_delay_s`, `dt_s`, `target_pressure_bar_a`,
  `separator_composition` (mole-fraction table).
- **Outputs**: standard envelope (`warning, metrics, recommendations,
  chart, risk_matrix, log, module_version, calculation_timestamp, run_by,
  module_result`); `module_result.outputs`/`.series` vary by mode (e.g.
  `mass_flow_kg_s`, `vol_flow_m3_s`, `area_m2`, or blowdown time series).
- **Internal equations**: `liquid_discharge` (405-410, `Cd·A·√(2ρΔp)`),
  `gas_discharge` (415-433, choked/subcritical ideal-gas orifice),
  `iso5167_metering` (435-464), `two_phase_hem_hdi` (466-505), transient
  blowdown (628-790).
- **Dependencies / duplication**: none imported; but this module's own
  logic is the thing **being duplicated** by `jet_fire_radiation.py` and
  `smoke_fire_visibility.py` (see executive summary #1).
- **Frequency or consequence**: consequence (mass/volume flow, not a
  per-year rate).
- **Version**: `"v1.0.0"`.
- **`validate()`**: type/positivity bounds only (`Cd`∈[0.01,1.5],
  `initial_liquid_fill_fraction`∈[0,1], `P1_bar_a`≥0.05, `T1_C`≥-220 °C) and
  one structural check (`D_mm>d_mm` for ISO 5167). **No Reynolds-number or
  choked-flow applicability range check**, despite `Re_D` being computed
  and returned.
- **Already chainable**: yes, architecturally — `mass_flow_kg_s`/
  `vol_flow_m3_s` outputs are exactly what `gas-dispersion-screening`'s
  required `mass_rate_kg_s` input and `jet-fire-radiation`'s
  `mass_flow_kg_s` input need. Nothing currently wires this up.

### `gas-dispersion-screening` (`GasDispersionScreeningModule`, `gas_dispersion_screening.py:100`)

- **Calculates**: neutral continuous-plume Gaussian dispersion with ground
  reflection, Pasquill–Gifford σy/σz stability-class correlations. Only
  `mode="Neutral Continuous Plume"` is actually implemented (other listed
  mode values raise).
- **Inputs**: `mode`, `wind_speed_m_s`, `stability_class` (A–F),
  `roughness`, **`mass_rate_kg_s` (required, user-entered — not
  computed)**, `release_height_m`, `ambient_temp_c`, `ambient_pressure_kpa`,
  `target_concentration_ppm`, `x_min_m`/`x_max_m`, `composition_rows`
  (component/MW/mole-fraction table), plus weather-case and POI helper
  fields.
- **Outputs**: standard envelope; `metrics` includes
  `max_centerline_concentration_ppm`, `selected_threshold_distance_m`,
  `cloud_width_m_at_threshold`, `risk_category`.
- **Internal equations**: `_pasquill_gifford_sigmas`, `_mass_concentration_to_ppm`.
- **Dependencies / duplication**: none — takes `mass_rate_kg_s` as a raw
  input rather than computing or requesting it from `release-flow-rates`.
  Per its own notes file, ported from an external desktop app, not from
  another module in this package.
- **Frequency or consequence**: consequence.
- **Version**: `"v1.0.0"`.
- **`validate()`**: floor/positivity checks (`wind_speed_m_s`≥0.01,
  `ambient_pressure_kpa`≥0.01), structural checks (`x_max_m>x_min_m`,
  composition mole fractions sum to 1.0±0.001). **No stability-class-vs-
  wind-speed compatibility check, no near-source validity range.**
- **Already chainable**: yes — `mass_rate_kg_s` is exactly
  `release-flow-rates`'s `mass_flow_kg_s` output; this is the cleanest,
  most direct first integration target named in the development prompt.

### `jet-fire-radiation` (`JetFireRadiationModule`, `jet_fire_radiation.py:237`)

- **Calculates**: Cook et al. flame-length correlation
  (`L_f=1.555·Q_MW^0.467`) + point-source thermal radiation
  (`q''=τ_a·χ_r·Q_kW/(4πR²)`); an alternative "engineering_solid_flame"
  tilted-cylinder numerical mode explicitly disclaimed in-code as **not**
  Chamberlain/Johnson/API 521-certified.
- **Inputs**: fuel/preset selection, `mass_flow_source`
  (`screening_orifice`/`entered_mass_flow`), `hole_diameter_mm`,
  `upstream_pressure_bar`, `mass_flow_kg_s`, combustion-efficiency/LHV/
  radiative-fraction basis fields, `jet_velocity_m_s`, geometry/receptor/
  threshold tables.
- **Outputs**: standard envelope plus an extra top-level `"visualisation"`
  key (not present on any other module).
- **Internal equations of note**: `_screening_orifice_estimate()` — see
  executive summary #1; hardcodes `SCREENING_ORIFICE_CD=0.62`, methane
  properties, and 15 °C/288.15 K regardless of the user's actual fuel
  selection when `mass_flow_source="screening_orifice"`.
- **Dependencies / duplication**: none imported; duplicates
  `release_flow_rates.gas_discharge` as above.
- **Frequency or consequence**: consequence.
- **Version**: `"v1.0.0"`.
- **`validate()`**: choice/positivity checks
  (`combustion_efficiency`/`radiative_fraction_user`/
  `atmospheric_transmissivity`∈(0,1]). **No Reynolds/momentum-flux
  applicability check, no check that a hole-diameter/pressure combination
  stays inside the screening-orifice model's implicit sonic-flow
  envelope.**
- **Already chainable**: yes for `mass_flow_kg_s` when
  `mass_flow_source="entered_mass_flow"` — an orchestrator could populate
  that field from `release-flow-rates`'s output and skip the internal
  `_screening_orifice_estimate()` duplicate entirely, using the composition-
  aware source-term for a more physically correct result than the
  hardcoded-methane screening path.

### `pool-fire-thermal-radiation` (`PoolFireThermalRadiationModule`, `pool_fire_thermal_radiation.py:827`)

- **Calculates**: Thomas (1963)/Bubbico still-air flame-length correlation
  + AGA/Thomas wind-tilt, NISTIR 6546 radiant-fraction fit
  (`χ_r=0.35·e^(-0.05D)`), discretized numerical max-view-factor radiation
  over a cylinder/sheared prism, Bagster (1989) atmospheric transmissivity.
- **Inputs**: `location`, `pool_shape`, `pool_diameter_m`, `material_id`,
  `wind_speed_m_s`, `ambient_temperature_c`, `relative_humidity_percent`,
  `receptor_distance_m`/`height_m`/`bearing_deg`, `people_criterion_set` —
  plus many fields consumed by `evaluate_pool_fire_case()` (e.g.
  `pool_length_m`, `burning_rate_model`, `m_inf_kg_m2_s`, `k_beta_1_per_m`,
  `contour_height_m`) that are **not declared in `input_schema()` at all**.
- **Outputs**: one large **flat dict**, not the standard envelope — no
  `module_result` nesting, and notably **no `calculation_timestamp`/
  `run_by` keys** (the other 3 physics modules have both).
- **Internal equations of note**: own pool burning-rate/mass-availability
  (Babrauskas diesel-flux constant or user override) — not a literal
  duplicate of a release-rate module, but a second self-contained "how much
  fuel is burning" implementation.
- **Dependencies / duplication**: `numpy` + `.base` only. Its
  Babrauskas-constants branch is duplicated by `smoke_fire_visibility.py`
  (executive summary #2).
- **Frequency or consequence**: consequence.
- **Version**: `"1.0-screening"` — **different format** from the
  `vMAJOR.MINOR.PATCH` scheme every other module uses.
- **`validate()`**: a **no-op** (`849-852` just checks `payload` is a
  dict) — but unusually, real engineering-applicability checks exist
  *inline* inside `evaluate_pool_fire_case()`: ambient temperature
  restricted to -17.35–99.85 °C, pool diameter capped at 200 m ("outside
  the v1 screening limit"), wind speed capped 0–40 m/s, flame length
  rejected below 0.5 m, tilt angle rejected below `cos(θ)<0.05` ("a
  ground-parallel flame is not invented"). This is the **most rigorous**
  applicability-range enforcement of any module audited, just not exposed
  through the `validate()` method contract.
- **Already chainable**: partially — could consume a mass/burning-rate
  input from an upstream pool-formation model once one exists (see
  KNOWN_LIMITATIONS_AND_TODOS.md — pool spreading is not modelled anywhere
  yet).

### `smoke-fire-visibility` (`SmokeFireVisibilityModule`, `smoke_fire_visibility.py:1222`)

- **Calculates**: Gaussian downwind soot-concentration plume (Briggs σy/σz
  + Briggs plume-rise + Mills finite-pool buoyancy correction) and smoke
  optics (visibility from extinction coefficient).
- **Inputs**: `fire_type` (pool/jet), `pool_diameter_m`/`hole_diameter_mm`,
  `wind_speed_m_s`, `stability_class`, `soot_yield_kg_kg`,
  `mass_extinction_coefficient_m2_kg`, receptor geometry, `criterion_set`.
- **Outputs**: flat dict, same non-standard shape as pool-fire (no
  `module_result`, no `calculation_timestamp`/`run_by`).
- **Internal equations of note**: `liquid_orifice_release()` and
  `pool_source_term()` — both independently duplicate other modules'
  physics (executive summary #1 and #2).
- **Dependencies / duplication**: `.base` only; duplicates
  `release_flow_rates.liquid_discharge` and
  `pool_fire_thermal_radiation`'s Babrauskas branch.
- **Frequency or consequence**: consequence.
- **Version**: `"1.0-screening"` — same non-standard format as pool-fire.
- **`validate()`**: a **no-op**, same pattern as pool-fire; real checks
  live inline (wind speed >0 with a high-uncertainty warning below 1.4
  m/s, stability class A–F, angle range checks). **No Reynolds/momentum-
  flux check for the liquid-orifice release, no upper bound on hole
  diameter/pressure.**

### `qra` (`QRAModule`, `qra_module.py:1571`)

- **Calculates**: full QRA pipeline — parts-count leak frequency →
  event-tree conditioning → weather-conditioned scenario frequency →
  consequence screening (dispersion/jet-fire/explosion) → individual-risk
  grid, F-N curve, PLL.
- **Inputs**: 15 coarse JSON blobs (`systems`, `inventories`,
  `parts_count_rows`, `event_tree_branches`, `scenario_definitions`,
  `weather_sets`, `population_sets`, `consequence_settings`,
  `monte_carlo_settings`, etc.) — QRA builds physics sub-payloads
  internally, they aren't part of its own declared schema.
- **Outputs**: `frequency_foundation`, `scenario_rows`,
  `scenario_summaries`, `risk_grid`, `fn_curve_rows`, `sensitivity_rows`,
  `monte_carlo`, `audit_trail`, plus the standard envelope wrapper.
- **Cross-module calls (the most important facts in this audit)**:
  - `_run_dispersion_screening()` (874-915) calls
    `GasDispersionScreeningModule().execute(...)` (line 906) — confirmed
    real, goes through that module's own `validate()`.
  - `_run_jet_fire_screening()` (918-965) calls
    `JetFireRadiationModule().execute(...)` (line 956) — confirmed real.
  - Leak frequency: `LeakFrequencyPartsCountModule().execute(...)` (line
    1610) — confirmed real, via a hand-built payload-reshaping adapter
    (`_leak_payload_from_qra()`, 665-709).
  - **Release flow: bypassed.** `_estimate_source_term()` (827-871)
    instantiates `ScreeningThermo`/`FlowCalculator` directly (833-834),
    never touching `ReleaseFlowRatesModule`'s `validate()`/`input_schema()`.
  - **Explosion: not delegated at all.** `_run_explosion_screening()`
    (968-984) is QRA's own simplified kernel, explicitly labelled
    `"integrated_qra_explosion_kernel"` and flagged with a warning that it
    "does not replace a dedicated explosion study" — it does not call the
    registered `CSEMEMExplosionModule`.
- **Frequency or consequence**: both — `total_leak_frequency_per_year`,
  `max_individual_risk_per_year`, `pll_per_year` (frequency); dispersion/
  jet-fire/explosion radii and fluxes per scenario (consequence).
- **Version**: `"v1.0.3"`.
- **`validate()`**: real referential/completeness checks (branch
  probabilities sum to 1.0, event-tree bounds [0,1], cross-reference
  integrity across systems/materials/inventories/branches) — not physical-
  quantity range checks (those live in the sub-modules it calls).

### `consequence-modelling` / Fire and Explosion Study (`FireExplosionStudyModule`, `fire_explosion_study_module.py:1003`)

- **Calculates**: structured fire/explosion scenario register —
  hazard-library-driven scenario generation, per-scenario consequence
  screening, dominant-mode selection, action-register tracking.
- **Cross-module calls**: imports and calls `qra_module`'s **private**
  underscore-prefixed functions directly —
  `_estimate_source_term`, `_run_dispersion_screening`,
  `_run_jet_fire_screening`, `_run_explosion_screening`
  (`fire_explosion_study_module.py:16-21`, called at lines 769, 788, 797,
  805-811) — builds `SimpleNamespace` stand-ins to satisfy those functions'
  duck-typed expectations. This is a dependency on `qra_module`'s
  internals, not a stable public API — refactoring `qra_module`'s private
  functions would silently break this module.
- **Frequency or consequence**: consequence only — no per-year frequency
  field found in the reviewed scenario rows.
- **Version**: `"v0.1.0"`.
- **`validate()`**: completeness/reference-integrity checks (study-basis
  fields, source-reference validity), not physical-range checks.

### `escape-evacuation-rescue` / EERA TR (`EERATRModule`, `eera_tr_module.py:1049`)

- **Calculates**: escape/evacuation/rescue/temporary-refuge route-network
  and scenario screening against **externally supplied** consequence
  datasets and a criteria registry.
- **`consequence_datasets` input is a manually-entered record**
  (`dataset_id, scenario_id, source_type, model_tool, model_version,
  source_ref, assumptions, target_values`, lines 466-474) — a place to
  *record* externally computed consequence values, not a computed field.
- **Dependencies / duplication**: none — no physics reimplementation found.
- **Frequency or consequence**: neither — a criteria/gap-screening
  evaluator over externally supplied numbers.
- **Version**: `"v0.1.1"`.
- **`validate()`**: completeness/referential (50-question methodology
  register must be fully answered, answer options validated against a
  controlled register, a hardcoded business rule that Q03 must be option
  B) — no physical-range checks (none needed; it consumes numbers as data).

### `hazid-hazop-support` (`HAZIDModule`, `hazid_module.py:781`)

- **Calculates**: HAZID workshop register — hazard-row generation, risk-
  matrix categorisation, action-register tracking. Not a physical
  calculation engine.
- **Dependencies / duplication**: none.
- **Frequency or consequence**: neither — qualitative severity×likelihood
  matrix.
- **Version**: `"v0.1.0"`.
- **`validate()`**: completeness/cross-reference/duplicate-detection
  checks, no physical-range checks (none applicable).

### `c-semem-explosion` (`CSEMEMExplosionModule`, `c_semem_explosion.py:572`)

- **Calculates**: offshore-module VCE overpressure/impulse via
  Baker-Strehlow-Tang (primary), TNO Multi-Energy and TNT-equivalency
  (comparison/screening), plus probabilistic exceedance curves and Design
  Accidental Load selection at a target exceedance frequency.
- **Inputs**: module geometry (confinement/ventilation/congestion), gas
  clouds, targets, method selection, calibration, per-scenario
  `release_frequency_per_year`/`ignition_probability`/
  `wind_direction_probability`/`scenario_probability_factor` — **all
  user-entered**, not sourced from `leak-frequency-parts-count`.
- **Dependencies / duplication**: fully self-contained inside its own
  `csemem/` package — no import of any other calc module. Not called by
  `qra_module`'s explosion path (which has its own simplified kernel
  instead) despite being the registered, more rigorous explosion engine.
- **Frequency or consequence**: both, combined — pressure/impulse
  (consequence) and `annual_frequency_per_year`/exceedance-curve/DAL
  (frequency, purely from user-entered base frequency × conditioning
  factors — does not consume a computed leak frequency).
- **Version**: `"v1.0.1"`.
- **`validate()`**: real engineering/geometry checks — primary method
  must be BST, gas-cloud-volume-vs-module-volume sanity warning,
  target-to-explosion-centre proximity warning (<1.0 m).

### `leak-frequency-parts-count` (`LeakFrequencyPartsCountModule`, `leak_frequency_parts_count.py:1192`)

- **Calculates**: IOGP 434-01 parts-count leak-frequency aggregation —
  per-row exceedance-frequency lookup/interpolation by hole-size class and
  equipment type, rolled up to system/source/basis totals.
- **Dependencies / duplication**: none; **is itself reused** —
  `qra_module.py:1610` calls `LeakFrequencyPartsCountModule().execute()`
  directly and consumes its `row_results` as the QRA event tree's
  frequency foundation. This is the one clean existing example of a module
  being consumed as a genuine frequency engine by another module. Not
  reused by `c-semem-explosion` or `fire-explosion-study` (they either take
  a user-entered frequency or don't need one).
- **Frequency or consequence**: pure frequency — everything is
  `*_per_year`.
- **Version**: `"v1.0.1"`.
- **`validate()`**: real domain checks (positive counts/factors, branch
  probability bounds [0,1], basis-availability cross-check against the
  curated dataset library, positive length/diameter for interpolation).

### `process-safety-monte-carlo-lab` (`ProcessSafetyMonteCarloLabModule`, `process_safety_monte_carlo_lab/module.py:129`)

- **Calculates**: multi-mode lab — `release` (choked/subsonic flow),
  `blowdown` (vessel depressurisation ODE), `lopa_sis` (LOPA/SIS frequency
  reduction, IPL crediting, SIL banding), `weibull` (reliability fitting).
- **Structurally different `input_schema()`**: returns a metadata dict
  (`calculation_types`, `uncertainty_sampling_methods`, `status:
  "development_not_finalised"`) rather than the per-field array every other
  module returns — this module does not conform to the same schema-shape
  convention as the rest of the catalogue.
- **Dependencies / duplication**: self-contained; imports only its own
  submodules (`release.py`, `blowdown.py`, `lopa_sis.py`, `weibull.py`).
  Its `lopa_sis` mode produces frequency outputs but is not consumed by,
  nor does it consume, `leak-frequency-parts-count` or `qra`.
- **Frequency or consequence**: mode-dependent (`lopa_sis`=frequency;
  `release`/`blowdown`=consequence; `weibull`=reliability, neither).
- **Version**: `"v0.1.0"`; explicitly self-labelled
  `"development_not_finalised"` with a standing warning.
- **`validate()`**: delegates to a separate `validation.py`, not audited in
  depth here — worth a closer read before this module is wired into any
  orchestration given its own "not finalised" self-label.

### `oil-spill-dispersion` (`OilSpillDispersionModule`, `oil_spill_dispersion.py:1934`) + 6 support files

- **Calculates**: Lagrangian particle-trajectory marine oil-spill
  screening — wind/current drift, evaporation, natural dispersion,
  emulsification, optional shoreline contact/beaching, optional wind-rose
  probability analysis.
- **Structure**: the 6 support files (`oil_spill_metocean.py`,
  `oil_spill_probability.py`, `oil_spill_probability_grid.py`,
  `oil_spill_wind_data.py`, `oil_spill_wind_rose.py`,
  `oil_spill_wind_sampling.py`) are a private internal library, not
  separately registered `CalculationModule`s, reachable only through
  `oil_spill_dispersion.py`'s lazy imports. Not dead code.
- **Dependencies / duplication**: entirely self-contained marine/oil
  physics domain, disjoint from the gas/fire/explosion modules — no
  cross-dependency either direction.
- **Frequency or consequence**: consequence (trajectory/mass balance/
  shoreline contact), with an optional probability-weighting layer over
  wind-rose sectors (not a per-year initiating-event frequency in the QRA
  sense).
- **Version**: `"v0.4.0"`.
- **`validate()`**: real range checks (WGS84 lon/lat bounds, evaporation-
  curve monotonicity, GeoJSON structural validation).

## Version-string format inconsistency (concrete list)

`vMAJOR.MINOR.PATCH` (11 modules): `release-flow-rates` (v1.0.0),
`gas-dispersion-screening` (v1.0.0), `jet-fire-radiation` (v1.0.0),
`qra` (v1.0.3), `fire-explosion-study`/`consequence-modelling` (v0.1.0),
`escape-evacuation-rescue` (v0.1.1), `hazid-hazop-support` (v0.1.0),
`c-semem-explosion` (v1.0.1), `leak-frequency-parts-count` (v1.0.1),
`process-safety-monte-carlo-lab` (v0.1.0), `oil-spill-dispersion` (v0.4.0).

**Non-conforming** (2 modules): `pool-fire-thermal-radiation` and
`smoke-fire-visibility` both use `"1.0-screening"` — a different string
shape a version-comparison/freeze mechanism (development prompt §26,
"integrated QRA runs must freeze the model versions used") would need to
handle explicitly, not assume `semver`-parseable.

## Result-envelope inconsistency (concrete list)

Standard envelope (`{warning, metrics, recommendations, chart, risk_matrix,
log, module_version, calculation_timestamp, run_by, module_result}`): 3
modules — `release-flow-rates`, `gas-dispersion-screening`,
`jet-fire-radiation`.

Flat dict, no `module_result` nesting, **no `calculation_timestamp`/
`run_by`**: `pool-fire-thermal-radiation`, `smoke-fire-visibility`.

Other modules (`qra`, `fire-explosion-study`, `eera-tr`, `hazid`,
`c-semem-explosion`, `leak-frequency-parts-count`,
`process-safety-monte-carlo-lab`, `oil-spill-dispersion`) each have their
own bespoke result shape suited to their domain (event trees, exceedance
curves, particle trajectories) — this is expected and not itself a defect,
but means a shared result *contract* (development prompt §5/§20) cannot
just be "the existing envelope" — it needs to be a genuinely new common
wrapper that every module's existing bespoke output gets placed inside,
without forcing that bespoke shape to change.

## What is already safely chainable today, unmodified

- `release-flow-rates.mass_flow_kg_s` / `.vol_flow_m3_s` →
  `gas-dispersion-screening.mass_rate_kg_s` — direct unit match (kg/s),
  no conversion needed, this is the cleanest possible first integration.
- `release-flow-rates.mass_flow_kg_s` → `jet-fire-radiation.mass_flow_kg_s`
  (when `mass_flow_source="entered_mass_flow"`) — also direct, and
  strictly better physics than that module's own internal
  hardcoded-methane screening estimate.
- `leak-frequency-parts-count` → `qra` — already wired, proves the pattern
  works for a frequency-producing module feeding a downstream consumer.

## What is not modelled anywhere yet (confirm before designing outcome types)

Two-phase/flashing release *is* modelled (`release-flow-rates`'s HEM/HDI
mode) but not connected to anything downstream. Pool spreading, pool
evaporation as a distinct step, flash fire, toxic dispersion/dose, BLEVE/
fireball, vessel burst as a distinct model, blowdown as a QRA-connected
node (it exists in `process-safety-monte-carlo-lab`, unconnected),
pipeline release, tank fire, flare radiation, domino/escalation, blast-load-
to-equipment-vulnerability, thermal dose, indoor dispersion, and offshore/
subsea release are **all absent** from the registered module set — this
matches the development prompt's own §29 list and should be carried
verbatim into `KNOWN_LIMITATIONS_AND_TODOS.md` rather than re-derived.
