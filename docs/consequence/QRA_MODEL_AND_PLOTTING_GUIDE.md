# QRA Model and Result-Plotting Guide

**Purpose of this document**: written so an AI assistant (or an engineer)
with zero prior context can understand exactly how the QRA calculation
model works, exactly what data is available in a completed run's output,
exactly what is and is not currently plotted, and exactly how to add a
new plot in a way that's consistent with everything else already built
in this codebase — specifically to support extending the **result
plots** to be more informative. It assumes the reader has the files
listed in §8 (all included in the accompanying zip) but no other
context.

---

## 1. What QRA is, in one paragraph

`qra_module.py`'s `QRAModule` is a deterministic, preliminary
Quantitative Risk Assessment engine. Given a facility's systems,
materials, inventories, a parts-count leak-frequency basis, an explicit
event tree, weather cases, population/receptor points, and scenario
definitions, it computes: leak frequencies (via a shared leak-frequency
module), physical consequence footprints per scenario (dispersion, jet
fire, pool fire, explosion — via shared consequence modules), an
auditable frequency ledger per scenario, individual risk on an XY
engineering grid with risk contours, PLL (potential loss of life), an
F-N (frequency-fatalities) societal-risk curve, sensitivity/Monte Carlo
uncertainty results, and a real risk-point attribution at the location of
peak individual risk. It never invents physics: every consequence
calculation is delegated to an independently-usable, separately
registered calculation module through one shared execution path
(`engine.py::run_engine()`).

## 2. Execution pipeline

```
QRAManualForm.tsx (user fills in project/materials/systems/scenarios/weather/population)
   │  values: Record<string, InputValue>  (one big JSON object, one key per QRA input section)
   ▼
POST /api/calculations/run  { slug: "qra", inputs: values, caseId, projectId, title }
   │
   ▼
runCalculationPython(["run", "qra"], JSON.stringify({inputs, actor}))
   │  spawns: python calculations/run_module.py run qra   (stdin = JSON, stdout = JSON)
   ▼
engine.py :: run_engine("qra", inputs, actor_name=...)
   │  the ONE authoritative execution path -- every module call in this
   │  codebase (standalone CLI, orchestrator, QRA's own internal calls)
   │  goes through this function, never a module class directly.
   ▼
qra_module.py :: QRAModule.execute(payload, actor_name)
   │
   ├─ 1. validate(payload)  →  QRAPayload (pydantic model, full input validation)
   │
   ├─ 2. Leak-frequency foundation:
   │      run_engine("leak-frequency-parts-count", ...) via _leak_payload_from_qra()
   │      → base_row_results: per-equipment-item leak-frequency rows
   │
   ├─ 3. _scenario_frequency_rows(payload, base_row_results):
   │      for each scenario_definition × matching leak-frequency row:
   │        a. _scenario_frequency_components(): multiply the scenario's
   │           selected event-tree branch probabilities × weather
   │           probability × wind-direction probability
   │           → frequency_ledger.py::qra_scenario_row_to_frequency_ledger()
   │             builds the auditable "base x factors = outcome" ledger
   │        b. _estimate_source_term(): mass rate / release conditions
   │           (consequence/screening_kernels.py::estimate_source_term)
   │        c. _evaluate_scenario_modes(): for each enabled consequence
   │           mode (dispersion/jet_fire/pool_fire/explosion), call the
   │           shared consequence/scenario_service.py functions, which
   │           call consequence/screening_kernels.py, which call
   │           run_engine() again for gas-dispersion-screening /
   │           jet-fire-radiation / pool-fire-thermal-radiation
   │           (explosion is an internal overpressure kernel, not a
   │           separately registered module)
   │        d. For every point on the engineering XY grid AND every
   │           population point: distance → vulnerability
   │           (consequence/vulnerability.py::legacy_radius_screening_vulnerability,
   │           labelled SCREENING_LEGACY) → risk contribution
   │           (frequency x vulnerability), accumulated into risk_grid
   │
   ├─ 4. _risk_contour_segments() -- marching-squares contour extraction
   │      over the accumulated risk_grid, at GRID_CONTOUR_LEVELS
   │      (1e-7, 1e-6, 1e-5, 1e-4, 1e-3 /yr)
   │
   ├─ 5. _grid_location_of_max_value() + risk_point_breakdown.py::
   │      compute_risk_point_breakdown() -- real, traced attribution of
   │      exactly which scenarios/hazards/equipment/weather contribute
   │      individual risk at the grid's peak-risk cell
   │
   ├─ 6. _fn_curve_rows() -- societal-risk F-N exceedance curve from the
   │      per-scenario-row (frequency, conditional-fatalities) pairs
   │
   ├─ 7. _sensitivity_rows() -- deterministic multiplier sweep (frequency
   │      x0.8/x1.2, occupancy, ignition, vulnerability) around the base case
   │
   ├─ 8. _monte_carlo_summary() -- (only if enabled) log-normal Monte
   │      Carlo sampling of frequency/PLL/max-individual-risk, with
   │      percentiles and a convergence trace
   │
   └─ 9. Assemble module_result (the full output object -- see §3)
   ▼
saveCalculationCaseRun()  →  CalculationRun DB row (requestPayload = inputs, outputPayload = output)
   ▼
QRAResultWorkspace.tsx renders the saved output across ~13 tabs
```

## 3. The complete output data model

A saved run's stored output (`saved.output`, called `output` in the
frontend, or `run.output` from `/api/calculations/runs/{id}`) has this
top-level shape:

```
output
├── log: string[]                          -- narrative log lines
├── warning: string                        -- top-level module warning
├── run_by: string
├── calculation_timestamp: string
├── module_version: string                 -- THIS run's actual QRA version
├── chart: { title, series: [{label, value}] }   -- top-12 scenarios by frequency (bar-chart-ready)
├── metrics: {
│     total_leak_frequency_per_year, total_event_tree_frequency_per_year,
│     total_weather_conditioned_frequency_per_year, scenario_count,
│     grid_point_count, max_individual_risk_per_year, pll_per_year,
│     fn_curve_points, monte_carlo_iterations
│   }
├── recommendations: {
│     authoritative_result_mode, primary_frequency_basis,
│     top_scenarios: [ {scenario_name, physical_scenario_frequency_per_year,
│       weather_conditioned_frequency_per_year, conditional_expected_fatalities,
│       pll_per_year} ]     -- top 5, already ranked
│   }
├── risk_matrix: null (not used by QRA)
└── module_result: {
      project_setup: { project_id, facility_name, facility_type, region,
        jurisdiction, qra_level, default_frequency_basis, report_intent,
        study_purpose, checked_by, approved_by, grid_x_min_m, grid_x_max_m,
        grid_y_min_m, grid_y_max_m, grid_nx, grid_ny, ... }
      methodology: { selected_standard, authoritative_result_mode,
        source_hierarchy_note, ... }
      materials: [ {name, phase, hazard_class, molecular_weight_g_mol,
        liquid_density_kg_m3, lower_heating_value_mj_kg,
        flammable_endpoint_ppm, toxic_endpoint_ppm, composition_lines, ...} ]
      systems: [ {system_name, source_x_m, source_y_m, release_height_m,
        phase, operating_pressure_barg, operating_temperature_c, ...} ]
      inventories: [...]
      parts_count_rows: [...]
      event_tree_branches: [ {tree_name, branch_group, branch_name,
        probability, source_ref} ]
      scenario_definitions: [...]
      weather_sets: [ {name, probability, stability_class, wind_speed_m_s,
        wind_direction_sector} ]
      population_sets: [ {name, points: [{name, x_m, y_m, population,
        vulnerability_multiplier, indoor_fraction}]} ]
      consequence_settings: { enable_gas_dispersion, enable_jet_fire,
        enable_explosion_screening, enable_pool_fire_screening,
        jet_fire_threshold_kw_m2, explosion_overpressure_threshold_kpa,
        pool_fire_threshold_kw_m2, pool_fire_confinement_mode, ... }
      monte_carlo_settings: {...}
      selected_references / source_basis: [ {ref_code, title, ...} ]
      notes_and_assumptions: string[]
      frequency_foundation: {
        summary_cards, hole_totals, equipment_type_totals, system_totals,
        source_totals, basis_totals, row_results, trace_rows, warnings
      }
      scenario_rows: [   -- ONE ROW PER (scenario x matching leak-frequency
                          -- equipment row), the richest, most granular data
        {
          scenario_name, tree_name, system_name, equipment_label,
          hole_size_class, representative_hole_mm,
          leak_frequency_per_year, event_tree_probability_product,
          weather_probability, wind_direction_probability, weather_multiplier,
          physical_scenario_frequency_per_year, weather_conditioned_frequency_per_year,
          scenario_frequency_per_year, occupancy_factor,
          conditional_expected_fatalities, annual_pll_contribution_per_year,
          mass_rate_kg_s, released_mass_kg, release_height_m,
          consequence_modes: string[], consequence_results: {
            dispersion?: {radius_m, endpoint_ppm, cloud_width_m, cloud_height_m},
            jet_fire?: {radius_m, threshold_kw_m2, max_selected_radiation_kw_m2},
            pool_fire?: {radius_m, threshold_kw_m2, pool_area_m2, confinement_mode,
              max_selected_radiation_kw_m2},
            explosion?: {radius_m, threshold_kpa, peak_overpressure_kpa, screening_basis}
          },
          dominant_radius_m,
          population_impacts: [ {point_name, distance_m, population,
            vulnerability, occupancy_factor, dominant_mode,
            conditional_expected_fatalities, annual_pll_contribution_per_year,
            fatality_equivalent} ],   -- PER POPULATION POINT, PER SCENARIO ROW
          warnings: string[],
          branch_trace: [ {tree_name, branch_group, branch_name,
            probability, source_ref} ],       -- the event-tree path taken
          frequency_conditioning_trace: [...], -- weather/wind/occupancy factors
          frequency_ledger: {                  -- Phase 3: auditable ledger
            ledgerId, releaseCaseId, baseFrequencyPerYear,
            factors: [ {name, value, sourceRef, branchGroup, notes} ],
            outcomeFrequencyPerYear, formula, warnings
          },
          weather_case_name, source_location: {x_m, y_m}, source_trace: {...}
        }
      ]
      scenario_summaries: [   -- one row per scenario_definition (aggregated
                               -- across all its matching equipment rows),
                               -- sorted by frequency descending
        { scenario_name, system_name, physical_scenario_frequency_per_year,
          weather_conditioned_frequency_per_year, scenario_frequency_per_year,
          occupancy_factor, conditional_expected_fatalities, pll_per_year,
          dominant_radius_m, dominant_mode, top_row, population_impacts,
          branch_trace, frequency_conditioning_trace, notes }
      ]
      fn_input_rows: [ {scenario_name, point_name, frequency_per_year,
        conditional_expected_fatalities, ...} ]
      fn_curve_rows: [ {fatalities_n, exceedance_frequency_per_year} ]
                               -- THE societal-risk F-N curve data,
                               -- ready to plot log(exceedance_frequency)
                               -- vs log(fatalities_n) as a step function
      risk_grid: {
        x_grid_m: number[], y_grid_m: number[],
        individual_risk_grid_per_year: number[][],   -- full 2D grid (ny x nx)
        contour_levels_per_year: number[],            -- [1e-7,1e-6,1e-5,1e-4,1e-3]
        contour_segments: [ {level, x1, y1, x2, y2} ], -- marching-squares output
        max_individual_risk_per_year: number,
        coordinate_space: {type: "LOCAL_XY", crs, origin, plantNorthDegrees},
        risk_point_breakdown_at_max_individual_risk: {
          location: {xM, yM}, totalIndividualRiskPerYear,
          hazardContributions: [ {name, contributionPerYear, fraction} ],
          equipmentContributions: [ {name, contributionPerYear, fraction} ],
          scenarioContributions: [ {name, contributionPerYear, fraction} ],
          weatherContributions: [ {name, contributionPerYear, fraction} ],
          calculationRefs: string[]
        }
      }
      sensitivity_rows: [   -- deterministic multiplier sweep, 7 rows:
                             -- Frequency source multiplier (Low/Base/High),
                             -- Occupancy factor (Reduced/Elevated),
                             -- Ignition multiplier (Conservative),
                             -- Vulnerability multiplier (Reduced response)
        { factor, case, multiplier, event_tree_frequency_per_year,
          weather_conditioned_frequency_per_year, pll_per_year,
          max_individual_risk_per_year, sensitivity_basis_target }
      ]
      monte_carlo: {         -- only meaningfully populated if
                             -- monte_carlo_settings.enabled
        enabled, seed, iterations, frequency_basis,
        samples: {   -- up to 50 raw samples per metric -- histogram-ready
          weather_conditioned_frequency_per_year: number[],
          total_frequency_per_year: number[],
          pll_per_year: number[],
          max_individual_risk_per_year: number[]
        },
        summary: {   -- P10/P50/P90 for each metric -- box-plot-ready
          p10_..., p50_..., p90_... (per metric)
        },
        convergence: [ {iteration, mean_total_frequency_per_year,
          mean_pll_per_year, mean_max_individual_risk_per_year} ]
                     -- running mean vs iteration count -- convergence-plot-ready
      }
      ai_jobs, review_approval, audit_trail: {...}
    }
```

Every field above is real, already computed, already stored on every
completed run — nothing here needs new backend work to plot. The
`consequence/risk_point_breakdown.py`, `frequency_ledger.py`,
`vulnerability.py` modules define the exact contract shapes; read them
directly for field-level detail beyond this summary.

## 4. What is plotted today

- **`QRARiskContourPlot.tsx`** (newest, on the "Risk Contours" tab): a
  flat SVG plan-view plot of `risk_grid.contour_segments`, color-coded by
  level, with equipment/source markers, population-point markers, and a
  marker at the peak-risk point (from
  `risk_grid.risk_point_breakdown_at_max_individual_risk`).
- **`output.chart`**: a generic top-12-scenarios-by-frequency bar chart,
  rendered somewhere in the Summary/Ranking area (check
  `QRAResultWorkspace.tsx` for exactly where `chart.series` is consumed —
  it may currently only be exposed as raw data, not an actual rendered
  chart; verify before assuming it's visualized).

**Everything else in §3 is currently only shown as a raw data table**
(`TableCard`) or a key/value dump (`ObjectCard`) — real data, but not
visualized. This is the concrete opportunity.

## 5. High-value plots that are NOT built yet (data is ready)

Ranked roughly by how standard/expected they are in a real QRA
deliverable, and how ready the underlying data already is:

1. **F-N curve** (`fn_curve_rows`) — the single most standard QRA
   societal-risk deliverable, conventionally a log-log step/staircase
   plot of cumulative exceedance frequency (y) vs. number of fatalities
   N (x), often with UK HSE / Australian / project-specific ALARP
   criterion lines overlaid for context. Currently a plain table.
2. **Scenario ranking bar chart** (`scenario_summaries`) — horizontal bar
   chart of top-N scenarios by `weather_conditioned_frequency_per_year`
   or `pll_per_year`, which `recommendations.top_scenarios` and
   `output.chart` already partially compute — worth unifying into one
   real chart component instead of three overlapping data shapes.
3. **Peak-risk-point contribution breakdown**
   (`risk_grid.risk_point_breakdown_at_max_individual_risk`) — a
   donut/pie or 100%-stacked-bar chart per breakdown category (hazard,
   equipment, scenario, weather) at the point of maximum individual risk
   — turns Phase 5/7/9's real attribution data into something a reviewer
   can read in two seconds instead of parsing four arrays.
4. **Frequency ledger waterfall** (`scenario_rows[].frequency_ledger`) —
   a small waterfall/funnel chart per scenario showing
   `baseFrequencyPerYear` multiplied down through each `factors[]` entry
   to `outcomeFrequencyPerYear` — makes the "why is this frequency so
   small" question visually self-answering, which is exactly what
   `EVENT_TREE_FREQUENCY_SPEC.md` asked the ledger to support.
5. **Sensitivity tornado chart** (`sensitivity_rows`) — classic
   low/base/high horizontal bar spread per factor
   (frequency/occupancy/ignition/vulnerability multipliers) against
   `pll_per_year` or `max_individual_risk_per_year`.
6. **Monte Carlo distribution + convergence plots** (`monte_carlo`) — a
   histogram from `samples.*` (up to 50 points per metric) with the
   `summary`'s P10/P50/P90 marked, plus a separate line chart of
   `convergence[].mean_*` vs `iteration` to show whether the simulation
   actually converged. Real, standard uncertainty-analysis plots with
   zero new backend work.
7. **Weather rose / wind-direction contribution** (`weather_sets` +
   `risk_point_breakdown...weatherContributions`) — a polar/rose chart
   showing which weather cases/sectors drive risk, using data already
   surfaced by Phase 5's breakdown.
8. **Individual-risk-vs-distance transect** — derivable from
   `risk_grid.individual_risk_grid_per_year` + `x_grid_m`/`y_grid_m`: a
   line plot of risk falling off with distance from the dominant
   source, a common way to communicate "how big is the risk footprint"
   without a full 2D map.

## 6. Existing plotting conventions to follow

This codebase does **not** use a charting library (no D3/Chart.js/
Recharts for these plots) — every existing consequence-result plot is
hand-built inline SVG in a small, focused `.tsx` component, following
this exact pattern (see `QRARiskContourPlot.tsx`,
`PoolFireContourPlot.tsx`, `JetFireContourPlot.tsx`,
`SmokeFireContourPlot.tsx`, `JetFireScene3D.tsx` for full examples):

- A `finite(value, fallback)` guard for possibly-missing numeric fields.
- `tickStep()`/`ticksFor()` helpers producing "nice" axis tick values
  (1/2/5 x 10^n steps) from a data range — copy these verbatim, they're
  identical across every existing plot component.
- Fixed `width = 1000`, a `margin = {top, right, bottom, left}` object,
  computed `plotWidth`/`plotHeight`, and `xScale`/`yScale` closures
  mapping data coordinates to SVG pixel coordinates.
- Shared CSS classes already defined globally under `.calc-root` in
  `calc-scoped.css`/`calc-portal.css` — reuse, don't redefine:
  `engineering-plot-shell`, `engineering-plot`, `plot-grid-line`,
  `plot-axis-line`, `plot-axis-tick`, `plot-axis-label`,
  `jet-fire-plot-panel` (the outer wrapper), `jet-fire-heat-key` (the
  legend row), `jet-fire-view-note` (the caption paragraph below the
  plot).
- The component takes already-computed, already-stored result data as
  props — it never recalculates anything, matching this whole
  programme's "never invent, only visualize stored results" discipline.
- Wire a new plot into `QRAResultWorkspace.tsx` by importing it and
  dropping it into the relevant tab's `<div className="stack">` block
  (see how `QRARiskContourPlot` was added to the `'contours'` tab, right
  above the existing `TableCard`/`ObjectCard` — the raw-data views are
  kept alongside the new plot, not replaced, so nothing is lost).
- For a chart that isn't naturally a line-segment/geometry plot (bar
  charts, pie/donut, histograms), the same SVG-primitives-by-hand
  approach applies — `<rect>` bars scaled by value, `<path>`/`<circle>`
  arcs computed from cumulative fractions for donuts. There is no
  existing bar/pie component in this codebase to copy yet — this would
  be new, but should follow the same "no external chart library, shared
  CSS token classes, props = already-computed data" convention for
  consistency with everything else.

## 7. Where to look when extending

- `src/components/calculations/QRAResultWorkspace.tsx` — the QRA result
  page: tab list (`QRATab` union type near the top), per-tab JSX blocks,
  and where `moduleResult`/`riskGrid`/`scenarioRows`/`scenarioSummaries`/
  etc. are already parsed out of the raw output into typed-ish local
  variables — reuse those rather than re-parsing `moduleResult` again.
- `src/components/calculations/QRARiskContourPlot.tsx` — the most recent,
  most directly relevant example to copy from.
- `src/components/calculations/ui.tsx` — shared `Panel`, `InfoBanner`,
  `MetricCard`, `StatusPill` components used to wrap any new visual
  section consistently with the rest of the page.
- `calculations/app/calculations/qra_module.py` — the authoritative
  source of every field in §3; grep for the exact key name if a field's
  meaning is unclear (e.g. `scenario_rows.append(` shows exactly which
  keys exist on each row, with no ambiguity).
- `docs/consequence/INTEGRATED_QRA_PROGRAMME.md` — full history and
  reasoning for every existing piece (why the contour plot only covers
  what it covers, why vulnerability is `SCREENING_LEGACY`, why the map
  isn't georeferenced, etc.) — read before assuming a gap is an
  oversight; several are documented, deliberate scope decisions.

## 8. Files included in the accompanying zip

**Python — QRA and everything it calls:**
`qra_module.py`, `engine.py`, `base.py`, `registry.py`,
`consequence/scenario_service.py`, `consequence/screening_kernels.py`,
`consequence/mappings.py`, `consequence/canonical_variables.py`,
`consequence/applicability.py`, `consequence/spatial.py`,
`consequence/frequency_ledger.py`, `consequence/receptors.py`,
`consequence/vulnerability.py`, `consequence/risk_point_breakdown.py`,
`gas_dispersion_screening.py`, `jet_fire_radiation.py`,
`pool_fire_thermal_radiation.py`, `leak_frequency_parts_count.py`,
`release_flow_rates.py`.

**TypeScript — QRA frontend and its API surface:**
`QRAManualForm.tsx`, `QRAResultWorkspace.tsx`, `QRARiskContourPlot.tsx`,
`PoolFireContourPlot.tsx`, `JetFireContourPlot.tsx` (the two existing
plot components to copy the pattern from), `portal-api.ts`, `types.ts`,
`ui.tsx`, `qraAiProvider.ts`, `qraAiPrompts.ts`, `qraMaterialProposal.ts`,
`qraRunSummary.ts`, `qraReport.ts`, `canonical.ts`,
`api/calculations/run/route.ts`, `api/calculations/schema/route.ts`,
`api/calculations/qra/ai/material-draft/route.ts`,
`api/calculations/qra/ai/run-interpretation/route.ts`,
`api/calculations/qra/report/[runId]/route.ts`.

**Documentation:**
`INTEGRATED_QRA_PROGRAMME.md`, `FINAL_DELIVERY_SUMMARY.md`,
`ARCHITECTURE.md`, `KNOWN_LIMITATIONS_AND_TODOS.md`,
`EXISTING_MODULE_AUDIT.md`, and this document.
