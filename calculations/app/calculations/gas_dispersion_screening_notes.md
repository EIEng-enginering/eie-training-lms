# Gas Dispersion Screening Module Notes

This module ports the existing desktop gas-dispersion calculator behavior into the EIE portal module contract.

## Source of truth
- Desktop app logic: `C:\Code\App3\gas_dispersion_desktop_app\calculators.py`
- Validation patterns: `C:\Code\App3\gas_dispersion_desktop_app\validation.py`
- Defaults and labels: `C:\Code\App3\gas_dispersion_desktop_app\defaults.py`

## Input mapping
- `mass_rate_kg_s`, `wind_speed_m_s`, `release_height_m`, `ambient_temp_c`, `ambient_pressure_kpa`, `stability_class`, `roughness`, `target_concentration_ppm`, `x_min_m`, `x_max_m`, `n_points`
- `use_default_weather_cases`, `weather_case_name`, optional `weather_cases_json`
- `concentrations_of_interest`, `distances_of_interest` (comma-separated)
- `composition_rows` (line format: `component,mw_g_mol,mole_fraction`)
- `poi_points` (line format: `name,x,y,z(optional),comments(optional)`)

## Validation parity highlights
- Numeric minimum checks and parsing match desktop behavior.
- Stability class restricted to `A-F`.
- `x_max_m > x_min_m` enforced.
- Composition mole fractions must sum to `1.0` within `+/-0.001`.
- POI formatting, required columns, and error messaging are preserved.

## Output mapping
- Portal required keys: `warning`, `metrics`, `recommendations`, `chart`, `risk_matrix`, `log`, `module_version`, `calculation_timestamp`, `run_by`
- Full engineering payload is included under `module_result`:
  - `summary_lines`, `method_lines`, `inputs_used`, `outputs`, `series`, `warnings`
  - `threshold_results`, `poi_results`, `plot_metadata`, `spatial_data`, `interpretation_lines`, `applicability_notes`

## Export mapping
- `export_context()` exposes:
  - header metadata (`module_version`, timestamp, operator)
  - key metrics and recommendations
  - warnings
  - threshold, distance-of-interest, weather comparison, and POI tables

## Codex engineering review prompt

Codex is a strong fit for this review task because it can inspect the repository, review code, find edge cases, and run checks in its working environment.

### Where to copy this
Copy the prompt below into a new Codex chat that is opened on this repository root:

`C:\Code\Website(cal)`

### How to use it
1. Open Codex in this repository.
2. Start a new chat.
3. Paste the full prompt below into the main message box.
4. If available, also point Codex to screenshots, exported PDF/XLSX files, sample inputs, and any original desktop-model notes.
5. Ask Codex to produce the review report only unless you want fixes implemented afterward.

### Prompt to paste into Codex

```text
You are acting as an independent engineering calculation verifier and software QA reviewer.

I have a calculation module integrated into an EIE web portal. Review the supplied files rigorously. Do not just summarise the code. Treat this as an engineering verification and QA task.

Files to review:
- base.py
- gas_dispersion_screening.py
- registry.py
- any related frontend/backend files, tests, screenshots, exported reports, sample inputs, or model notes available in this repository

Main objectives:
1. Determine whether the module is scientifically and mathematically sound.
2. Determine whether the engineering assumptions are reasonable and clearly disclosed.
3. Verify whether the calculations are implemented correctly.
4. Check whether the outputs are internally consistent.
5. Check whether the implementation matches the intended/original model behaviour.
6. Check whether the module appears to work properly in the website workflow.

Tasks:

1. Identify the module behaviour
Read all relevant code and identify:
- module purpose
- input fields
- default values
- selectable options
- equations and calculation logic
- assumptions
- warnings and limitations
- outputs
- chart/table/report data produced
- how the module is registered and called
- how results are exported or displayed in the portal

2. Review the science and engineering
Check:
- unit consistency
- dimensional consistency
- formula suitability for the stated method
- whether the method name matches the actual calculation
- whether the assumptions and limitations are clearly stated
- whether any behaviour is unrealistic, unsafe, misleading, or non-physical
- whether the model is suitable only for demonstration, screening, or actual engineering use
- whether roughness, weather cases, stability class, wind speed, gas composition, release height, pressure, and temperature are used correctly

Pay particular attention to:
- Gaussian plume/reflected plume equation implementation
- Pasquill-Gifford sigma correlations
- ppm conversion from mass concentration
- gas mixture molecular weight calculation
- threshold distance calculation
- POI concentration calculation
- weather case selection logic
- risk category logic
- chart/table values
- spatial grid generation
- warnings and applicability notes

3. Review calculations step by step
Trace the full calculation flow:
- validation
- weather-case resolution
- mixture molecular weight
- ambient condition conversion
- profile generation
- maximum concentration detection
- threshold crossing interpolation
- distance-of-interest interpolation
- POI concentration calculation
- weather comparison table
- spatial grid
- metrics packaging
- export context

Independently recompute at least one or two key results from the formulas using sample/default inputs. Show the calculation enough that a reviewer can see whether the code agrees with the independent check.

Look for:
- sign errors
- wrong constants
- wrong units
- incorrect thresholds
- wrong interpolation
- incorrect fallback/default logic
- wrong averaging or summation
- values being rounded too early
- results plotted as zero when they actually mean "not exceeded"
- warnings based on unused inputs
- UI fields that appear editable but do not affect the calculation

4. Review validation and edge cases
Check whether bad inputs are blocked or warned about. Specifically inspect:
- negative or zero release rates
- extremely low wind speeds
- temperatures near or below absolute zero
- very low/high pressure
- ppm values above physical limits
- invalid stability classes
- invalid roughness values
- invalid unit-system values
- invalid weather case names
- malformed weather JSON
- composition mole fractions not summing to 1
- negative POI x, y, or z values
- x_max less than or equal to x_min
- too few profile points
- empty composition rows
- empty POI rows
- custom weather cases conflicting with default weather cases

5. Review website/result presentation behaviour
Inspect any frontend rendering, screenshots, exported reports, or result JSON. Check whether:
- default inputs look reasonable
- manual fields are hidden or disabled when not used
- selected weather case matches the calculation actually run
- summary cards match backend metrics
- risk matrix matches backend risk logic
- chart values match threshold results
- "not exceeded" values are not shown as zero-distance results
- tables and plots use correct units
- warning messages correspond to the selected calculation, not unused fields
- labels such as "risk", "cloud width", "threshold distance", and "neutral plume" are not misleading
- export/report output includes enough assumptions and warnings

6. Run or propose tests
If the repository can be run locally, run relevant unit tests or create a small script to exercise the module. If running is not possible, explain what prevented execution and still provide expected test cases.

At minimum, define at least 10 practical test cases:
- normal/default case
- low release case
- high release case
- boundary threshold case
- invalid input case
- extreme weather/low-wind case
- no-threshold-exceeded case
- very large result case
- data-entry error case
- sensitivity case
- weather-case mismatch case
- custom weather JSON case

For each test case, state:
- input changes
- expected behaviour
- what would indicate a bug

7. Produce a final engineering review report
Use this exact structure:

1. Module overview
2. Inputs and outputs identified
3. Scientific review
4. Calculation review
5. Website/result presentation review
6. Test cases to run
7. Final verdict
8. Exact fixes or changes recommended

Verdict must be one of:
- PASS
- PASS WITH ISSUES
- FAIL

Also classify findings into:
- Critical issues
- Scientific concerns
- Calculation bugs
- Validation gaps
- UI/reporting issues
- Recommended fixes

Explicitly state whether the module is safe to rely on for:
- demonstration use
- preliminary screening use
- engineering decision-making use

Important review rules:
- Do not assume correctness because the code runs.
- Do not only summarise the module.
- If evidence is missing, say exactly what files, screenshots, sample outputs, or specifications are needed.
- If correctness cannot be proven, say that directly.
- Prefer explicit calculation reasoning over vague statements.
- Do not make code changes unless asked. This task is a review/report task only.
```
