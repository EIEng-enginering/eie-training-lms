"""Shared source-term and consequence-screening kernels.

Extracted from qra_module.py's private, underscore-prefixed functions
(_estimate_source_term, _run_dispersion_screening, _run_jet_fire_screening,
_run_explosion_screening), which fire_explosion_study_module.py was
importing directly -- coupling one feature module to another's internal
implementation details rather than to a stable, documented API
(docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md follow-up item 2).

Both qra_module.py and fire_explosion_study_module.py now import these
public functions instead. Neither module's own Pydantic material model
(QRAMaterial / HazardousMaterial -- confirmed field-for-field identical by
docs/consequence/EXISTING_MODULE_AUDIT.md's audit) needed to change: the
functions here accept anything matching the ScreeningMaterial /
ScreeningWeatherCase structural Protocols below, which both existing
models already satisfy without adaptation.

Every module invocation goes through engine.run_engine() -- the same
authoritative path a standalone run of that module uses -- never a module
class instantiated and called directly.
"""
from __future__ import annotations

import math
from typing import Any, Protocol, runtime_checkable

from ..gas_dispersion_screening import GasDispersionScreeningModule
from ..jet_fire_radiation import JetFireRadiationModule
from ..pool_fire_thermal_radiation import PoolFireThermalRadiationModule
from ..engine import EngineExecutionError, run_engine, schema_defaults


def safe_float(value: Any) -> float | None:
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(parsed):
        return None
    return parsed


@runtime_checkable
class ScreeningMaterial(Protocol):
    """Structural contract every material record passed to these kernels
    must satisfy. QRAMaterial and HazardousMaterial both already do,
    field-for-field, with no adaptation needed."""

    name: str
    representative_substance: str
    phase: str
    hazard_class: str
    molecular_weight_g_mol: float | None
    lower_heating_value_mj_kg: float | None
    flammable_endpoint_ppm: float | None
    toxic_endpoint_ppm: float | None
    composition_lines: list[str]


@runtime_checkable
class ScreeningWeatherCase(Protocol):
    name: str
    stability_class: str
    wind_speed_m_s: float
    notes: str


def material_composition_lines(material: ScreeningMaterial) -> list[str]:
    return list(material.composition_lines) if material.composition_lines else ["Methane,16.043,1.0"]


def material_composition_rows(material: ScreeningMaterial) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for index, line in enumerate(material_composition_lines(material), start=1):
        parts = [segment.strip() for segment in line.split(",")]
        if len(parts) < 3:
            continue
        rows.append(
            {
                "component": parts[0] or f"Component {index}",
                "mw_g_mol": parts[1],
                "mole_fraction": parts[2],
            }
        )
    if rows:
        return rows
    return [{"component": "Methane", "mw_g_mol": 16.043, "mole_fraction": 1.0}]


def build_composition_json(material: ScreeningMaterial) -> dict[str, float]:
    composition: dict[str, float] = {}
    total = 0.0
    for line in material_composition_lines(material):
        parts = [segment.strip() for segment in line.split(",")]
        if len(parts) < 3:
            continue
        try:
            fraction = float(parts[2])
        except ValueError:
            continue
        composition[parts[0]] = fraction
        total += fraction
    if not composition:
        composition = {"Methane": 1.0}
        total = 1.0
    if total <= 0:
        return {"Methane": 1.0}
    return {name: fraction / total for name, fraction in composition.items()}


def find_threshold_radius(threshold_rows: list[dict[str, Any]], target_kw_m2: float) -> float | None:
    best_distance = None
    best_gap = float("inf")
    for row in threshold_rows:
        threshold_value = safe_float(row.get("threshold_kw_m2"))
        distance = safe_float(row.get("release_centreline_distance_m"))
        if threshold_value is None or distance is None:
            continue
        gap = abs(threshold_value - target_kw_m2)
        if gap < best_gap:
            best_gap = gap
            best_distance = distance
    return best_distance


def estimate_source_term(
    *,
    hole_mm: float,
    material: ScreeningMaterial,
    pressure_barg: float,
    temperature_c: float,
    release_height_m: float | None,
    inventory_kg: float,
    release_duration_s: float,
) -> dict[str, Any]:
    """The one authoritative release-rate estimate for a screening
    consequence chain. Gas-phase releases go through
    engine.run_engine("release-flow-rates", ..., mode="Auto
    (Regime-Detected)") -- the exact same engine a standalone
    release-flow-rates run uses. Liquid-phase releases still use the
    material's own stated liquid_density_kg_m3 directly (or a 650.0
    fallback), matching this codebase's pre-existing liquid-phase
    behavior -- see docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md for
    why that branch is not yet unified with release-flow-rates' own
    Liquid Leak / Restriction mode (it always derives density from its own
    composition flash, which would silently change this behavior).
    """
    hole_m = max(hole_mm / 1000.0, 0.001)
    p2 = 101325.0
    cd = 0.62
    phase = (material.phase or "gas").lower()
    density_kg_m3: float | None = None
    source_model_detail: dict[str, Any] = {}

    if "liquid" in phase:
        from ..release_flow_rates import FlowCalculator, ScreeningThermo

        thermo = ScreeningThermo()
        flow = FlowCalculator(thermo)
        pressure_pa = (pressure_barg + 1.01325) * 1e5
        rho = getattr(material, "liquid_density_kg_m3", None) or 650.0
        result = flow.liquid_discharge(pressure_pa, p2, hole_m, cd, rho)
        regime = "liquid"
        density_kg_m3 = rho
        source_model_detail = {
            "module_key": "release-flow-rates/liquid-discharge-kernel",
            "module_version": None,
            "method": "FlowCalculator.liquid_discharge",
            "inputs": {
                "upstream_pressure_pa": pressure_pa,
                "downstream_pressure_pa": p2,
                "hole_diameter_m": hole_m,
                "discharge_coefficient": cd,
                "density_kg_m3": rho,
            },
            "outputs": dict(result),
            "limitation": (
                "Legacy QRA liquid source-term branch uses the material stated/fallback liquid density directly; "
                "it is not yet unified with release-flow-rates Liquid Leak / Restriction composition-flash density."
            ),
        }
    else:
        from ..release_flow_rates import ReleaseFlowRatesModule

        composition_map = build_composition_json(material)
        separator_composition = [{"component": name, "mole_fraction": fraction} for name, fraction in composition_map.items()]
        payload = schema_defaults(ReleaseFlowRatesModule())
        payload.update(
            {
                "mode": "Auto (Regime-Detected)",
                "P1_bar_a": pressure_barg + 1.01325,
                "T1_C": temperature_c,
                "P2_bar_a": p2 / 1e5,
                "d_mm": hole_mm,
                "Cd": cd,
                "separator_composition": separator_composition,
            }
        )
        try:
            engine_result = run_engine("release-flow-rates", payload, actor_name="Consequence screening kernel", node_id="source-term")
        except EngineExecutionError as exc:
            raise ValueError(f"release-flow-rates source-term estimate failed: {exc.error}") from exc
        release_engine_output = engine_result.outputs
        result = release_engine_output["module_result"]["outputs"]
        regime = str(result.get("regime") or "gas")
        source_model_detail = {
            "module_key": engine_result.module_key,
            "module_version": engine_result.module_version,
            "method": "run_engine(release-flow-rates, mode=Auto (Regime-Detected))",
            "raw_engine_result": release_engine_output,
        }

    mass_rate = safe_float(result.get("mass_flow_kg_s")) or 0.0
    released_mass_kg = min(
        inventory_kg if inventory_kg > 0 else mass_rate * release_duration_s,
        mass_rate * release_duration_s if mass_rate > 0 else inventory_kg,
    )
    return {
        "hole_mm": hole_mm,
        "hole_m": hole_m,
        "release_height_m": release_height_m,
        "operating_pressure_barg": pressure_barg,
        "operating_temperature_c": temperature_c,
        "mass_rate_kg_s": mass_rate,
        "released_mass_kg": released_mass_kg,
        "inventory_kg": inventory_kg,
        "release_duration_s": release_duration_s,
        "regime": regime,
        # Only ever populated for a liquid-phase source term (the density
        # used for the liquid_discharge() calculation above) -- None for
        # gas/two-phase regimes, since pool formation only ever applies to
        # a clean liquid release (consequence/screening_kernels.py's
        # run_pool_fire_screening(), consequence_scenario_module.py's
        # poolFire edge). Added so a caller doesn't have to re-derive or
        # re-read the material's liquid_density_kg_m3 fallback a second
        # time just to call estimate_pool_formation().
        "density_kg_m3": density_kg_m3,
        "source_model_detail": source_model_detail,
    }


def run_dispersion_screening(
    material: ScreeningMaterial,
    source_term: dict[str, Any],
    weather_case: ScreeningWeatherCase | None,
    target_concentration_ppm: float,
) -> dict[str, Any]:
    import json

    defaults = schema_defaults(GasDispersionScreeningModule())
    payload = dict(defaults)
    weather_name = weather_case.name if weather_case else "Selected weather"
    stability_class = weather_case.stability_class if weather_case else "D"
    wind_speed_m_s = weather_case.wind_speed_m_s if weather_case else 3.5
    weather_notes = weather_case.notes if weather_case else "Screening-selected weather case"
    payload.update(
        {
            "case_name": f"Consequence dispersion - {material.name}",
            "use_default_weather_cases": False,
            "weather_cases_json": json.dumps(
                [
                    {
                        "name": weather_name,
                        "stability_class": stability_class,
                        "wind_speed_m_s": wind_speed_m_s,
                        "notes": weather_notes,
                    }
                ]
            ),
            "weather_case_name": weather_name,
            "wind_speed_m_s": wind_speed_m_s,
            "stability_class": stability_class,
            "mass_rate_kg_s": max(source_term["mass_rate_kg_s"], 0.01),
            "release_height_m": source_term["release_height_m"],
            "target_concentration_ppm": target_concentration_ppm,
            "composition_rows": material_composition_rows(material),
            "poi_rows": [],
        }
    )
    try:
        engine_result = run_engine("gas-dispersion-screening", payload, actor_name="Consequence screening kernel", node_id="dispersion")
    except EngineExecutionError as exc:
        raise ValueError(f"gas-dispersion-screening failed: {exc.error}") from exc
    result = engine_result.outputs
    module_result = result.get("module_result", {})
    outputs = module_result.get("outputs", {}) if isinstance(module_result, dict) else {}
    return {
        "distance_m": safe_float(outputs.get("selected_endpoint_distance_m")) or 0.0,
        "max_centerline_concentration_ppm": safe_float(outputs.get("max_centerline_concentration_ppm")) or 0.0,
        "cloud_width_m": safe_float(outputs.get("cloud_width_m_at_selected_endpoint")) or 0.0,
        "cloud_height_m": safe_float(outputs.get("cloud_height_m_at_selected_endpoint")) or 0.0,
        "raw_result": result,
    }


def run_jet_fire_screening(material: ScreeningMaterial, source_term: dict[str, Any], threshold_kw_m2: float) -> dict[str, Any]:
    defaults = schema_defaults(JetFireRadiationModule())
    payload = dict(defaults)
    fuel_phase = "gas" if "gas" in (material.phase or "").lower() else "liquid"
    payload.update(
        {
            "case_name": f"Consequence jet fire - {material.name}",
            "fuel_phase": fuel_phase,
            "fuel_preset": "custom_gas" if fuel_phase == "gas" else "custom_liquid",
            # Deliberate correctness fix, not incidental to this refactor:
            # JetFireRadiationModule's own schema default is
            # mass_flow_source="screening_orifice", which makes it discard
            # whatever mass_flow_kg_s is passed in and instead recompute its
            # own estimate from hole_diameter_mm/upstream_pressure_bar --
            # fields this payload never sets, so it silently fell back to
            # THAT schema's defaults (10 mm / 10 barg), unrelated to the
            # real scenario. The pre-refactor qra_module.py had this same
            # bug (it built its payload the same way, from schema defaults
            # plus this same set of overrides, never including
            # mass_flow_source). Confirmed by direct comparison: for one
            # test case this changed a 4.5 kW/m2 threshold radius from
            # 5.64 m (fixed 10mm/10barg screening estimate) to 39.98 m
            # (the real computed source-term mass flow) -- see
            # tests/test_screening_kernels_jet_fire.py. Forcing
            # "entered_mass_flow" here makes the module actually use
            # source_term["mass_rate_kg_s"], as both qra_module.py and
            # fire_explosion_study_module.py always intended.
            "mass_flow_source": "entered_mass_flow",
            "mass_flow_kg_s": max(source_term["mass_rate_kg_s"], 0.01),
            "flow_basis": "burning_mass_flow",
            "release_height_m": source_term["release_height_m"],
            "gas_components": [
                {
                    "component": parts[0].strip(),
                    "molecular_weight_kg_kmol": float(parts[1]),
                    "mole_fraction": float(parts[2]),
                    "lhv_mj_kg": material.lower_heating_value_mj_kg or 48.0,
                }
                for line in material_composition_lines(material)
                if len((parts := [segment.strip() for segment in line.split(",")])) >= 3
            ],
            "liquid_components": [
                {
                    "component": material.representative_substance or material.name,
                    "mass_fraction": 1.0,
                    "lhv_mj_kg": material.lower_heating_value_mj_kg or 42.8,
                    "molecular_weight_kg_kmol": material.molecular_weight_g_mol * 0.001 if material.molecular_weight_g_mol else None,
                }
            ],
            "thresholds": [
                {"description": "Screening threshold", "threshold_kw_m2": threshold_kw_m2},
                {"description": "Pain within 60 seconds", "threshold_kw_m2": 2.0},
                {"description": "Second-degree burns", "threshold_kw_m2": 5.0},
                {"description": "Potentially lethal exposure", "threshold_kw_m2": 10.0},
            ],
        }
    )
    try:
        engine_result = run_engine("jet-fire-radiation", payload, actor_name="Consequence screening kernel", node_id="jetFire")
    except EngineExecutionError as exc:
        raise ValueError(f"jet-fire-radiation failed: {exc.error}") from exc
    result = engine_result.outputs
    module_result = result.get("module_result", {})
    threshold_rows = module_result.get("threshold_results", []) if isinstance(module_result, dict) else []
    radius = find_threshold_radius(threshold_rows, threshold_kw_m2) or 0.0
    radiation_results = module_result.get("radiation_results", {}) if isinstance(module_result, dict) else {}
    return {
        "radius_m": radius,
        "max_selected_radiation_kw_m2": safe_float(radiation_results.get("max_selected_radiation_kw_m2")) or 0.0,
        "raw_result": result,
    }


def run_explosion_screening(
    material: ScreeningMaterial,
    source_term: dict[str, Any],
    dispersion_result: dict[str, Any],
    threshold_kpa: float,
    radius_factor: float,
) -> dict[str, Any]:
    """Deliberately NOT routed through the registered c-semem-explosion
    module -- this is a fast screening kernel, not a rigorous VCE study,
    and was already independent of that module before this refactor
    (docs/consequence/EXISTING_MODULE_AUDIT.md). Moved verbatim; still the
    same "integrated_qra_explosion_kernel" screening_basis it always was.
    """
    dispersion_distance_m = safe_float(dispersion_result.get("distance_m")) or 0.0
    released_mass_kg = source_term["released_mass_kg"]
    lhv = material.lower_heating_value_mj_kg or 48.0
    overpressure_radius_m = dispersion_distance_m * max(radius_factor, 0.15)
    peak_overpressure_kpa = threshold_kpa * max(1.0, min(6.0, 1.0 + math.log10(max(released_mass_kg * lhv, 1.0)) * 0.45))
    return {
        "radius_m": overpressure_radius_m,
        "peak_overpressure_kpa": peak_overpressure_kpa,
        "screening_basis": "integrated_qra_explosion_kernel",
    }


CONFINEMENT_MODES: tuple[str, ...] = ("bunded", "unconfined")


def estimate_pool_formation(
    *,
    released_mass_kg: float,
    density_kg_m3: float,
    confinement_mode: str,
    bund_area_m2: float | None = None,
    bund_wall_height_m: float | None = None,
    unconfined_depth_m: float | None = None,
) -> dict[str, Any]:
    """Fixed-depth mass-balance pool-area estimate -- NOT a spreading-
    dynamics model (no gravity/inertia/viscous phases, no burn-rate-
    limited growth, no wind-driven elongation). Reuses the same core
    relationship oil_spill_dispersion.py's `_batch_contact_radius_m()`
    already applies to marine slicks (`area = mass / (density * depth)`),
    without that function's turbulent-diffusion term, which is marine-
    specific (docs/consequence/POOL_FORMATION_MODEL_SCOPE.md, Decision 1).

    Two explicit, mutually exclusive confinement modes -- no silent basis
    swap between them, matching release_flow_rates.py's own MODE_OPTIONS
    convention (Decision 2):

    - "bunded": the release is assumed to cover the entire stated
      `bund_area_m2` footprint; depth = mass / (density * bund_area_m2),
      capped at `bund_wall_height_m` if given (an uncapped depth exceeding
      the wall height is flagged as a possible bund overflow -- the pool
      area itself still reports as the bund footprint, since a bund
      overflow means containment has failed, a worse case than assumed).
    - "unconfined": depth is a caller-supplied assumed minimum spreading
      depth (`unconfined_depth_m`) -- deliberately no built-in default
      (docs/consequence/POOL_FORMATION_MODEL_SCOPE.md's open Decision 2
      sub-question was resolved as "no default, require the field": every
      credible default is surface/fluid-dependent enough that picking one
      here would be exactly the kind of silent, unstated engineering
      assumption this codebase's other screening kernels avoid).
    """
    if confinement_mode not in CONFINEMENT_MODES:
        raise ValueError(f"confinement_mode must be one of {CONFINEMENT_MODES}, got {confinement_mode!r}.")
    if density_kg_m3 <= 0.0:
        raise ValueError("density_kg_m3 must be > 0.")

    mass_kg = max(released_mass_kg, 0.0)
    bund_overflow = False

    if confinement_mode == "bunded":
        if bund_area_m2 is None or bund_area_m2 <= 0.0:
            raise ValueError("bund_area_m2 must be > 0 for confinement_mode='bunded'.")
        pool_area_m2 = bund_area_m2
        depth_m = mass_kg / (density_kg_m3 * bund_area_m2) if mass_kg > 0.0 else 0.0
        if bund_wall_height_m is not None and bund_wall_height_m > 0.0 and depth_m > bund_wall_height_m:
            bund_overflow = True
            depth_m = bund_wall_height_m
        note = (
            "Bunded mass-balance screening estimate: the release is assumed to cover the full bund "
            "footprint; not a spreading-dynamics model."
        )
    else:
        if unconfined_depth_m is None or unconfined_depth_m <= 0.0:
            raise ValueError("unconfined_depth_m must be > 0 for confinement_mode='unconfined' -- there is no built-in default (see docs/consequence/POOL_FORMATION_MODEL_SCOPE.md).")
        depth_m = unconfined_depth_m
        pool_area_m2 = mass_kg / (density_kg_m3 * unconfined_depth_m)
        note = (
            "Unconfined mass-balance screening estimate at a caller-supplied assumed spreading depth; "
            "not a spreading-dynamics model."
        )

    return {
        "pool_area_m2": pool_area_m2,
        "pool_depth_m": depth_m,
        "confinement_mode": confinement_mode,
        "released_mass_kg": mass_kg,
        "density_kg_m3": density_kg_m3,
        "bund_overflow": bund_overflow,
        "note": note,
    }


def run_pool_fire_screening(
    material: ScreeningMaterial,
    source_term: dict[str, Any],
    threshold_kw_m2: float,
    *,
    confinement_mode: str,
    bund_area_m2: float | None = None,
    bund_wall_height_m: float | None = None,
    unconfined_depth_m: float | None = None,
) -> dict[str, Any]:
    """Pool-fire consequence screening for a liquid-phase source term --
    the same kernel consequence_scenario_module.py's poolFire edge uses,
    now also callable by qra_module.py and fire_explosion_study_module.py
    (docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md follow-up: give QRA
    and Fire and Explosion Study a pool-fire mode too, instead of only the
    orchestrator having one).

    Requires source_term["density_kg_m3"] (only ever set by
    estimate_source_term() for a liquid-phase release) -- raises ValueError
    for a gas/two-phase source term rather than silently producing a
    meaningless pool, exactly like estimate_pool_formation() itself raises
    rather than guessing a confinement basis.

    Fuel selection deliberately matches the follow-up item 4 decision for
    jet-fire's screening_orifice: pool-fire-thermal-radiation's own
    validated, locked "diesel_large_pool" burning-rate model (NISTIR 6546)
    is used regardless of the material's actual identity, since neither
    QRAMaterial nor HazardousMaterial carry the burning-flux or Babrauskas
    constants "user_fuel" mode would need -- only heat_of_combustion_kJ_kg
    is overridden from the material's own lower_heating_value_mj_kg when
    known (pool-fire-thermal-radiation allows overriding heat of
    combustion even while material_id stays "diesel"). This is an honest,
    pre-existing-pattern limitation, not a new one: a non-diesel liquid's
    burning flux is still screened using the diesel correlation.

    threshold_kw_m2 is resolved to a radius via people_criterion_set=
    "people_user" with a single custom level -- pool-fire-thermal-
    radiation's own 2D wind-tilted contour search
    (`contour_rays()`/`resolve_people_set()`), not a re-implementation of
    it. The reported radius_m is the maximum distance from the pool centre
    across that contour's polyline (a conservative envelope, since the
    AGA/Thomas tilt correlation makes the flame -- and therefore the
    contour -- asymmetric downwind, not a circle).
    """
    density_kg_m3 = source_term.get("density_kg_m3")
    if not density_kg_m3 or density_kg_m3 <= 0.0:
        raise ValueError(
            "Pool-fire screening requires a liquid-phase source term with a known density "
            "(source_term['density_kg_m3'] is only set by estimate_source_term() for a liquid regime)."
        )

    formation = estimate_pool_formation(
        released_mass_kg=source_term["released_mass_kg"],
        density_kg_m3=density_kg_m3,
        confinement_mode=confinement_mode,
        bund_area_m2=bund_area_m2,
        bund_wall_height_m=bund_wall_height_m,
        unconfined_depth_m=unconfined_depth_m,
    )

    defaults = schema_defaults(PoolFireThermalRadiationModule())
    payload = dict(defaults)
    payload.update(
        {
            "case_name": f"Consequence pool fire - {material.name}",
            "pool_shape": "equivalent_area",
            "pool_area_m2": formation["pool_area_m2"],
            "heat_of_combustion_kJ_kg": (material.lower_heating_value_mj_kg or 42.8) * 1000.0,
            "people_criterion_set": "people_user",
            "people_user_levels": [
                {
                    "level_kW_m2": threshold_kw_m2,
                    "name": "Consequence screening threshold",
                    "source_note": "Caller-supplied consequence screening threshold, not a portal default.",
                }
            ],
        }
    )
    try:
        engine_result = run_engine("pool-fire-thermal-radiation", payload, actor_name="Consequence screening kernel", node_id="poolFire")
    except EngineExecutionError as exc:
        raise ValueError(f"pool-fire-thermal-radiation failed: {exc.error}") from exc
    result = engine_result.outputs

    radius = 0.0
    for contour in result.get("contours") or []:
        polyline = contour.get("polyline_xy_m") or []
        for x, y in polyline:
            radius = max(radius, math.hypot(x, y))

    metrics = result.get("metrics") or {}
    return {
        "pool_area_m2": formation["pool_area_m2"],
        "pool_depth_m": formation["pool_depth_m"],
        "confinement_mode": confinement_mode,
        "bund_overflow": formation["bund_overflow"],
        "diameter_used_m": safe_float(result.get("diameter_used_m")) or 0.0,
        "radius_m": radius,
        "max_selected_radiation_kw_m2": safe_float(metrics.get("primary_q_incident_kW_m2")) or 0.0,
        "raw_result": result,
    }
