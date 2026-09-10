from __future__ import annotations

import math
from typing import Any

from .base import CalculationModule


MODULE_KEY = "smoke-fire-visibility"
MODULE_IDENTITY_KEY = "smoke_fire_visibility"
MODULE_TITLE = "Smoke from Pool or Jet Fire"
MODULE_VERSION = "1.0-screening"
SCREENING_BADGE = "DEMONSTRATION / SCREENING ONLY - NOT FOR DESIGN USE"
DISCLAIMER = (
    "This module is a deterministic screening / preliminary-engineering tool. "
    "It is not CFD, not a validated smoke-ingress model, not a toxicity/FED model, "
    "not a regulator-approved fire model, and not a substitute for a site-specific smoke study "
    "where structures, congestion, ventilation, recirculation, terrain, or transient fire behaviour "
    "control the hazard. Results depend strongly on the assumed fuel burning rate, soot yield, "
    "fire geometry, meteorology, and receptor geometry. Verify inputs, criterion set, and "
    "applicability against controlled project standards and competent engineering review before design use."
)

G = 9.80665
CP_AIR = 1005.0
RHO_AIR = 1.205
T_AIR = 293.15
M_INF = 0.045
K_BETA = 2.1
DELTA_H_J_KG = 44.4e6
CHI_R = 0.40
Y_SOOT = 0.046
K_M = 8700.0
C_VIS = 3.0
GAMMA_POOL = 0.6
CD_ORIFICE = 0.61
RHO_LIQUID = 818.0
VISIBILITY_DISPLAY_CAP_M = 1000.0
SOOT_SENSITIVITY = (
    {"label": "0.5x", "multiplier": 0.5, "soot_yield_kg_kg": 0.023, "note": "0.5x / 1x / 2x sensitivity around the selected literature value. Not a confidence interval."},
    {"label": "1x", "multiplier": 1.0, "soot_yield_kg_kg": 0.046, "note": "0.5x / 1x / 2x sensitivity around the selected literature value. Not a confidence interval."},
    {"label": "2x", "multiplier": 2.0, "soot_yield_kg_kg": 0.092, "note": "0.5x / 1x / 2x sensitivity around the selected literature value. Not a confidence interval."},
)

METHOD_POOL = [
    "E1_pool_geometry",
    "E2_babrauskas_pool_burning_rate",
    "E3_hrr_and_soot_source",
    "E5_fire_buoyancy_flux",
    "E6_briggs_rise_neutral_unstable",
    "E8_mills_finite_pool_correction",
    "E9_finite_pool_virtual_source",
    "E10_briggs_open_country_sigma",
    "E11_receptor_wind_coordinates",
    "E12_gaussian_soot_concentration",
    "E14_smoke_optics",
    "E15_visibility_status",
]
METHOD_JET = [
    "E4_liquid_orifice_release",
    "E3_hrr_and_soot_source",
    "E13_jet_geometric_centroid_0p5L",
    "E5_fire_buoyancy_flux",
    "E6_briggs_rise_neutral_unstable",
    "E10_briggs_open_country_sigma",
    "E11_receptor_wind_coordinates",
    "E12_gaussian_soot_concentration",
    "E14_smoke_optics",
    "E15_visibility_status",
]
SOURCE_IDS = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", "S11", "S13", "S14", "S15", "S16", "S17"]


class ValidationError(ValueError):
    pass


def diesel_properties() -> dict[str, Any]:
    return {
        "fuel_preset": "diesel",
        "fuel_name": "Diesel / gas oil",
        "diesel_pseudo_formula": "C12H26",
        "liquid_density_kg_m3": RHO_LIQUID,
        "pool_mdot_inf_kg_m2_s": M_INF,
        "pool_k_beta_m_1": K_BETA,
        "effective_heat_combustion_mj_kg": 44.4,
        "heat_of_combustion_reference_mj_kg": 40.41,
        "soot_yield_kg_kg": Y_SOOT,
        "mass_extinction_coefficient_m2_kg": K_M,
        "visibility_factor": C_VIS,
        "radiative_fraction": CHI_R,
        "liquid_orifice_cd": CD_ORIFICE,
        "pool_entrainment_gamma": GAMMA_POOL,
        "ambient_g_m_s2": G,
        "ambient_cp_j_kg_k": CP_AIR,
        "ambient_density_kg_m3": RHO_AIR,
        "ambient_temperature_k": T_AIR,
        "status": SCREENING_BADGE,
    }


def _as_float(value: Any, name: str, *, minimum: float | None = None, maximum: float | None = None, allow_none: bool = False) -> float | None:
    if value is None or value == "":
        if allow_none:
            return None
        raise ValidationError(f"{name} is required.")
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise ValidationError(f"{name} must be a number.") from exc
    if not math.isfinite(number):
        raise ValidationError(f"{name} must be a finite number.")
    if minimum is not None and number < minimum:
        raise ValidationError(f"{name} must be >= {minimum}.")
    if maximum is not None and number > maximum:
        raise ValidationError(f"{name} must be <= {maximum}.")
    return number


def _choice(value: Any, options: list[str], name: str, default: str) -> str:
    text = str(value or default).strip().lower()
    if text not in options:
        raise ValidationError(f"{name} must be one of: {', '.join(options)}.")
    return text


def briggs_sigma(stability: str, distance_m: float) -> tuple[float, float]:
    x = max(float(distance_m), 0.0)
    if x == 0.0:
        return 0.0, 0.0
    klass = stability.upper()
    if klass == "A":
        return 0.22 * x * (1.0 + 0.0001 * x) ** -0.5, 0.20 * x
    if klass == "B":
        return 0.16 * x * (1.0 + 0.0001 * x) ** -0.5, 0.12 * x
    if klass == "C":
        return 0.11 * x * (1.0 + 0.0001 * x) ** -0.5, 0.08 * x * (1.0 + 0.0002 * x) ** -0.5
    if klass == "D":
        return 0.08 * x * (1.0 + 0.0001 * x) ** -0.5, 0.06 * x * (1.0 + 0.0015 * x) ** -0.5
    if klass == "E":
        return 0.06 * x * (1.0 + 0.0001 * x) ** -0.5, 0.03 * x * (1.0 + 0.0003 * x) ** -1.0
    if klass == "F":
        return 0.04 * x * (1.0 + 0.0001 * x) ** -0.5, 0.016 * x * (1.0 + 0.0003 * x) ** -1.0
    raise ValidationError("stability_class must be A-F.")


def _solve_virtual_distance(stability: str, target_sigma_m: float, axis: str) -> float:
    target = max(float(target_sigma_m), 0.0)
    if target <= 0.0:
        return 0.0
    low = 1.0e-6
    high = 1.0
    for _ in range(60):
        _sy, _sz = briggs_sigma(stability, high)
        current = _sy if axis == "y" else _sz
        if current >= target:
            break
        high *= 2.0
        if high > 1.0e7:
            return high
    for _ in range(80):
        mid = 0.5 * (low + high)
        sy, sz = briggs_sigma(stability, mid)
        current = sy if axis == "y" else sz
        if current < target:
            low = mid
        else:
            high = mid
    return 0.5 * (low + high)


def briggs_final_rise_distance(buoyancy_flux: float) -> float:
    if buoyancy_flux < 55.0:
        return 49.0 * buoyancy_flux ** (5.0 / 8.0)
    return 119.0 * buoyancy_flux ** (2.0 / 5.0)


def briggs_plume_rise(stability: str, buoyancy_flux: float, wind_m_s: float, downwind_m: float) -> dict[str, float]:
    klass = stability.upper()
    if klass in {"A", "B", "C", "D"}:
        x_f = briggs_final_rise_distance(buoyancy_flux)
        x_e = min(max(downwind_m, 0.0), x_f)
        rise = 1.6 * buoyancy_flux ** (1.0 / 3.0) * x_e ** (2.0 / 3.0) / wind_m_s
        return {"delta_h_b_m": rise, "x_f_m": x_f, "x_e_m": x_e, "branch": "E6_briggs_rise_neutral_unstable"}
    s_coeff = 0.020 if klass == "E" else 0.035
    s_value = s_coeff * G / T_AIR
    if wind_m_s > 1.4:
        rise = 2.6 * (buoyancy_flux / (wind_m_s * s_value)) ** (1.0 / 3.0)
        branch = "E7_briggs_rise_stable"
    else:
        rise = 5.0 * buoyancy_flux ** 0.25 * s_value ** (-3.0 / 8.0)
        branch = "E7_briggs_rise_stable_low_wind"
    return {"delta_h_b_m": rise, "x_f_m": 0.0, "x_e_m": max(downwind_m, 0.0), "branch": branch, "stability_parameter_s": s_value}


def mills_pool_correction(delta_h_b: float, radius_m: float, gamma: float = GAMMA_POOL) -> float:
    r_over_gamma = radius_m / gamma
    return ((delta_h_b ** 3.0) + (r_over_gamma ** 3.0)) ** (1.0 / 3.0) - r_over_gamma


def pool_source_term(diameter_m: float, soot_yield: float, heat_mj_kg: float, chi_r: float) -> dict[str, float]:
    area = math.pi * diameter_m ** 2.0 / 4.0
    burning_flux = M_INF * (1.0 - math.exp(-K_BETA * diameter_m))
    fuel_rate = burning_flux * area
    return {
        "pool_area_m2": area,
        "pool_diameter_m": diameter_m,
        "pool_radius_m": diameter_m / 2.0,
        "mass_burning_flux_kg_m2_s": burning_flux,
        "fuel_burning_rate_kg_s": fuel_rate,
        "liquid_release_rate_kg_s": None,
        "burn_fraction": 1.0,
        "m_dot_burn_kg_s": fuel_rate,
        "soot_source_rate_kg_s": soot_yield * fuel_rate,
        "total_hrr_kw": fuel_rate * heat_mj_kg * 1000.0,
        "convective_hrr_kw": (1.0 - chi_r) * fuel_rate * heat_mj_kg * 1000.0,
    }


def liquid_orifice_release(hole_mm: float, pressure_barg: float, density: float, cd: float, burn_fraction: float, soot_yield: float, heat_mj_kg: float, chi_r: float) -> dict[str, float]:
    diameter_m = hole_mm / 1000.0
    area = math.pi * diameter_m ** 2.0 / 4.0
    delta_p = pressure_barg * 1.0e5
    release = cd * area * math.sqrt(2.0 * density * delta_p)
    exit_velocity = cd * math.sqrt(2.0 * delta_p / density)
    burn_rate = burn_fraction * release
    return {
        "hole_diameter_m": diameter_m,
        "hole_area_m2": area,
        "delta_p_pa": delta_p,
        "liquid_release_rate_kg_s": release,
        "exit_velocity_m_s": exit_velocity,
        "fuel_burning_rate_kg_s": burn_rate,
        "burn_fraction": burn_fraction,
        "m_dot_burn_kg_s": burn_rate,
        "soot_source_rate_kg_s": soot_yield * burn_rate,
        "total_hrr_kw": burn_rate * heat_mj_kg * 1000.0,
        "convective_hrr_kw": (1.0 - chi_r) * burn_rate * heat_mj_kg * 1000.0,
    }


def fire_buoyancy(convective_hrr_kw: float) -> float:
    q_conv_w = convective_hrr_kw * 1000.0
    return G * q_conv_w / (math.pi * CP_AIR * RHO_AIR * T_AIR)


def classify_visibility(visibility_m: float | None) -> dict[str, Any]:
    if visibility_m is None or not math.isfinite(visibility_m):
        return {
            "status": "NO_DIRECT_DOWNWIND",
            "status_plain": "no direct downwind plume",
            "passes_10m_screen": False,
            "passes_5m_screen": False,
            "do_not_treat_as_safe": False,
            "not_a_safe_call": True,
        }
    if visibility_m >= 10.0:
        status, plain, p10, p5, unsafe = "PASS_10M", "clear", True, True, False
    elif visibility_m >= 5.0:
        status, plain, p10, p5, unsafe = "WARNING_5_TO_10M", "warning", False, True, False
    elif visibility_m >= 3.0:
        status, plain, p10, p5, unsafe = "IMPAIRED_LT5M", "impaired", False, False, True
    else:
        status, plain, p10, p5, unsafe = "SEVERE_LT3M", "severe", False, False, True
    return {
        "status": status,
        "status_plain": plain,
        "passes_10m_screen": p10,
        "passes_5m_screen": p5,
        "do_not_treat_as_safe": unsafe,
        "not_a_safe_call": False,
    }


def display_visibility(visibility_m: float | None) -> str:
    if visibility_m is None or not math.isfinite(visibility_m):
        return "No direct downwind plume under this steady model. Wind meander and recirculation are not represented."
    if visibility_m > VISIBILITY_DISPLAY_CAP_M:
        return ">1000 m / effectively no plume at this receptor under this idealised model"
    return f"{visibility_m:.3f} m"


def smoke_optics(concentration_kg_m3: float, km: float, c_vis: float) -> dict[str, float]:
    extinction = km * max(concentration_kg_m3, 0.0)
    optical_density = extinction / math.log(10.0)
    visibility = c_vis / extinction if extinction > 0.0 else math.inf
    return {
        "soot_concentration_kg_m3": concentration_kg_m3,
        "soot_concentration_g_m3": concentration_kg_m3 * 1000.0,
        "extinction_coefficient_m_1": extinction,
        "optical_density_per_m": optical_density,
        "visibility_m": visibility,
    }


def gaussian_soot(soot_rate: float, wind: float, sigma_y: float, sigma_z: float, y_m: float, z_m: float, height_m: float) -> float:
    if wind <= 0.0 or sigma_y <= 0.0 or sigma_z <= 0.0:
        return 0.0
    lateral = math.exp(-0.5 * (y_m / sigma_y) ** 2.0)
    vertical = math.exp(-0.5 * ((z_m - height_m) / sigma_z) ** 2.0) + math.exp(-0.5 * ((z_m + height_m) / sigma_z) ** 2.0)
    return soot_rate / (2.0 * math.pi * wind * sigma_y * sigma_z) * lateral * vertical


def _transport_state(source: dict[str, Any], x_m: float) -> dict[str, Any]:
    if source["fire_type"] == "pool":
        if x_m <= 0.0:
            return {"direct": False, "reason": "UPSTREAM_OR_CROSSWIND_ONLY"}
        rise = briggs_plume_rise(source["stability_class"], source["buoyancy_flux_m4_s3"], source["wind_speed_m_s"], x_m)
        corrected = mills_pool_correction(rise["delta_h_b_m"], source["pool_radius_m"], source["gamma"])
        height = source["release_height_m"] + corrected
        sy, sz = briggs_sigma(source["stability_class"], x_m + source["d_y_m"])
        _unused, sz_only = briggs_sigma(source["stability_class"], x_m + source["d_z_m"])
        return {
            "direct": True,
            "x_transport_m": x_m,
            "briggs_rise_m": rise["delta_h_b_m"],
            "plume_rise_m": corrected,
            "plume_centerline_height_m": height,
            "sigma_y_m": sy,
            "sigma_z_m": sz_only,
            "x_f_m": rise["x_f_m"],
            "rise_branch": rise["branch"],
        }
    x_post = x_m - source["x_centroid_m"]
    if x_post <= 0.0:
        return {"direct": False, "reason": "UPSTREAM_OF_JET_SMOKE_CENTROID", "x_post_m": x_post}
    rise = briggs_plume_rise(source["stability_class"], source["buoyancy_flux_m4_s3"], source["wind_speed_m_s"], x_post)
    height = source["z_centroid_m"] + rise["delta_h_b_m"]
    sy, sz = briggs_sigma(source["stability_class"], x_post)
    return {
        "direct": True,
        "x_transport_m": x_post,
        "briggs_rise_m": rise["delta_h_b_m"],
        "plume_rise_m": rise["delta_h_b_m"],
        "plume_centerline_height_m": height,
        "sigma_y_m": sy,
        "sigma_z_m": sz,
        "x_f_m": rise["x_f_m"],
        "rise_branch": rise["branch"],
    }


def evaluate_point(source: dict[str, Any], x_m: float, y_m: float, z_m: float, soot_yield: float | None = None) -> dict[str, Any]:
    soot_rate = source["soot_source_rate_kg_s"] if soot_yield is None else source["m_dot_burn_kg_s"] * soot_yield
    transport = _transport_state(source, x_m)
    if not transport["direct"]:
        status = classify_visibility(None)
        status["status"] = "NO_DIRECT_DOWNWIND"
        status["status_plain"] = "no direct downwind plume"
        return {
            **transport,
            "soot_concentration_kg_m3": 0.0,
            "soot_concentration_g_m3": 0.0,
            "extinction_coefficient_m_1": 0.0,
            "optical_density_per_m": 0.0,
            "visibility_m": None,
            "visibility_display": display_visibility(None),
            **status,
            "soot_source_rate_kg_s": soot_rate,
        }
    concentration = gaussian_soot(
        soot_rate,
        source["wind_speed_m_s"],
        transport["sigma_y_m"],
        transport["sigma_z_m"],
        y_m,
        z_m,
        transport["plume_centerline_height_m"],
    )
    optics = smoke_optics(concentration, source["mass_extinction_coefficient_m2_kg"], source["visibility_factor"])
    status = classify_visibility(optics["visibility_m"])
    return {
        **transport,
        **optics,
        "visibility_display": display_visibility(optics["visibility_m"]),
        **status,
        "soot_source_rate_kg_s": soot_rate,
    }


def _band_code(visibility_m: float | None, direct: bool) -> int:
    if not direct or visibility_m is None:
        return -1
    if visibility_m < 3.0:
        return 3
    if visibility_m < 5.0:
        return 2
    if visibility_m < 10.0:
        return 1
    return 0


def _linspace(start: float, stop: float, count: int) -> list[float]:
    if count <= 1:
        return [start]
    step = (stop - start) / (count - 1)
    return [start + index * step for index in range(count)]


def _round_m(value: float, digits: int = 2) -> float:
    return round(float(value), digits)


def _c_threshold(source: dict[str, Any], visibility_m: float) -> float:
    return float(source["visibility_factor"]) / (float(source["mass_extinction_coefficient_m2_kg"]) * float(visibility_m))


def _direct_start_m(source: dict[str, Any]) -> float:
    if source.get("fire_type") == "jet":
        return max(float(source.get("x_centroid_m") or 0.0) + 0.2, 0.2)
    return 0.15


def _axis_concentration(source: dict[str, Any], state: dict[str, Any], z_m: float) -> float:
    if not state.get("direct"):
        return 0.0
    return gaussian_soot(
        float(source["soot_source_rate_kg_s"]),
        float(source["wind_speed_m_s"]),
        float(state["sigma_y_m"]),
        float(state["sigma_z_m"]),
        0.0,
        float(z_m),
        float(state["plume_centerline_height_m"]),
    )


def _peak_concentration(source: dict[str, Any], state: dict[str, Any]) -> float:
    if not state.get("direct"):
        return 0.0
    height = float(state["plume_centerline_height_m"])
    return max(_axis_concentration(source, state, height), _axis_concentration(source, state, 0.0))


def _plan_half_width(source: dict[str, Any], state: dict[str, Any], z_m: float, c_thresh: float) -> float | None:
    if not state.get("direct"):
        return None
    sigma_y = float(state["sigma_y_m"])
    if sigma_y <= 0.0 or c_thresh <= 0.0:
        return None
    centre = _axis_concentration(source, state, z_m)
    if centre <= c_thresh:
        return None
    return sigma_y * math.sqrt(2.0 * math.log(centre / c_thresh))


def _refine_visibility_root(source: dict[str, Any], state: dict[str, Any], z_lo: float, z_hi: float, c_thresh: float) -> float:
    low = float(z_lo)
    high = float(z_hi)
    c_low = _axis_concentration(source, state, low)
    for _ in range(24):
        mid = 0.5 * (low + high)
        c_mid = _axis_concentration(source, state, mid)
        if (c_low >= c_thresh and c_mid >= c_thresh) or (c_low < c_thresh and c_mid < c_thresh):
            low = mid
            c_low = c_mid
        else:
            high = mid
    return 0.5 * (low + high)


def _vertical_bounds(source: dict[str, Any], state: dict[str, Any], c_thresh: float) -> tuple[float, float] | None:
    if not state.get("direct"):
        return None
    sigma_z = float(state["sigma_z_m"])
    if sigma_z <= 0.0 or c_thresh <= 0.0:
        return None
    height = float(state["plume_centerline_height_m"])
    z_top = max(height + 8.0 * sigma_z, 12.0)
    count = 72
    step = z_top / (count - 1)
    samples = [_axis_concentration(source, state, index * step) for index in range(count)]
    inside = [index for index, value in enumerate(samples) if value >= c_thresh]
    if not inside:
        return None
    first = inside[0]
    last = inside[-1]
    if first == 0:
        z_lower = 0.0
    else:
        z_lower = _refine_visibility_root(source, state, (first - 1) * step, first * step, c_thresh)
    if last >= count - 1:
        z_upper = z_top
    else:
        z_upper = _refine_visibility_root(source, state, last * step, (last + 1) * step, c_thresh)
    if z_upper - z_lower < 1.0e-3:
        return None
    return max(z_lower, 0.0), max(z_upper, 0.0)

def _predicate_hits(source: dict[str, Any], x_m: float, *, z_m: float | None, c_thresh: float) -> bool:
    state = _transport_state(source, x_m)
    if not state.get("direct"):
        return False
    if z_m is None:
        return _peak_concentration(source, state) >= c_thresh
    return _axis_concentration(source, state, z_m) >= c_thresh


def _visibility_x_span(source: dict[str, Any], *, z_m: float | None, visibility_m: float) -> tuple[float, float] | None:
    c_thresh = _c_threshold(source, visibility_m)
    x_cap = 12000.0
    start = _direct_start_m(source)
    first_hit = None
    last_hit = None
    miss_before = start
    miss_after = None
    previous = start
    x_value = start
    step = max(1.0, start * 0.04)
    misses = 0
    iterations = 0
    while x_value <= x_cap and iterations < 420 and misses < 8:
        hit = _predicate_hits(source, x_value, z_m=z_m, c_thresh=c_thresh)
        if hit:
            if first_hit is None:
                first_hit = x_value
                miss_before = previous if previous < x_value else start
            last_hit = x_value
            misses = 0
        elif first_hit is not None:
            misses += 1
            if misses == 1:
                miss_after = x_value
        previous = x_value
        x_value += step
        step = min(step * 1.14, 50.0)
        iterations += 1
    if first_hit is None or last_hit is None:
        return None
    if first_hit <= start + 1.0e-9 or _predicate_hits(source, start, z_m=z_m, c_thresh=c_thresh):
        floor = 0.05 if source.get("fire_type") != "jet" else max(float(source.get("x_centroid_m") or 0.0) + 0.05, 0.05)
        if _predicate_hits(source, floor, z_m=z_m, c_thresh=c_thresh):
            x_start = floor
        else:
            low = floor
            high = first_hit
            for _ in range(22):
                mid = 0.5 * (low + high)
                if _predicate_hits(source, mid, z_m=z_m, c_thresh=c_thresh):
                    high = mid
                else:
                    low = mid
            x_start = high
    else:
        low = max(start, miss_before)
        high = first_hit
        if high <= low:
            x_start = first_hit
        else:
            for _ in range(22):
                mid = 0.5 * (low + high)
                if _predicate_hits(source, mid, z_m=z_m, c_thresh=c_thresh):
                    high = mid
                else:
                    low = mid
            x_start = high
    low = last_hit
    high = miss_after if misses and miss_after is not None else min(x_cap, last_hit + max(step, 1.0))
    if high <= low:
        return x_start, last_hit
    for _ in range(22):
        mid = 0.5 * (low + high)
        if _predicate_hits(source, mid, z_m=z_m, c_thresh=c_thresh):
            low = mid
        else:
            high = mid
    return x_start, low


def _sample_span(x_start: float, x_end: float) -> list[float]:
    span = max(float(x_end) - float(x_start), 0.5)
    count = int(min(110, max(36, span / 1.6)))
    return _linspace(float(x_start), float(x_end), count)


def _closed_plan_polygon(run: list[tuple[float, float]]) -> list[dict[str, float]]:
    upper = [{"x_m": _round_m(x_m), "y_m": _round_m(half)} for x_m, half in run]
    lower = [{"x_m": _round_m(x_m), "y_m": _round_m(-half)} for x_m, half in reversed(run)]
    return upper + lower

def _plan_level_polygons(source: dict[str, Any], xs: list[float], z_m: float, visibility_m: float) -> list[list[dict[str, float]]]:
    c_thresh = _c_threshold(source, visibility_m)
    runs: list[list[tuple[float, float]]] = []
    current: list[tuple[float, float]] = []
    for x_m in xs:
        state = _transport_state(source, x_m)
        half = _plan_half_width(source, state, z_m, c_thresh)
        if half is None or half < 1.0e-3:
            if len(current) >= 2:
                runs.append(current)
            current = []
            continue
        current.append((x_m, half))
    if len(current) >= 2:
        runs.append(current)
    return [_closed_plan_polygon(run) for run in runs]


def _plan_wander_polygons(source: dict[str, Any], xs: list[float], z_m: float, visibility_m: float, fraction: float) -> list[list[dict[str, float]]]:
    c_thresh = _c_threshold(source, visibility_m)
    runs: list[list[tuple[float, float, float]]] = []
    current: list[tuple[float, float, float]] = []
    for x_m in xs:
        state = _transport_state(source, x_m)
        half = _plan_half_width(source, state, z_m, c_thresh)
        if half is None or half < 1.0e-3 or not state.get("direct"):
            if len(current) >= 2:
                runs.append(current)
            current = []
            continue
        current.append((x_m, half, float(state["sigma_y_m"])))
    if len(current) >= 2:
        runs.append(current)
    polygons = []
    for run in runs:
        outer = [(x_m, half + fraction * max(sigma_y, 0.0)) for x_m, half, sigma_y in run]
        x_tip, _half_tip, sigma_tip = run[-1]
        tip = x_tip + fraction * max(sigma_tip, 0.5)
        x_nose, _half_nose, sigma_nose = run[0]
        start = max(0.0, x_nose - fraction * max(sigma_nose, 0.0))
        ring = [(start, 0.0)] + outer + [(tip, 0.0)]
        points = [{"x_m": _round_m(x_m), "y_m": _round_m(y_m)} for x_m, y_m in ring]
        points += [{"x_m": _round_m(x_m), "y_m": _round_m(-y_m)} for x_m, y_m in reversed(ring)]
        polygons.append(points)
    return polygons


def _closed_elevation_polygon(run: list[tuple[float, float, float]]) -> list[dict[str, float]]:
    upper = [{"x_m": _round_m(x_m), "z_m": _round_m(z_upper)} for x_m, _z_lower, z_upper in run]
    lower = [{"x_m": _round_m(x_m), "z_m": _round_m(z_lower)} for x_m, z_lower, _z_upper in reversed(run)]
    return upper + lower


def _elevation_level_polygons(source: dict[str, Any], xs: list[float], visibility_m: float):
    c_thresh = _c_threshold(source, visibility_m)
    runs = []
    current = []
    stations = []
    for x_m in xs:
        state = _transport_state(source, x_m)
        bounds = _vertical_bounds(source, state, c_thresh) if state.get("direct") else None
        if bounds is None:
            if len(current) >= 2:
                runs.append(current)
            current = []
            continue
        z_lower, z_upper = bounds
        current.append((x_m, z_lower, z_upper))
        stations.append({"x_m": x_m, "z_lower_m": z_lower, "z_upper_m": z_upper, "state": state})
    if len(current) >= 2:
        runs.append(current)
    return [_closed_elevation_polygon(run) for run in runs], stations

def _elevation_wander_polygons(stations: list[dict[str, Any]], fraction: float) -> list[list[dict[str, float]]]:
    if len(stations) < 2:
        return []
    outer_upper = []
    outer_lower = []
    for item in stations:
        sigma_z = float(item["state"]["sigma_z_m"])
        offset = fraction * max(sigma_z, 0.0)
        outer_upper.append((item["x_m"], item["z_upper_m"] + offset))
        outer_lower.append((item["x_m"], max(0.0, item["z_lower_m"] - offset)))
    x_tip = stations[-1]["x_m"] + fraction * max(float(stations[-1]["state"]["sigma_y_m"]), 0.5)
    z_tip = stations[-1]["state"]["plume_centerline_height_m"]
    x_nose = max(0.0, stations[0]["x_m"] - fraction * max(float(stations[0]["state"]["sigma_y_m"]), 0.0))
    z_nose = stations[0]["state"]["plume_centerline_height_m"]
    points = [{"x_m": _round_m(x_nose), "z_m": _round_m(z_nose)}]
    points += [{"x_m": _round_m(x_m), "z_m": _round_m(z_m)} for x_m, z_m in outer_upper]
    points.append({"x_m": _round_m(x_tip), "z_m": _round_m(z_tip)})
    points += [{"x_m": _round_m(x_m), "z_m": _round_m(z_m)} for x_m, z_m in reversed(outer_lower)]
    return [points]


def _cross_section_ring(source: dict[str, Any], state: dict[str, Any], c_thresh: float, sides: int = 11):
    bounds = _vertical_bounds(source, state, c_thresh)
    if bounds is None:
        return None
    z_lower, z_upper = bounds
    if z_upper - z_lower < 1.0e-3:
        return None
    zs = _linspace(z_lower, z_upper, sides)
    right = []
    for z_m in zs:
        half = _plan_half_width(source, state, z_m, c_thresh)
        right.append((0.0 if half is None else half, z_m))
    left = [(-half, z_m) for half, z_m in right[-2:0:-1]]
    return right + left


def _rings_from_stations(source: dict[str, Any], stations: list[dict[str, Any]], visibility_m: float, limit: int = 34) -> list[dict[str, Any]]:
    if not stations:
        return []
    step = max(1, int(math.ceil(len(stations) / limit)))
    chosen = stations[::step]
    if stations[-1] is not chosen[-1]:
        chosen.append(stations[-1])
    c_thresh = _c_threshold(source, visibility_m)
    rings = []
    for item in chosen:
        ring = _cross_section_ring(source, item["state"], c_thresh)
        if not ring:
            continue
        rings.append({
            "x_m": _round_m(item["x_m"]),
            "y_m": [_round_m(y_m) for y_m, _z_m in ring],
            "z_m": [_round_m(z_m) for _y_m, z_m in ring],
        })
    return rings


def _could_reach_rings(rings: list[dict[str, Any]], stations: list[dict[str, Any]], fraction: float) -> list[dict[str, Any]]:
    if not rings:
        return []
    by_x = {_round_m(item["x_m"]): item for item in stations}
    out = []
    for ring in rings[::2]:
        item = by_x.get(ring["x_m"])
        if item is None:
            continue
        height = float(item["state"]["plume_centerline_height_m"])
        sigma_y = float(item["state"]["sigma_y_m"])
        sigma_z = float(item["state"]["sigma_z_m"])
        ys = []
        zs = []
        for y_m, z_m in zip(ring["y_m"], ring["z_m"]):
            ny = y_m / sigma_y if sigma_y > 0.0 else 0.0
            nz = (z_m - height) / sigma_z if sigma_z > 0.0 else 0.0
            norm = math.hypot(ny, nz) or 1.0
            ys.append(_round_m(y_m + fraction * sigma_y * ny / norm))
            zs.append(_round_m(max(0.0, z_m + fraction * sigma_z * nz / norm)))
        out.append({"x_m": ring["x_m"], "y_m": ys, "z_m": zs})
    return out

def _extent_from_polygons(polygons: list[list[dict[str, float]]], axis: str, release_height: float) -> dict[str, float]:
    xs = [0.0]
    ys = [0.0 if axis == "y" else float(release_height), 0.0]
    for polygon in polygons:
        for point in polygon:
            xs.append(float(point["x_m"]))
            ys.append(float(point.get("y_m", point.get("z_m", 0.0))))
    x_min = min(xs)
    x_max = max(xs)
    y_min = min(ys)
    y_max = max(ys)
    span = max(x_max - x_min, y_max - y_min, 8.0)
    pad = max(2.0, 0.08 * span)
    if axis == "y":
        half = max(abs(y_min), abs(y_max), 1.0) + pad
        return {
            "x_min": _round_m(min(x_min, 0.0) - pad),
            "x_max": _round_m(max(x_max, 0.0) + pad),
            "y_min": _round_m(-half),
            "y_max": _round_m(half),
        }
    z_max = max(y_max, float(release_height), 0.0) + pad
    return {
        "x_min": _round_m(min(x_min, 0.0) - pad),
        "x_max": _round_m(max(x_max, 0.0) + pad),
        "z_min": 0.0,
        "z_max": _round_m(max(z_max, 6.0)),
    }


def build_plot_payload(source: dict[str, Any], receptors: list[dict[str, Any]]) -> dict[str, Any]:
    breathing_z = 2.0
    wander_fraction = 0.25
    wander_note = (
        "Screening wind-wander: dashed line is the 10 m visibility contour offset by 0.25 of local plume width "
        "(crosswind sigma on plan, vertical sigma on elevation). Not a validated uncertainty model."
    )
    levels = (10.0, 5.0, 3.0)
    plan_span = _visibility_x_span(source, z_m=breathing_z, visibility_m=10.0)
    elev_span = _visibility_x_span(source, z_m=None, visibility_m=10.0)
    plan_xs = _sample_span(*plan_span) if plan_span else []
    elev_xs = _sample_span(*elev_span) if elev_span else []
    plan_contours = []
    for level in levels:
        polygons = _plan_level_polygons(source, plan_xs, breathing_z, level) if plan_xs else []
        plan_contours.append({"visibility_m": level, "label": f"{level:.0f} m", "polygons": polygons})
    plan_could = _plan_wander_polygons(source, plan_xs, breathing_z, 10.0, wander_fraction) if plan_xs else []
    elev_contours = []
    elev_stations = []
    for level in levels:
        polygons, stations = _elevation_level_polygons(source, elev_xs, level) if elev_xs else ([], [])
        elev_contours.append({"visibility_m": level, "label": f"{level:.0f} m", "polygons": polygons})
        if level == 10.0:
            elev_stations = stations
    elev_could = _elevation_wander_polygons(elev_stations, wander_fraction)
    centreline = []
    for item in elev_stations:
        centreline.append({
            "x_m": _round_m(item["x_m"]),
            "y_m": 0.0,
            "z_m": _round_m(item["state"]["plume_centerline_height_m"]),
        })
    plan_extent_polys = [poly for item in plan_contours if item["visibility_m"] == 10.0 for poly in item["polygons"]]
    if not plan_extent_polys and not plan_could:
        plan_extent = {"x_min": -4.0, "x_max": 40.0, "y_min": -12.0, "y_max": 12.0}
    else:
        plan_extent = _extent_from_polygons(plan_could or plan_extent_polys, "y", source["release_height_m"])
    elev_extent_polys = [poly for item in elev_contours if item["visibility_m"] == 10.0 for poly in item["polygons"]]
    if not elev_extent_polys and not elev_could:
        elev_extent = {
            "x_min": -4.0,
            "x_max": 40.0,
            "z_min": 0.0,
            "z_max": _round_m(max(12.0, float(source["release_height_m"]) + 8.0)),
        }
    else:
        elev_extent = _extent_from_polygons(elev_could or elev_extent_polys, "z", source["release_height_m"])
    envelopes = []
    for level in levels:
        rings = _rings_from_stations(source, elev_stations, level)
        envelopes.append({"visibility_m": level, "label": f"{level:.0f} m", "rings": rings})
    could_rings = _could_reach_rings(envelopes[0]["rings"] if envelopes else [], elev_stations, wander_fraction)
    offshore = source.get("location_type") == "offshore"
    ring_half = 0.0
    for ring in envelopes[0]["rings"] if envelopes else []:
        ring_half = max(ring_half, max((abs(value) for value in ring.get("y_m") or [0.0]), default=0.0))
    deck_half = max(ring_half, abs(plan_extent.get("y_max", 8.0)), 6.0)
    jet_axis = None
    if source.get("fire_type") == "jet":
        jet_axis = [
            {"x_m": 0.0, "y_m": 0.0, "z_m": _round_m(source["release_height_m"])},
            {"x_m": _round_m(source.get("x_centroid_m", 0.0)), "y_m": 0.0, "z_m": _round_m(source.get("z_centroid_m", source["release_height_m"]))},
        ]
    return {
        "label": "Gaussian visibility contour, not CFD",
        "location_type": source.get("location_type") or "onshore",
        "breathing_height_m": breathing_z,
        "visibility_criteria_m": [10.0, 5.0, 3.0],
        "wander_fraction_of_sigma": wander_fraction,
        "wander_label": "could reach",
        "wander_note": wander_note,
        "plan": {
            "z_slice_m": breathing_z,
            "slice_reason": "People-effect contour at 2 m breathing height.",
            "contours": plan_contours,
            "could_reach": plan_could,
            "centreline": [{"x_m": item["x_m"], "y_m": 0.0, "z_m": item["z_m"]} for item in centreline],
            "extent_m": plan_extent,
        },
        "elevation": {
            "contours": elev_contours,
            "could_reach": elev_could,
            "centreline": centreline,
            "release_height_m": _round_m(source["release_height_m"]),
            "deck_line": offshore,
            "extent_m": elev_extent,
        },
        "scene": {
            "label": "Gaussian visibility envelopes, not CFD",
            "source": {"x_m": 0.0, "y_m": 0.0, "z_m": _round_m(source["release_height_m"])},
            "centroid": {"x_m": _round_m(source.get("x_centroid_m", 0.0)), "y_m": 0.0, "z_m": _round_m(source.get("z_centroid_m", source["release_height_m"]))} if source.get("fire_type") == "jet" else None,
            "jet_axis": jet_axis,
            "centreline": centreline,
            "envelopes": envelopes,
            "could_reach": could_rings,
            "deck_line": {"z_m": _round_m(source["release_height_m"]), "y_half_m": _round_m(deck_half)} if offshore else None,
            "receptors": [
                {"name": item.get("name"), "x_m": _round_m(item.get("x_m", 0.0)), "y_m": _round_m(item.get("y_m", 0.0)), "z_m": _round_m(item.get("z_m", 0.0))}
                for item in receptors
            ],
            "extent_m": {
                "x_min": elev_extent["x_min"],
                "x_max": elev_extent["x_max"],
                "y_min": _round_m(-deck_half),
                "y_max": _round_m(deck_half),
                "z_min": elev_extent["z_min"],
                "z_max": elev_extent["z_max"],
            },
        },
    }

def _receptor_row(source: dict[str, Any], receptor: dict[str, Any], role: str) -> dict[str, Any]:
    distance = float(receptor["distance_m"])
    angle = math.radians(float(receptor.get("angle_deg", 0.0)))
    x_m = distance * math.cos(angle)
    y_m = distance * math.sin(angle)
    z_m = float(receptor["height_m"])
    point = evaluate_point(source, x_m, y_m, z_m)
    row = {
        "id": receptor.get("id") or role,
        "name": receptor.get("name") or role,
        "role": role,
        "distance_m": distance,
        "angle_deg": float(receptor.get("angle_deg", 0.0)),
        "x_m": x_m,
        "y_m": y_m,
        "z_m": z_m,
        **point,
    }
    return row


def _warning(code: str, severity: str, message: str) -> dict[str, str]:
    return {"code": code, "severity": severity, "message": message}


def resolve_jet_geometry(payload: dict[str, Any], release_height: float, direction_deg: float, location: str) -> dict[str, Any]:
    product_x = _as_float(payload.get("jet_product_release_x_m"), "jet_product_release_x_m", allow_none=True)
    product_z = _as_float(payload.get("jet_product_release_z_m"), "jet_product_release_z_m", allow_none=True)
    if product_x is not None and product_z is not None:
        return {
            "flame_length_m": _as_float(payload.get("jet_flame_length_m"), "jet_flame_length_m", minimum=0.0, allow_none=True),
            "axis_angle_deg": direction_deg,
            "x_centroid_m": product_x,
            "z_centroid_m": product_z,
            "geometry_source": "documented_product_release_point",
            "method_id": "E13_documented_product_release_point",
            "placeholder": False,
        }
    supplied = _as_float(payload.get("jet_flame_length_m"), "jet_flame_length_m", minimum=0.0, allow_none=True)
    axis = _as_float(payload.get("jet_flame_axis_angle_deg"), "jet_flame_axis_angle_deg", allow_none=True)
    angle = direction_deg if axis is None else axis
    if supplied and supplied > 0.0:
        length = supplied
        geometry_source = "linked_or_supplied_flame_length"
        placeholder = False
    else:
        length = 8.0 if location == "onshore" else 6.0
        geometry_source = "demonstration_placeholder"
        placeholder = True
    radians = math.radians(angle)
    return {
        "flame_length_m": length,
        "axis_angle_deg": angle,
        "x_centroid_m": 0.5 * length * math.cos(radians),
        "z_centroid_m": release_height + 0.5 * length * math.sin(radians),
        "geometry_source": geometry_source,
        "method_id": "E13_jet_geometric_centroid_0p5L",
        "placeholder": placeholder,
        "centroid_fraction": 0.5,
    }


def evaluate_smoke_case(payload: dict[str, Any]) -> dict[str, Any]:
    location = _choice(payload.get("location_type"), ["onshore", "offshore"], "location_type", "onshore")
    fire_type = _choice(payload.get("fire_type"), ["pool", "jet"], "fire_type", "pool")
    fuel = _choice(payload.get("fuel_preset"), ["diesel"], "fuel_preset", "diesel")
    stability = str(payload.get("stability_class") or "D").strip().upper()
    if stability not in list("ABCDEF"):
        raise ValidationError("stability_class must be A-F.")
    wind = _as_float(payload.get("wind_speed_m_s"), "wind_speed_m_s", minimum=0.0)
    if wind is None or wind <= 0.0:
        raise ValidationError("wind_speed_m_s must be > 0.")
    angle = _as_float(payload.get("wind_to_receptor_angle_deg"), "wind_to_receptor_angle_deg", minimum=-180.0, maximum=180.0, allow_none=True) or 0.0
    release_height = _as_float(payload.get("release_height_m"), "release_height_m", minimum=0.0, allow_none=True) or 0.0
    receptor_distance = _as_float(payload.get("receptor_distance_m"), "receptor_distance_m", minimum=0.0)
    receptor_height = _as_float(payload.get("receptor_height_m"), "receptor_height_m", minimum=0.0)
    if receptor_distance is None or receptor_distance <= 0.0:
        raise ValidationError("receptor_distance_m must be > 0.")
    soot_yield = _as_float(payload.get("soot_yield_kg_kg"), "soot_yield_kg_kg", minimum=0.0) if payload.get("soot_yield_kg_kg") not in (None, "") else Y_SOOT
    km = _as_float(payload.get("mass_extinction_coefficient_m2_kg"), "mass_extinction_coefficient_m2_kg", minimum=0.0) if payload.get("mass_extinction_coefficient_m2_kg") not in (None, "") else K_M
    c_vis = _as_float(payload.get("visibility_factor"), "visibility_factor", minimum=0.0) if payload.get("visibility_factor") not in (None, "") else C_VIS
    heat = _as_float(payload.get("effective_heat_combustion_mj_kg"), "effective_heat_combustion_mj_kg", minimum=0.0) if payload.get("effective_heat_combustion_mj_kg") not in (None, "") else 44.4
    chi_r = _as_float(payload.get("radiative_fraction"), "radiative_fraction", minimum=0.0, maximum=0.999) if payload.get("radiative_fraction") not in (None, "") else CHI_R
    if km is None or km <= 0.0 or c_vis is None or c_vis <= 0.0 or heat is None or heat <= 0.0 or chi_r is None:
        raise ValidationError("Optical and heat inputs must be positive.")
    inventory = _as_float(payload.get("inventory_kg"), "inventory_kg", minimum=0.0, allow_none=True)
    criterion = payload.get("criterion_set") or ("generic_5_10m_offshore_proxy" if location == "offshore" else "generic_5_10m")

    warnings: list[dict[str, str]] = [
        _warning("DEMONSTRATION_SCREENING", "advisory", SCREENING_BADGE),
        _warning("GENERIC_DIESEL_PRESET", "advisory", "Generic diesel preset is in use. Project fuel data should replace it before design use."),
        _warning("RADIATIVE_FRACTION_ANALOGUE", "advisory", "Radiative fraction 0.40 is a heavy-hydrocarbon screening analogue used only for plume buoyancy. It does not calculate jet-fire radiation."),
    ]
    if stability == "D":
        warnings.append(_warning("STABILITY_DEMONSTRATION_D", "advisory", "Pasquill D is the demonstration neutral screen, not a universally conservative design meteorology case."))
    if wind < 1.4:
        warnings.append(_warning("LOW_WIND", "high", "Wind below 1.4 m/s. Steady Gaussian assumptions and meander make this a high-uncertainty screen."))
    if location == "offshore":
        warnings.append(_warning("OFFSHORE_WAKES_EXCLUDED", "advisory", "Offshore Gaussian result is a free-stream/open-deck baseline. Equipment, deck, and accommodation wakes are excluded. 5 m / 10 m criteria are screening proxies only."))

    method_ids = list(METHOD_POOL if fire_type == "pool" else METHOD_JET)
    source_term: dict[str, Any]
    geometry: dict[str, Any] | None = None
    if fire_type == "pool":
        diameter = _as_float(payload.get("pool_diameter_m"), "pool_diameter_m", minimum=0.0)
        if payload.get("pool_input_mode") == "area" or (diameter is None and payload.get("pool_area_m2") not in (None, "")):
            area = _as_float(payload.get("pool_area_m2"), "pool_area_m2", minimum=0.0)
            if area is None or area <= 0.0:
                raise ValidationError("pool_area_m2 must be > 0.")
            diameter = math.sqrt(4.0 * area / math.pi)
        if diameter is None or diameter <= 0.0:
            raise ValidationError("pool_diameter_m must be > 0.")
        source_term = pool_source_term(diameter, float(soot_yield), float(heat), float(chi_r))
        radius = diameter / 2.0
        d_y = _solve_virtual_distance(stability, 0.5 * radius, "y")
        d_z = _solve_virtual_distance(stability, 0.5 * radius, "z")
        x_centroid = 0.0
        z_centroid = float(release_height)
    else:
        hole = _as_float(payload.get("hole_diameter_mm"), "hole_diameter_mm", minimum=0.0)
        pressure = _as_float(payload.get("upstream_pressure_barg"), "upstream_pressure_barg", minimum=0.0)
        if hole is None or hole <= 0.0:
            raise ValidationError("hole_diameter_mm must be > 0.")
        if pressure is None or pressure <= 0.0:
            raise ValidationError("upstream_pressure_barg must be > 0. Pressure basis is gauge to atmosphere.")
        density = _as_float(payload.get("liquid_density_kg_m3"), "liquid_density_kg_m3", minimum=0.0) if payload.get("liquid_density_kg_m3") not in (None, "") else RHO_LIQUID
        cd = _as_float(payload.get("discharge_coefficient"), "discharge_coefficient", minimum=0.0, maximum=1.0) if payload.get("discharge_coefficient") not in (None, "") else CD_ORIFICE
        burn_fraction = _as_float(payload.get("burn_fraction"), "burn_fraction", minimum=0.0, maximum=1.0) if payload.get("burn_fraction") not in (None, "") else 1.0
        direction = _as_float(payload.get("release_direction_deg"), "release_direction_deg", minimum=-90.0, maximum=90.0) if payload.get("release_direction_deg") not in (None, "") else 0.0
        if density is None or cd is None or burn_fraction is None or direction is None:
            raise ValidationError("Jet release inputs are incomplete.")
        source_term = liquid_orifice_release(hole, pressure, density, cd, burn_fraction, float(soot_yield), float(heat), float(chi_r))
        geometry = resolve_jet_geometry(payload, float(release_height), float(direction), location)
        method_ids = [item if item != "E13_jet_geometric_centroid_0p5L" else geometry["method_id"] for item in method_ids]
        if stability in {"E", "F"}:
            method_ids = [item.replace("E6_briggs_rise_neutral_unstable", "E7_briggs_rise_stable") for item in method_ids]
        x_centroid = float(geometry["x_centroid_m"])
        z_centroid = float(geometry["z_centroid_m"])
        radius = 0.0
        d_y = 0.0
        d_z = 0.0
        warnings.append(_warning("POOL_PLUS_JET_POSSIBLE", "advisory", "Pressurised diesel spray may rain out and form a pool. This module does not combine jet and pool sources. Run separate cases or a combined study if rainout is credible."))
        warnings.append(_warning("NONFLASHING_LIQUID_SCREEN", "advisory", "Liquid-orifice release assumes cold/nonflashing single-phase diesel. It is not a two-phase model."))
        if geometry["placeholder"]:
            warnings.append(_warning("JET_FLAME_LENGTH_PLACEHOLDER", "advisory", f"Flame length {geometry['flame_length_m']:.0f} m is a {SCREENING_BADGE} placeholder, not a diesel jet-flame correlation. Smoke source is the straight-axis geometric centroid at 0.5 L."))
        else:
            warnings.append(_warning("JET_GEOMETRY_CENTROID", "advisory", "Smoke source is the straight-axis geometric centroid at 0.5 L unless a documented product-release point is supplied. Jet Fire radiation is not recalculated."))
        if burn_fraction < 1.0:
            warnings.append(_warning("PARTIAL_BURN_FRACTION", "high", "Combustion/burning fraction is below 1. Unburned or rainout diesel is not added as a pool in this run."))

    if fire_type == "pool" and stability in {"E", "F"}:
        method_ids = [item.replace("E6_briggs_rise_neutral_unstable", "E7_briggs_rise_stable") for item in method_ids]

    buoyancy = fire_buoyancy(float(source_term["convective_hrr_kw"]))
    duration_s = None
    duration_min = None
    if inventory and inventory > 0.0:
        rate = source_term["fuel_burning_rate_kg_s"] if fire_type == "pool" else source_term["liquid_release_rate_kg_s"]
        if rate and rate > 0.0:
            duration_s = inventory / rate
            duration_min = duration_s / 60.0
            method_ids.append("E16_constant_rate_duration")

    source = {
        "fire_type": fire_type,
        "stability_class": stability,
        "wind_speed_m_s": float(wind),
        "buoyancy_flux_m4_s3": buoyancy,
        "soot_source_rate_kg_s": float(source_term["soot_source_rate_kg_s"]),
        "m_dot_burn_kg_s": float(source_term["m_dot_burn_kg_s"]),
        "release_height_m": float(release_height),
        "pool_radius_m": radius,
        "gamma": GAMMA_POOL,
        "d_y_m": d_y,
        "d_z_m": d_z,
        "x_centroid_m": x_centroid,
        "z_centroid_m": z_centroid,
        "mass_extinction_coefficient_m2_kg": float(km),
        "visibility_factor": float(c_vis),
        "location_type": location,
    }

    receptors_in = [{
        "id": "primary",
        "name": "Primary receptor",
        "distance_m": receptor_distance,
        "angle_deg": angle,
        "height_m": receptor_height,
    }]
    extra = payload.get("multiple_receptors") or []
    if isinstance(extra, list):
        for index, item in enumerate(extra, start=1):
            if not isinstance(item, dict):
                continue
            receptors_in.append({
                "id": item.get("id") or f"receptor-{index}",
                "name": item.get("name") or f"Receptor {index}",
                "distance_m": _as_float(item.get("distance_m", item.get("receptor_distance_m")), "receptor distance", minimum=0.0),
                "angle_deg": _as_float(item.get("angle_deg", item.get("wind_to_receptor_angle_deg", 0.0)), "receptor angle") or 0.0,
                "height_m": _as_float(item.get("height_m", item.get("receptor_height_m")), "receptor height", minimum=0.0),
            })

    receptor_rows = []
    for item in receptors_in:
        row = _receptor_row(source, item, "primary" if item["id"] == "primary" else "additional")
        x_check = row.get("x_transport_m", row["x_m"])
        if fire_type == "pool" and row.get("direct") and x_check < max(25.0, 6.0 * float(source_term.get("pool_diameter_m") or 0.0)):
            row["near_field"] = True
            warnings.append(_warning("NEAR_FIELD_HEURISTIC", "advisory", f"{row['name']} is inside the implementation near-field warning heuristic (not a published validity boundary). Open-air Gaussian screening is weakest here."))
        elif fire_type == "jet" and row.get("direct") and x_check < max(10.0, float((geometry or {}).get("flame_length_m") or 0.0)):
            row["near_field"] = True
            warnings.append(_warning("NEAR_FIELD_HEURISTIC", "advisory", f"{row['name']} is close to the flame/plume development zone. This is an implementation warning heuristic, not a published validity boundary."))
        else:
            row["near_field"] = False
        if row["status"] == "NO_DIRECT_DOWNWIND":
            warnings.append(_warning("NO_DIRECT_DOWNWIND", "advisory", f"{row['name']} is not in the direct steady downwind plume. This is not a safe result; wind meander and recirculation are excluded."))
        receptor_rows.append(row)

    finite = [item for item in receptor_rows if isinstance(item.get("visibility_m"), (int, float)) and math.isfinite(item["visibility_m"])]
    worst = min(finite, key=lambda item: item["visibility_m"]) if finite else receptor_rows[0]
    sensitivity_rows = []
    for spec in SOOT_SENSITIVITY:
        points = []
        for item in receptors_in:
            distance = float(item["distance_m"])
            ang = math.radians(float(item.get("angle_deg", 0.0)))
            evaluated = evaluate_point(source, distance * math.cos(ang), distance * math.sin(ang), float(item["height_m"]), spec["soot_yield_kg_kg"])
            points.append({
                "name": item["name"],
                "visibility_m": evaluated.get("visibility_m"),
                "visibility_display": evaluated.get("visibility_display"),
                "status": evaluated.get("status"),
                "status_plain": evaluated.get("status_plain"),
                "soot_concentration_g_m3": evaluated.get("soot_concentration_g_m3"),
            })
        sensitivity_rows.append({**spec, "receptors": points})

    plot = build_plot_payload(source, receptor_rows)
    high = any(item["severity"] == "high" for item in warnings)
    review_status = "SCREENING_ONLY_REVIEW_REQUIRED" if high else "SCREENING_ONLY"
    primary = receptor_rows[0]
    metrics = {
        "location_type": location,
        "fire_type": fire_type,
        "fuel_preset": fuel,
        "fuel_burning_rate_kg_s": source_term["fuel_burning_rate_kg_s"],
        "liquid_release_rate_kg_s": source_term.get("liquid_release_rate_kg_s"),
        "soot_source_rate_kg_s": source_term["soot_source_rate_kg_s"],
        "total_hrr_kw": source_term["total_hrr_kw"],
        "convective_hrr_kw": source_term["convective_hrr_kw"],
        "buoyancy_flux_m4_s3": buoyancy,
        "plume_centerline_height_m": primary.get("plume_centerline_height_m"),
        "minimum_visibility_m": worst.get("visibility_m"),
        "worst_receptor": worst.get("name"),
        "worst_status": worst.get("status"),
        "primary_status": primary.get("status"),
        "primary_visibility_display": primary.get("visibility_display"),
        "risk_category": "Review" if worst.get("do_not_treat_as_safe") else "Screening",
    }
    return {
        "module_key": MODULE_KEY,
        "module_identity_key": MODULE_IDENTITY_KEY,
        "module_title": MODULE_TITLE,
        "module_version": MODULE_VERSION,
        "warning": DISCLAIMER,
        "disclaimer": DISCLAIMER,
        "screening_badge": SCREENING_BADGE,
        "method_ids": method_ids,
        "source_ids": SOURCE_IDS,
        "diesel_preset": diesel_properties(),
        "inputs_used": {
            "location_type": location,
            "fire_type": fire_type,
            "fuel_preset": fuel,
            "stability_class": stability,
            "wind_speed_m_s": wind,
            "wind_to_receptor_angle_deg": angle,
            "release_height_m": release_height,
            "soot_yield_kg_kg": soot_yield,
            "mass_extinction_coefficient_m2_kg": km,
            "visibility_factor": c_vis,
            "effective_heat_combustion_mj_kg": heat,
            "radiative_fraction": chi_r,
            "inventory_kg": inventory,
            "criterion_set": criterion,
            "pool_diameter_m": source_term.get("pool_diameter_m"),
            "hole_diameter_mm": payload.get("hole_diameter_mm"),
            "upstream_pressure_barg": payload.get("upstream_pressure_barg"),
            "jet_geometry": geometry,
        },
        "source_term": {**source_term, "buoyancy_flux_m4_s3": buoyancy, "virtual_source_d_y_m": d_y, "virtual_source_d_z_m": d_z},
        "jet_geometry": geometry,
        "receptors": receptor_rows,
        "primary_receptor": primary,
        "worst_receptor": worst,
        "duration_s": duration_s,
        "duration_min": duration_min,
        "warnings": warnings,
        "review_status": review_status,
        "sensitivity": {
            "label": "0.5x / 1x / 2x sensitivity around the selected literature value",
            "not_a_confidence_interval": True,
            "soot_yield_points_kg_kg": [0.023, 0.046, 0.092],
            "rows": sensitivity_rows,
            "note": "Soot yield does not change the heat/buoyancy calculation in this method. Concentration scales with yield and visibility scales inversely. These points are sensitivity, not a confidence interval.",
        },
        "plot": plot,
        "assumptions": {
            "centroid": "For jet cases the smoke source is the straight-axis geometric centroid at 0.5 L unless a documented product-release point is supplied.",
            "heat_disagreement": "Preset heat of combustion is 44.4 MJ/kg (S2/S3). S4 reports 40.41 MJ/kg as a literature reference. This mainly affects plume rise, not soot per kg burned.",
            "optics": "K = 8700 C_s and V = C/K with C = 3 for reflecting objects unless overridden.",
            "criteria": "V >= 10 m pass; 5-10 m warning; 3-5 m impaired; < 3 m severe. Offshore values are proxies only.",
            "additive_to_jet_fire": "This module does not replace or rewrite the Jet Fire radiation calculation.",
        },
        "metrics": metrics,
        "recommendations": {
            "review_note": DISCLAIMER,
            "workflow_hint": "Screening output only. Do not use for design without project meteorology, fuel basis, and competent review.",
            "interpretation_lines": [
                primary.get("visibility_display"),
                f"Worst receptor '{worst.get('name')}' is {worst.get('status_plain')} ({worst.get('status')}).",
                "A clear low receptor does not mean the smoke hazard is absent. Check elevated receptors near the plume centreline.",
            ],
        },
        "chart": {
            "title": "Visibility at receptors",
            "series": [
                {"label": item["name"], "value": 1000.0 if not isinstance(item.get("visibility_m"), (int, float)) or item["visibility_m"] > 1000.0 else item["visibility_m"]}
                for item in receptor_rows
            ],
        },
        "risk_matrix": {
            "title": "Smoke visibility screen",
            "rows": ["Clear", "Warning", "Impaired or severe"],
            "columns": ["Open air", "Near field", "Review required"],
            "selected": {"row": 2 if worst.get("do_not_treat_as_safe") else 0, "column": 2 if high else 0},
        },
        "log": [
            f"Smoke screening {MODULE_VERSION} for {location} {fire_type} diesel fire.",
            f"Source soot rate {source_term['soot_source_rate_kg_s']:.6g} kg/s.",
            f"Primary receptor status {primary.get('status')}.",
            "Method IDs stored on the result. Jet Fire radiation was not recalculated.",
        ],
    }


class SmokeFireVisibilityModule(CalculationModule):
    key = MODULE_KEY
    version = MODULE_VERSION
    title = MODULE_TITLE
    warning = DISCLAIMER

    def input_schema(self) -> list[dict[str, Any]]:
        return [
            {"name": "case_name", "label": "Case name", "type": "text", "default": "Diesel smoke"},
            {"name": "location_type", "label": "Location", "type": "select", "default": "onshore", "options": ["onshore", "offshore"]},
            {"name": "fire_type", "label": "Fire type", "type": "select", "default": "pool", "options": ["pool", "jet"]},
            {"name": "fuel_preset", "label": "Fuel", "type": "select", "default": "diesel", "options": ["diesel"]},
            {"name": "pool_diameter_m", "label": "Pool equivalent diameter", "type": "number", "unit": "m", "default": 5},
            {"name": "hole_diameter_mm", "label": "Hole diameter", "type": "number", "unit": "mm", "default": None},
            {"name": "upstream_pressure_barg", "label": "Upstream gauge pressure", "type": "number", "unit": "bar(g)", "default": None},
            {"name": "release_height_m", "label": "Release/fire-base height", "type": "number", "unit": "m", "default": 0},
            {"name": "release_direction_deg", "label": "Jet direction above horizontal", "type": "number", "unit": "deg", "default": 0},
            {"name": "wind_speed_m_s", "label": "Wind speed", "type": "number", "unit": "m/s", "default": 3},
            {"name": "wind_to_receptor_angle_deg", "label": "Wind-to angle to receptor line", "type": "number", "unit": "deg", "default": 0},
            {"name": "receptor_distance_m", "label": "Receptor horizontal distance", "type": "number", "unit": "m", "default": 50},
            {"name": "receptor_height_m", "label": "Receptor height", "type": "number", "unit": "m", "default": 2},
            {"name": "stability_class", "label": "Pasquill stability", "type": "select", "default": "D", "options": list("ABCDEF")},
            {"name": "soot_yield_kg_kg", "label": "Soot yield", "type": "number", "unit": "kg/kg", "default": 0.046},
            {"name": "mass_extinction_coefficient_m2_kg", "label": "Mass extinction coefficient", "type": "number", "unit": "m2/kg", "default": 8700},
            {"name": "visibility_factor", "label": "Visibility factor", "type": "number", "default": 3},
            {"name": "effective_heat_combustion_mj_kg", "label": "Effective heat of combustion", "type": "number", "unit": "MJ/kg", "default": 44.4},
            {"name": "radiative_fraction", "label": "Radiative fraction for plume buoyancy", "type": "number", "default": 0.40},
            {"name": "discharge_coefficient", "label": "Liquid-orifice Cd", "type": "number", "default": 0.61},
            {"name": "burn_fraction", "label": "Combustion / burning fraction", "type": "number", "default": 1.0},
            {"name": "inventory_kg", "label": "Inventory", "type": "number", "unit": "kg", "default": None},
            {"name": "jet_flame_length_m", "label": "Linked or placeholder flame length", "type": "number", "unit": "m", "default": None},
            {"name": "jet_flame_axis_angle_deg", "label": "Linked flame axis angle", "type": "number", "unit": "deg", "default": None},
            {"name": "criterion_set", "label": "Visibility criteria", "type": "select", "default": "generic_5_10m", "options": ["generic_5_10m", "generic_5_10m_offshore_proxy"]},
            {"name": "multiple_receptors", "label": "Receptors", "type": "json", "default": []},
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(payload, dict):
            raise ValidationError("Input payload must be an object.")
        return payload

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        result = evaluate_smoke_case(payload)
        result["log"] = [f"Executed by {actor_name}."] + result["log"]
        return result

    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        return {
            "module_key": self.key,
            "module_identity_key": MODULE_IDENTITY_KEY,
            "module_version": result.get("module_version"),
            "title": MODULE_TITLE,
            "disclaimer": DISCLAIMER,
            "method_ids": result.get("method_ids"),
            "source_ids": result.get("source_ids"),
            "summary": result.get("metrics"),
            "receptors": result.get("receptors"),
            "sensitivity": result.get("sensitivity"),
            "warnings": result.get("warnings"),
        }
