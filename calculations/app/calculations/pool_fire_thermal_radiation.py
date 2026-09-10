from __future__ import annotations

import math
from typing import Any

import numpy as np

from .base import CalculationModule

MODULE_KEY = "pool-fire-thermal-radiation"
MODULE_IDENTITY_KEY = "pool_fire_thermal_radiation"
MODULE_TITLE = "Pool Fire & Thermal Radiation"
MODULE_VERSION = "1.0-screening"
SCREENING_BADGE = "DEMONSTRATION / SCREENING ONLY - NOT FOR DESIGN USE"
DISCLAIMER = (
    "This module calculates deterministic screening incident thermal radiation from a defined "
    "liquid pool fire. It does not calculate how the pool formed, whether it ignites, how long it "
    "burns, or whether a person can escape. Results are incident heat flux at point receptors, not "
    "absorbed load, vessel heat-up, structural response, lethality, or risk. Version 1 gives no "
    "shielding credit. Do not use the numerical examples, criterion sets, or diesel defaults as "
    "acceptance criteria for layout, fireproofing, temporary refuge, escape, or emergency-response "
    "design. A competent engineer must confirm fuel data, pool definition, and the applicable "
    "criterion set against the cited sources before any decision use."
)

G = 9.80665
R_SPECIFIC_AIR = 287.05
P_AMB_DEFAULT = 101325.0
THOMAS_COEFF = 42.0
THOMAS_EXP = 0.61
CHI_R_MAX = 0.35
K_CHI_PER_M = 0.05
DIESEL_BURNING_FLUX = 0.035
DIESEL_DELTA_H_C_KJ_KG = 39700.0
BAGSTER_C7 = 2.02
N_PHI = 72
N_S = 36
N_PRISM_EDGE = 24
PATH_MIN_M = 1.0
COS_THETA_MIN = 0.05

ASSUMPTIONS = [
    {"id": "A1", "assumption": "Pool exists, is fully established, and is immediately ignited over its whole area.", "consequence": "Real spill may never reach this area or may not ignite."},
    {"id": "A2", "assumption": "Steady burning. No boil-over, no lip height, no water substrate.", "consequence": "Burning rate and SEP can change, especially for tank fires and water-backed spills."},
    {"id": "A3", "assumption": "Diesel fire properties are the NISTIR 6546 No. 2 diesel large-pool row.", "consequence": "Other diesel grades can burn at a different flux. The Rew/Hulbert compilation is not locked."},
    {"id": "A4", "assumption": "Large-pool burning flux does not vary with diameter unless the user supplies m_inf and k_beta.", "consequence": "Small pools well below 1 to 2 m can be overstated."},
    {"id": "A5", "assumption": "Flame is an opaque sheared cylinder or prism of uniform SEP.", "consequence": "Real flames have a luminous base and a smoky upper region. Near-field flux can be mis-placed."},
    {"id": "A6", "assumption": "Still-air Thomas length is the axis length even in wind.", "consequence": "Length may be too long; tilt still moves the volume downwind."},
    {"id": "A7", "assumption": "No flame drag.", "consequence": "Downwind flame base is not elongated."},
    {"id": "A8", "assumption": "Uniform SEP from a radiant-fraction correlation fitted to heptane, crude oil, and kerosene.", "consequence": "Diesel soot may differ."},
    {"id": "A9", "assumption": "Sidewall only carries the radiated power.", "consequence": "Changing to side-plus-top lowers SEP."},
    {"id": "A10", "assumption": "No shielding and no reflection.", "consequence": "Real decks and structures can shield or reflect. v1 is not conservative in reflection cases and is not conservative if the user expected shielding."},
    {"id": "A11", "assumption": "Single-path Bagster transmissivity.", "consequence": "Not a spectral H2O/CO2 calculation. Wayne is not enabled."},
    {"id": "A12", "assumption": "Wind speed is used as the correlation speed. No height correction.", "consequence": "Offshore deck winds and 10 m winds differ."},
    {"id": "A13", "assumption": "Receptor flux is the maximum over orientation.", "consequence": "A fixed-orientation surface receives less."},
    {"id": "A14", "assumption": "Point-source value is a check only.", "consequence": "Using it as the result mis-states near-field flux."},
    {"id": "A15", "assumption": "Criterion sets are illustrations with source notes, not acceptance criteria.", "consequence": "Treating 6 or 37.5 kW/m2 as a pass/fail design limit is misuse."},
    {"id": "A16", "assumption": "No mortality, no dose limit, no escape speed.", "consequence": "Flux and user-supplied dose are not survivability."},
    {"id": "A17", "assumption": "Same physics onshore and offshore.", "consequence": "Congestion, drainage, and grate burning are not modelled."},
    {"id": "A18", "assumption": "Rectangular aspect above 2.5 uses a sheared prism but still Thomas D_eq for length.", "consequence": "Hydraulic-diameter flame length is cited but not locked as a replacement formula."},
]


class PoolFireValidationError(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.validation_error = code


def _blank(value: Any) -> bool:
    return value is None or value == "" or value == []


def _as_float(value: Any, name: str, *, minimum: float | None = None, maximum: float | None = None, allow_none: bool = False) -> float | None:
    if _blank(value):
        if allow_none:
            return None
        raise PoolFireValidationError("missing_input", f"{name} is required.")
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise PoolFireValidationError("invalid_number", f"{name} must be a number.") from exc
    if not math.isfinite(number):
        raise PoolFireValidationError("invalid_number", f"{name} must be a finite number.")
    if minimum is not None and number < minimum:
        raise PoolFireValidationError("invalid_number", f"{name} must be >= {minimum}.")
    if maximum is not None and number > maximum:
        raise PoolFireValidationError("invalid_number", f"{name} must be <= {maximum}.")
    return number


def _choice(value: Any, options: list[str], name: str, default: str | None = None) -> str:
    if _blank(value):
        if default is None:
            raise PoolFireValidationError("missing_input", f"{name} is required.")
        text = default
    else:
        text = str(value).strip()
    if text not in options:
        raise PoolFireValidationError("invalid_choice", f"{name} must be one of: {', '.join(options)}.")
    return text


def _as_bool(value: Any, default: bool = False) -> bool:
    if _blank(value):
        return default
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if text in {"1", "true", "yes", "on"}:
        return True
    if text in {"0", "false", "no", "off"}:
        return False
    raise PoolFireValidationError("invalid_choice", "Boolean field must be true or false.")


def _rotate(x: float, y: float, deg: float) -> tuple[float, float]:
    rad = math.radians(deg)
    c, s = math.cos(rad), math.sin(rad)
    return x * c - y * s, x * s + y * c


def _circle_polygon(radius: float, n: int = 72) -> list[list[float]]:
    pts = [[radius * math.cos(2.0 * math.pi * i / n), radius * math.sin(2.0 * math.pi * i / n)] for i in range(n)]
    pts.append(pts[0][:])
    return pts


def saturation_pressure_pa(t_k: float) -> float:
    if t_k < 255.8 or t_k > 373.0:
        raise PoolFireValidationError("temperature_out_of_range", "Ambient temperature is outside the Antoine range 255.8 K to 373 K.")
    log10_psat_bar = 4.6543 - 1435.264 / (t_k - 64.848)
    return (10.0 ** log10_psat_bar) * 1.0e5


def air_density(t_k: float, p_amb: float) -> float:
    return p_amb / (R_SPECIFIC_AIR * t_k)


def transmissivity(p_w: float, x_path: float) -> tuple[float, float, list[str]]:
    used = max(float(x_path), PATH_MIN_M)
    product = p_w * used
    if product <= 0.0:
        raise PoolFireValidationError("invalid_atmosphere", "Water-vapour path product must be positive for Bagster transmissivity.")
    tau = BAGSTER_C7 * (product ** -0.09)
    warnings: list[str] = []
    if tau > 1.0:
        tau = 1.0
    if tau < 0.4:
        warnings.append("low_transmissivity")
    return used, tau, warnings


def point_in_polygon(x: float, y: float, polygon: list[list[float]]) -> bool:
    pts = polygon[:-1] if polygon and polygon[0] == polygon[-1] else polygon
    inside = False
    j = len(pts) - 1
    for i, (xi, yi) in enumerate(pts):
        xj, yj = pts[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-30) + xi):
            inside = not inside
        j = i
    return inside


def distance_to_polygon(x: float, y: float, polygon: list[list[float]]) -> float:
    pts = polygon[:-1] if polygon and polygon[0] == polygon[-1] else polygon
    best = 1.0e18
    for i, (x1, y1) in enumerate(pts):
        x2, y2 = pts[(i + 1) % len(pts)]
        dx, dy = x2 - x1, y2 - y1
        denom = dx * dx + dy * dy
        t = 0.0 if denom <= 0 else max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / denom))
        best = min(best, math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)))
    return -best if point_in_polygon(x, y, polygon) else best


def ray_edge_distance(angle_rad: float, polygon: list[list[float]]) -> float:
    pts = polygon[:-1] if polygon and polygon[0] == polygon[-1] else polygon
    ux, uy = math.cos(angle_rad), math.sin(angle_rad)
    best = None
    for i, (x1, y1) in enumerate(pts):
        x2, y2 = pts[(i + 1) % len(pts)]
        ex, ey = x2 - x1, y2 - y1
        denom = ux * ey - uy * ex
        if abs(denom) < 1e-12:
            continue
        t = (x1 * ey - y1 * ex) / denom
        u = (x1 * uy - y1 * ux) / denom
        if t >= 0.0 and 0.0 <= u <= 1.0 and (best is None or t < best):
            best = t
    return 0.0 if best is None else best

def _cylinder_elements(radius, length, sin_t, cos_t, n_phi, n_s):
    phi = (np.arange(n_phi) + 0.5) * (2.0 * math.pi / n_phi)
    ss = (np.arange(n_s) + 0.5) * (1.0 / n_s)
    dphi = 2.0 * math.pi / n_phi
    ds = 1.0 / n_s
    phi_grid, s_grid = np.meshgrid(phi, ss, indexing="ij")
    x = radius * np.cos(phi_grid) + s_grid * length * sin_t
    y = radius * np.sin(phi_grid)
    z = s_grid * length * cos_t
    nx = np.cos(phi_grid) * cos_t
    ny = np.sin(phi_grid) * cos_t
    nz = -np.cos(phi_grid) * sin_t
    nmag = np.maximum(np.sqrt(nx * nx + ny * ny + nz * nz), 1e-12)
    d_a = (radius * length * nmag) * dphi * ds
    centres = np.stack([x, y, z], axis=-1).reshape(-1, 3)
    normals = np.stack([nx / nmag, ny / nmag, nz / nmag], axis=-1).reshape(-1, 3)
    return centres, normals, d_a.reshape(-1)


def _prism_elements(polygon, length, sin_t, cos_t, n_edge, n_s):
    pts = polygon[:-1] if polygon and polygon[0] == polygon[-1] else polygon
    axis = np.array([length * sin_t, 0.0, length * cos_t], dtype=float)
    centres, normals, areas = [], [], []
    ds = 1.0 / n_s
    s_centres = (np.arange(n_s) + 0.5) * ds
    for i, p0s in enumerate(pts):
        p0 = np.array([p0s[0], p0s[1], 0.0], dtype=float)
        p1s = pts[(i + 1) % len(pts)]
        p1 = np.array([p1s[0], p1s[1], 0.0], dtype=float)
        edge = p1 - p0
        raw = np.cross(edge, axis)
        if float(np.dot(raw, 0.5 * (p0 + p1))) < 0.0:
            raw = -raw
        nmag = float(np.linalg.norm(raw))
        if nmag <= 1e-12:
            continue
        normal = raw / nmag
        dt = 1.0 / n_edge
        t_centres = (np.arange(n_edge) + 0.5) * dt
        tt, ss = np.meshgrid(t_centres, s_centres, indexing="ij")
        base = p0.reshape(1, 1, 3) + tt[:, :, None] * edge.reshape(1, 1, 3) + ss[:, :, None] * axis.reshape(1, 1, 3)
        centres.append(base.reshape(-1, 3))
        normals.append(np.repeat(normal.reshape(1, 3), base.size // 3, axis=0))
        areas.append(np.full(base.size // 3, nmag * dt * ds))
    if not centres:
        raise PoolFireValidationError("geometry_error", "Rectangular flame surface could not be built.")
    return np.vstack(centres), np.vstack(normals), np.concatenate(areas)


def view_factor_max(centres, normals, areas, receptor):
    delta = receptor - centres
    s_path = np.maximum(np.linalg.norm(delta, axis=1), 1e-9)
    cos_f = np.sum(normals * delta, axis=1) / s_path
    visible = cos_f > 0.0
    u_to_element = (centres - receptor) / s_path[:, None]
    coef = np.where(visible, cos_f * areas / (math.pi * s_path * s_path), 0.0)
    vector = np.sum(coef[:, None] * u_to_element, axis=0)
    return float(np.linalg.norm(vector)), int(np.count_nonzero(visible))


def people_criterion_sets():
    return {
        "people_hse_osd30_screening": {
            "id": "people_hse_osd30_screening",
            "method_id": "PFTR-CRIT-HSE-OSD30",
            "title": "HSE SPC/Tech/OSD/30 screening",
            "source_note": "HSE SPC/Tech/OSD/30, Indicative human vulnerability to the hazardous agents present offshore. A direct fetch of one copy returned 404 during method review. Values are those returned from the HSE page text via search snippets and must be confirmed against a current HSE copy before any decision use. Not a design standard for onshore sites. Not a fatality output.",
            "levels": [
                {"level_kW_m2": 1.6, "name": "1.6 kW/m2", "note": "Longer-duration occupancy example, about 10 minutes, without heavy clothing."},
                {"level_kW_m2": 4.0, "name": "4.0 kW/m2", "note": "Short-duration survivability example, less than about 3 minutes. Not a v1 fatality output."},
                {"level_kW_m2": 6.0, "name": "6.0 kW/m2", "note": "Maximum short-duration example, about 1.5 minutes. Not a v1 fatality output."},
            ],
        },
        "people_iogp_434_14_escape": {
            "id": "people_iogp_434_14_escape",
            "method_id": "PFTR-CRIT-IOGP-434-14",
            "title": "IOGP 434-14 escape impairment notes",
            "source_note": "IOGP Report 434-14, Vulnerability of humans. Impairment notes, not probabilities of death. 290 TDU is not coded.",
            "levels": [
                {"level_kW_m2": 4.0, "name": "4 kW/m2", "note": "Impairment of TEMPSC embarkation areas."},
                {"level_kW_m2": 5.0, "name": "5 kW/m2", "note": "Impairment of escape routes for workers without the protective clothing cited in IOGP 434-14."},
                {"level_kW_m2": 6.0, "name": "6 kW/m2", "note": "Impairment of escape routes for workers with that protective clothing."},
            ],
        },
        "people_hud_nist_asd": {
            "id": "people_hud_nist_asd",
            "method_id": "PFTR-CRIT-HUD-NIST",
            "title": "HUD / NISTIR 6546 acceptable separation distance",
            "source_note": "NISTIR 6546 and HUD 24 CFR Part 51 Subpart C, as stated in NISTIR 6546. Siting guides, not medical endpoints.",
            "levels": [
                {"level_kW_m2": 1.4, "name": "1.4 kW/m2", "note": "People, Acceptable Separation Distance guide (450 Btu/h/ft2)."},
                {"level_kW_m2": 31.5, "name": "31.5 kW/m2", "note": "Buildings / combustible structures (10,000 Btu/h/ft2). Not a people medical endpoint."},
            ],
        },
    }

def build_flame(geometry, wind_m_s, t_k, p_amb, m_flux, heat_kj, n_phi=N_PHI, n_s=N_S):
    rho = air_density(t_k, p_amb)
    diameter = geometry["diameter_used_m"]
    area = geometry["pool_area_m2"]
    m_star = m_flux / (rho * math.sqrt(G * diameter))
    length = THOMAS_COEFF * diameter * (m_star ** THOMAS_EXP)
    if length < 0.5:
        raise PoolFireValidationError("flame_length_too_small", "Calculated flame axis length is below 0.5 m. The screening correlations are not extrapolated.")
    u_c = (G * m_flux * diameter / rho) ** (1.0 / 3.0)
    u_star = 0.0 if u_c <= 0.0 else wind_m_s / u_c
    cos_t = 1.0 if u_star <= 1.0 else u_star ** -0.5
    if cos_t < COS_THETA_MIN:
        raise PoolFireValidationError("tilt_out_of_range", "Tilt correlation gives cos theta < 0.05. A ground-parallel flame is not invented.")
    theta = math.acos(cos_t)
    sin_t = math.sin(theta)
    q_power = m_flux * area * heat_kj
    chi_r = CHI_R_MAX * math.exp(-K_CHI_PER_M * diameter)
    sidewall = math.pi * diameter * length
    sep_calc = chi_r * q_power / sidewall
    use_prism = geometry["radiation_geometry"] == "sheared_rectangular_prism"
    if use_prism:
        centres, normals, areas = _prism_elements(geometry["pool_polygon"], length, sin_t, cos_t, N_PRISM_EDGE, n_s)
    else:
        centres, normals, areas = _cylinder_elements(diameter / 2.0, length, sin_t, cos_t, n_phi, n_s)
    return {
        "diameter_used_m": diameter,
        "radius_m": diameter / 2.0,
        "pool_area_m2": area,
        "air_density_kg_m3": rho,
        "burning_flux_kg_m2_s": m_flux,
        "mass_burning_rate_kg_s": m_flux * area,
        "combustion_power_kW": q_power,
        "flame_length_m": length,
        "u_c_m_s": u_c,
        "u_star": u_star,
        "cos_theta": cos_t,
        "sin_theta": sin_t,
        "tilt_from_vertical_deg": math.degrees(theta),
        "chi_r": chi_r,
        "sep_calculated_kW_m2": sep_calc,
        "axis_end": np.array([length * sin_t, 0.0, length * cos_t], dtype=float),
        "radiation_geometry": geometry["radiation_geometry"],
        "pool_polygon": geometry["pool_polygon"],
        "centres": centres,
        "normals": normals,
        "areas": areas,
    }


def is_engulfed(x, y, z, flame, polygon):
    if z <= 0.05 and point_in_polygon(x, y, polygon):
        return True
    cos_t = flame["cos_theta"]
    if cos_t <= 0.0:
        return False
    s = z / (flame["flame_length_m"] * cos_t)
    if s < 0.0 or s > 1.0:
        return False
    x_res = x - s * flame["flame_length_m"] * flame["sin_theta"]
    if flame["radiation_geometry"] == "sheared_rectangular_prism":
        return point_in_polygon(x_res, y, polygon)
    return (x_res * x_res + y * y) <= flame["radius_m"] ** 2


def q_point(x_m, y_m, z_m, flame, p_w, sep_used):
    polygon = flame["pool_polygon"]
    engulfed = is_engulfed(x_m, y_m, z_m, flame, polygon)
    axis_end = flame["axis_end"]
    point = np.array([x_m, y_m, z_m], dtype=float)
    bb = float(np.dot(axis_end, axis_end))
    t = 0.0 if bb <= 0 else float(np.clip(np.dot(point, axis_end) / bb, 0.0, 1.0))
    raw_path = float(np.linalg.norm(point - t * axis_end))
    _used, tau, _tau_warnings = transmissivity(p_w, raw_path)
    mid = 0.5 * axis_end
    r_ps = float(np.linalg.norm(point - mid))
    q_ps = None if r_ps <= 0 else flame["chi_r"] * flame["combustion_power_kW"] / (4.0 * math.pi * r_ps * r_ps)
    near = bool(r_ps < flame["diameter_used_m"])
    if engulfed:
        return {
            "status": "ENGULFED",
            "q_incident_kW_m2": None,
            "view_factor_max": None,
            "transmissivity": tau,
            "path_length_m": raw_path,
            "q_point_source_check_kW_m2": q_ps,
            "point_source_near_field": near,
        }
    f_max, _nvis = view_factor_max(flame["centres"], flame["normals"], flame["areas"], point)
    return {
        "status": "OK",
        "q_incident_kW_m2": sep_used * f_max * tau,
        "view_factor_max": f_max,
        "transmissivity": tau,
        "path_length_m": raw_path,
        "q_point_source_check_kW_m2": q_ps,
        "point_source_near_field": near,
    }


def resolve_geometry(payload):
    shape = _choice(payload.get("pool_shape"), ["circular", "rectangular", "equivalent_area"], "pool_shape", "circular")
    bund = _as_float(payload.get("bund_axis_deg"), "bund_axis_deg", allow_none=True) or 0.0
    warnings = []
    if shape == "circular":
        diameter = _as_float(payload.get("pool_diameter_m"), "pool_diameter_m", minimum=0.0)
        if diameter is None or diameter <= 0.0:
            raise PoolFireValidationError("invalid_number", "pool_diameter_m must be > 0.")
        if diameter > 200.0:
            raise PoolFireValidationError("screening_limit", "pool_diameter_m > 200 m is outside the v1 screening limit.")
        return {
            "pool_shape": shape, "pool_area_m2": math.pi * diameter * diameter / 4.0, "diameter_used_m": diameter,
            "aspect_ratio": None, "radiation_geometry": "sheared_cylinder", "pool_polygon": _circle_polygon(diameter / 2.0),
            "geometry_warning": None, "warnings": warnings,
        }
    if shape == "equivalent_area":
        area = _as_float(payload.get("pool_area_m2"), "pool_area_m2", allow_none=True)
        if area is None:
            area = _as_float(payload.get("external_pool_area_m2"), "external_pool_area_m2", allow_none=True)
        if area is None or area <= 0.0:
            raise PoolFireValidationError("invalid_number", "pool_area_m2 must be > 0 for equivalent_area.")
        diameter = math.sqrt(4.0 * area / math.pi)
        if diameter > 200.0:
            raise PoolFireValidationError("screening_limit", "equivalent diameter > 200 m is outside the v1 screening limit.")
        return {
            "pool_shape": shape, "pool_area_m2": area, "diameter_used_m": diameter, "aspect_ratio": None,
            "radiation_geometry": "sheared_cylinder", "pool_polygon": _circle_polygon(diameter / 2.0),
            "geometry_warning": "Area-only input is treated as a circle of equal area for drawing and radiation. Equivalent diameter is used because that is the specified rule.",
            "warnings": warnings,
        }
    length = _as_float(payload.get("pool_length_m"), "pool_length_m", minimum=0.0)
    width = _as_float(payload.get("pool_width_m"), "pool_width_m", minimum=0.0)
    if length is None or width is None or length <= 0.0 or width <= 0.0:
        raise PoolFireValidationError("invalid_number", "pool_length_m and pool_width_m must be > 0.")
    area = length * width
    diameter = math.sqrt(4.0 * area / math.pi)
    if diameter > 200.0:
        raise PoolFireValidationError("screening_limit", "equivalent diameter > 200 m is outside the v1 screening limit.")
    aspect = max(length, width) / min(length, width)
    hx, hy = length / 2.0, width / 2.0
    polygon = [[*_rotate(x, y, bund)] for x, y in ((-hx, -hy), (hx, -hy), (hx, hy), (-hx, hy))]
    polygon.append(polygon[0][:])
    if aspect <= 2.5:
        radiation = "equivalent_area_cylinder"
        note = f"Bund/rectangle area is assumed fully burning. Aspect {aspect:.3g} <= 2.5, so radiation uses an equivalent-area cylinder. The plan plot shows the rectangle. Diameter used is D_eq = sqrt(4A/pi)."
    else:
        radiation = "sheared_rectangular_prism"
        warnings.append("aspect_ratio_exceeds_2_5")
        note = f"Aspect {aspect:.3g} > 2.5. Radiation uses a sheared rectangular prism on the true footprint. Flame axis length still uses D_eq in the Thomas formula."
    return {
        "pool_shape": shape, "pool_area_m2": area, "diameter_used_m": diameter, "aspect_ratio": aspect,
        "radiation_geometry": radiation, "pool_polygon": polygon, "geometry_warning": note, "warnings": warnings,
    }

def _flame_exit_radius(flame, angle_rad, z_m, domain_m):
    cos_a, sin_a = math.cos(angle_rad), math.sin(angle_rad)

    def engulfed_r(radius):
        return is_engulfed(radius * cos_a, radius * sin_a, z_m, flame, flame["pool_polygon"])

    if not engulfed_r(0.0) and not engulfed_r(0.05):
        return 0.0
    high = min(max(flame["radius_m"] + flame["flame_length_m"] + 5.0, 8.0), domain_m)
    if engulfed_r(high):
        return high
    low = 0.0
    for _ in range(40):
        mid = 0.5 * (low + high)
        if engulfed_r(mid):
            low = mid
        else:
            high = mid
    return high


def contour_rays(flame, p_w, sep_used, level, z_m, angle_step_deg, domain_half_m, domain_max_m):
    step = max(float(angle_step_deg), 1.0)
    n_ray = max(int(round(360.0 / step)), 8)
    half = float(domain_half_m)
    domain_max = max(float(domain_max_m), half)
    points, limited, engulfed_no_cross, closed = [], 0, 0, 0
    for i in range(n_ray):
        angle = math.radians(i * step)
        cos_a, sin_a = math.cos(angle), math.sin(angle)
        exit_r = _flame_exit_radius(flame, angle, z_m, domain_max)
        samples = []
        for extra in (0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 4.0):
            radius = exit_r + extra
            if radius > domain_max:
                break
            row = q_point(radius * cos_a, radius * sin_a, z_m, flame, p_w, sep_used)
            if row["q_incident_kW_m2"] is not None:
                samples.append((radius, row["q_incident_kW_m2"]))
        if not samples:
            engulfed_no_cross += 1
            continue
        r_peak, q_peak = max(samples, key=lambda item: item[1])
        if q_peak < level:
            continue
        search_half = half
        r_far = min(max(search_half, r_peak + 1.0), domain_max)
        far = q_point(r_far * cos_a, r_far * sin_a, z_m, flame, p_w, sep_used)
        q_far = far["q_incident_kW_m2"]
        expands = 0
        while q_far is not None and q_far >= level and search_half < domain_max - 1e-6 and expands < 8:
            search_half = min(domain_max, search_half * 1.5)
            r_far = search_half
            far = q_point(r_far * cos_a, r_far * sin_a, z_m, flame, p_w, sep_used)
            q_far = far["q_incident_kW_m2"]
            expands += 1
        if q_far is None or q_far >= level:
            limited += 1
            points.append([r_far * cos_a, r_far * sin_a])
            continue
        lo, hi = r_peak, r_far
        found = 0.5 * (lo + hi)
        for _ in range(40):
            mid = 0.5 * (lo + hi)
            q_mid = q_point(mid * cos_a, mid * sin_a, z_m, flame, p_w, sep_used)["q_incident_kW_m2"]
            if q_mid is None:
                lo = mid
                continue
            found = mid
            if abs(hi - lo) <= 0.05 or abs(q_mid - level) / level <= 0.01:
                break
            if q_mid > level:
                lo = mid
            else:
                hi = mid
        points.append([found * cos_a, found * sin_a])
        closed += 1
    problem = (limited + engulfed_no_cross) / max(n_ray, 1)
    if closed == 0 and not points:
        status = "no_solution" if limited == 0 else "domain_limited"
        polyline = []
    else:
        polyline = points
        if problem > 0.10:
            status = "incomplete"
        elif limited:
            status = "domain_limited"
        else:
            status = "closed"
    return {"level_kW_m2": level, "contour_status": status, "polyline_xy_m": polyline, "z_m": z_m}


def _location_warning(location):
    if location == "offshore":
        return "Offshore / FPSO screening. No shielding credit. Not an EERA, escape-route, muster, or temporary-refuge assessment. Congestion, deck drainage, and grate burning are not modelled."
    return "Onshore screening. No shielding credit. Not a facility-siting or fireproofing design."


def resolve_people_set(payload):
    set_id = _choice(payload.get("people_criterion_set"), ["people_hse_osd30_screening", "people_iogp_434_14_escape", "people_hud_nist_asd", "people_user"], "people_criterion_set", "people_hse_osd30_screening")
    if set_id != "people_user":
        chosen = people_criterion_sets()[set_id]
        return {**chosen, "levels": [dict(item) for item in chosen["levels"]], "origin": "engineering_reference"}
    raw = payload.get("people_user_levels") or []
    if not isinstance(raw, list) or not raw:
        raise PoolFireValidationError("missing_input", "people_criterion_set = people_user requires people_user_levels.")
    levels = []
    for index, item in enumerate(raw[:5]):
        if not isinstance(item, dict):
            raise PoolFireValidationError("missing_input", "Each people_user level must be an object.")
        level = _as_float(item.get("level_kW_m2"), f"people_user_levels[{index}].level_kW_m2", minimum=0.0)
        note = str(item.get("source_note") or item.get("note") or "").strip()
        if not note:
            raise PoolFireValidationError("missing_input", "Each people_user level requires a source note.")
        levels.append({"level_kW_m2": level, "name": str(item.get("name") or f"{level:g} kW/m2"), "note": note})
    return {"id": "people_user", "method_id": "PFTR-CRIT-USER", "title": "User criterion set", "source_note": "User-entered levels. Not a portal default and not an acceptance criterion.", "levels": levels, "origin": "user_override"}


def resolve_equipment(payload):
    set_id = _choice(payload.get("equipment_criterion_set"), ["none", "equipment_user", "equipment_literature_process_damage", "equipment_hud_building"], "equipment_criterion_set", "none")
    if set_id == "none":
        return {"id": "none", "level_kW_m2": None, "source": None, "method_id": None}
    if set_id == "equipment_literature_process_damage":
        return {"id": set_id, "level_kW_m2": 37.5, "method_id": "PFTR-EQ-LIT-37P5", "source": "widely cited as sufficient to cause damage to process equipment; secondary citations include CCPS CPQRA 2nd ed. 2000 and World Bank / Kayes 1985. Exact CCPS page not verified in this review. Not a failure time."}
    if set_id == "equipment_hud_building":
        return {"id": set_id, "level_kW_m2": 31.5, "method_id": "PFTR-CRIT-HUD-NIST", "source": "NISTIR 6546 / HUD ASD for buildings, 31.5 kW/m2. Not a failure time."}
    level = _as_float(payload.get("equipment_criterion_kW_m2"), "equipment_criterion_kW_m2", minimum=0.0)
    source = str(payload.get("equipment_criterion_source") or "").strip()
    if not source:
        raise PoolFireValidationError("missing_input", "equipment_user requires equipment_criterion_source.")
    return {"id": set_id, "level_kW_m2": level, "method_id": "PFTR-EQ-USER", "source": source}


def _parse_receptors(payload, geometry):
    distance = _as_float(payload.get("receptor_distance_m"), "receptor_distance_m", minimum=0.0)
    height = _as_float(payload.get("receptor_height_m"), "receptor_height_m", allow_none=True)
    bearing = _as_float(payload.get("receptor_bearing_deg"), "receptor_bearing_deg", allow_none=True)
    reference = _choice(payload.get("distance_reference"), ["pool_centre", "pool_edge"], "distance_reference", "pool_centre")
    z_m = 1.5 if height is None else height
    bearing_deg = 0.0 if bearing is None else bearing
    angle = math.radians(bearing_deg)
    centre_distance = float(distance or 0.0)
    if reference == "pool_edge":
        centre_distance += ray_edge_distance(angle, geometry["pool_polygon"])
    card = {"receptor_id": "R1", "label": str(payload.get("run_label") or "Card receptor"), "x_m": centre_distance * math.cos(angle), "y_m": centre_distance * math.sin(angle), "z_m": z_m, "role": "people", "distance_reference": reference, "receptor_bearing_deg": bearing_deg}
    extras = []
    for index, item in enumerate(payload.get("receptors") or []):
        if not isinstance(item, dict):
            continue
        extras.append({"receptor_id": str(item.get("receptor_id") or f"R{index + 2}"), "label": str(item.get("label") or f"Receptor {index + 2}"), "x_m": _as_float(item.get("x_m"), "x_m"), "y_m": _as_float(item.get("y_m"), "y_m"), "z_m": _as_float(item.get("z_m"), "z_m"), "role": _choice(item.get("role"), ["people", "equipment"], "role", "people")})
    return [card, *extras]


def _receptor_record(item, row, geometry, people, equipment, exposure_s):
    x, y, z = float(item["x_m"]), float(item["y_m"]), float(item["z_m"])
    status, q_value = row["status"], row["q_incident_kW_m2"]
    comparison = []
    for level in people["levels"]:
        exceeded = True if status == "ENGULFED" else (q_value is not None and q_value >= level["level_kW_m2"])
        comparison.append({**level, "exceeded": exceeded, "criterion_id": people["id"]})
    equip = None
    if equipment["level_kW_m2"] is not None:
        equip = True if status == "ENGULFED" else bool(q_value is not None and q_value >= equipment["level_kW_m2"])
    dose = None
    if exposure_s is not None and q_value is not None and status == "OK":
        dose = (q_value ** (4.0 / 3.0)) * exposure_s
    return {
        **item, "x_m": x, "y_m": y, "z_m": z, "status": status, "q_incident_kW_m2": q_value,
        "view_factor_max": row["view_factor_max"], "transmissivity": row["transmissivity"], "path_length_m": row["path_length_m"],
        "q_point_source_check_kW_m2": row["q_point_source_check_kW_m2"], "point_source_near_field": row["point_source_near_field"],
        "point_source_label": "secondary_check_not_for_use", "thermal_dose_kW_m2_4_3_s": dose,
        "dose_label": None if dose is None else "not a people-effect; user-supplied duration; fireball dose definition",
        "people_criteria_comparison": comparison, "equipment_criterion_exceeded": equip,
        "equipment_status": "EXCEEDS_ALL_FINITE_CRITERIA" if status == "ENGULFED" and equipment["level_kW_m2"] is not None else None,
        "horizontal_distance_from_centre_m": math.hypot(x, y), "horizontal_distance_from_edge_m": distance_to_polygon(x, y, geometry["pool_polygon"]),
    }

def _elevation_outline(flame, geometry):
    sin_t, cos_t, length = flame["sin_theta"], flame["cos_theta"], flame["flame_length_m"]
    if geometry["radiation_geometry"] == "sheared_rectangular_prism":
        xs = [pt[0] for pt in geometry["pool_polygon"][:-1]]
        x0, x1 = min(xs), max(xs)
    else:
        x0, x1 = -flame["radius_m"], flame["radius_m"]
    shift, top = length * sin_t, length * cos_t
    return [[x0, 0.0], [x1, 0.0], [x1 + shift, top], [x0 + shift, top], [x0, 0.0]]


def evaluate_pool_fire_case(payload, *, include_contours=True, n_phi=N_PHI, n_s=N_S):
    if not isinstance(payload, dict):
        raise PoolFireValidationError("invalid_payload", "Input payload must be an object.")
    location = _choice(payload.get("location") or payload.get("location_type"), ["onshore", "offshore"], "location", "onshore")
    material = _choice(payload.get("material_id") or payload.get("external_material_id"), ["diesel", "user_fuel"], "material_id", "diesel")
    if payload.get("external_material_id") and payload.get("external_material_id") not in {"diesel", "user_fuel"}:
        raise PoolFireValidationError("unsupported_material", "Unknown material_id is rejected. This module accepts diesel or user_fuel only.")
    geometry = resolve_geometry(payload)
    burning_model = _choice(payload.get("burning_rate_model"), ["diesel_large_pool", "babrauskas_user_constants", "user_flux"], "burning_rate_model", "diesel_large_pool")
    heat = _as_float(payload.get("heat_of_combustion_kJ_kg"), "heat_of_combustion_kJ_kg", allow_none=True)
    heat_source = "engineering_reference"
    if material == "diesel" and (heat is None or abs(heat - DIESEL_DELTA_H_C_KJ_KG) < 1e-9):
        heat = DIESEL_DELTA_H_C_KJ_KG
    elif heat is None:
        raise PoolFireValidationError("missing_input", "heat_of_combustion_kJ_kg is required for this fuel selection.")
    else:
        heat_source = "user_override"
    if burning_model == "diesel_large_pool":
        if material != "diesel":
            raise PoolFireValidationError("missing_input", "diesel_large_pool is only the locked NISTIR 6546 No. 2 diesel row.")
        m_flux, burning_source, burning_method = DIESEL_BURNING_FLUX, "engineering_reference", "PFTR-BR-DIESEL-LP-01"
    elif burning_model == "user_flux":
        m_flux = _as_float(payload.get("burning_flux_override_kg_m2_s"), "burning_flux_override_kg_m2_s", minimum=0.0)
        if m_flux is None or m_flux <= 0.0:
            raise PoolFireValidationError("missing_input", "user_flux requires burning_flux_override_kg_m2_s.")
        burning_source, burning_method = "user_override", "PFTR-BR-USER-01"
    else:
        m_inf = _as_float(payload.get("m_inf_kg_m2_s"), "m_inf_kg_m2_s", allow_none=True)
        k_beta = _as_float(payload.get("k_beta_1_per_m"), "k_beta_1_per_m", allow_none=True)
        if m_inf is None or k_beta is None:
            raise PoolFireValidationError("missing_babrauskas_constants", "babrauskas_user_constants requires both m_inf_kg_m2_s and k_beta_1_per_m. No diesel constants are inserted.")
        if m_inf <= 0.0 or k_beta <= 0.0:
            raise PoolFireValidationError("invalid_number", "m_inf_kg_m2_s and k_beta_1_per_m must be > 0.")
        m_flux = m_inf * (1.0 - math.exp(-k_beta * geometry["diameter_used_m"]))
        burning_source, burning_method = "user_override", "PFTR-BR-BAB-01"
    wind = _as_float(payload.get("wind_speed_m_s"), "wind_speed_m_s", minimum=0.0, maximum=40.0)
    temp_c = _as_float(payload.get("ambient_temperature_c"), "ambient_temperature_c")
    if temp_c is None or temp_c < -17.35 or temp_c > 99.85:
        raise PoolFireValidationError("temperature_out_of_range", "Ambient temperature is outside -17.35 C to 99.85 C.")
    rh = _as_float(payload.get("relative_humidity_percent"), "relative_humidity_percent", minimum=0.0, maximum=100.0)
    p_amb = _as_float(payload.get("ambient_pressure_pa"), "ambient_pressure_pa", allow_none=True) or P_AMB_DEFAULT
    t_k = temp_c + 273.15
    p_sat = saturation_pressure_pa(t_k)
    p_w = (rh / 100.0) * p_sat
    flame = build_flame(geometry, wind, t_k, p_amb, m_flux, heat, n_phi=n_phi, n_s=n_s)
    sep_source = _choice(payload.get("sep_source"), ["calculated", "user_override"], "sep_source", "calculated")
    sep_override = _as_float(payload.get("sep_override_kW_m2"), "sep_override_kW_m2", allow_none=True)
    if sep_source == "user_override":
        if sep_override is None or sep_override <= 0.0:
            raise PoolFireValidationError("missing_input", "sep_source = user_override requires sep_override_kW_m2. A blank override does not fall through to a silent preset.")
        sep_used, sep_method = sep_override, "PFTR-SEP-USER-01"
    else:
        sep_used, sep_method = flame["sep_calculated_kW_m2"], "PFTR-SEP-CHIR-01"
    people = resolve_people_set(payload)
    equipment = resolve_equipment(payload)
    exposure = _as_float(payload.get("exposure_time_s"), "exposure_time_s", allow_none=True, minimum=0.0)
    receptors_in = _parse_receptors(payload, geometry)
    receptor_rows = [_receptor_record(item, q_point(item["x_m"], item["y_m"], item["z_m"], flame, p_w, sep_used), geometry, people, equipment, exposure) for item in receptors_in]
    primary = receptor_rows[0]
    warnings = ["no_shielding_credit", "chi_r_not_diesel_specific", "immediate_ignition_assumed", "wind_used_as_correlation_speed"]
    warnings.extend(geometry["warnings"])
    if geometry["diameter_used_m"] < 2.0 and burning_model == "diesel_large_pool":
        warnings.append("small_pool_large_pool_flux")
    if location == "offshore":
        warnings.append("offshore_congestion_not_modelled")
    for row in receptor_rows:
        if row["transmissivity"] is not None and row["transmissivity"] < 0.4:
            warnings.append("low_transmissivity")
        if row["point_source_near_field"]:
            warnings.append("point_source_near_field")
    warnings = list(dict.fromkeys(warnings))
    contour_height = _as_float(payload.get("contour_height_m"), "contour_height_m", allow_none=True)
    if contour_height is None:
        contour_height = primary["z_m"]
    angle_step = _as_float(payload.get("contour_angle_step_deg"), "contour_angle_step_deg", allow_none=True) or 5.0
    domain_max = _as_float(payload.get("domain_max_m"), "domain_max_m", allow_none=True) or 500.0
    domain_half = min(max(4.0 * geometry["diameter_used_m"], 2.0 * flame["flame_length_m"] + 40.0), domain_max)
    include_equipment = _as_bool(payload.get("include_equipment_contour"), False)
    specs = [{"level_kW_m2": item["level_kW_m2"], "criterion_id": people["id"], "label": item["name"]} for item in people["levels"]]
    if include_equipment and equipment["level_kW_m2"] is not None:
        specs.append({"level_kW_m2": equipment["level_kW_m2"], "criterion_id": equipment["id"], "label": f"Equipment {equipment['level_kW_m2']:g}"})
    contours = []
    if include_contours:
        for spec in sorted(specs, key=lambda item: item["level_kW_m2"], reverse=True):
            solved = contour_rays(flame, p_w, sep_used, spec["level_kW_m2"], contour_height, angle_step, domain_half, domain_max)
            solved.update(spec)
            if solved["contour_status"] == "no_solution":
                solved["key_note"] = "no closed contour outside the flame"
            elif solved["contour_status"] == "incomplete":
                solved["key_note"] = "zone incomplete: more than 10 percent of rays are domain-limited or have no crossing"
            elif solved["contour_status"] == "domain_limited":
                solved["key_note"] = "domain limited on one or more rays"
            else:
                solved["key_note"] = "closed contour from the same radiation function as receptors"
            contours.append(solved)
    if geometry["radiation_geometry"] == "equivalent_area_cylinder":
        geom_method = "PFTR-GEOM-CYL-EQ-01"
    elif geometry["radiation_geometry"] == "sheared_rectangular_prism":
        geom_method = "PFTR-GEOM-PRISM-01"
    else:
        geom_method = "PFTR-SF-TC-01"
    method_ids = ["PFTR-SF-TC-01", geom_method, burning_method, "PFTR-FH-THOMAS-63", "PFTR-TILT-AGA-01", sep_method, "PFTR-AT-BAGSTER-89", "PFTR-VF-DISC-01", "PFTR-PS-CHECK-01", people["method_id"]]
    if geometry["radiation_geometry"] == "sheared_cylinder":
        method_ids = [item for item in method_ids if item != "PFTR-SF-TC-01" or method_ids.index(item) == 0]
        method_ids = list(dict.fromkeys(method_ids))
    if exposure is not None:
        method_ids.append("PFTR-DOSE-IOGP-01")
    if equipment.get("method_id"):
        method_ids.append(equipment["method_id"])
    if include_contours:
        method_ids.append("PFTR-CONTOUR-BISECT-01")
    method_ids = list(dict.fromkeys(method_ids))
    edge_note = None
    if primary.get("distance_reference") == "pool_centre":
        edge_note = f"{primary['horizontal_distance_from_centre_m']:.3g} m from pool centre; {primary['horizontal_distance_from_edge_m']:.3g} m from pool edge ({'inside the pool footprint' if primary['horizontal_distance_from_edge_m'] < 0 else 'outside'}); height {primary['z_m']:.3g} m above pool surface."
    fired = ["A1", "A2", "A3", "A5", "A6", "A7", "A8", "A9", "A10", "A11", "A12", "A13", "A14", "A15", "A16", "A17"]
    if geometry["diameter_used_m"] < 2.0 and burning_model == "diesel_large_pool":
        fired.append("A4")
    if geometry["radiation_geometry"] == "sheared_rectangular_prism":
        fired.append("A18")
    sens_rows = []
    for trial in (2.0, 5.0, 8.0):
        try:
            trial_flame = build_flame(geometry, trial, t_k, p_amb, m_flux, heat, n_phi=n_phi, n_s=n_s)
            trial_sep = sep_used if sep_source == "user_override" else trial_flame["sep_calculated_kW_m2"]
            trial_row = q_point(receptors_in[0]["x_m"], receptors_in[0]["y_m"], receptors_in[0]["z_m"], trial_flame, p_w, trial_sep)
            sens_rows.append({"wind_speed_m_s": trial, "tilt_from_vertical_deg": round(trial_flame["tilt_from_vertical_deg"], 2), "q_incident_kW_m2": None if trial_row["q_incident_kW_m2"] is None else round(trial_row["q_incident_kW_m2"], 2), "status": trial_row["status"], "note": "Three-point wind set. Flame length and SEP stay at the still-air Thomas values. Not a confidence interval."})
        except PoolFireValidationError as exc:
            sens_rows.append({"wind_speed_m_s": trial, "tilt_from_vertical_deg": None, "q_incident_kW_m2": None, "status": exc.code, "note": str(exc)})
    plot = {
        "location": location, "not_cfd": True, "caption": "THIS IS NOT CFD", "contour_height_m": contour_height,
        "wind": {"speed_m_s": wind, "to": "+x", "label": "Wind to the right"},
        "pool": {"shape": geometry["pool_shape"], "polygon_xy_m": geometry["pool_polygon"], "diameter_used_m": geometry["diameter_used_m"], "radiation_geometry": geometry["radiation_geometry"]},
        "flame": {"axis": [[0.0, 0.0, 0.0], [float(flame["axis_end"][0]), 0.0, float(flame["axis_end"][2])]], "length_m": flame["flame_length_m"], "tilt_from_vertical_deg": flame["tilt_from_vertical_deg"], "base_radius_m": flame["radius_m"], "top_centre_m": [float(flame["axis_end"][0]), 0.0, float(flame["axis_end"][2])], "elevation_outline_xz": _elevation_outline(flame, geometry), "radiation_geometry": geometry["radiation_geometry"]},
        "receptors": [{"receptor_id": row["receptor_id"], "label": row["label"], "x_m": row["x_m"], "y_m": row["y_m"], "z_m": row["z_m"], "status": row["status"], "q_incident_kW_m2": row["q_incident_kW_m2"]} for row in receptor_rows],
        "contours": contours, "domain_half_width_m": domain_half,
    }
    headline = "ENGULFED" if primary["status"] == "ENGULFED" else f"{primary['q_incident_kW_m2']:.2f} kW/m2"
    warning_text = {
        "no_shielding_credit": "Version 1 gives no shielding credit. Site structures, decks, weather walls, and other equipment are ignored.",
        "chi_r_not_diesel_specific": "chi_r = 0.35 exp(-0.05 D) is a NISTIR 6546 fit to heptane, crude oil, and kerosene, not a diesel-specific radiant fraction.",
        "immediate_ignition_assumed": "Immediate ignition of a fully established pool is assumed. Release, spreading, and ignition are not calculated.",
        "wind_used_as_correlation_speed": "Wind speed is used directly as the tilt-correlation speed. Version 1 does not convert between 10 m wind and deck-level wind.",
        "aspect_ratio_exceeds_2_5": "Rectangle aspect exceeds 2.5. Radiation uses a sheared prism. Flame length still uses Thomas with D_eq.",
        "small_pool_large_pool_flux": "Pool diameter is below 2 m and the locked large-pool diesel flux is used. Diameter correction is not applied unless user constants are supplied.",
        "offshore_congestion_not_modelled": _location_warning("offshore"),
        "low_transmissivity": "Bagster transmissivity is below 0.4. The value is reported and is not capped upward.",
        "point_source_near_field": "Point-source check distance is less than the flame-base diameter. The check is still stored and is not the result.",
    }
    details = [{"code": code, "message": warning_text.get(code, code)} for code in warnings]
    if location == "onshore":
        details.append({"code": "onshore_screening", "message": _location_warning("onshore")})
    return {
        "methodology_key": MODULE_IDENTITY_KEY, "module_key": MODULE_KEY, "module_version": MODULE_VERSION, "title": MODULE_TITLE,
        "screening_badge": SCREENING_BADGE, "disclaimer": DISCLAIMER, "method_ids": method_ids, "disabled_method_ids": ["PFTR-AT-WAYNE-91"],
        "location": location, "location_warning": _location_warning(location), "geometry_note": geometry.get("geometry_warning"), "edge_note": edge_note,
        "pool_area_m2": geometry["pool_area_m2"], "diameter_used_m": geometry["diameter_used_m"], "aspect_ratio": geometry["aspect_ratio"],
        "radiation_geometry": geometry["radiation_geometry"], "air_density_kg_m3": flame["air_density_kg_m3"], "burning_flux_kg_m2_s": m_flux,
        "burning_rate_source": burning_source, "burning_rate_model": burning_model, "mass_burning_rate_kg_s": flame["mass_burning_rate_kg_s"],
        "combustion_power_kW": flame["combustion_power_kW"], "heat_of_combustion_kJ_kg": heat, "heat_of_combustion_source": heat_source,
        "chi_r": flame["chi_r"], "chi_r_note": "NISTIR 6546 Eq. (3) chi_r = 0.35 exp(-0.05 D) is a curve fit to heptane, crude oil, and kerosene. It is not diesel-specific.",
        "flame_length_m": flame["flame_length_m"], "tilt_from_vertical_deg": flame["tilt_from_vertical_deg"], "u_c_m_s": flame["u_c_m_s"], "u_star": flame["u_star"],
        "sep_calculated_kW_m2": flame["sep_calculated_kW_m2"], "sep_used_kW_m2": sep_used, "sep_source": sep_source, "sep_area_basis": "equivalent_cylinder_sidewall",
        "p_sat_pa": p_sat, "p_w_pa": p_w, "warnings": warnings, "warning_details": details,
        "assumptions": [item for item in ASSUMPTIONS if item["id"] in fired], "assumptions_register": ASSUMPTIONS,
        "verification_gaps": [
            "Thomas (1963) equation number is not cited. Algebra is locked as Bubbico et al. (2016) Eq. (5). Coefficients 42 and 0.61 are unchanged.",
            "PFTR-TILT-AGA-01 algebra is locked. The exact equation number in Mudan (1984) or CPR 14E Chapter 6 still requires verification.",
            "HSE SPC/Tech/OSD/30 table wording still requires confirmation against a current HSE copy.",
            "PFTR-AT-WAYNE-91 is disabled. Wayne coefficients were not locked.",
            "No diesel m_inf or k_beta is stored. Babrauskas diameter form runs only with user-supplied constants.",
            "Mudan (1987) closed-form cylinder factor was not transcribed. Discrete maximum view factor is the coded path.",
        ],
        "calculation_trace": [
            f"D = {geometry['diameter_used_m']:.6g} m, burning flux {m_flux:.6g} kg/m2/s, delta_h_c = {heat:.6g} kJ/kg.",
            f"A = {geometry['pool_area_m2']:.6g} m2. Q = {flame['combustion_power_kW']:.6g} kW.",
            f"T = {t_k:.2f} K, rho_air = {flame['air_density_kg_m3']:.6g} kg/m3.",
            f"Thomas still-air L = {flame['flame_length_m']:.6g} m. Coefficients 42 and 0.61 locked. Original 1963 equation number still requires verification.",
            f"u_c = {flame['u_c_m_s']:.6g} m/s, u_star = {flame['u_star']:.6g}, theta = {flame['tilt_from_vertical_deg']:.6g} deg. AGA/Thomas form locked; published equation number in Mudan (1984) or CPR 14E Chapter 6 still requires verification.",
            f"chi_r = {flame['chi_r']:.6g}. NISTIR 6546 Eq. (3) is a heptane/crude/kerosene fit, not diesel-specific. SEP calculated = {flame['sep_calculated_kW_m2']:.6g} kW/m2 on equivalent-cylinder sidewall.",
            f"Primary receptor path to axis {primary['path_length_m']:.6g} m, tau = {primary['transmissivity']}, F_max = {primary['view_factor_max']}, q = {primary['q_incident_kW_m2']}.",
            f"Point-source check {primary['q_point_source_check_kW_m2']} kW/m2. secondary_check_not_for_use.",
        ],
        "primary_receptor": primary, "receptors": receptor_rows, "people_criterion_set": people, "equipment_criterion": equipment, "contours": contours,
        "sensitivity": {"kind": "three_point_wind", "winds_m_s": [2.0, 5.0, 8.0], "receptor_id": receptors_in[0]["receptor_id"], "note": "Three-point sensitivity, not a confidence interval. Do not report a mean or standard deviation.", "rows": sens_rows},
        "plot": plot, "metrics": {"primary_q_incident_kW_m2": primary["q_incident_kW_m2"], "primary_status": primary["status"], "flame_length_m": flame["flame_length_m"], "tilt_from_vertical_deg": flame["tilt_from_vertical_deg"], "sep_used_kW_m2": sep_used, "combustion_power_kW": flame["combustion_power_kW"]},
        "headline_flux": headline, "inputs_used": {"location": location, "pool_shape": geometry["pool_shape"], "material_id": material, "wind_speed_m_s": wind, "ambient_temperature_c": temp_c, "relative_humidity_percent": rh, "people_criterion_set": people["id"]},
        "origins": {"burning_flux_kg_m2_s": burning_source, "heat_of_combustion_kJ_kg": heat_source, "sep_calculated_kW_m2": "calculated", "sep_used_kW_m2": "user_override" if sep_source == "user_override" else "calculated", "flame_length_m": "calculated", "q_incident_kW_m2": "calculated"},
        "chart": {"title": "Incident flux at receptors", "series": [{"label": row["label"], "value": 0.0 if row["q_incident_kW_m2"] is None else row["q_incident_kW_m2"]} for row in receptor_rows]},
        "risk_matrix": {"title": "Pool fire thermal radiation screen", "rows": ["Below selected people levels", "Exceeds one or more people levels", "Engulfed"], "columns": ["Defined pool", "No shielding credit", "Not for design use"], "selected": {"row": 2 if primary["status"] == "ENGULFED" else (1 if any(item["exceeded"] for item in primary["people_criteria_comparison"]) else 0), "column": 2}},
        "recommendations": {"review_note": DISCLAIMER, "workflow_hint": "Screening output only. Confirm fuel data, pool definition, and the named criterion set before any decision use."},
        "log": [f"Pool fire thermal radiation {MODULE_VERSION} for {location} {geometry['pool_shape']} {material}.", f"Primary receptor {headline}. Status {primary['status']}.", f"Methods: {', '.join(method_ids)}.", "Point-source value is a secondary check only. Jet Fire radiation and smoke were not calculated."],
    }


class PoolFireThermalRadiationModule(CalculationModule):
    key = MODULE_KEY
    version = MODULE_VERSION
    title = MODULE_TITLE
    warning = SCREENING_BADGE + " " + DISCLAIMER

    def input_schema(self):
        return [
            {"name": "location", "label": "Location", "type": "select", "default": "onshore", "options": ["onshore", "offshore"]},
            {"name": "pool_shape", "label": "Pool shape", "type": "select", "default": "circular", "options": ["circular", "rectangular", "equivalent_area"]},
            {"name": "pool_diameter_m", "label": "Pool diameter", "type": "number", "unit": "m", "default": 10},
            {"name": "material_id", "label": "Fuel", "type": "select", "default": "diesel", "options": ["diesel", "user_fuel"]},
            {"name": "wind_speed_m_s", "label": "Wind speed", "type": "number", "unit": "m/s", "default": 5},
            {"name": "ambient_temperature_c", "label": "Ambient temperature", "type": "number", "unit": "C", "default": 25},
            {"name": "relative_humidity_percent", "label": "Relative humidity", "type": "number", "unit": "%", "default": 50},
            {"name": "receptor_distance_m", "label": "Receptor horizontal distance", "type": "number", "unit": "m", "default": 20},
            {"name": "distance_reference", "label": "Distance reference", "type": "select", "default": "pool_centre", "options": ["pool_centre", "pool_edge"]},
            {"name": "receptor_height_m", "label": "Receptor height", "type": "number", "unit": "m", "default": 1.5},
            {"name": "receptor_bearing_deg", "label": "Receptor bearing", "type": "number", "unit": "deg", "default": 0},
            {"name": "people_criterion_set", "label": "People criterion set", "type": "select", "default": "people_hse_osd30_screening", "options": ["people_hse_osd30_screening", "people_iogp_434_14_escape", "people_hud_nist_asd", "people_user"]},
        ]

    def validate(self, payload):
        if not isinstance(payload, dict):
            raise PoolFireValidationError("invalid_payload", "Input payload must be an object.")
        return payload

    def execute(self, payload, *, actor_name: str):
        result = evaluate_pool_fire_case(payload)
        result["log"] = [f"Executed by {actor_name}."] + result["log"]
        return result

    def export_context(self, result):
        return {"module_key": self.key, "methodology_key": MODULE_IDENTITY_KEY, "module_version": result.get("module_version"), "title": MODULE_TITLE, "disclaimer": DISCLAIMER, "method_ids": result.get("method_ids"), "summary": result.get("metrics"), "receptors": result.get("receptors"), "contours": result.get("contours"), "warnings": result.get("warnings"), "assumptions": result.get("assumptions")}
