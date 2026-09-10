from __future__ import annotations

import hashlib
import importlib.metadata
import json
import math
import platform
import random
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from types import MappingProxyType
from typing import Any

from .base import CalculationModule

GEOMETRY_STACK_IMPORT_ERROR: str | None = None
try:  # Optional at import time; validation reports if the local geometry stack is unavailable.
    import pyproj
    import shapely
    from pyproj import CRS, Transformer
    from shapely import geos_version_string
    from shapely.geometry import GeometryCollection, LineString, MultiLineString, MultiPolygon, Point, mapping, shape
    from shapely.ops import nearest_points, transform as shapely_transform, unary_union
except Exception as exc:  # pragma: no cover - exercised only when optional local dependencies are absent.
    GEOMETRY_STACK_IMPORT_ERROR = f"{type(exc).__name__}: {exc}"
    pyproj = None
    shapely = None
    geos_version_string = None
    CRS = None
    Transformer = None
    GeometryCollection = None
    LineString = None
    MultiLineString = None
    MultiPolygon = None
    Point = None
    mapping = None
    shape = None
    shapely_transform = None
    nearest_points = None
    unary_union = None

GEOMETRY_STACK_AVAILABLE = (
    CRS is not None
    and Transformer is not None
    and Point is not None
    and shape is not None
    and shapely_transform is not None
    and unary_union is not None
)

EARTH_RADIUS_M = 6_371_000.0
SURFACE_SLICK_MASS_EPSILON_KG = 1e-6
MAX_RELEASE_BATCH_INTERVAL_S = 60.0
MODEL_VERSION = "v0.4.0"
REFERENCE_DATA_VERSION = "oilspill-rev-a-screening-v0.2.0"
RISK_CONFIG_VERSION = "rev-a-screening-risk-v0.2.0"
RISK_CONFIG_PATH = Path(__file__).with_name("oil_spill_risk_config.json")
DEFAULT_SHORELINE_BEACHING_RATE_PER_H = -math.log(1.0 - 0.06) * 6.0
EQUIRECTANGULAR_WARNING_EXTENT_M = 50_000.0
EQUIRECTANGULAR_REJECT_EXTENT_M = 100_000.0
CONTACT_DIFFUSION_QUANTILE = 0.95
GEOMETRY_BUFFER_RESOLUTION = 32
GEOMETRY_PRECISION_GRID_M = 0.001

@dataclass(frozen=True)
class RiskConfigBundle:
    path: str
    raw_bytes_sha256: str
    canonical_sha256: str
    config: Any
    version: str
    status: str
    basis: str


def _deep_freeze(value: Any) -> Any:
    if isinstance(value, dict):
        return MappingProxyType({key: _deep_freeze(item) for key, item in value.items()})
    if isinstance(value, list):
        return tuple(_deep_freeze(item) for item in value)
    return value


def _deep_thaw(value: Any) -> Any:
    if isinstance(value, MappingProxyType):
        return {key: _deep_thaw(item) for key, item in value.items()}
    if isinstance(value, dict):
        return {key: _deep_thaw(item) for key, item in value.items()}
    if isinstance(value, tuple):
        return [_deep_thaw(item) for item in value]
    if isinstance(value, list):
        return [_deep_thaw(item) for item in value]
    return value


def _load_risk_config() -> RiskConfigBundle:
    if not RISK_CONFIG_PATH.exists():
        raise ValueError(f"Risk configuration file is missing: {RISK_CONFIG_PATH}")
    try:
        raw_bytes = RISK_CONFIG_PATH.read_bytes()
        loaded = json.loads(raw_bytes.decode("utf-8"))
    except Exception as exc:
        raise ValueError(f"Risk configuration file could not be loaded: {exc}") from exc
    if not isinstance(loaded, dict) or loaded.get("version") != RISK_CONFIG_VERSION:
        raise ValueError("Risk configuration file is missing the required version or has a mismatched version.")
    for required_key in ("factors", "categories", "overrides"):
        if not isinstance(loaded.get(required_key), dict):
            raise ValueError(f"Risk configuration file is incomplete: missing object '{required_key}'.")
    return RiskConfigBundle(
        path=str(RISK_CONFIG_PATH),
        raw_bytes_sha256="sha256:" + hashlib.sha256(raw_bytes).hexdigest(),
        canonical_sha256="sha256:" + hashlib.sha256(json.dumps(loaded, sort_keys=True, default=str).encode("utf-8")).hexdigest(),
        config=_deep_freeze(loaded),
        version=str(loaded.get("version")),
        status=str(loaded.get("status") or ""),
        basis=str(loaded.get("basis") or ""),
    )


RISK_CONFIG_BUNDLE = _load_risk_config()
RISK_CONFIG = RISK_CONFIG_BUNDLE.config

DISCLAIMER = (
    "This oil-spill calculation is a preliminary screening model. It uses simplified two-dimensional transport, "
    "simplified spreading, and simplified weathering assumptions. Results depend strongly on user-supplied wind, "
    "current, tide, oil-property, shoreline, and receptor data. The model does not guarantee actual spill trajectory, "
    "actual shoreline arrival, ecological injury, regulatory compliance, or emergency-response outcome. For emergency "
    "response, regulatory submission, legal use, or final environmental impact assessment, a validated specialist "
    "oil-spill model and qualified environmental modelling review are required."
)

METHODOLOGY_LINES = [
    "Validate inputs and convert all calculation values to SI units.",
    "Convert WGS84 coordinates to a local projected metre frame centred on the spill location when pyproj/shapely are available.",
    "Create mass-carrying release batches and deterministic trajectory particles using the selected release type and reproducible random seed.",
    "Advect active surface particles with current, wind drift, optional sinusoidal tide, and partial first-step release timing.",
    "Apply random-walk horizontal diffusion only when enabled.",
    "Estimate physical slick area from remaining surface oil volume and the user-selected representative slick thickness.",
    "Track display radius separately from the physical equivalent radius.",
    "Track particle-cloud spread separately from the surface slick radius.",
    "Update batch-age evaporation, natural dispersion, optional shoreline stranding, and emulsion water uptake each time step.",
    "Detect shoreline and receptor contact using adaptive geometry-driven entry/exit intervals, including short transient crossings between main time steps.",
    "Measure cumulative coast length from the original deduplicated shoreline intersected with confirmed swept contact footprints.",
    "Apply empirical shoreline stranding only over confirmed physical-slick contact duration; the possible-contact diffusion envelope is not used as a physical beaching mass basis.",
    "Screen shoreline and receptor contact using projected GeoJSON distance, intersection, and buffer checks with strict WGS84 coordinate validation.",
    "Track mass balance and generate centreline, physical slick, receptor, shoreline-intersection, reproducibility, and audit outputs.",
]


class ValidationError(ValueError):
    pass


DEFAULT_RECEPTORS = [
    {
        "name": "Example Coral Area",
        "type": "coral",
        "sensitivity": "critical",
        "buffer_distance_m": 1000.0,
        "geometry": {"type": "Point", "coordinates": [101.80, 12.75]},
    },
    {
        "name": "Example Tourism Beach",
        "type": "tourism_beach",
        "sensitivity": "high",
        "buffer_distance_m": 1000.0,
        "geometry": {"type": "Point", "coordinates": [101.65, 12.60]},
    },
]

DEFAULT_SHORELINE = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "properties": {"name": "Example impact coastline"},
            "geometry": {
                "type": "LineString",
                "coordinates": [
                    [101.66, 12.45],
                    [101.66, 12.95],
                ],
            },
        }
    ],
}

DEFAULT_EVAPORATION_CURVE = [
    {"time_h": 0.0, "fraction": 0.0},
    {"time_h": 6.0, "fraction": 0.08},
    {"time_h": 24.0, "fraction": 0.15},
    {"time_h": 72.0, "fraction": 0.20},
]


def default_payload_dict() -> dict[str, Any]:
    return {
        "project_name": "Gulf of Thailand Offshore Oil Spill Screening",
        "scenario_name": "Case 02 - Surface Release - Shoreline Impact Demonstration",
        "calculation_purpose": "preliminary_screening",
        "region_name": "Gulf of Thailand",
        "facility_name": "Example Offshore Facility",
        "facility_latitude": 12.55,
        "facility_longitude": 101.35,
        "disclaimer_accepted": True,
        "spill_latitude": 12.55,
        "spill_longitude": 101.35,
        "water_depth_m": 45.0,
        "release_type": "instantaneous",
        "release_start_time": "2026-07-01T08:00:00+07:00",
        "release_duration_h": 0.25,
        "released_volume_m3": 250.0,
        "released_mass_kg": "",
        "release_rate_volume_m3_h": "",
        "release_rate_mass_kg_h": "",
        "release_temperature_c": 30.0,
        "initial_slick_radius_m": 50.0,
        "oil_name": "Example Medium Crude",
        "oil_category": "medium_crude",
        "oil_data_source": "user_assumption_for_screening",
        "oil_quality_rating": "D",
        "oil_density_kg_m3": 860.0,
        "oil_density_reference_temperature_c": 15.0,
        "api_gravity": 33.0,
        "kinematic_viscosity_cst": 20.0,
        "dynamic_viscosity_pa_s": "",
        "viscosity_temperature_c": 30.0,
        "pour_point_c": -6.0,
        "evaporation_curve": deepcopy(DEFAULT_EVAPORATION_CURVE),
        "volatile_fraction": 0.25,
        "evaporation_rate_per_h": 0.0,
        "max_water_fraction": 0.65,
        "emulsification_rate_per_h": 0.03,
        "natural_dispersion_rate_per_h": 0.005,
        "wind_speed_m_s": 7.0,
        "wind_direction_deg": 270.0,
        "wind_direction_convention": "meteorological_from",
        "surface_current_speed_m_s": 0.12,
        "surface_current_direction_deg": 90.0,
        "current_direction_convention": "oceanographic_to",
        "tidal_current_enabled": False,
        "tidal_amplitude_m_s": 0.0,
        "tidal_period_h": 12.42,
        "tidal_phase_deg": 0.0,
        "tidal_axis_direction_deg": 90.0,
        "sea_temperature_c": 30.0,
        "air_temperature_c": 31.0,
        "significant_wave_height_m": 1.2,
        "sea_state": "moderate",
        "simulation_duration_h": 72.0,
        "time_step_s": 600.0,
        "output_interval_s": 3600.0,
        "particle_count": 1000,
        "random_seed": 12345,
        "model_mode": "particle_plus_slick_radius",
        "projection_mode": "local_projected",
        "diffusion_enabled": True,
        "horizontal_diffusivity_m2_s": 5.0,
        "wind_drift_factor": 0.03,
        "spreading_model": "thickness_area",
        "assumed_slick_thickness_m": 0.0001,
        "shoreline_enabled": True,
        "shoreline_geojson": deepcopy(DEFAULT_SHORELINE),
        "shoreline_beaching_enabled": True,
        "shoreline_beaching_rate_per_h": DEFAULT_SHORELINE_BEACHING_RATE_PER_H,
        "shoreline_beaching_factor_per_step": 0.06,
        "receptors_enabled": True,
        "receptor_features": deepcopy(DEFAULT_RECEPTORS),
        "response_mobilisation_time_h": 24.0,
        "mass_balance_tolerance_percent": 0.1,
        "assumptions_statement": "This is a preliminary screening calculation. Coefficients are user assumptions and require validation.",
        "wind_drift_basis": "Shoreline-impact demonstration: wind from west drives surface oil toward the screening coastline.",
        "evaporation_basis": "User-defined curve.",
        "natural_dispersion_basis": "User-defined first-order coefficient.",
        "emulsification_basis": "User-defined first-order water uptake.",
        "probability_analysis": {"enabled": False},
    }


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _is_blank(value: Any) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def _as_float(value: Any, name: str, *, minimum: float | None = None, maximum: float | None = None, required: bool = True) -> float | None:
    if _is_blank(value):
        if required:
            raise ValidationError(f"{name} is required.")
        return None
    try:
        parsed = float(value)
    except (TypeError, ValueError) as exc:
        raise ValidationError(f"{name} must be numeric.") from exc
    if not math.isfinite(parsed):
        raise ValidationError(f"{name} must be finite.")
    if minimum is not None and parsed < minimum:
        raise ValidationError(f"{name} must be >= {minimum}.")
    if maximum is not None and parsed > maximum:
        raise ValidationError(f"{name} must be <= {maximum}.")
    return parsed


def _as_int(value: Any, name: str, *, minimum: int | None = None, maximum: int | None = None) -> int:
    parsed_float = _as_float(value, name, minimum=minimum, maximum=maximum)
    if parsed_float is None or not float(parsed_float).is_integer():
        raise ValidationError(f"{name} must be an integer.")
    parsed = int(parsed_float or 0)
    if minimum is not None and parsed < minimum:
        raise ValidationError(f"{name} must be >= {minimum}.")
    if maximum is not None and parsed > maximum:
        raise ValidationError(f"{name} must be <= {maximum}.")
    return parsed


def _as_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and value in {0, 1}:
        return bool(value)
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in {"1", "true", "yes", "y", "on"}:
            return True
        if normalized in {"0", "false", "no", "n", "off"}:
            return False
    raise ValidationError("Boolean fields must use true/false, yes/no, on/off, or 1/0.")


def _as_text(value: Any, default: str = "") -> str:
    if value is None:
        return default
    return str(value).strip() or default


def _load_jsonish(value: Any, default: Any) -> Any:
    if _is_blank(value):
        return deepcopy(default)
    if isinstance(value, (dict, list)):
        return deepcopy(value)
    if isinstance(value, str):
        try:
            return json.loads(value)
        except json.JSONDecodeError as exc:
            raise ValidationError("Structured JSON input could not be parsed.") from exc
    return deepcopy(default)


def wgs84_to_local(lat: float, lon: float, ref_lat: float, ref_lon: float) -> tuple[float, float]:
    ref_lat_rad = math.radians(ref_lat)
    x = EARTH_RADIUS_M * math.cos(ref_lat_rad) * math.radians(lon - ref_lon)
    y = EARTH_RADIUS_M * math.radians(lat - ref_lat)
    return x, y


def local_to_wgs84(x: float, y: float, ref_lat: float, ref_lon: float) -> tuple[float, float]:
    ref_lat_rad = math.radians(ref_lat)
    lat = ref_lat + math.degrees(y / EARTH_RADIUS_M)
    lon = ref_lon + math.degrees(x / (EARTH_RADIUS_M * math.cos(ref_lat_rad)))
    return lat, lon


def vector_from_direction(speed: float, direction_deg: float, convention: str) -> tuple[float, float]:
    direction_to = direction_deg + 180.0 if convention in {"meteorological_from", "from"} else direction_deg
    theta = math.radians(direction_to % 360.0)
    return speed * math.sin(theta), speed * math.cos(theta)


def _api_gravity_from_density(density_kg_m3: float) -> float:
    return 141.5 / (density_kg_m3 / 999.016) - 131.5


def _parse_evaporation_curve(value: Any) -> list[dict[str, float]]:
    rows = _load_jsonish(value, [])
    if not isinstance(rows, list):
        raise ValidationError("evaporation_curve must be a list of time/fraction rows.")
    parsed: list[dict[str, float]] = []
    previous_time = -1.0
    previous_fraction = -1.0
    for row in rows:
        if not isinstance(row, dict):
            raise ValidationError("Each evaporation curve row must be an object.")
        time_h = _as_float(row.get("time_h"), "evaporation_curve.time_h", minimum=0.0)
        fraction = _as_float(row.get("fraction"), "evaporation_curve.fraction", minimum=0.0, maximum=1.0)
        assert time_h is not None and fraction is not None
        if time_h <= previous_time:
            raise ValidationError("Evaporation curve time values must be strictly increasing.")
        if fraction < previous_fraction:
            raise ValidationError("Evaporation curve fraction must be monotonic non-decreasing.")
        parsed.append({"time_h": time_h, "fraction": fraction})
        previous_time = time_h
        previous_fraction = fraction
    if parsed:
        if not math.isclose(parsed[0]["time_h"], 0.0, abs_tol=1e-12):
            raise ValidationError("The evaporation curve must begin at time_h = 0.")
        if not math.isclose(parsed[0]["fraction"], 0.0, abs_tol=1e-12):
            raise ValidationError("The evaporation curve must begin at fraction = 0 for non-pre-weathered oil.")
    return parsed


def _fraction_from_curve(curve: list[dict[str, float]], time_h: float) -> float:
    if not curve:
        return 0.0
    if time_h <= curve[0]["time_h"]:
        return curve[0]["fraction"]
    for left, right in zip(curve, curve[1:]):
        if left["time_h"] <= time_h <= right["time_h"]:
            span = right["time_h"] - left["time_h"]
            if span <= 0:
                return right["fraction"]
            frac = (time_h - left["time_h"]) / span
            return left["fraction"] + frac * (right["fraction"] - left["fraction"])
    return curve[-1]["fraction"]


def _geojson_geometries(value: Any) -> list[dict[str, Any]]:
    data = _load_jsonish(value, {})
    if not isinstance(data, dict):
        raise ValidationError("GeoJSON input must be a FeatureCollection, Feature, or geometry object.")
    if data.get("type") == "FeatureCollection":
        features = data.get("features")
        if not isinstance(features, list):
            raise ValidationError("GeoJSON FeatureCollection.features must be a list.")
        geometries: list[dict[str, Any]] = []
        for index, feature in enumerate(features):
            feature_id = feature.get("id") if isinstance(feature, dict) else None
            location = f"feature {index + 1}" + (f" id={feature_id}" if feature_id is not None else "")
            if not isinstance(feature, dict):
                raise ValidationError(f"GeoJSON {location} must be an object.")
            geometry = feature.get("geometry")
            if not isinstance(geometry, dict) or not geometry.get("type"):
                raise ValidationError(f"GeoJSON {location} must include a valid geometry.")
            _validate_wgs84_geometry(geometry, f"GeoJSON {location}.geometry")
            geometries.append(geometry)
        return geometries
    if data.get("type") == "Feature":
        geometry = data.get("geometry")
        if not isinstance(geometry, dict) or not geometry.get("type"):
            raise ValidationError("GeoJSON Feature must include a valid geometry.")
        _validate_wgs84_geometry(geometry, "GeoJSON Feature.geometry")
        return [geometry]
    if not data.get("type"):
        raise ValidationError("GeoJSON geometry must include a type.")
    _validate_wgs84_geometry(data, "GeoJSON geometry")
    return [data]


def _geojson_features(value: Any) -> list[dict[str, Any]]:
    data = _load_jsonish(value, {})
    if not isinstance(data, dict):
        raise ValidationError("GeoJSON input must be a FeatureCollection, Feature, or geometry object.")
    if data.get("type") == "FeatureCollection":
        features = data.get("features")
        if not isinstance(features, list):
            raise ValidationError("GeoJSON FeatureCollection.features must be a list.")
        normalized = []
        for index, feature in enumerate(features):
            feature_id = feature.get("id") if isinstance(feature, dict) else None
            location = f"feature {index + 1}" + (f" id={feature_id}" if feature_id is not None else "")
            if not isinstance(feature, dict):
                raise ValidationError(f"GeoJSON {location} must be an object.")
            geometry = feature.get("geometry")
            if not isinstance(geometry, dict) or not geometry.get("type"):
                raise ValidationError(f"GeoJSON {location} must include a valid geometry.")
            _validate_wgs84_geometry(geometry, f"GeoJSON {location}.geometry")
            props = feature.get("properties") if isinstance(feature.get("properties"), dict) else {}
            normalized.append({"id": feature_id or props.get("id") or f"feature-{index + 1}", "properties": dict(props), "geometry": geometry})
        return normalized
    if data.get("type") == "Feature":
        geometry = data.get("geometry")
        if not isinstance(geometry, dict) or not geometry.get("type"):
            raise ValidationError("GeoJSON Feature must include a valid geometry.")
        _validate_wgs84_geometry(geometry, "GeoJSON Feature.geometry")
        props = data.get("properties") if isinstance(data.get("properties"), dict) else {}
        return [{"id": data.get("id") or props.get("id") or "feature-1", "properties": dict(props), "geometry": geometry}]
    if not data.get("type"):
        raise ValidationError("GeoJSON geometry must include a type.")
    _validate_wgs84_geometry(data, "GeoJSON geometry")
    return [{"id": "feature-1", "properties": {}, "geometry": data}]


def _validate_wgs84_position(position: Any, context: str) -> None:
    if not isinstance(position, (list, tuple)) or len(position) < 2:
        raise ValidationError(f"{context} must be a WGS84 [longitude, latitude] coordinate.")
    lon = position[0]
    lat = position[1]
    if not isinstance(lon, (int, float)) or not isinstance(lat, (int, float)):
        raise ValidationError(f"{context} longitude and latitude must be numeric.")
    if not math.isfinite(float(lon)) or not math.isfinite(float(lat)):
        raise ValidationError(f"{context} longitude and latitude must be finite.")
    if not -180.0 <= float(lon) <= 180.0:
        raise ValidationError(f"{context} longitude {lon} is outside [-180, 180].")
    if not -90.0 <= float(lat) <= 90.0:
        raise ValidationError(f"{context} latitude {lat} is outside [-90, 90].")


def _validate_wgs84_line(coordinates: Any, context: str, *, minimum_points: int = 2, closed: bool = False) -> None:
    if not isinstance(coordinates, list) or len(coordinates) < minimum_points:
        raise ValidationError(f"{context} must contain at least {minimum_points} coordinate positions.")
    for index, position in enumerate(coordinates):
        _validate_wgs84_position(position, f"{context}[{index}]")
    if closed and coordinates[0][:2] != coordinates[-1][:2]:
        raise ValidationError(f"{context} polygon ring must be closed.")


def _validate_wgs84_geometry(geometry: dict[str, Any], context: str) -> None:
    geometry_type = geometry.get("type")
    coordinates = geometry.get("coordinates")
    if geometry_type == "GeometryCollection":
        geometries = geometry.get("geometries")
        if not isinstance(geometries, list) or not geometries:
            raise ValidationError(f"{context} GeometryCollection must contain geometries.")
        for index, child in enumerate(geometries):
            if not isinstance(child, dict):
                raise ValidationError(f"{context}.geometries[{index}] must be a geometry object.")
            _validate_wgs84_geometry(child, f"{context}.geometries[{index}]")
        return
    if geometry_type == "Point":
        _validate_wgs84_position(coordinates, f"{context}.coordinates")
    elif geometry_type in {"MultiPoint", "LineString"}:
        _validate_wgs84_line(coordinates, f"{context}.coordinates")
    elif geometry_type in {"MultiLineString", "Polygon"}:
        if not isinstance(coordinates, list) or not coordinates:
            raise ValidationError(f"{context}.coordinates must be a nonempty array.")
        for index, line in enumerate(coordinates):
            _validate_wgs84_line(
                line,
                f"{context}.coordinates[{index}]",
                minimum_points=4 if geometry_type == "Polygon" else 2,
                closed=geometry_type == "Polygon",
            )
    elif geometry_type == "MultiPolygon":
        if not isinstance(coordinates, list) or not coordinates:
            raise ValidationError(f"{context}.coordinates must be a nonempty array.")
        for polygon_index, polygon in enumerate(coordinates):
            if not isinstance(polygon, list) or not polygon:
                raise ValidationError(f"{context}.coordinates[{polygon_index}] must contain polygon rings.")
            for ring_index, ring in enumerate(polygon):
                _validate_wgs84_line(ring, f"{context}.coordinates[{polygon_index}][{ring_index}]", minimum_points=4, closed=True)
    else:
        raise ValidationError(f"{context} geometry type '{geometry_type}' is not supported.")


def _circle_polygon_geojson(center_x: float, center_y: float, radius_m: float, ref_lat: float, ref_lon: float, *, steps: int = 36) -> dict[str, Any]:
    if radius_m <= 0:
        lat, lon = local_to_wgs84(center_x, center_y, ref_lat, ref_lon)
        return {"type": "Polygon", "coordinates": [[[lon, lat], [lon, lat], [lon, lat], [lon, lat]]]}
    coords = []
    for index in range(steps + 1):
        theta = 2.0 * math.pi * index / steps
        lat, lon = local_to_wgs84(center_x + radius_m * math.cos(theta), center_y + radius_m * math.sin(theta), ref_lat, ref_lon)
        coords.append([lon, lat])
    return {"type": "Polygon", "coordinates": [coords]}


def _safe_round(value: Any, digits: int = 6) -> Any:
    if isinstance(value, float):
        return round(value, digits)
    if isinstance(value, MappingProxyType):
        return {key: _safe_round(item, digits) for key, item in value.items()}
    if isinstance(value, tuple):
        return [_safe_round(item, digits) for item in value]
    if isinstance(value, list):
        return [_safe_round(item, digits) for item in value]
    if isinstance(value, dict):
        return {key: _safe_round(item, digits) for key, item in value.items()}
    return value


def _canonical_hash(value: Any) -> str:
    value = _deep_thaw(value)
    return "sha256:" + hashlib.sha256(json.dumps(value, sort_keys=True, default=str).encode("utf-8")).hexdigest()


def _canonical_geojson_content_for_hash(export: dict[str, Any]) -> dict[str, Any]:
    value = deepcopy(export)
    collection_properties = dict(value.get("properties") or {})
    collection_properties.pop("result_hash", None)
    collection_properties.pop("geojson_content_without_result_hash", None)
    collection_properties.pop("geojson_content_hash", None)
    value["properties"] = collection_properties
    cleaned_features: list[dict[str, Any]] = []
    for feature in value.get("features") or []:
        if not isinstance(feature, dict):
            continue
        cleaned = deepcopy(feature)
        feature_properties = dict(cleaned.get("properties") or {})
        feature_properties.pop("result_hash", None)
        feature_properties.pop("geojson_content_without_result_hash", None)
        feature_properties.pop("geojson_content_hash", None)
        cleaned["properties"] = feature_properties
        cleaned_features.append(cleaned)
    value["features"] = cleaned_features
    return value


def _module_file_sha256() -> str:
    return "sha256:" + hashlib.sha256(Path(__file__).read_bytes()).hexdigest()


def _file_sha256(path: Path) -> str | None:
    if not path.exists():
        return None
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def _package_version(name: str) -> str | None:
    try:
        return importlib.metadata.version(name)
    except importlib.metadata.PackageNotFoundError:
        return None


def _runtime_identity() -> dict[str, Any]:
    return {
        "module_source_sha256": _module_file_sha256(),
        "python_version": platform.python_version(),
        "python_implementation": platform.python_implementation(),
        "pyproj_version": _package_version("pyproj"),
        "shapely_version": _package_version("shapely"),
        "proj_version": getattr(pyproj, "proj_version_str", None),
        "geos_version": geos_version_string,
        "geometry_stack_available": GEOMETRY_STACK_AVAILABLE,
        "geometry_stack_import_error": GEOMETRY_STACK_IMPORT_ERROR,
        "random_generator": "random.Random.MersenneTwister",
        "numerical_config": {
            "earth_radius_m": EARTH_RADIUS_M,
            "surface_mass_epsilon_kg": SURFACE_SLICK_MASS_EPSILON_KG,
            "max_release_batch_interval_s": MAX_RELEASE_BATCH_INTERVAL_S,
            "contact_diffusion_quantile": CONTACT_DIFFUSION_QUANTILE,
            "geometry_buffer_resolution": GEOMETRY_BUFFER_RESOLUTION,
            "geometry_precision_grid_m": GEOMETRY_PRECISION_GRID_M,
            "equirectangular_warning_extent_m": EQUIRECTANGULAR_WARNING_EXTENT_M,
            "equirectangular_reject_extent_m": EQUIRECTANGULAR_REJECT_EXTENT_M,
        },
    }


def _category_rank(category: str) -> int:
    return {"Low": 0, "Moderate": 1, "High": 2, "Severe": 3}.get(category, 0)


def _max_category(left: str, right: str) -> str:
    return left if _category_rank(left) >= _category_rank(right) else right


class LocalCoordinateSystem:
    def __init__(self, ref_lat: float, ref_lon: float, mode: str, warnings: list[str]) -> None:
        self.ref_lat = ref_lat
        self.ref_lon = ref_lon
        self.requested_mode = mode
        self.mode = "equirectangular"
        self.crs_name = "Local equirectangular fallback"
        self.proj4 = ""
        self.estimated_accuracy_note = "Approximate small-domain spherical equirectangular conversion."
        self._to_local = None
        self._to_wgs84 = None
        if mode == "equirectangular" and abs(math.cos(math.radians(ref_lat))) < 0.05:
            raise ValidationError("equirectangular projection mode is not allowed near the poles; use local_projected with pyproj.")
        if mode == "local_projected" and CRS is not None and Transformer is not None:
            local_crs = CRS.from_proj4(f"+proj=aeqd +lat_0={ref_lat} +lon_0={ref_lon} +datum=WGS84 +units=m +no_defs")
            self._to_local = Transformer.from_crs("EPSG:4326", local_crs, always_xy=True)
            self._to_wgs84 = Transformer.from_crs(local_crs, "EPSG:4326", always_xy=True)
            self.mode = "local_projected"
            self.crs_name = "Local Azimuthal Equidistant"
            self.proj4 = local_crs.to_string()
            self.estimated_accuracy_note = "Local projected CRS centred on spill source; GeoJSON input/output remains WGS84."
        elif mode == "local_projected":
            warnings.append("pyproj/shapely are unavailable; equirectangular fallback is being used and validation status is advisory.")

    @property
    def metadata(self) -> dict[str, Any]:
        return {
            "requested_mode": self.requested_mode,
            "mode": self.mode,
            "reference_latitude": self.ref_lat,
            "reference_longitude": self.ref_lon,
            "crs_name": self.crs_name,
            "proj4": self.proj4,
            "estimated_accuracy_note": self.estimated_accuracy_note,
            "geojson_crs": "EPSG:4326",
        }

    def to_local(self, lat: float, lon: float) -> tuple[float, float]:
        if self._to_local is not None:
            x, y = self._to_local.transform(lon, lat)
            return float(x), float(y)
        return wgs84_to_local(lat, lon, self.ref_lat, self.ref_lon)

    def to_wgs84(self, x: float, y: float) -> tuple[float, float]:
        if self._to_wgs84 is not None:
            lon, lat = self._to_wgs84.transform(x, y)
            return float(lat), float(lon)
        return local_to_wgs84(x, y, self.ref_lat, self.ref_lon)


def _local_shape(geometry: dict[str, Any], coords: LocalCoordinateSystem) -> Any | None:
    if shape is None or shapely_transform is None:
        return None
    try:
        geom = shape(geometry)
        return shapely_transform(lambda lon, lat, z=None: coords.to_local(float(lat), float(lon)), geom)
    except Exception as exc:
        raise ValidationError(f"GeoJSON geometry could not be projected: {exc}") from exc


def _wgs84_mapping(local_geometry: Any, coords: LocalCoordinateSystem) -> dict[str, Any]:
    if mapping is None or shapely_transform is None:
        return {"type": "GeometryCollection", "geometries": []}
    wgs84_geom = shapely_transform(lambda x, y, z=None: tuple(reversed(coords.to_wgs84(float(x), float(y)))), local_geometry)
    return mapping(wgs84_geom)


def _shoreline_measure_geometry(local_geometry: Any) -> Any:
    if local_geometry is None:
        return None
    if getattr(local_geometry, "geom_type", "") in {"Polygon", "MultiPolygon"}:
        return local_geometry.boundary
    return local_geometry


def _precision_geometry(local_geometry: Any) -> Any:
    if local_geometry is None:
        return None
    if shapely is not None and hasattr(shapely, "set_precision"):
        try:
            return shapely.set_precision(local_geometry, GEOMETRY_PRECISION_GRID_M)
        except Exception:
            return local_geometry
    return local_geometry


def _geometry_extent_m(local_geometry: Any) -> float:
    if local_geometry is None or getattr(local_geometry, "is_empty", True):
        return 0.0
    minx, miny, maxx, maxy = local_geometry.bounds
    return max(abs(float(minx)), abs(float(miny)), abs(float(maxx)), abs(float(maxy)))


def _buffer_point(x: float, y: float, radius_m: float) -> Any:
    return Point(x, y).buffer(max(0.0, radius_m), quad_segs=GEOMETRY_BUFFER_RESOLUTION)


def _line_intersection_length_with_circle(line_geometry: Any, center_x: float, center_y: float, radius_m: float) -> float:
    if Point is None or line_geometry is None or radius_m <= 0:
        return 0.0

    def segment_length_inside_circle(p0: tuple[float, float], p1: tuple[float, float]) -> float:
        dx = p1[0] - p0[0]
        dy = p1[1] - p0[1]
        segment_length = math.hypot(dx, dy)
        if segment_length <= 1.0e-12:
            return 0.0
        fx = p0[0] - center_x
        fy = p0[1] - center_y
        a = dx * dx + dy * dy
        b = 2.0 * (fx * dx + fy * dy)
        c = fx * fx + fy * fy - radius_m * radius_m
        breakpoints = [0.0, 1.0]
        discriminant = b * b - 4.0 * a * c
        if discriminant >= -1.0e-9:
            root_term = math.sqrt(max(0.0, discriminant))
            for root in ((-b - root_term) / (2.0 * a), (-b + root_term) / (2.0 * a)):
                if 0.0 < root < 1.0:
                    breakpoints.append(root)
        breakpoints = sorted(set(round(point, 15) for point in breakpoints))
        inside_length = 0.0
        for lo, hi in zip(breakpoints, breakpoints[1:]):
            if hi <= lo:
                continue
            mid = 0.5 * (lo + hi)
            mx = p0[0] + mid * dx
            my = p0[1] + mid * dy
            if (mx - center_x) ** 2 + (my - center_y) ** 2 <= radius_m * radius_m + 1.0e-9:
                inside_length += (hi - lo) * segment_length
        return inside_length

    def line_length(geometry: Any) -> float:
        geom_type = getattr(geometry, "geom_type", "")
        if geom_type == "LineString":
            coords = list(geometry.coords)
            return sum(segment_length_inside_circle(tuple(coords[index]), tuple(coords[index + 1])) for index in range(len(coords) - 1))
        if geom_type == "LinearRing":
            coords = list(geometry.coords)
            return sum(segment_length_inside_circle(tuple(coords[index]), tuple(coords[index + 1])) for index in range(len(coords) - 1))
        if geom_type in {"MultiLineString", "GeometryCollection"}:
            return sum(line_length(part) for part in getattr(geometry, "geoms", []))
        if geom_type in {"Polygon", "MultiPolygon"}:
            return line_length(geometry.boundary)
        return 0.0

    length = line_length(line_geometry)
    if length > 0.0 or getattr(line_geometry, "geom_type", "") in {"LineString", "LinearRing", "MultiLineString", "Polygon", "MultiPolygon", "GeometryCollection"}:
        return float(length)
    footprint = _buffer_point(center_x, center_y, radius_m)
    return float(line_geometry.intersection(footprint).length)


def _line_intersection_feature(
    line_geometry: Any,
    center_x: float,
    center_y: float,
    radius_m: float,
    coords: LocalCoordinateSystem,
    properties: dict[str, Any],
) -> dict[str, Any] | None:
    if Point is None or line_geometry is None or radius_m <= 0:
        return None
    footprint = _buffer_point(center_x, center_y, radius_m)
    intersection = line_geometry.intersection(footprint)
    if intersection.is_empty or float(intersection.length) <= 1e-9:
        return None
    nearest = line_geometry.interpolate(line_geometry.project(Point(center_x, center_y)))
    contact_lat, contact_lon = coords.to_wgs84(float(nearest.x), float(nearest.y))
    center_lat, center_lon = coords.to_wgs84(center_x, center_y)
    enriched = dict(properties)
    enriched.update(
        {
            "event_center_latitude": center_lat,
            "event_center_longitude": center_lon,
            "contact_latitude": contact_lat,
            "contact_longitude": contact_lon,
            "affected_shoreline_length_m": float(intersection.length),
            "geometry_method": "projected_slick_footprint_shoreline_intersection",
        }
    )
    return {"type": "Feature", "properties": _safe_round(enriched), "geometry": _wgs84_mapping(intersection, coords)}


def _circle_polygon_geojson_projected(center_x: float, center_y: float, radius_m: float, coords: LocalCoordinateSystem, *, steps: int = 96) -> dict[str, Any]:
    if Point is None:
        return _circle_polygon_geojson(center_x, center_y, radius_m, coords.ref_lat, coords.ref_lon, steps=steps)
    return _wgs84_mapping(Point(center_x, center_y).buffer(max(radius_m, 0.0), quad_segs=max(8, steps // 4)), coords)


def _diffusion_quantile_radius_m(diffusivity_m2_s: float, age_s: float, quantile: float = CONTACT_DIFFUSION_QUANTILE) -> float:
    if diffusivity_m2_s <= 0.0 or age_s <= 0.0:
        return 0.0
    if not 0.0 < quantile < 1.0:
        raise ValueError("quantile must be between zero and one.")
    return math.sqrt(-4.0 * diffusivity_m2_s * age_s * math.log(1.0 - quantile))


def _batch_contact_radius_m(
    batch: dict[str, Any],
    *,
    time_s: float,
    density_kg_m3: float,
    slick_thickness_m: float,
    diffusion_enabled: bool,
    diffusivity_m2_s: float,
    mass_key: str = "surface_mass_kg",
) -> tuple[float, float, float]:
    mass_kg = max(0.0, float(batch.get(mass_key, batch.get("surface_mass_kg", 0.0)) or 0.0))
    if time_s + 1.0e-9 < float(batch["release_time_s"]):
        return 0.0, 0.0, 0.0
    if mass_kg <= SURFACE_SLICK_MASS_EPSILON_KG:
        return 0.0, 0.0, 0.0
    physical_area_m2 = (mass_kg / density_kg_m3) / slick_thickness_m
    physical_radius_m = math.sqrt(max(0.0, physical_area_m2) / math.pi)
    age_s = max(0.0, time_s - float(batch["release_time_s"]))
    diffusion_radius_m = _diffusion_quantile_radius_m(diffusivity_m2_s, age_s) if diffusion_enabled else 0.0
    return physical_radius_m + diffusion_radius_m, physical_radius_m, diffusion_radius_m


@dataclass(frozen=True)
class DistributedPhysicalFootprint:
    geometry: Any
    target_area_m2: float
    union_area_m2: float
    area_error_percent: float
    radius_scale_factor: float
    component_count: int
    batch_records: list[dict[str, Any]]


def _rows_non_overlapping_by_radius(rows: list[dict[str, Any]], radius_key: str, *, scale: float = 1.0) -> bool:
    intervals: list[tuple[float, float, float, float]] = []
    for row in rows:
        radius = max(0.0, float(row.get(radius_key) or 0.0) * scale)
        if radius <= 0.0:
            continue
        x = float(row.get("x") or 0.0)
        y = float(row.get("y") or 0.0)
        intervals.append((x, y, radius, x - radius))
    active: list[tuple[float, float, float]] = []
    for x, y, radius, min_x in sorted(intervals, key=lambda item: item[3]):
        active = [item for item in active if item[0] + item[2] >= min_x - 1.0e-9]
        for other_x, other_y, other_radius in active:
            if math.hypot(x - other_x, y - other_y) < radius + other_radius - 1.0e-9:
                return False
        active.append((x, y, radius))
    return True


def _combine_footprint_geometries(footprints: list[dict[str, Any]], geometry_key: str, radius_key: str) -> Any | None:
    geometries = [row.get(geometry_key) for row in footprints if row.get(geometry_key) is not None]
    if not geometries:
        return None
    if len(geometries) == 1:
        return geometries[0]
    if MultiPolygon is not None and _rows_non_overlapping_by_radius(footprints, radius_key):
        return MultiPolygon(geometries)
    return unary_union(geometries) if unary_union is not None else GeometryCollection(geometries)


def _distributed_physical_footprints(base_rows: list[dict[str, Any]], target_area_m2: float) -> DistributedPhysicalFootprint | None:
    if Point is None or unary_union is None or not base_rows or target_area_m2 <= 0.0:
        return None

    active_rows = [row for row in base_rows if float(row.get("base_physical_radius_m") or 0.0) > 0.0]
    if not active_rows:
        return None

    def records_for(scale: float) -> list[dict[str, Any]]:
        records: list[dict[str, Any]] = []
        for row in base_rows:
            scaled_radius = float(row.get("base_physical_radius_m") or 0.0) * scale
            records.append(
                {
                    "batch_index": row.get("batch_index"),
                    "batch_id": row.get("batch", {}).get("batch_id") if isinstance(row.get("batch"), dict) else None,
                    "x_m": row.get("x"),
                    "y_m": row.get("y"),
                    "surface_mass_kg": row.get("surface_mass_kg"),
                    "base_physical_radius_m": row.get("base_physical_radius_m"),
                    "distributed_physical_radius_m": scaled_radius,
                }
            )
        return records

    if len(active_rows) == 1:
        row = active_rows[0]
        base_radius = float(row["base_physical_radius_m"])
        target_radius = math.sqrt(target_area_m2 / math.pi)
        scale = target_radius / base_radius if base_radius > 0.0 else 1.0
        geometry = _buffer_point(float(row["x"]), float(row["y"]), target_radius)
        union_area = float(geometry.area)
        if union_area > 0.0:
            correction = math.sqrt(target_area_m2 / union_area)
            if abs(correction - 1.0) > 1.0e-12:
                target_radius *= correction
                scale *= correction
                geometry = _buffer_point(float(row["x"]), float(row["y"]), target_radius)
                union_area = float(geometry.area)
        return DistributedPhysicalFootprint(
            geometry=geometry,
            target_area_m2=target_area_m2,
            union_area_m2=union_area,
            area_error_percent=((union_area - target_area_m2) / target_area_m2 * 100.0) if target_area_m2 else 0.0,
            radius_scale_factor=scale,
            component_count=1,
            batch_records=records_for(scale),
        )

    first_x = float(active_rows[0]["x"])
    first_y = float(active_rows[0]["y"])
    if all(math.hypot(float(row["x"]) - first_x, float(row["y"]) - first_y) <= 1.0e-9 for row in active_rows):
        largest_base_radius = max(float(row["base_physical_radius_m"]) for row in active_rows)
        target_radius = math.sqrt(target_area_m2 / math.pi)
        scale = target_radius / largest_base_radius if largest_base_radius > 0.0 else 1.0
        geometry = _buffer_point(first_x, first_y, target_radius)
        union_area = float(geometry.area)
        if union_area > 0.0:
            correction = math.sqrt(target_area_m2 / union_area)
            if abs(correction - 1.0) > 1.0e-12:
                target_radius *= correction
                scale *= correction
                geometry = _buffer_point(first_x, first_y, target_radius)
                union_area = float(geometry.area)
        return DistributedPhysicalFootprint(
            geometry=geometry,
            target_area_m2=target_area_m2,
            union_area_m2=union_area,
            area_error_percent=((union_area - target_area_m2) / target_area_m2 * 100.0) if target_area_m2 else 0.0,
            radius_scale_factor=scale,
            component_count=1,
            batch_records=records_for(scale),
        )

    def build(scale: float) -> Any:
        return unary_union(
            [
                _buffer_point(float(row["x"]), float(row["y"]), float(row["base_physical_radius_m"]) * scale)
                for row in active_rows
            ]
        )

    def build_disjoint(scale: float) -> Any:
        polygons = [
            _buffer_point(float(row["x"]), float(row["y"]), float(row["base_physical_radius_m"]) * scale)
            for row in active_rows
        ]
        if MultiPolygon is not None and len(polygons) > 1:
            return MultiPolygon(polygons)
        return polygons[0] if polygons else GeometryCollection()

    def non_overlapping_at(scale: float) -> bool:
        return _rows_non_overlapping_by_radius(active_rows, "base_physical_radius_m", scale=scale)

    if non_overlapping_at(1.0):
        base_geometry = build_disjoint(1.0)
        base_area = float(base_geometry.area)
        scale = math.sqrt(target_area_m2 / base_area) if base_area > 0.0 else 1.0
        if non_overlapping_at(scale):
            geometry = build_disjoint(scale)
            union_area = float(geometry.area)
            return DistributedPhysicalFootprint(
                geometry=geometry,
                target_area_m2=target_area_m2,
                union_area_m2=union_area,
                area_error_percent=((union_area - target_area_m2) / target_area_m2 * 100.0) if target_area_m2 else 0.0,
                radius_scale_factor=scale,
                component_count=len(active_rows),
                batch_records=records_for(scale),
            )

    low = 0.0
    high = 1.0
    high_geometry = build(high)
    while float(high_geometry.area) < target_area_m2 and high < 1.0e6:
        low = high
        high *= 2.0
        high_geometry = build(high)

    geometry = high_geometry
    scale = high
    for _ in range(50):
        mid = 0.5 * (low + high)
        candidate = build(mid)
        if float(candidate.area) >= target_area_m2:
            scale = mid
            geometry = candidate
            high = mid
        else:
            low = mid

    union_area = float(geometry.area)
    area_error_percent = ((union_area - target_area_m2) / target_area_m2 * 100.0) if target_area_m2 else 0.0
    return DistributedPhysicalFootprint(
        geometry=geometry,
        target_area_m2=target_area_m2,
        union_area_m2=union_area,
        area_error_percent=area_error_percent,
        radius_scale_factor=scale,
        component_count=len(getattr(geometry, "geoms", [geometry])),
        batch_records=records_for(scale),
    )


def _build_batch_contact_footprints(
    batches: list[dict[str, Any]],
    *,
    time_s: float,
    density_kg_m3: float,
    slick_thickness_m: float,
    diffusion_enabled: bool,
    diffusivity_m2_s: float,
    x_key: str = "x",
    y_key: str = "y",
    mass_key: str = "surface_mass_kg",
) -> list[dict[str, Any]]:
    if Point is None:
        return []
    base_rows: list[dict[str, Any]] = []
    target_area_m2 = 0.0
    for index, batch in enumerate(batches):
        contact_radius_m, physical_radius_m, diffusion_radius_m = _batch_contact_radius_m(
            batch,
            time_s=time_s,
            density_kg_m3=density_kg_m3,
            slick_thickness_m=slick_thickness_m,
            diffusion_enabled=diffusion_enabled,
            diffusivity_m2_s=diffusivity_m2_s,
            mass_key=mass_key,
        )
        if contact_radius_m <= 0.0:
            continue
        surface_mass_for_radius = max(0.0, float(batch.get(mass_key, batch.get("surface_mass_kg", 0.0)) or 0.0))
        target_area_m2 += (surface_mass_for_radius / density_kg_m3) / slick_thickness_m if density_kg_m3 > 0.0 and slick_thickness_m > 0.0 else 0.0
        x = float(batch.get(x_key, batch.get("x", 0.0)) or 0.0)
        y = float(batch.get(y_key, batch.get("y", 0.0)) or 0.0)
        base_rows.append(
            {
                "batch_index": index,
                "batch": batch,
                "x": x,
                "y": y,
                "time_s": time_s,
                "surface_mass_kg": surface_mass_for_radius,
                "base_physical_radius_m": physical_radius_m,
                "diffusion_radius_m": diffusion_radius_m,
            }
        )
    distributed = _distributed_physical_footprints(base_rows, target_area_m2)
    scale = distributed.radius_scale_factor if distributed is not None else 1.0
    footprints: list[dict[str, Any]] = []
    for row in base_rows:
        physical_radius_m = float(row["base_physical_radius_m"]) * scale
        diffusion_radius_m = float(row["diffusion_radius_m"])
        contact_radius_m = physical_radius_m + diffusion_radius_m
        x = float(row["x"])
        y = float(row["y"])
        batch = row.get("batch") if isinstance(row.get("batch"), dict) else {}
        stranded_mass_for_transfer = max(0.0, float(batch.get("stranded_mass_kg", 0.0) or 0.0)) if isinstance(batch, dict) else 0.0
        beaching_mass_for_radius = max(0.0, float(row.get("surface_mass_kg") or 0.0)) + stranded_mass_for_transfer
        beaching_base_radius_m = (
            math.sqrt(((beaching_mass_for_radius / density_kg_m3) / slick_thickness_m) / math.pi)
            if density_kg_m3 > 0.0 and slick_thickness_m > 0.0 and beaching_mass_for_radius > 0.0
            else 0.0
        )
        beaching_physical_radius_m = max(physical_radius_m, beaching_base_radius_m * scale)
        footprints.append(
            {
                **row,
                "geometry": _buffer_point(x, y, contact_radius_m),
                "physical_geometry": _buffer_point(x, y, physical_radius_m),
                "physical_radius_m": physical_radius_m,
                "beaching_physical_radius_m": beaching_physical_radius_m,
                "contact_radius_m": contact_radius_m,
                "distributed_physical_target_area_m2": target_area_m2,
                "distributed_physical_union_area_m2": distributed.union_area_m2 if distributed is not None else 0.0,
                "distributed_physical_area_error_percent": distributed.area_error_percent if distributed is not None else 0.0,
                "distributed_physical_radius_scale_factor": scale,
                "distributed_physical_component_count": distributed.component_count if distributed is not None else 0,
            }
        )
    return footprints


def _probability_geometry_step_record(*, time_s: float, time_h: float, footprints: list[dict[str, Any]]) -> dict[str, Any]:
    physical_rows: list[dict[str, Any]] = []
    possible_rows: list[dict[str, Any]] = []
    for row in footprints:
        batch = row.get("batch") if isinstance(row.get("batch"), dict) else {}
        base = {
            "batch_id": batch.get("batch_id"),
            "batch_index": row.get("batch_index"),
            "x_m": row.get("x"),
            "y_m": row.get("y"),
            "surface_mass_kg": row.get("surface_mass_kg"),
            "distributed_physical_radius_scale_factor": row.get("distributed_physical_radius_scale_factor"),
        }
        physical_radius_m = max(0.0, float(row.get("physical_radius_m") or 0.0))
        contact_radius_m = max(0.0, float(row.get("contact_radius_m") or 0.0))
        if physical_radius_m > 0.0:
            physical_rows.append(
                {
                    **base,
                    "radius_m": physical_radius_m,
                    "geometry_basis": "deterministic_distributed_physical_batch_footprint",
                    "distributed_physical_target_area_m2": row.get("distributed_physical_target_area_m2"),
                    "distributed_physical_union_area_m2": row.get("distributed_physical_union_area_m2"),
                    "distributed_physical_area_error_percent": row.get("distributed_physical_area_error_percent"),
                }
            )
        if contact_radius_m > 0.0:
            possible_rows.append(
                {
                    **base,
                    "radius_m": contact_radius_m,
                    "physical_radius_m": physical_radius_m,
                    "diffusion_radius_m": row.get("diffusion_radius_m"),
                    "geometry_basis": "deterministic_possible_contact_batch_envelope",
                }
            )
    return _safe_round(
        {
            "time_s": time_s,
            "time_h": time_h,
            "physical_footprints": physical_rows,
            "possible_contact_footprints": possible_rows,
        }
    )


def _swept_circle_footprint(
    *,
    start_xy: tuple[float, float],
    end_xy: tuple[float, float],
    start_radius_m: float,
    end_radius_m: float,
    start_fraction: float = 0.0,
    end_fraction: float = 1.0,
) -> Any:
    if Point is None or LineString is None:
        return None
    start_fraction = max(0.0, min(1.0, start_fraction))
    end_fraction = max(start_fraction, min(1.0, end_fraction))
    start = (
        start_xy[0] + start_fraction * (end_xy[0] - start_xy[0]),
        start_xy[1] + start_fraction * (end_xy[1] - start_xy[1]),
    )
    end = (
        start_xy[0] + end_fraction * (end_xy[0] - start_xy[0]),
        start_xy[1] + end_fraction * (end_xy[1] - start_xy[1]),
    )
    start_radius = max(0.0, start_radius_m + start_fraction * (end_radius_m - start_radius_m))
    end_radius = max(0.0, start_radius_m + end_fraction * (end_radius_m - start_radius_m))
    radius_m = max(start_radius, end_radius)
    if radius_m <= 0.0:
        return None
    if math.hypot(end[0] - start[0], end[1] - start[1]) <= 1.0e-12:
        return _buffer_point(end[0], end[1], radius_m)
    return LineString([start, end]).buffer(radius_m, quad_segs=GEOMETRY_BUFFER_RESOLUTION)


def _swept_batch_footprint(previous: dict[str, Any], current: dict[str, Any], *, radius_key: str = "contact_radius_m") -> Any:
    return _swept_circle_footprint(
        start_xy=(float(previous["x"]), float(previous["y"])),
        end_xy=(float(current["x"]), float(current["y"])),
        start_radius_m=float(previous[radius_key]),
        end_radius_m=float(current[radius_key]),
    )


def _interpolated_batch_geometry(
    *,
    start_xy: tuple[float, float],
    end_xy: tuple[float, float],
    start_radius_m: float,
    end_radius_m: float,
    fraction: float,
) -> Any:
    if Point is None:
        return None
    x = start_xy[0] + fraction * (end_xy[0] - start_xy[0])
    y = start_xy[1] + fraction * (end_xy[1] - start_xy[1])
    radius = max(0.0, start_radius_m + fraction * (end_radius_m - start_radius_m))
    return _buffer_point(x, y, radius)


def _interpolated_radius(start_radius_m: float, end_radius_m: float, fraction: float) -> float:
    return max(0.0, start_radius_m + max(0.0, min(1.0, fraction)) * (end_radius_m - start_radius_m))


def _first_contact_fraction(
    *,
    start_xy: tuple[float, float],
    end_xy: tuple[float, float],
    start_radius_m: float,
    end_radius_m: float,
    target_geometry: Any,
    samples: int = 80,
    iterations: int = 40,
) -> float | None:
    if target_geometry is None or Point is None:
        return None

    def intersects(fraction: float) -> bool:
        geometry = _interpolated_batch_geometry(
            start_xy=start_xy,
            end_xy=end_xy,
            start_radius_m=start_radius_m,
            end_radius_m=end_radius_m,
            fraction=fraction,
        )
        return bool(geometry is not None and geometry.intersects(target_geometry))

    if intersects(0.0):
        return 0.0
    previous_fraction = 0.0
    for sample in range(1, samples + 1):
        fraction = sample / samples
        if intersects(fraction):
            lo = previous_fraction
            hi = fraction
            for _ in range(iterations):
                mid = 0.5 * (lo + hi)
                if intersects(mid):
                    hi = mid
                else:
                    lo = mid
            return hi
        previous_fraction = fraction
    return None


@dataclass(frozen=True)
class ContactInterval:
    entry_fraction: float
    exit_fraction: float
    entry_time_s: float
    exit_time_s: float
    duration_s: float
    detection_method: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "entry_fraction": self.entry_fraction,
            "exit_fraction": self.exit_fraction,
            "entry_time_s": self.entry_time_s,
            "exit_time_s": self.exit_time_s,
            "entry_time_h": self.entry_time_s / 3600.0,
            "exit_time_h": self.exit_time_s / 3600.0,
            "duration_s": self.duration_s,
            "duration_h": self.duration_s / 3600.0,
            "detection_method": self.detection_method,
        }


def _contact_intervals(
    *,
    start_xy: tuple[float, float],
    end_xy: tuple[float, float],
    start_radius_m: float,
    end_radius_m: float,
    target_geometry: Any,
    start_time_s: float,
    end_time_s: float,
    iterations: int = 40,
    tolerance_s: float = 0.1,
) -> list[ContactInterval]:
    if target_geometry is None or Point is None or end_time_s <= start_time_s:
        return []
    duration_s = end_time_s - start_time_s
    if max(start_radius_m, end_radius_m) <= 0.0:
        return []

    if getattr(target_geometry, "geom_type", "") == "Point":
        target_x = float(target_geometry.x)
        target_y = float(target_geometry.y)
        dx = end_xy[0] - start_xy[0]
        dy = end_xy[1] - start_xy[1]
        dr = end_radius_m - start_radius_m
        wx = start_xy[0] - target_x
        wy = start_xy[1] - target_y
        a = dx * dx + dy * dy - dr * dr
        b = 2.0 * (wx * dx + wy * dy - start_radius_m * dr)
        c = wx * wx + wy * wy - start_radius_m * start_radius_m

        def value(fraction: float) -> float:
            return a * fraction * fraction + b * fraction + c

        breakpoints = [0.0, 1.0]
        if abs(a) <= 1.0e-12:
            if abs(b) > 1.0e-12:
                root = -c / b
                if 0.0 < root < 1.0:
                    breakpoints.append(root)
        else:
            discriminant = b * b - 4.0 * a * c
            if discriminant >= -1.0e-9:
                root_term = math.sqrt(max(0.0, discriminant))
                for root in ((-b - root_term) / (2.0 * a), (-b + root_term) / (2.0 * a)):
                    if 0.0 < root < 1.0:
                        breakpoints.append(root)
        breakpoints = sorted(set(round(point, 15) for point in breakpoints))
        intervals: list[ContactInterval] = []
        for lo, hi in zip(breakpoints, breakpoints[1:]):
            if hi <= lo:
                continue
            mid = 0.5 * (lo + hi)
            if value(mid) <= 1.0e-9:
                entry_time_s = start_time_s + lo * duration_s
                exit_time_s = start_time_s + hi * duration_s
                intervals.append(
                    ContactInterval(
                        entry_fraction=lo,
                        exit_fraction=hi,
                        entry_time_s=entry_time_s,
                        exit_time_s=exit_time_s,
                        duration_s=exit_time_s - entry_time_s,
                        detection_method="analytic_point_circle_entry_exit",
                    )
                )
        if not intervals and value(0.0) <= 1.0e-9 and value(1.0) <= 1.0e-9:
            intervals.append(
                ContactInterval(
                    entry_fraction=0.0,
                    exit_fraction=1.0,
                    entry_time_s=start_time_s,
                    exit_time_s=end_time_s,
                    duration_s=duration_s,
                    detection_method="analytic_point_circle_entry_exit",
                )
            )
        return intervals

    if math.hypot(end_xy[0] - start_xy[0], end_xy[1] - start_xy[1]) <= 1.0e-12:
        centre = Point(start_xy)
        target_distance_m = float(target_geometry.distance(centre))
        start_contact = start_radius_m >= target_distance_m
        end_contact = end_radius_m >= target_distance_m
        if start_contact and end_contact:
            return [
                ContactInterval(
                    entry_fraction=0.0,
                    exit_fraction=1.0,
                    entry_time_s=start_time_s,
                    exit_time_s=end_time_s,
                    duration_s=duration_s,
                    detection_method="stationary_radius_threshold",
                )
            ]
        radius_delta = end_radius_m - start_radius_m
        if abs(radius_delta) <= 1.0e-12:
            return []
        crossing_fraction = (target_distance_m - start_radius_m) / radius_delta
        if crossing_fraction < 0.0 or crossing_fraction > 1.0:
            return []
        crossing_fraction = max(0.0, min(1.0, crossing_fraction))
        crossing_time_s = start_time_s + crossing_fraction * duration_s
        if radius_delta > 0.0:
            return [
                ContactInterval(
                    entry_fraction=crossing_fraction,
                    exit_fraction=1.0,
                    entry_time_s=crossing_time_s,
                    exit_time_s=end_time_s,
                    duration_s=end_time_s - crossing_time_s,
                    detection_method="stationary_radius_threshold",
                )
            ]
        return [
            ContactInterval(
                entry_fraction=0.0,
                exit_fraction=crossing_fraction,
                entry_time_s=start_time_s,
                exit_time_s=crossing_time_s,
                duration_s=crossing_time_s - start_time_s,
                detection_method="stationary_radius_threshold",
            )
        ]

    def centre_at(fraction: float) -> tuple[float, float]:
        fraction = min(1.0, max(0.0, fraction))
        return (
            start_xy[0] + fraction * (end_xy[0] - start_xy[0]),
            start_xy[1] + fraction * (end_xy[1] - start_xy[1]),
        )

    def broad_phase(lo: float, hi: float) -> bool:
        if LineString is None:
            return True
        start = centre_at(lo)
        end = centre_at(hi)
        radius_m = max(_interpolated_radius(start_radius_m, end_radius_m, lo), _interpolated_radius(start_radius_m, end_radius_m, hi))
        if math.hypot(end[0] - start[0], end[1] - start[1]) <= 1.0e-12:
            distance_m = float(target_geometry.distance(Point(start)))
        else:
            distance_m = float(target_geometry.distance(LineString([start, end])))
        return distance_m <= radius_m + 1.0e-9

    def intersects(fraction: float) -> bool:
        centre = centre_at(fraction)
        radius = _interpolated_radius(start_radius_m, end_radius_m, fraction)
        return float(target_geometry.distance(Point(centre))) <= radius + 1.0e-9

    def transition_fraction(lo: float, hi: float, want_contact: bool) -> float:
        for _ in range(iterations):
            mid = 0.5 * (lo + hi)
            if intersects(mid) == want_contact:
                hi = mid
            else:
                lo = mid
        return hi

    def buffer_candidate_intervals() -> list[tuple[float, float]]:
        if LineString is None:
            return []
        path_line = LineString([start_xy, end_xy])
        path_length_m = float(path_line.length)
        if path_length_m <= 1.0e-12:
            return []
        try:
            buffered = target_geometry.buffer(max(start_radius_m, end_radius_m), quad_segs=GEOMETRY_BUFFER_RESOLUTION)
            intersection = path_line.intersection(buffered)
        except Exception:
            return []

        intervals: list[tuple[float, float]] = []

        def collect(geometry: Any) -> None:
            if geometry is None or getattr(geometry, "is_empty", False):
                return
            geom_type = getattr(geometry, "geom_type", "")
            if geom_type in {"GeometryCollection", "MultiLineString"}:
                for part in getattr(geometry, "geoms", []):
                    collect(part)
                return
            if geom_type in {"Point", "MultiPoint"}:
                return
            if geom_type in {"LineString", "LinearRing"}:
                fractions = []
                for x, y, *_ in getattr(geometry, "coords", []):
                    fractions.append(float(path_line.project(Point(float(x), float(y)))) / path_length_m)
                if fractions:
                    lo = max(0.0, min(fractions))
                    hi = min(1.0, max(fractions))
                    if (hi - lo) * duration_s > 1.0e-9:
                        margin = max(1.0e-9, 2.0 * tolerance_s / max(duration_s, tolerance_s))
                        intervals.append((max(0.0, lo - margin), min(1.0, hi + margin)))

        collect(intersection)
        return intervals

    candidate_leaves: list[tuple[float, float]] = []

    def collect_candidates(lo: float, hi: float, depth: int = 0) -> None:
        if hi <= lo or not broad_phase(lo, hi):
            return
        width_s = (hi - lo) * duration_s
        mid = 0.5 * (lo + hi)
        lo_contact = intersects(lo)
        mid_contact = intersects(mid)
        hi_contact = intersects(hi)
        if width_s <= tolerance_s or depth >= 32:
            candidate_leaves.append((lo, hi))
            return
        collect_candidates(lo, mid, depth + 1)
        collect_candidates(mid, hi, depth + 1)

    buffered_candidates = buffer_candidate_intervals()
    if buffered_candidates:
        candidate_leaves.extend(buffered_candidates)
    else:
        collect_candidates(0.0, 1.0)
    if not candidate_leaves:
        return []

    merged: list[tuple[float, float]] = []
    for lo, hi in sorted(candidate_leaves):
        if not merged or lo > merged[-1][1] + (tolerance_s / max(duration_s, tolerance_s)) * 1.01:
            merged.append((lo, hi))
        else:
            merged[-1] = (merged[-1][0], max(merged[-1][1], hi))

    def find_first_true(lo: float, hi: float, depth: int = 0) -> float | None:
        if not broad_phase(lo, hi):
            return None
        if intersects(lo):
            return lo
        if (hi - lo) * duration_s <= tolerance_s or depth >= 32:
            mid = 0.5 * (lo + hi)
            if intersects(mid):
                return mid
            if intersects(hi):
                return hi
            return lo if broad_phase(lo, hi) else None
        mid = 0.5 * (lo + hi)
        left = find_first_true(lo, mid, depth + 1)
        if left is not None:
            return left
        return find_first_true(mid, hi, depth + 1)

    def find_last_true(lo: float, hi: float, depth: int = 0) -> float | None:
        if not broad_phase(lo, hi):
            return None
        if intersects(hi):
            return hi
        if (hi - lo) * duration_s <= tolerance_s or depth >= 32:
            mid = 0.5 * (lo + hi)
            if intersects(mid):
                return mid
            if intersects(lo):
                return lo
            return hi if broad_phase(lo, hi) else None
        mid = 0.5 * (lo + hi)
        right = find_last_true(mid, hi, depth + 1)
        if right is not None:
            return right
        return find_last_true(lo, mid, depth + 1)

    intervals: list[ContactInterval] = []
    for lo, hi in merged:
        first_true = find_first_true(lo, hi)
        last_true = find_last_true(lo, hi)
        if first_true is None or last_true is None or last_true < first_true:
            continue
        entry_fraction = first_true
        exit_fraction = last_true
        if lo < first_true and not intersects(lo):
            entry_fraction = transition_fraction(lo, first_true, True)
        if last_true < hi and not intersects(hi):
            exit_fraction = transition_fraction(last_true, hi, False)
        entry_time_s = start_time_s + entry_fraction * duration_s
        exit_time_s = start_time_s + exit_fraction * duration_s
        if exit_time_s > entry_time_s:
            intervals.append(
                ContactInterval(
                    entry_fraction=entry_fraction,
                    exit_fraction=exit_fraction,
                    entry_time_s=entry_time_s,
                    exit_time_s=exit_time_s,
                    duration_s=exit_time_s - entry_time_s,
                    detection_method="adaptive_geometry_entry_exit",
                )
            )
    return intervals


def _integrate_contact_fraction_hours(
    *,
    start_xy: tuple[float, float],
    end_xy: tuple[float, float],
    start_radius_m: float,
    end_radius_m: float,
    target_geometry: Any,
    interval: ContactInterval,
    total_step_duration_s: float,
    absolute_tolerance_h: float = 1.0e-10,
    relative_tolerance: float = 1.0e-7,
) -> tuple[float, float, float]:
    if target_geometry is None or total_step_duration_s <= 0.0:
        return 0.0, 0.0, 0.0

    def fraction_at(fraction: float) -> tuple[float, float]:
        radius = _interpolated_radius(start_radius_m, end_radius_m, fraction)
        if radius <= 0.0:
            return 0.0, 0.0
        geometry = _interpolated_batch_geometry(
            start_xy=start_xy,
            end_xy=end_xy,
            start_radius_m=start_radius_m,
            end_radius_m=end_radius_m,
            fraction=fraction,
        )
        if geometry is None:
            return 0.0, 0.0
        if getattr(target_geometry, "geom_type", "") in {"LineString", "LinearRing", "MultiLineString", "Polygon", "MultiPolygon", "GeometryCollection"}:
            x = start_xy[0] + fraction * (end_xy[0] - start_xy[0])
            y = start_xy[1] + fraction * (end_xy[1] - start_xy[1])
            length_m = _line_intersection_length_with_circle(target_geometry, x, y, radius)
        else:
            intersection = target_geometry.intersection(geometry)
            length_m = 0.0 if intersection.is_empty else float(intersection.length)
        circumference = max(2.0 * math.pi * radius, 1.0)
        return min(1.0, max(0.0, length_m / circumference)), length_m

    def simpson(lo: float, hi: float, f_lo: float, f_mid: float, f_hi: float) -> float:
        width_h = (hi - lo) * total_step_duration_s / 3600.0
        return width_h * (f_lo + 4.0 * f_mid + f_hi) / 6.0

    def integrate_fraction(lo: float, hi: float, f_lo: float, f_mid: float, f_hi: float, whole: float | None = None, depth: int = 0) -> float:
        whole_value = simpson(lo, hi, f_lo, f_mid, f_hi) if whole is None else whole
        mid = 0.5 * (lo + hi)
        left_mid = 0.5 * (lo + mid)
        right_mid = 0.5 * (mid + hi)
        f_left_mid, _ = fraction_at(left_mid)
        f_right_mid, _ = fraction_at(right_mid)
        left = simpson(lo, mid, f_lo, f_left_mid, f_mid)
        right = simpson(mid, hi, f_mid, f_right_mid, f_hi)
        split = left + right
        if depth >= 30 or abs(split - whole_value) <= absolute_tolerance_h + relative_tolerance * max(abs(split), abs(whole_value), 1.0e-12):
            return split
        return integrate_fraction(lo, mid, f_lo, f_left_mid, f_mid, left, depth + 1) + integrate_fraction(mid, hi, f_mid, f_right_mid, f_hi, right, depth + 1)

    lo = max(0.0, min(1.0, interval.entry_fraction))
    hi = max(lo, min(1.0, interval.exit_fraction))
    if hi <= lo:
        return 0.0, 0.0, 0.0
    mid = 0.5 * (lo + hi)
    f_lo, length_lo = fraction_at(lo)
    f_mid, length_mid = fraction_at(mid)
    f_hi, length_hi = fraction_at(hi)
    integral_h = integrate_fraction(lo, hi, f_lo, f_mid, f_hi)
    max_fraction = max(f_lo, f_mid, f_hi)
    max_length = max(length_lo, length_mid, length_hi)
    return integral_h, max_fraction, max_length


def _minimum_swept_edge_distance(
    *,
    start_xy: tuple[float, float],
    end_xy: tuple[float, float],
    start_radius_m: float,
    end_radius_m: float,
    target_geometry: Any,
    samples: int = 32,
    iterations: int = 40,
) -> tuple[float, float]:
    if target_geometry is None or Point is None:
        return math.inf, 0.0

    if getattr(target_geometry, "geom_type", "") == "Point":
        target_x = float(target_geometry.x)
        target_y = float(target_geometry.y)

        def point_distance_at(fraction: float) -> float:
            fraction = max(0.0, min(1.0, fraction))
            x = start_xy[0] + fraction * (end_xy[0] - start_xy[0])
            y = start_xy[1] + fraction * (end_xy[1] - start_xy[1])
            radius = _interpolated_radius(start_radius_m, end_radius_m, fraction)
            return max(0.0, math.hypot(x - target_x, y - target_y) - radius)

        dx = end_xy[0] - start_xy[0]
        dy = end_xy[1] - start_xy[1]
        path_length_squared = dx * dx + dy * dy
        if path_length_squared <= 1.0e-18:
            return point_distance_at(0.0), 0.0
        projection = ((target_x - start_xy[0]) * dx + (target_y - start_xy[1]) * dy) / path_length_squared
        candidate_fractions = {0.0, 1.0, max(0.0, min(1.0, projection))}
        best_fraction = min(candidate_fractions, key=point_distance_at)
        step = min(1.0, max(1.0 / max(samples, 1), 10.0 / max(math.sqrt(path_length_squared), 10.0)))
        lo = max(0.0, best_fraction - step)
        hi = min(1.0, best_fraction + step)
        for _ in range(iterations):
            left = lo + (hi - lo) / 3.0
            right = hi - (hi - lo) / 3.0
            if point_distance_at(left) <= point_distance_at(right):
                hi = right
            else:
                lo = left
        fraction = 0.5 * (lo + hi)
        return point_distance_at(fraction), fraction

    def distance_at(fraction: float) -> float:
        fraction = max(0.0, min(1.0, fraction))
        x = start_xy[0] + fraction * (end_xy[0] - start_xy[0])
        y = start_xy[1] + fraction * (end_xy[1] - start_xy[1])
        radius = _interpolated_radius(start_radius_m, end_radius_m, fraction)
        return max(0.0, float(target_geometry.distance(Point(x, y))) - radius)

    path_length_m = math.hypot(end_xy[0] - start_xy[0], end_xy[1] - start_xy[1])
    if path_length_m <= 1.0e-12 or LineString is None:
        return distance_at(0.0), 0.0

    path_line = LineString([start_xy, end_xy])
    simple_line_seed_mode = False
    if getattr(target_geometry, "geom_type", "") == "LineString":
        try:
            simple_line_seed_mode = len(list(target_geometry.coords)) == 2
        except Exception:
            simple_line_seed_mode = False

    def geometry_parts(geometry: Any) -> list[Any]:
        if geometry is None or getattr(geometry, "is_empty", False):
            return []
        geom_type = getattr(geometry, "geom_type", "")
        if geom_type in {"GeometryCollection", "MultiPoint", "MultiLineString", "MultiPolygon"}:
            parts: list[Any] = []
            for part in getattr(geometry, "geoms", []):
                parts.extend(geometry_parts(part))
            return parts
        if geom_type == "Polygon":
            return [geometry, geometry.boundary]
        return [geometry]

    def projected_fraction(point: Any) -> float | None:
        if point is None or getattr(point, "is_empty", False):
            return None
        try:
            projected_m = float(path_line.project(point))
        except Exception:
            return None
        return max(0.0, min(1.0, projected_m / path_length_m))

    sample_count = 0 if simple_line_seed_mode else max(samples, min(4096, int(math.ceil(path_length_m / 250.0)) + 1))
    candidate_fractions: set[float] = {0.0, 1.0}
    if sample_count > 0:
        for index in range(sample_count + 1):
            candidate_fractions.add(index / sample_count)

    if nearest_points is not None:
        for part in geometry_parts(target_geometry):
            try:
                path_point, _ = nearest_points(path_line, part)
            except Exception:
                continue
            fraction = projected_fraction(path_point)
            if fraction is not None:
                candidate_fractions.add(fraction)

    # Add projected vertices as additional seeds for non-convex and multipart geometries.
    for part in geometry_parts(target_geometry):
        coords_to_check: list[tuple[float, float]] = []
        geom_type = getattr(part, "geom_type", "")
        if geom_type == "Point":
            coords_to_check.append((float(part.x), float(part.y)))
        elif geom_type in {"LineString", "LinearRing"}:
            coords_to_check.extend((float(x), float(y)) for x, y, *_ in getattr(part, "coords", []))
        elif geom_type == "Polygon":
            coords_to_check.extend((float(x), float(y)) for x, y, *_ in getattr(part.exterior, "coords", []))
            for ring in getattr(part, "interiors", []):
                coords_to_check.extend((float(x), float(y)) for x, y, *_ in getattr(ring, "coords", []))
        for x, y in coords_to_check:
            fraction = projected_fraction(Point(x, y))
            if fraction is not None:
                candidate_fractions.add(fraction)

    base_step = 1.0 / max(sample_count, 1)
    radius_window = min(0.25, max(base_step, 10.0 / max(path_length_m, 10.0)))
    best_fraction = 0.0
    best_distance = math.inf

    def refine_around(seed: float) -> tuple[float, float]:
        lo = max(0.0, seed - radius_window)
        hi = min(1.0, seed + radius_window)
        for _ in range(iterations):
            left = lo + (hi - lo) / 3.0
            right = hi - (hi - lo) / 3.0
            if distance_at(left) <= distance_at(right):
                hi = right
            else:
                lo = left
        fraction = 0.5 * (lo + hi)
        return distance_at(fraction), fraction

    ranked_candidates = sorted((distance_at(seed), seed) for seed in candidate_fractions)
    for candidate_distance, seed in ranked_candidates:
        if candidate_distance < best_distance:
            best_distance = candidate_distance
            best_fraction = seed

    for _, seed in ranked_candidates[: min(24, len(ranked_candidates))]:
        refined_distance, refined_fraction = refine_around(seed)
        if refined_distance < best_distance:
            best_distance = refined_distance
            best_fraction = refined_fraction

    return best_distance, best_fraction


def _merge_time_intervals(intervals: list[tuple[float, float]]) -> list[tuple[float, float]]:
    cleaned = sorted((float(start), float(end)) for start, end in intervals if end > start)
    if not cleaned:
        return []
    merged = [cleaned[0]]
    for start, end in cleaned[1:]:
        previous_start, previous_end = merged[-1]
        if start <= previous_end + 1.0e-6:
            merged[-1] = (previous_start, max(previous_end, end))
        else:
            merged.append((start, end))
    return merged


def _surface_presence_crossing_time_s(
    *,
    previous_time_s: float,
    current_time_s: float,
    previous_surface_mass_kg: float,
    current_surface_mass_kg: float,
    validated: dict[str, Any],
) -> float:
    if current_time_s <= previous_time_s:
        return previous_time_s
    if previous_surface_mass_kg <= SURFACE_SLICK_MASS_EPSILON_KG:
        return previous_time_s
    if current_surface_mass_kg > SURFACE_SLICK_MASS_EPSILON_KG:
        return current_time_s

    evaporation_curve = validated.get("evaporation_curve") or []
    volatile_fraction = float(validated.get("volatile_fraction") or 0.0)
    evaporation_rate_per_h = float(validated.get("evaporation_rate_per_h") or 0.0)
    natural_dispersion_rate_per_h = float(validated.get("natural_dispersion_rate_per_h") or 0.0)
    combined_first_order_rate_per_h = evaporation_rate_per_h + natural_dispersion_rate_per_h
    step_duration_h = (current_time_s - previous_time_s) / 3600.0
    if not evaporation_curve and volatile_fraction >= 1.0 - 1.0e-12 and combined_first_order_rate_per_h > 0.0:
        elapsed_h = math.log(previous_surface_mass_kg / SURFACE_SLICK_MASS_EPSILON_KG) / combined_first_order_rate_per_h
        if -1.0e-9 <= elapsed_h <= step_duration_h + 1.0e-9:
            return previous_time_s + max(0.0, min(step_duration_h, elapsed_h)) * 3600.0

    denominator = previous_surface_mass_kg - current_surface_mass_kg
    if abs(denominator) > 1.0e-18:
        fraction = (previous_surface_mass_kg - SURFACE_SLICK_MASS_EPSILON_KG) / denominator
        return previous_time_s + max(0.0, min(1.0, fraction)) * (current_time_s - previous_time_s)
    return previous_time_s


def _apply_empirical_shoreline_beaching(eligible: list[dict[str, Any]], *, rate_per_h: float, step_dt_h: float = 0.0) -> tuple[float, list[dict[str, Any]]]:
    """
    Apply an empirical screening-only shoreline stranding model.

    This is not a first-principles shoreline-oiling, retention,
    penetration, remobilisation, or substrate interaction model. The
    user-supplied rate coefficient represents an effective first-order
    transfer from the surface-oil mass associated with batches whose
    contact footprints intersect shoreline during this step.
    """
    if rate_per_h <= 0.0 or step_dt_h <= 0.0:
        return 0.0, []
    total_delta = 0.0
    ledger: list[dict[str, Any]] = []
    for row in eligible:
        batch = row["batch"]
        surface = max(0.0, float(batch["surface_mass_kg"]))
        if surface <= SURFACE_SLICK_MASS_EPSILON_KG:
            continue
        contact_fraction = min(1.0, max(0.0, float(row.get("contact_fraction") or 0.0)))
        contact_fraction_hours = max(0.0, float(row.get("contact_fraction_hours") or (contact_fraction * step_dt_h)))
        if contact_fraction <= 0.0 or contact_fraction_hours <= 0.0:
            continue
        contact_zone_mass = min(surface, surface * contact_fraction)
        transfer_fraction = 1.0 - math.exp(-rate_per_h * contact_fraction_hours)
        delta = min(contact_zone_mass, surface * transfer_fraction)
        if delta <= 0.0:
            continue
        volatile_transfer = float(batch["volatile_surface_mass_kg"]) * min(1.0, delta / max(surface, 1e-12))
        batch["surface_mass_kg"] = surface - delta
        batch["stranded_mass_kg"] = float(batch["stranded_mass_kg"]) + delta
        batch["volatile_surface_mass_kg"] = max(0.0, float(batch["volatile_surface_mass_kg"]) - volatile_transfer)
        total_delta += delta
        ledger.append(
            {
                "batch_release_time_s": batch["release_time_s"],
                "eligible_surface_mass_kg": surface,
                "contact_fraction": contact_fraction,
                "contact_fraction_hours": contact_fraction_hours,
                "contact_zone_mass_kg": contact_zone_mass,
                "stranded_delta_kg": delta,
                "beaching_rate_per_h": rate_per_h,
                "step_dt_h": step_dt_h,
                "confirmed_contact_duration_h": row.get("confirmed_contact_duration_h"),
                "contact_radius_m": row.get("contact_radius_m"),
                "intersection_length_m": row.get("intersection_length_m"),
                "batch_id": batch.get("batch_id"),
                "source_feature_ids": row.get("source_feature_ids"),
            }
        )
    return total_delta, ledger


def _tidal_displacement(validated: dict[str, Any], start_s: float, end_s: float) -> tuple[float, float]:
    if end_s <= start_s or not validated["tidal_current_enabled"] or float(validated["tidal_amplitude_m_s"]) <= 0.0:
        return 0.0, 0.0
    period_s = float(validated["tidal_period_h"]) * 3600.0
    if period_s <= 0.0:
        return 0.0, 0.0
    omega = 2.0 * math.pi / period_s
    phase = math.radians(float(validated["tidal_phase_deg"]))
    scalar_displacement = float(validated["tidal_amplitude_m_s"]) / omega * (
        math.cos(omega * start_s + phase) - math.cos(omega * end_s + phase)
    )
    axis_u, axis_v = vector_from_direction(1.0, float(validated["tidal_axis_direction_deg"]), "vector_to")
    return scalar_displacement * axis_u, scalar_displacement * axis_v


class OilSpillDispersionModule(CalculationModule):
    key = "oil-spill-dispersion"
    version = MODEL_VERSION
    title = "Oil Spill Dispersion / Marine Release Screening"
    warning = DISCLAIMER

    def input_schema(self) -> list[dict[str, Any]]:
        defaults = default_payload_dict()
        return [
            {"name": "project_name", "label": "Project name", "type": "text", "unit": None, "required": True, "default": defaults["project_name"], "help_text": "Client or project name used in reports."},
            {"name": "scenario_name", "label": "Scenario name", "type": "text", "unit": None, "required": True, "default": defaults["scenario_name"], "help_text": "Unique scenario label for this oil-spill run."},
            {"name": "calculation_purpose", "label": "Calculation purpose", "type": "select", "unit": None, "required": True, "default": defaults["calculation_purpose"], "options": ["preliminary_screening", "planning", "eia_support", "training", "comparison"], "help_text": "Screening context retained in exports."},
            {"name": "region_name", "label": "Region name", "type": "text", "unit": None, "required": False, "default": defaults["region_name"], "help_text": "Geographic region retained in exports."},
            {"name": "facility_name", "label": "Facility name", "type": "text", "unit": None, "required": False, "default": defaults["facility_name"], "help_text": "Offshore facility label shown on the local map."},
            {"name": "facility_latitude", "label": "Facility latitude", "type": "number", "unit": "deg", "required": False, "default": defaults["facility_latitude"], "help_text": "WGS84 latitude used to centre the local Gulf map."},
            {"name": "facility_longitude", "label": "Facility longitude", "type": "number", "unit": "deg", "required": False, "default": defaults["facility_longitude"], "help_text": "WGS84 longitude used to centre the local Gulf map."},
            {"name": "disclaimer_accepted", "label": "Screening disclaimer acknowledged", "type": "checkbox", "unit": None, "required": True, "default": defaults["disclaimer_accepted"], "help_text": "Required acknowledgement before running the preliminary screening model."},
            {"name": "spill_latitude", "label": "Spill latitude", "type": "number", "unit": "deg", "required": True, "default": defaults["spill_latitude"], "help_text": "WGS84 latitude."},
            {"name": "spill_longitude", "label": "Spill longitude", "type": "number", "unit": "deg", "required": True, "default": defaults["spill_longitude"], "help_text": "WGS84 longitude."},
            {"name": "water_depth_m", "label": "Water depth", "type": "number", "unit": "m", "required": True, "default": defaults["water_depth_m"], "help_text": "Positive screening water depth."},
            {"name": "release_type", "label": "Release type", "type": "select", "unit": None, "required": True, "default": defaults["release_type"], "options": ["instantaneous", "continuous_leak", "batch_discharge", "blowout"], "help_text": "Blowout is treated as a surface-equivalent release in Rev A."},
            {"name": "release_start_time", "label": "Release start time", "type": "text", "unit": None, "required": False, "default": defaults["release_start_time"], "help_text": "ISO timestamp retained for reporting."},
            {"name": "release_duration_h", "label": "Release duration", "type": "number", "unit": "h", "required": True, "default": defaults["release_duration_h"], "help_text": "Must not exceed the simulation duration."},
            {"name": "released_volume_m3", "label": "Released volume", "type": "number", "unit": "m3", "required": False, "default": defaults["released_volume_m3"], "help_text": "Used with oil density if released mass is blank."},
            {"name": "released_mass_kg", "label": "Released mass", "type": "number", "unit": "kg", "required": False, "default": defaults["released_mass_kg"], "help_text": "Overrides volume-derived mass when supplied."},
            {"name": "release_rate_volume_m3_h", "label": "Release rate volume", "type": "number", "unit": "m3/h", "required": False, "default": defaults["release_rate_volume_m3_h"], "help_text": "Optional for continuous release."},
            {"name": "release_rate_mass_kg_h", "label": "Release rate mass", "type": "number", "unit": "kg/h", "required": False, "default": defaults["release_rate_mass_kg_h"], "help_text": "Optional for continuous release."},
            {"name": "release_temperature_c", "label": "Release temperature", "type": "number", "unit": "deg C", "required": False, "default": defaults["release_temperature_c"], "help_text": "Reference release temperature retained in the audit trail."},
            {"name": "initial_slick_radius_m", "label": "Minimum display radius", "type": "number", "unit": "m", "required": False, "default": defaults["initial_slick_radius_m"], "help_text": "Legacy input key used only as a minimum plotting/display radius; it is not used as physical slick radius."},
            {"name": "oil_name", "label": "Oil name", "type": "text", "unit": None, "required": True, "default": defaults["oil_name"], "help_text": "Oil or product name."},
            {"name": "oil_category", "label": "Oil category", "type": "select", "unit": None, "required": True, "default": defaults["oil_category"], "options": ["condensate", "gasoline", "diesel", "light_crude", "medium_crude", "heavy_crude", "fuel_oil", "user_defined"], "help_text": "Template category only; coefficients remain user assumptions."},
            {"name": "oil_data_source", "label": "Oil data source", "type": "text", "unit": None, "required": False, "default": defaults["oil_data_source"], "help_text": "Source or reference for oil-property assumptions."},
            {"name": "oil_quality_rating", "label": "Oil data quality", "type": "select", "unit": None, "required": False, "default": defaults["oil_quality_rating"], "options": ["A", "B", "C", "D", "E"], "help_text": "Screening data quality flag."},
            {"name": "oil_density_kg_m3", "label": "Oil density", "type": "number", "unit": "kg/m3", "required": True, "default": defaults["oil_density_kg_m3"], "help_text": "Used for mass/volume conversion and slick volume."},
            {"name": "oil_density_reference_temperature_c", "label": "Density reference temperature", "type": "number", "unit": "deg C", "required": False, "default": defaults["oil_density_reference_temperature_c"], "help_text": "Temperature basis for density/API screening consistency check."},
            {"name": "api_gravity", "label": "API gravity", "type": "number", "unit": "deg API", "required": False, "default": defaults["api_gravity"], "help_text": "Cross-check against density; calculated if blank."},
            {"name": "kinematic_viscosity_cst", "label": "Kinematic viscosity", "type": "number", "unit": "cSt", "required": False, "default": defaults["kinematic_viscosity_cst"], "help_text": "At reference temperature."},
            {"name": "dynamic_viscosity_pa_s", "label": "Dynamic viscosity", "type": "number", "unit": "Pa.s", "required": False, "default": defaults["dynamic_viscosity_pa_s"], "help_text": "Optional cross-reference viscosity."},
            {"name": "viscosity_temperature_c", "label": "Viscosity temperature", "type": "number", "unit": "deg C", "required": False, "default": defaults["viscosity_temperature_c"], "help_text": "Temperature basis for viscosity."},
            {"name": "pour_point_c", "label": "Pour point", "type": "number", "unit": "deg C", "required": False, "default": defaults["pour_point_c"], "help_text": "Oil pour point retained as a screening note."},
            {"name": "evaporation_curve", "label": "Evaporation curve JSON", "type": "textarea", "unit": None, "required": False, "default": defaults["evaporation_curve"], "help_text": "List of {time_h, fraction}; must be monotonic."},
            {"name": "volatile_fraction", "label": "Volatile fraction", "type": "number", "unit": "-", "required": True, "default": defaults["volatile_fraction"], "help_text": "Upper bound for first-order evaporation fallback."},
            {"name": "evaporation_rate_per_h", "label": "Evaporation rate", "type": "number", "unit": "1/h", "required": True, "default": defaults["evaporation_rate_per_h"], "help_text": "Fallback only when no evaporation curve is supplied."},
            {"name": "natural_dispersion_rate_per_h", "label": "Natural dispersion rate", "type": "number", "unit": "1/h", "required": True, "default": defaults["natural_dispersion_rate_per_h"], "help_text": "First-order screening coefficient."},
            {"name": "max_water_fraction", "label": "Maximum water fraction", "type": "number", "unit": "-", "required": True, "default": defaults["max_water_fraction"], "help_text": "Upper bound for emulsion water uptake."},
            {"name": "emulsification_rate_per_h", "label": "Emulsification rate", "type": "number", "unit": "1/h", "required": True, "default": defaults["emulsification_rate_per_h"], "help_text": "Bounded first-order water uptake coefficient."},
            {"name": "wind_speed_m_s", "label": "Wind speed", "type": "number", "unit": "m/s", "required": True, "default": defaults["wind_speed_m_s"], "help_text": "Deterministic constant wind speed for the base run."},
            {"name": "wind_direction_deg", "label": "Wind direction", "type": "number", "unit": "deg", "required": True, "default": defaults["wind_direction_deg"], "help_text": "Direction in selected convention."},
            {"name": "wind_direction_convention", "label": "Wind direction convention", "type": "select", "unit": None, "required": True, "default": defaults["wind_direction_convention"], "options": ["meteorological_from", "vector_to"], "help_text": "Meteorological winds are entered as direction from."},
            {"name": "surface_current_speed_m_s", "label": "Surface current speed", "type": "number", "unit": "m/s", "required": True, "default": defaults["surface_current_speed_m_s"], "help_text": "Deterministic constant current speed for the base run; matched probability members may override this per record."},
            {"name": "surface_current_direction_deg", "label": "Surface current direction", "type": "number", "unit": "deg", "required": True, "default": defaults["surface_current_direction_deg"], "help_text": "Direction in selected convention."},
            {"name": "current_direction_convention", "label": "Current direction convention", "type": "select", "unit": None, "required": True, "default": defaults["current_direction_convention"], "options": ["oceanographic_to", "from"], "help_text": "Oceanographic/vector current direction flows to."},
            {"name": "tidal_current_enabled", "label": "Enable sinusoidal tide", "type": "checkbox", "unit": None, "required": False, "default": defaults["tidal_current_enabled"], "help_text": "Optional screening tide component."},
            {"name": "tidal_amplitude_m_s", "label": "Tidal amplitude", "type": "number", "unit": "m/s", "required": False, "default": defaults["tidal_amplitude_m_s"], "help_text": "Peak tide current for sinusoidal tide."},
            {"name": "tidal_period_h", "label": "Tidal period", "type": "number", "unit": "h", "required": False, "default": defaults["tidal_period_h"], "help_text": "Sinusoidal tide period."},
            {"name": "tidal_phase_deg", "label": "Tidal phase", "type": "number", "unit": "deg", "required": False, "default": defaults["tidal_phase_deg"], "help_text": "Phase offset for the sinusoidal tide."},
            {"name": "tidal_axis_direction_deg", "label": "Tidal axis direction", "type": "number", "unit": "deg", "required": False, "default": defaults["tidal_axis_direction_deg"], "help_text": "Positive tide axis direction."},
            {"name": "sea_temperature_c", "label": "Sea temperature", "type": "number", "unit": "deg C", "required": False, "default": defaults["sea_temperature_c"], "help_text": "Screening metocean reference value."},
            {"name": "air_temperature_c", "label": "Air temperature", "type": "number", "unit": "deg C", "required": False, "default": defaults["air_temperature_c"], "help_text": "Screening metocean reference value."},
            {"name": "significant_wave_height_m", "label": "Significant wave height", "type": "number", "unit": "m", "required": False, "default": defaults["significant_wave_height_m"], "help_text": "Screening sea-state reference value."},
            {"name": "sea_state", "label": "Sea state", "type": "text", "unit": None, "required": False, "default": defaults["sea_state"], "help_text": "Qualitative sea-state note."},
            {"name": "simulation_duration_h", "label": "Simulation duration", "type": "number", "unit": "h", "required": True, "default": defaults["simulation_duration_h"], "help_text": "Total simulation period."},
            {"name": "time_step_s", "label": "Time step", "type": "number", "unit": "s", "required": True, "default": defaults["time_step_s"], "help_text": "Internal time step."},
            {"name": "output_interval_s", "label": "Output interval", "type": "number", "unit": "s", "required": True, "default": defaults["output_interval_s"], "help_text": "Stored result interval."},
            {"name": "particle_count", "label": "Particle count", "type": "number", "unit": "count", "required": True, "default": defaults["particle_count"], "help_text": "Capped internally for browser-friendly output."},
            {"name": "random_seed", "label": "Random seed", "type": "number", "unit": None, "required": True, "default": defaults["random_seed"], "help_text": "Repeatability seed."},
            {"name": "diffusion_enabled", "label": "Enable diffusion", "type": "checkbox", "unit": None, "required": True, "default": defaults["diffusion_enabled"], "help_text": "Use random-walk horizontal diffusion."},
            {"name": "horizontal_diffusivity_m2_s", "label": "Horizontal diffusivity", "type": "number", "unit": "m2/s", "required": False, "default": defaults["horizontal_diffusivity_m2_s"], "help_text": "User/calibrated screening value."},
            {"name": "model_mode", "label": "Model mode", "type": "text", "unit": None, "required": False, "default": defaults["model_mode"], "help_text": "Audit label for the selected screening model mode."},
            {"name": "projection_mode", "label": "Projection mode", "type": "select", "unit": None, "required": False, "default": defaults["projection_mode"], "options": ["local_projected", "equirectangular"], "help_text": "Use local projected geometry for validation candidate runs; equirectangular is a bounded fallback."},
            {"name": "spreading_model", "label": "Spreading model", "type": "text", "unit": None, "required": False, "default": defaults["spreading_model"], "help_text": "Audit label for the slick extent method."},
            {"name": "wind_drift_factor", "label": "Wind drift factor", "type": "number", "unit": "-", "required": True, "default": defaults["wind_drift_factor"], "help_text": "Visible project assumption, not a universal constant."},
            {"name": "assumed_slick_thickness_m", "label": "Assumed slick thickness", "type": "number", "unit": "m", "required": True, "default": defaults["assumed_slick_thickness_m"], "help_text": "Used by thickness-area slick radius method."},
            {"name": "shoreline_enabled", "label": "Enable shoreline screening", "type": "checkbox", "unit": None, "required": False, "default": defaults["shoreline_enabled"], "help_text": "Use simplified GeoJSON shoreline checks."},
            {"name": "shoreline_geojson", "label": "Shoreline GeoJSON", "type": "textarea", "unit": None, "required": False, "default": defaults["shoreline_geojson"], "help_text": "FeatureCollection, Feature, or geometry."},
            {"name": "shoreline_beaching_enabled", "label": "Enable shoreline beaching", "type": "checkbox", "unit": None, "required": False, "default": defaults["shoreline_beaching_enabled"], "help_text": "Apply simplified stranding factor during contact."},
            {"name": "shoreline_beaching_rate_per_h", "label": "Beaching rate", "type": "number", "unit": "1/h", "required": False, "default": defaults["shoreline_beaching_rate_per_h"], "help_text": "Time-based shoreline stranding coefficient applied only during current shoreline contact."},
            {"name": "shoreline_beaching_factor_per_step", "label": "Legacy beaching factor", "type": "number", "unit": "-", "required": False, "default": defaults["shoreline_beaching_factor_per_step"], "help_text": "Deprecated compatibility field; converted to a time-based rate using the legacy 10-minute step basis."},
            {"name": "receptors_enabled", "label": "Enable receptor screening", "type": "checkbox", "unit": None, "required": False, "default": defaults["receptors_enabled"], "help_text": "Screen sensitive receptors."},
            {"name": "receptor_features", "label": "Receptor features JSON", "type": "textarea", "unit": None, "required": False, "default": defaults["receptor_features"], "help_text": "List of receptor objects with name, type, sensitivity, buffer_distance_m, and geometry."},
            {"name": "response_mobilisation_time_h", "label": "Response mobilisation time", "type": "number", "unit": "h", "required": True, "default": defaults["response_mobilisation_time_h"], "help_text": "Used in screening risk score and override rules."},
            {"name": "mass_balance_tolerance_percent", "label": "Mass-balance tolerance", "type": "number", "unit": "%", "required": False, "default": defaults["mass_balance_tolerance_percent"], "help_text": "Warning tolerance for recorded mass-balance residuals."},
            {"name": "assumptions_statement", "label": "Assumptions statement", "type": "textarea", "unit": None, "required": False, "default": defaults["assumptions_statement"], "help_text": "Stored in reports and audit output."},
            {"name": "wind_drift_basis", "label": "Wind drift basis", "type": "textarea", "unit": None, "required": False, "default": defaults["wind_drift_basis"], "help_text": "Basis note for wind drift."},
            {"name": "evaporation_basis", "label": "Evaporation basis", "type": "textarea", "unit": None, "required": False, "default": defaults["evaporation_basis"], "help_text": "Basis note for evaporation."},
            {"name": "natural_dispersion_basis", "label": "Natural dispersion basis", "type": "textarea", "unit": None, "required": False, "default": defaults["natural_dispersion_basis"], "help_text": "Basis note for natural dispersion."},
            {"name": "emulsification_basis", "label": "Emulsification basis", "type": "textarea", "unit": None, "required": False, "default": defaults["emulsification_basis"], "help_text": "Basis note for emulsion water uptake."},
            {"name": "probability_analysis", "label": "Metocean probability analysis JSON", "type": "textarea", "unit": None, "required": False, "default": defaults["probability_analysis"], "help_text": "Optional local/offline wind-only or matched wind-current probability analysis. Leave disabled for deterministic screening only."},
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        raw_payload = dict(payload or {})
        data = {**default_payload_dict(), **raw_payload}
        validated: dict[str, Any] = {}
        warnings: list[str] = []
        validated["original_input"] = deepcopy(raw_payload)

        validated["project_name"] = _as_text(data.get("project_name"), "Oil Spill Screening Project")
        validated["scenario_name"] = _as_text(data.get("scenario_name"), "Oil Spill Screening Case")
        validated["calculation_purpose"] = _as_text(data.get("calculation_purpose"), "preliminary_screening")
        validated["region_name"] = _as_text(data.get("region_name"), "")
        validated["facility_name"] = _as_text(data.get("facility_name"), "Example Offshore Facility")
        facility_lat = _as_float(data.get("facility_latitude"), "facility_latitude", minimum=-90.0, maximum=90.0, required=False)
        facility_lon = _as_float(data.get("facility_longitude"), "facility_longitude", minimum=-180.0, maximum=180.0, required=False)
        validated["disclaimer_accepted"] = _as_bool(data.get("disclaimer_accepted"))
        if not validated["disclaimer_accepted"]:
            raise ValidationError("The screening-only disclaimer must be acknowledged before running.")

        lat = _as_float(data.get("spill_latitude"), "spill_latitude", minimum=-90.0, maximum=90.0)
        lon = _as_float(data.get("spill_longitude"), "spill_longitude", minimum=-180.0, maximum=180.0)
        assert lat is not None and lon is not None
        validated["spill_latitude"] = lat
        validated["spill_longitude"] = lon
        validated["facility_latitude"] = facility_lat if facility_lat is not None else lat
        validated["facility_longitude"] = facility_lon if facility_lon is not None else lon
        validated["water_depth_m"] = _as_float(data.get("water_depth_m"), "water_depth_m", minimum=0.001)

        release_type = _as_text(data.get("release_type"), "instantaneous")
        if release_type not in {"instantaneous", "continuous_leak", "batch_discharge", "blowout"}:
            raise ValidationError("release_type must be instantaneous, continuous_leak, batch_discharge, or blowout.")
        validated["release_type"] = release_type
        release_duration_h = _as_float(data.get("release_duration_h"), "release_duration_h", minimum=0.0)
        assert release_duration_h is not None
        validated["release_duration_h"] = release_duration_h
        if release_type in {"continuous_leak", "blowout"} and release_duration_h <= 0.0:
            raise ValidationError(f"{release_type} requires release_duration_h > 0.")
        if release_type in {"instantaneous", "batch_discharge"}:
            validated["effective_release_duration_h"] = 0.0
            if release_duration_h > 0.0:
                warnings.append("release_duration_h is ignored for the selected instantaneous/batch release type; effective_release_duration_h is zero.")
        else:
            validated["effective_release_duration_h"] = release_duration_h
        validated["release_start_time"] = _as_text(data.get("release_start_time"), "")
        validated["release_temperature_c"] = _as_float(data.get("release_temperature_c"), "release_temperature_c", required=False)

        density = _as_float(data.get("oil_density_kg_m3"), "oil_density_kg_m3", minimum=100.0, maximum=1500.0)
        assert density is not None
        validated["oil_density_kg_m3"] = density
        validated["oil_density_reference_temperature_c"] = _as_float(
            data.get("oil_density_reference_temperature_c"),
            "oil_density_reference_temperature_c",
            required=False,
        )
        supplied_api = _as_float(data.get("api_gravity"), "api_gravity", minimum=-20.0, maximum=120.0, required=False)
        calculated_api = _api_gravity_from_density(density)
        validated["api_gravity"] = supplied_api if supplied_api is not None else calculated_api
        validated["calculated_api_gravity"] = calculated_api
        if supplied_api is not None and abs(supplied_api - calculated_api) > 5.0:
            warnings.append("Density/API gravity cross-check differs by more than 5 deg API.")

        supplied_mass = _as_float(data.get("released_mass_kg"), "released_mass_kg", minimum=0.0, required=False)
        supplied_volume = _as_float(data.get("released_volume_m3"), "released_volume_m3", minimum=0.0, required=False)
        release_rate_mass = _as_float(data.get("release_rate_mass_kg_h"), "release_rate_mass_kg_h", minimum=0.0, required=False)
        release_rate_volume = _as_float(data.get("release_rate_volume_m3_h"), "release_rate_volume_m3_h", minimum=0.0, required=False)

        released_mass: float | None = None
        released_volume: float | None = None
        release_mass_source = "not_resolved"
        has_rate = (release_rate_mass is not None and release_rate_mass > 0.0) or (release_rate_volume is not None and release_rate_volume > 0.0)
        prefer_rate = release_type in {"continuous_leak", "blowout"} and has_rate
        if prefer_rate:
            if release_duration_h <= 0.0:
                raise ValidationError("release_duration_h must be > 0 when a continuous release rate is used.")
            if release_rate_mass is not None and release_rate_mass > 0.0:
                released_mass = release_rate_mass * release_duration_h
                released_volume = released_mass / density
                release_mass_source = "release_rate_mass_kg_h"
                if release_rate_volume is not None and release_rate_volume > 0.0:
                    warnings.append("Both mass and volume release rates were supplied; mass rate was used for released inventory.")
            elif release_rate_volume is not None and release_rate_volume > 0.0:
                released_volume = release_rate_volume * release_duration_h
                released_mass = released_volume * density
                release_mass_source = "release_rate_volume_m3_h"
            if supplied_mass is not None or supplied_volume is not None:
                warnings.append("Continuous/blowout release rates were supplied; total released mass/volume fields were treated as reference values only.")
        elif supplied_mass is not None and supplied_mass > 0.0:
            released_mass = supplied_mass
            released_volume = supplied_mass / density
            release_mass_source = "released_mass_kg"
            if supplied_volume is not None and supplied_volume > 0.0:
                volume_mass = supplied_volume * density
                if abs(volume_mass - supplied_mass) / max(supplied_mass, volume_mass, 1.0) > 0.05:
                    warnings.append("Supplied released mass and volume differ by more than 5%; released mass was used.")
        elif supplied_volume is not None and supplied_volume > 0.0:
            released_volume = supplied_volume
            released_mass = supplied_volume * density
            release_mass_source = "released_volume_m3"
        elif release_rate_mass is not None and release_rate_mass > 0.0:
            if release_duration_h <= 0.0:
                raise ValidationError("release_duration_h must be > 0 when a release rate is used.")
            released_mass = release_rate_mass * release_duration_h
            released_volume = released_mass / density
            release_mass_source = "release_rate_mass_kg_h"
        elif release_rate_volume is not None and release_rate_volume > 0.0:
            if release_duration_h <= 0.0:
                raise ValidationError("release_duration_h must be > 0 when a release rate is used.")
            released_volume = release_rate_volume * release_duration_h
            released_mass = released_volume * density
            release_mass_source = "release_rate_volume_m3_h"
        if released_mass is None or released_mass <= 0.0 or released_volume is None or released_volume <= 0.0:
            raise ValidationError("Supply a positive released mass, volume, or continuous release rate.")
        validated["released_mass_kg"] = released_mass
        validated["released_volume_m3"] = released_volume
        validated["release_rate_mass_kg_h"] = release_rate_mass
        validated["release_rate_volume_m3_h"] = release_rate_volume
        validated["release_mass_source"] = release_mass_source
        validated["initial_slick_radius_m"] = _as_float(data.get("initial_slick_radius_m"), "initial_slick_radius_m", minimum=0.0)

        validated["oil_name"] = _as_text(data.get("oil_name"), "User-defined oil")
        validated["oil_category"] = _as_text(data.get("oil_category"), "user_defined")
        validated["oil_data_source"] = _as_text(data.get("oil_data_source"), "user_assumption")
        validated["oil_quality_rating"] = _as_text(data.get("oil_quality_rating"), "D").upper()
        if validated["oil_quality_rating"] in {"D", "E"}:
            warnings.append(f"Oil property data quality is {validated['oil_quality_rating']}: treat as a rough screening assumption.")
        viscosity = _as_float(data.get("kinematic_viscosity_cst"), "kinematic_viscosity_cst", minimum=0.0, required=False)
        dynamic_viscosity = _as_float(data.get("dynamic_viscosity_pa_s"), "dynamic_viscosity_pa_s", minimum=0.0, required=False)
        if viscosity is None and dynamic_viscosity is None:
            warnings.append("Oil viscosity is missing; spreading/emulsification interpretation is limited.")
        validated["kinematic_viscosity_cst"] = viscosity
        validated["dynamic_viscosity_pa_s"] = dynamic_viscosity
        validated["viscosity_temperature_c"] = _as_float(data.get("viscosity_temperature_c"), "viscosity_temperature_c", required=False)
        validated["pour_point_c"] = _as_float(data.get("pour_point_c"), "pour_point_c", required=False)
        validated["evaporation_curve"] = _parse_evaporation_curve(data.get("evaporation_curve"))
        if not validated["evaporation_curve"]:
            warnings.append("No evaporation curve supplied; first-order evaporation fallback is used.")
        validated["volatile_fraction"] = _as_float(data.get("volatile_fraction"), "volatile_fraction", minimum=0.0, maximum=1.0)
        validated["evaporation_rate_per_h"] = _as_float(data.get("evaporation_rate_per_h"), "evaporation_rate_per_h", minimum=0.0)
        validated["natural_dispersion_rate_per_h"] = _as_float(data.get("natural_dispersion_rate_per_h"), "natural_dispersion_rate_per_h", minimum=0.0)
        validated["max_water_fraction"] = _as_float(data.get("max_water_fraction"), "max_water_fraction", minimum=0.0, maximum=0.95)
        validated["emulsification_rate_per_h"] = _as_float(data.get("emulsification_rate_per_h"), "emulsification_rate_per_h", minimum=0.0)

        wind_convention = _as_text(data.get("wind_direction_convention"))
        if wind_convention not in {"meteorological_from", "vector_to"}:
            raise ValidationError("wind_direction_convention must be selected.")
        current_convention = _as_text(data.get("current_direction_convention"))
        if current_convention not in {"oceanographic_to", "from"}:
            raise ValidationError("current_direction_convention must be selected.")
        validated["wind_speed_m_s"] = _as_float(data.get("wind_speed_m_s"), "wind_speed_m_s", minimum=0.0)
        validated["wind_direction_deg"] = _as_float(data.get("wind_direction_deg"), "wind_direction_deg", minimum=0.0, maximum=360.0)
        validated["wind_direction_convention"] = wind_convention
        validated["surface_current_speed_m_s"] = _as_float(data.get("surface_current_speed_m_s"), "surface_current_speed_m_s", minimum=0.0)
        validated["surface_current_direction_deg"] = _as_float(data.get("surface_current_direction_deg"), "surface_current_direction_deg", minimum=0.0, maximum=360.0)
        validated["current_direction_convention"] = current_convention
        validated["wind_drift_factor"] = _as_float(data.get("wind_drift_factor"), "wind_drift_factor", minimum=0.0, maximum=0.2)
        validated["tidal_current_enabled"] = _as_bool(data.get("tidal_current_enabled"))
        validated["tidal_amplitude_m_s"] = _as_float(data.get("tidal_amplitude_m_s"), "tidal_amplitude_m_s", minimum=0.0, required=False) or 0.0
        validated["tidal_period_h"] = _as_float(data.get("tidal_period_h"), "tidal_period_h", minimum=0.001) or 12.42
        validated["tidal_phase_deg"] = _as_float(data.get("tidal_phase_deg"), "tidal_phase_deg", minimum=-360.0, maximum=360.0, required=False) or 0.0
        validated["tidal_axis_direction_deg"] = _as_float(data.get("tidal_axis_direction_deg"), "tidal_axis_direction_deg", minimum=0.0, maximum=360.0, required=False) or 90.0
        validated["sea_temperature_c"] = _as_float(data.get("sea_temperature_c"), "sea_temperature_c", required=False)
        validated["air_temperature_c"] = _as_float(data.get("air_temperature_c"), "air_temperature_c", required=False)
        validated["significant_wave_height_m"] = _as_float(data.get("significant_wave_height_m"), "significant_wave_height_m", minimum=0.0, required=False)
        validated["sea_state"] = _as_text(data.get("sea_state"), "")

        sim_h = _as_float(data.get("simulation_duration_h"), "simulation_duration_h", minimum=0.001)
        dt_s = _as_float(data.get("time_step_s"), "time_step_s", minimum=1.0)
        output_interval_s = _as_float(data.get("output_interval_s"), "output_interval_s", minimum=1.0)
        assert sim_h is not None and dt_s is not None and output_interval_s is not None
        if validated["effective_release_duration_h"] > sim_h:
            raise ValidationError("release_duration_h must not exceed simulation_duration_h.")
        if dt_s > sim_h * 3600.0:
            raise ValidationError("time_step_s must not exceed simulation duration.")
        if output_interval_s < dt_s:
            raise ValidationError("output_interval_s must be >= time_step_s.")
        if abs((output_interval_s / dt_s) - round(output_interval_s / dt_s)) > 1e-6:
            warnings.append("Output interval is not an exact multiple of the time step; final records are rounded to the nearest step.")
        validated["simulation_duration_h"] = sim_h
        validated["time_step_s"] = dt_s
        validated["output_interval_s"] = output_interval_s
        validated["particle_count"] = _as_int(data.get("particle_count"), "particle_count", minimum=1, maximum=5000)
        validated["random_seed"] = _as_int(data.get("random_seed"), "random_seed")
        validated["diffusion_enabled"] = _as_bool(data.get("diffusion_enabled"))
        validated["horizontal_diffusivity_m2_s"] = _as_float(data.get("horizontal_diffusivity_m2_s"), "horizontal_diffusivity_m2_s", minimum=0.0, required=False) or 0.0
        validated["model_mode"] = _as_text(data.get("model_mode"), "particle_plus_slick_radius")
        projection_mode = _as_text(data.get("projection_mode"), "local_projected")
        if projection_mode not in {"local_projected", "equirectangular"}:
            raise ValidationError("projection_mode must be local_projected or equirectangular.")
        validated["projection_mode"] = projection_mode
        validated["spreading_model"] = _as_text(data.get("spreading_model"), "thickness_area")
        validated["assumed_slick_thickness_m"] = _as_float(data.get("assumed_slick_thickness_m"), "assumed_slick_thickness_m", minimum=1e-8)
        validated["shoreline_enabled"] = _as_bool(data.get("shoreline_enabled"))
        geometry_required = projection_mode == "local_projected" or validated["shoreline_enabled"] or _as_bool(data.get("receptors_enabled"))
        if geometry_required and not GEOMETRY_STACK_AVAILABLE:
            raise ValidationError(
                "Projected geometry is required for this run, but the local pyproj/shapely stack is unavailable: "
                f"{GEOMETRY_STACK_IMPORT_ERROR}"
            )
        validated["shoreline_geometries"] = _geojson_geometries(data.get("shoreline_geojson")) if validated["shoreline_enabled"] else []
        if validated["shoreline_enabled"] and not validated["shoreline_geometries"]:
            raise ValidationError("Shoreline screening is enabled but no GeoJSON geometry was supplied.")
        for index, geometry in enumerate(validated["shoreline_geometries"]):
            if isinstance(geometry, dict) and geometry.get("type") in {"Point", "MultiPoint"}:
                raise ValidationError(
                    f"shoreline_geojson geometry {index + 1} is {geometry.get('type')}; point shoreline markers are not supported because affected coastline length and line-based beaching are undefined."
                )
        validated["shoreline_geojson"] = _load_jsonish(data.get("shoreline_geojson"), {})
        validated["shoreline_beaching_enabled"] = _as_bool(data.get("shoreline_beaching_enabled"))
        legacy_beaching_factor = _as_float(data.get("shoreline_beaching_factor_per_step"), "shoreline_beaching_factor_per_step", minimum=0.0, maximum=1.0, required=False)
        supplied_beaching_rate = _as_float(data.get("shoreline_beaching_rate_per_h"), "shoreline_beaching_rate_per_h", minimum=0.0, required=False)
        if "shoreline_beaching_factor_per_step" in raw_payload and "shoreline_beaching_rate_per_h" not in raw_payload and legacy_beaching_factor is not None and legacy_beaching_factor > 0.0:
            validated["shoreline_beaching_rate_per_h"] = -math.log(max(1.0e-12, 1.0 - legacy_beaching_factor)) * 6.0
            validated["shoreline_beaching_rate_basis"] = "converted_from_legacy_factor_per_10_min"
            warnings.append("shoreline_beaching_factor_per_step is deprecated; it was converted to shoreline_beaching_rate_per_h using a legacy 10-minute reference step.")
        elif supplied_beaching_rate is not None:
            validated["shoreline_beaching_rate_per_h"] = supplied_beaching_rate
            validated["shoreline_beaching_rate_basis"] = "shoreline_beaching_rate_per_h"
        else:
            validated["shoreline_beaching_rate_per_h"] = 0.0
            validated["shoreline_beaching_rate_basis"] = "disabled_or_zero"
        validated["shoreline_beaching_factor_per_step"] = legacy_beaching_factor or 0.0
        validated["receptors_enabled"] = _as_bool(data.get("receptors_enabled"))
        receptors = _load_jsonish(data.get("receptor_features"), [])
        if isinstance(receptors, dict) and receptors.get("type") == "FeatureCollection":
            parsed_receptors = []
            features = receptors.get("features")
            if not isinstance(features, list):
                raise ValidationError("receptor_features FeatureCollection.features must be a list.")
            for index, feature in enumerate(features):
                if not isinstance(feature, dict):
                    raise ValidationError(f"receptor_features feature {index + 1} must be an object.")
                if not isinstance(feature.get("geometry"), dict) or not feature["geometry"].get("type"):
                    raise ValidationError(f"receptor_features feature {index + 1} must include a valid geometry.")
                _validate_wgs84_geometry(feature["geometry"], f"receptor_features feature {index + 1}.geometry")
                props = feature.get("properties") if isinstance(feature.get("properties"), dict) else {}
                parsed_receptors.append(
                    {
                        "feature_id": str(feature.get("id") or props.get("id") or props.get("name") or f"receptor-{index + 1}"),
                        "name": props.get("name") or "Receptor",
                        "type": props.get("type") or "other",
                        "sensitivity": props.get("sensitivity") or "medium",
                        "buffer_distance_m": props.get("buffer_distance_m") or 0.0,
                        "geometry": feature["geometry"],
                    }
                )
            receptors = parsed_receptors
        if not isinstance(receptors, list):
            raise ValidationError("receptor_features must be a list or GeoJSON FeatureCollection.")
        normalized_receptors: list[dict[str, Any]] = []
        seen_receptor_names: dict[str, int] = {}
        if validated["receptors_enabled"]:
            for index, receptor in enumerate(receptors):
                if not isinstance(receptor, dict):
                    raise ValidationError(f"receptor_features[{index}] must be an object.")
                geometry = receptor.get("geometry")
                if not isinstance(geometry, dict) or not geometry.get("type"):
                    raise ValidationError(f"receptor_features[{index}] must include a GeoJSON geometry.")
                _validate_wgs84_geometry(geometry, f"receptor_features[{index}].geometry")
                base_name = _as_text(receptor.get("name"), f"Receptor {index + 1}")
                seen_receptor_names[base_name] = seen_receptor_names.get(base_name, 0) + 1
                name = base_name if seen_receptor_names[base_name] == 1 else f"{base_name} {seen_receptor_names[base_name]}"
                buffer_distance = _as_float(
                    receptor.get("buffer_distance_m"),
                    f"receptor_features[{index}].buffer_distance_m",
                    minimum=0.0,
                    required=False,
                ) or 0.0
                sensitivity = _as_text(receptor.get("sensitivity"), "medium").lower()
                if sensitivity not in {"low", "medium", "high", "very_high", "critical"}:
                    warnings.append(f"Receptor '{name}' sensitivity '{sensitivity}' is not standard; medium sensitivity was used.")
                    sensitivity = "medium"
                normalized_receptors.append(
                    {
                        "feature_id": str(receptor.get("feature_id") or receptor.get("id") or name),
                        "name": name,
                        "type": _as_text(receptor.get("type"), "other"),
                        "sensitivity": sensitivity,
                        "buffer_distance_m": buffer_distance,
                        "geometry": geometry,
                    }
                )
            if not normalized_receptors:
                warnings.append("Receptor screening is enabled but no valid receptor features were supplied.")
        validated["receptor_features"] = normalized_receptors
        validated["response_mobilisation_time_h"] = _as_float(data.get("response_mobilisation_time_h"), "response_mobilisation_time_h", minimum=0.0)
        validated["mass_balance_tolerance_percent"] = _as_float(data.get("mass_balance_tolerance_percent"), "mass_balance_tolerance_percent", minimum=0.0, required=False) or 0.1
        validated["assumptions"] = {
            "statement": _as_text(data.get("assumptions_statement"), ""),
            "wind_drift_basis": _as_text(data.get("wind_drift_basis"), "User-selected screening value."),
            "evaporation_basis": _as_text(data.get("evaporation_basis"), "User-defined curve or coefficient."),
            "natural_dispersion_basis": _as_text(data.get("natural_dispersion_basis"), "User-defined first-order coefficient."),
            "emulsification_basis": _as_text(data.get("emulsification_basis"), "User-defined first-order water uptake."),
        }
        try:
            from .oil_spill_probability import PROBABILITY_STATUS_TEXT, merge_probability_config

            probability_config = merge_probability_config(data.get("probability_analysis"))
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc
        validated["probability_analysis"] = probability_config
        if probability_config.get("enabled"):
            warnings.append(PROBABILITY_STATUS_TEXT)
        validated["warnings"] = warnings
        return validated


    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        module_result = result.get("module_result", {}) if isinstance(result.get("module_result"), dict) else {}
        return {
            "module_title": self.title,
            "module_version": result.get("module_version"),
            "calculation_timestamp": result.get("calculation_timestamp"),
            "run_by": result.get("run_by"),
            "warning": result.get("warning"),
            "result_hash": module_result.get("result_hash"),
            "component_hashes": module_result.get("component_hashes", {}),
            "original_inputs": module_result.get("original_inputs", {}),
            "inputs_used": module_result.get("inputs_used", {}),
            "assumptions": module_result.get("assumptions", {}),
            "projection": module_result.get("projection", {}),
            "risk_config_version": module_result.get("risk_config_version"),
            "risk_evaluation": module_result.get("risk_evaluation", {}),
            "risk_config": module_result.get("risk_config", {}),
            "risk_config_identity": module_result.get("risk_config_identity", {}),
            "runtime_identity": module_result.get("runtime_identity", {}),
            "model_validity_status": module_result.get("model_validity_status"),
            "screening_run_status": module_result.get("screening_run_status"),
            "formal_validation_status": module_result.get("formal_validation_status"),
            "calculation_validity_status": module_result.get("calculation_validity_status"),
            "risk_result_status": module_result.get("risk_result_status"),
            "input_data_quality_status": module_result.get("input_data_quality_status"),
            "intended_use_status": module_result.get("intended_use_status"),
            "model_validity_findings": module_result.get("model_validity_findings", []),
            "method_lines": module_result.get("method_lines", []),
            "limitations": module_result.get("limitations", []),
            "warnings": module_result.get("warnings", []),
            "time_series": module_result.get("time_series", []),
            "mass_balance_rows": module_result.get("mass_balance_rows", []),
            "batch_history": module_result.get("batch_history", []),
            "batch_ledger": module_result.get("batch_ledger", []),
            "geometry_provenance": module_result.get("geometry_provenance", []),
            "receptor_results": module_result.get("receptor_results", []),
            "shoreline_results": module_result.get("shoreline_results", []),
            "shoreline_events": module_result.get("shoreline_events", []),
            "receptor_events": module_result.get("receptor_events", []),
            "risk_factors": module_result.get("risk_factors", []),
            "geojson": module_result.get("geojson", {}),
            "geojson_export": module_result.get("geojson_export", {}),
            "geometry_layers": module_result.get("geometry_layers", {}),
            "probability_analysis": module_result.get("probability_analysis", {}),
        }

    def _inputs_used(self, validated: dict[str, Any]) -> dict[str, Any]:
        keep = [
            "project_name",
            "scenario_name",
            "calculation_purpose",
            "region_name",
            "facility_name",
            "facility_latitude",
            "facility_longitude",
            "spill_latitude",
            "spill_longitude",
            "water_depth_m",
            "release_type",
            "release_start_time",
            "release_duration_h",
            "effective_release_duration_h",
            "release_temperature_c",
            "released_mass_kg",
            "released_volume_m3",
            "release_mass_source",
            "release_rate_mass_kg_h",
            "release_rate_volume_m3_h",
            "initial_slick_radius_m",
            "oil_name",
            "oil_category",
            "oil_data_source",
            "oil_quality_rating",
            "oil_density_kg_m3",
            "oil_density_reference_temperature_c",
            "api_gravity",
            "calculated_api_gravity",
            "kinematic_viscosity_cst",
            "dynamic_viscosity_pa_s",
            "viscosity_temperature_c",
            "pour_point_c",
            "volatile_fraction",
            "evaporation_rate_per_h",
            "natural_dispersion_rate_per_h",
            "max_water_fraction",
            "emulsification_rate_per_h",
            "wind_speed_m_s",
            "wind_direction_deg",
            "wind_direction_convention",
            "surface_current_speed_m_s",
            "surface_current_direction_deg",
            "current_direction_convention",
            "tidal_current_enabled",
            "tidal_amplitude_m_s",
            "tidal_period_h",
            "tidal_phase_deg",
            "tidal_axis_direction_deg",
            "sea_temperature_c",
            "air_temperature_c",
            "significant_wave_height_m",
            "sea_state",
            "simulation_duration_h",
            "time_step_s",
            "output_interval_s",
            "particle_count",
            "random_seed",
            "diffusion_enabled",
            "horizontal_diffusivity_m2_s",
            "model_mode",
            "projection_mode",
            "spreading_model",
            "wind_drift_factor",
            "assumed_slick_thickness_m",
            "evaporation_curve",
            "shoreline_enabled",
            "shoreline_geojson",
            "shoreline_beaching_enabled",
            "shoreline_beaching_rate_per_h",
            "shoreline_beaching_rate_basis",
            "shoreline_beaching_factor_per_step",
            "receptors_enabled",
            "receptor_features",
            "response_mobilisation_time_h",
            "mass_balance_tolerance_percent",
        ]
        result = {key: validated.get(key) for key in keep}
        probability_config = validated.get("probability_analysis")
        if isinstance(probability_config, dict) and probability_config.get("enabled"):
            result["probability_analysis"] = probability_config
        return result


    def _new_batch(self, release_time_s: float, mass_kg: float, validated: dict[str, Any]) -> dict[str, Any]:
        volatile_mass = mass_kg * float(validated["volatile_fraction"])
        return {
            "batch_id": None,
            "release_time_s": release_time_s,
            "initial_mass_kg": mass_kg,
            "surface_mass_kg": mass_kg,
            "evaporated_mass_kg": 0.0,
            "dispersed_mass_kg": 0.0,
            "stranded_mass_kg": 0.0,
            "dissolved_mass_kg": 0.0,
            "volatile_surface_mass_kg": volatile_mass,
            "water_fraction": 0.0,
            "x": 0.0,
            "y": 0.0,
            "previous_x": 0.0,
            "previous_y": 0.0,
            "previous_surface_mass_kg": mass_kg,
            "shoreline_contact_intervals": [],
            "receptor_contact_intervals": [],
            "fate_transfer_ledger": [],
        }

    def _weather_batch(self, batch: dict[str, Any], previous_time_s: float, time_s: float, validated: dict[str, Any]) -> None:
        active_start_s = max(previous_time_s, float(batch["release_time_s"]))
        active_end_s = max(active_start_s, time_s)
        dt_h = (active_end_s - active_start_s) / 3600.0
        if dt_h <= 0.0 or float(batch["surface_mass_kg"]) <= 0.0:
            return
        age_h = max(0.0, (active_end_s - float(batch["release_time_s"])) / 3600.0)
        curve = validated["evaporation_curve"]
        if curve:
            target_fraction = min(float(validated["volatile_fraction"]), _fraction_from_curve(curve, age_h))
            target_evaporated = float(batch["initial_mass_kg"]) * target_fraction
            evap_delta = max(0.0, target_evaporated - float(batch["evaporated_mass_kg"]))
            evap_delta = min(evap_delta, float(batch["surface_mass_kg"]), float(batch["volatile_surface_mass_kg"]))
        else:
            evap_delta = float(batch["volatile_surface_mass_kg"]) * (1.0 - math.exp(-float(validated["evaporation_rate_per_h"]) * dt_h))
            evap_delta = min(evap_delta, float(batch["surface_mass_kg"]))
        batch["surface_mass_kg"] -= evap_delta
        batch["evaporated_mass_kg"] += evap_delta
        batch["volatile_surface_mass_kg"] = max(0.0, float(batch["volatile_surface_mass_kg"]) - evap_delta)
        if evap_delta > 0.0:
            batch.setdefault("fate_transfer_ledger", []).append(
                {"process": "evaporation", "start_time_s": active_start_s, "end_time_s": active_end_s, "delta_kg": evap_delta}
            )

        surface_before_dispersion = float(batch["surface_mass_kg"])
        disp_delta = surface_before_dispersion * (1.0 - math.exp(-float(validated["natural_dispersion_rate_per_h"]) * dt_h))
        if disp_delta > 0.0:
            volatile_transfer = float(batch["volatile_surface_mass_kg"]) * min(1.0, disp_delta / max(surface_before_dispersion, 1e-12))
            batch["surface_mass_kg"] -= disp_delta
            batch["dispersed_mass_kg"] += disp_delta
            batch["volatile_surface_mass_kg"] = max(0.0, float(batch["volatile_surface_mass_kg"]) - volatile_transfer)
            batch.setdefault("fate_transfer_ledger", []).append(
                {"process": "natural_dispersion", "start_time_s": active_start_s, "end_time_s": active_end_s, "delta_kg": disp_delta}
            )

        max_water = float(validated["max_water_fraction"])
        rate = float(validated["emulsification_rate_per_h"])
        batch["water_fraction"] = max_water - (max_water - float(batch["water_fraction"])) * math.exp(-rate * dt_h)
        batch["water_fraction"] = min(max_water, max(0.0, float(batch["water_fraction"])))

    def _aggregate_batches(self, batches: list[dict[str, Any]]) -> dict[str, float]:
        released = sum(float(batch["initial_mass_kg"]) for batch in batches)
        surface = sum(float(batch["surface_mass_kg"]) for batch in batches)
        evaporated = sum(float(batch["evaporated_mass_kg"]) for batch in batches)
        dispersed = sum(float(batch["dispersed_mass_kg"]) for batch in batches)
        stranded = sum(float(batch["stranded_mass_kg"]) for batch in batches)
        dissolved = sum(float(batch["dissolved_mass_kg"]) for batch in batches)
        water_weight = sum(float(batch["surface_mass_kg"]) * float(batch["water_fraction"]) for batch in batches)
        water_fraction = water_weight / surface if surface > 0.0 else 0.0
        return {
            "released_mass_kg": released,
            "surface_mass_kg": surface,
            "evaporated_mass_kg": evaporated,
            "dispersed_mass_kg": dispersed,
            "stranded_mass_kg": stranded,
            "dissolved_mass_kg": dissolved,
            "water_fraction": water_fraction,
        }

    def _risk_evaluation(
        self,
        *,
        released_volume: float,
        surface_oil_duration_h: float,
        ever_shoreline_contacted: bool,
        first_shoreline_contact_h: float | None,
        minimum_shoreline_distance: float,
        receptor_results: list[dict[str, Any]],
        response_mobilisation_time_h: float,
    ) -> dict[str, Any]:
        def score_by_threshold(value: float, thresholds: tuple[float, float, float], reverse: bool = False) -> int:
            threshold_tolerance = 1.0e-9
            if reverse:
                if value > thresholds[2] + threshold_tolerance:
                    return 0
                if value > thresholds[1] + threshold_tolerance:
                    return 1
                if value > thresholds[0] + threshold_tolerance:
                    return 2
                return 3
            if value <= thresholds[0] + threshold_tolerance:
                return 0
            if value <= thresholds[1] + threshold_tolerance:
                return 1
            if value <= thresholds[2] + threshold_tolerance:
                return 2
            return 3

        surface_duration = surface_oil_duration_h
        min_receptor = min((float(row["minimum_distance_m"]) for row in receptor_results if row.get("minimum_distance_m") is not None), default=math.inf)
        sensitivity_lookup = {"low": 0, "medium": 1, "high": 2, "very_high": 3, "critical": 3}
        highest_sensitivity = "low"
        sensitivity_score = 0
        critical_contact = False
        sensitive_contact = False
        for row in receptor_results:
            score = sensitivity_lookup.get(str(row.get("sensitivity", "low")).lower(), 1)
            if score > sensitivity_score:
                sensitivity_score = score
                highest_sensitivity = str(row.get("sensitivity", "medium"))
            if row.get("contact_flag") and str(row.get("sensitivity", "")).lower() == "critical":
                critical_contact = True
            if row.get("contact_flag") and str(row.get("type", "")).lower() in {"mangrove", "coral", "turtle_nesting", "aquaculture", "intake"}:
                sensitive_contact = True

        shoreline_score = 3 if ever_shoreline_contacted else (2 if minimum_shoreline_distance <= 1000.0 else (1 if minimum_shoreline_distance <= 5000.0 else 0))
        response_window = first_shoreline_contact_h if first_shoreline_contact_h is not None else 999.0
        factors = [
            {"factor": "spill_size", "score": score_by_threshold(released_volume, RISK_CONFIG["factors"]["spill_size_m3"]), "basis": f"{released_volume:.3g} m3 released"},
            {"factor": "persistence", "score": score_by_threshold(surface_duration, RISK_CONFIG["factors"]["persistence_h"]), "basis": f"Surface oil remains for {surface_duration:.3g} h"},
            {"factor": "shoreline_contact", "score": shoreline_score, "basis": "Contact predicted" if ever_shoreline_contacted else "No contact predicted"},
            {"factor": "sensitive_receptor_proximity", "score": 3 if min_receptor <= 1000 else score_by_threshold(min_receptor, RISK_CONFIG["factors"]["receptor_distance_m"], reverse=True), "basis": "No receptors" if math.isinf(min_receptor) else f"Minimum receptor distance {min_receptor:.3g} m"},
            {"factor": "surface_oil_duration", "score": score_by_threshold(surface_duration, RISK_CONFIG["factors"]["surface_oil_duration_h"]), "basis": f"{surface_duration:.3g} h"},
            {"factor": "response_window", "score": score_by_threshold(response_window, RISK_CONFIG["factors"]["response_window_h"], reverse=True), "basis": "No shoreline contact" if first_shoreline_contact_h is None else f"First shoreline contact {first_shoreline_contact_h:.3g} h"},
            {"factor": "environmental_sensitivity", "score": sensitivity_score, "basis": highest_sensitivity},
        ]
        raw_score = int(sum(int(row["score"]) for row in factors))
        if raw_score <= RISK_CONFIG["categories"]["low_max"]:
            raw_category = "Low"
        elif raw_score <= RISK_CONFIG["categories"]["moderate_max"]:
            raw_category = "Moderate"
        elif raw_score <= RISK_CONFIG["categories"]["high_max"]:
            raw_category = "High"
        else:
            raw_category = "Severe"

        final_category = raw_category
        overrides: list[dict[str, Any]] = []
        if critical_contact:
            final_category = _max_category(final_category, "High")
            overrides.append({"override": "critical_receptor_contact", "minimum_category": "High"})
        if sensitive_contact:
            final_category = _max_category(final_category, "High")
            overrides.append({"override": "sensitive_receptor_contact", "minimum_category": "High"})
        if ever_shoreline_contacted and first_shoreline_contact_h is not None and first_shoreline_contact_h <= response_mobilisation_time_h:
            final_category = _max_category(final_category, "High")
            overrides.append({"override": "shoreline_contact_before_response", "minimum_category": "High"})
        return {
            "risk_config_version": RISK_CONFIG_VERSION,
            "raw_risk_score": raw_score,
            "raw_risk_category": raw_category,
            "final_risk_category": final_category,
            "overrides_applied": overrides,
            "risk_factors": factors,
        }

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        validated = self.validate(payload)
        probability_config = validated.get("probability_analysis") if isinstance(validated.get("probability_analysis"), dict) else {"enabled": False}
        deterministic_validated = deepcopy(validated)
        deterministic_validated["probability_analysis"] = {"enabled": False}
        result = self._execute_deterministic_validated(deterministic_validated, actor_name=actor_name)
        if probability_config.get("enabled"):
            from .oil_spill_probability import PROBABILITY_STATUS_TEXT, run_wind_rose_probability_analysis

            probability_result = run_wind_rose_probability_analysis(module=self, base_validated=validated, actor_name=actor_name)
            self._attach_probability_result(result, probability_result, PROBABILITY_STATUS_TEXT)
        return result

    def _attach_probability_result(self, result: dict[str, Any], probability_result: dict[str, Any], status_text: str) -> None:
        module_result = result.get("module_result", {}) if isinstance(result.get("module_result"), dict) else {}
        metrics = result.get("metrics", {}) if isinstance(result.get("metrics"), dict) else {}
        if not module_result or not probability_result.get("enabled"):
            return
        module_result["probability_analysis"] = probability_result
        warnings = list(module_result.get("warnings") or [])
        if status_text not in warnings:
            warnings.append(status_text)
        module_result["warnings"] = warnings
        module_result.setdefault("summary_lines", []).append(
            f"Metocean probability analysis completed {probability_result.get('ensemble', {}).get('completed_members', 0)} local ensemble members."
        )
        module_result.setdefault("calculation_log", []).append("Attached local/offline metocean conditional probability analysis.")
        component_hashes = module_result.setdefault("component_hashes", {})
        if isinstance(component_hashes, dict):
            component_hashes["probability_analysis"] = probability_result.get("probability_result_hash")
            module_result["deterministic_result_hash"] = module_result.get("result_hash")
            module_result["result_hash"] = _canonical_hash(
                {
                    "deterministic_result_hash": module_result.get("deterministic_result_hash"),
                    "probability_result_hash": probability_result.get("probability_result_hash"),
                    "module_version": self.version,
                    "reference_data_version": REFERENCE_DATA_VERSION,
                }
            )
        metrics["probability_analysis_enabled"] = True
        metrics["probability_completed_members"] = probability_result.get("ensemble", {}).get("completed_members")
        metrics["physical_shoreline_contact_probability"] = probability_result.get("shoreline_probability", {}).get("physical_contact_probability")
        metrics["possible_shoreline_contact_probability"] = probability_result.get("shoreline_probability", {}).get("possible_contact_probability")
        result["metrics"] = metrics
        result["module_result"] = module_result
        result["log"] = module_result.get("calculation_log", result.get("log", []))

    def _execute_deterministic_validated(self, validated: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        warnings = list(validated["warnings"])
        validity_findings: list[dict[str, Any]] = []
        coords = LocalCoordinateSystem(float(validated["spill_latitude"]), float(validated["spill_longitude"]), str(validated["projection_mode"]), warnings)
        if coords.mode == "equirectangular":
            validity_findings.append({"severity": "advisory", "code": "EQUIRECTANGULAR_FALLBACK", "message": "Equirectangular coordinate conversion was used; keep domain within configured screening limits."})

        shoreline_local: list[dict[str, Any]] = []
        input_geometry_extent_m = 0.0
        if validated["shoreline_enabled"]:
            for index, feature in enumerate(_geojson_features(validated["shoreline_geojson"])):
                geometry = feature["geometry"]
                local_geom = _local_shape(geometry, coords)
                if local_geom is None:
                    raise ValidationError("Projected shoreline geometry is required, but the local pyproj/shapely stack is unavailable.")
                if local_geom.is_empty or not local_geom.is_valid:
                    raise ValidationError(f"shoreline_geojson feature {index + 1} id={feature['id']} is invalid or empty.")
                local_geom = _precision_geometry(local_geom)
                measure_geom = _precision_geometry(_shoreline_measure_geometry(local_geom))
                input_geometry_extent_m = max(input_geometry_extent_m, _geometry_extent_m(measure_geom))
                shoreline_local.append(
                    {
                        "source_geometry": geometry,
                        "local_geometry": local_geom,
                        "measure_geometry": measure_geom,
                        "feature_id": str(feature["id"]),
                        "properties": feature["properties"],
                    }
                )
        shoreline_master_measure_geometry = (
            _precision_geometry(unary_union([item["measure_geometry"] for item in shoreline_local]))
            if shoreline_local and unary_union is not None
            else None
        )
        shoreline_total_length_m = float(shoreline_master_measure_geometry.length) if shoreline_master_measure_geometry is not None else 0.0

        receptor_local: dict[str, Any] = {}
        for receptor in validated["receptor_features"]:
            geometry = receptor.get("geometry") if isinstance(receptor, dict) else None
            if isinstance(geometry, dict):
                local_geom = _local_shape(geometry, coords)
                if local_geom is None or local_geom.is_empty or not local_geom.is_valid:
                    raise ValidationError(f"receptor '{receptor.get('name') or 'Receptor'}' geometry is invalid or cannot be projected.")
                input_geometry_extent_m = max(input_geometry_extent_m, _geometry_extent_m(local_geom))
                receptor_local[str(receptor.get("name") or "Receptor")] = local_geom

        total_mass = float(validated["released_mass_kg"])
        density = float(validated["oil_density_kg_m3"])
        dt_s = float(validated["time_step_s"])
        sim_s = float(validated["simulation_duration_h"]) * 3600.0
        output_interval_s = float(validated["output_interval_s"])
        release_duration_s = float(validated["effective_release_duration_h"]) * 3600.0
        release_type = str(validated["release_type"])
        release_span_s = 0.0 if release_type in {"instantaneous", "batch_discharge"} else release_duration_s
        rng = random.Random(int(validated["random_seed"]))

        current_u, current_v = vector_from_direction(float(validated["surface_current_speed_m_s"]), float(validated["surface_current_direction_deg"]), "from" if validated["current_direction_convention"] == "from" else "vector_to")
        wind_u, wind_v = vector_from_direction(float(validated["wind_speed_m_s"]), float(validated["wind_direction_deg"]), "meteorological_from" if validated["wind_direction_convention"] == "meteorological_from" else "vector_to")
        wind_u *= float(validated["wind_drift_factor"])
        wind_v *= float(validated["wind_drift_factor"])
        diffusion_per_sqrt_s = math.sqrt(2.0 * float(validated["horizontal_diffusivity_m2_s"])) if validated["diffusion_enabled"] else 0.0

        particle_count = int(validated["particle_count"])
        particles: list[dict[str, Any]] = []
        for index in range(particle_count):
            release_time = 0.0 if release_span_s <= 0.0 else release_span_s * (index + 0.5) / particle_count
            particles.append({"x": 0.0, "y": 0.0, "release_time_s": release_time, "active": False})

        batches: list[dict[str, Any]] = []
        if release_span_s <= 0.0:
            batch = self._new_batch(0.0, total_mass, validated)
            batch["batch_id"] = 1
            batches.append(batch)

        receptor_state: dict[str, dict[str, Any]] = {}
        for index, receptor in enumerate(validated["receptor_features"]):
            name = str(receptor.get("name") or f"Receptor {index + 1}")
            receptor_state[name] = {
                "name": name,
                "type": str(receptor.get("type") or "other"),
                "sensitivity": str(receptor.get("sensitivity") or "medium"),
                "buffer_distance_m": float(receptor.get("buffer_distance_m") or 0.0),
                "minimum_distance_m": math.inf,
                "contact_flag": False,
                "geometric_contact_flag": False,
                "within_buffer_flag": False,
                "near_miss_flag": False,
                "currently_contacting": False,
                "ever_contacted": False,
                "first_contact_time_h": None,
                "last_exit_time_h": None,
                "contact_duration_h": 0.0,
                "contact_intervals": [],
                "exposure_flag": "no_contact",
                "maximum_surface_mass_kg": 0.0,
            }

        time_series: list[dict[str, Any]] = []
        mass_balance_rows: list[dict[str, Any]] = []
        centreline_coords: list[list[float]] = []
        slick_features: list[dict[str, Any]] = []
        contact_envelope_features: list[dict[str, Any]] = []
        receptor_contact_features: list[dict[str, Any]] = []
        receptor_event_rows: list[dict[str, Any]] = []
        shoreline_contact_features: list[dict[str, Any]] = []
        shoreline_event_rows: list[dict[str, Any]] = []
        shoreline_results: list[dict[str, Any]] = []
        cumulative_confirmed_contact_footprint: Any | None = None
        cumulative_physical_confirmed_contact_footprint: Any | None = None
        batch_history: list[dict[str, Any]] = []
        next_output_s = 0.0
        previous_time_s = 0.0
        steps = int(math.ceil(sim_s / dt_s))
        ever_shoreline_contacted = False
        ever_physical_shoreline_contacted = False
        currently_contacting_shoreline = False
        physical_currently_contacting_shoreline = False
        first_shoreline_contact_h: float | None = None
        physical_first_shoreline_contact_h: float | None = None
        first_shoreline_contact_latitude: float | None = None
        first_shoreline_contact_longitude: float | None = None
        shoreline_affected_length_m = 0.0
        physical_shoreline_affected_length_m = 0.0
        shoreline_max_instantaneous_length_m = 0.0
        shoreline_cumulative_unique_length_m = 0.0
        physical_shoreline_max_instantaneous_length_m = 0.0
        physical_shoreline_cumulative_unique_length_m = 0.0
        minimum_shoreline_distance = math.inf
        probability_geometry_steps: list[dict[str, Any]] = []
        max_physical_area = 0.0
        max_equivalent_radius = 0.0
        max_display_radius = 0.0
        surface_presence_end_s = 0.0
        previous_surface_presence_mass_kg: float | None = None
        previous_surface_presence_time_s = 0.0
        max_contact_extent_m = input_geometry_extent_m

        for step in range(steps + 1):
            time_s = min(step * dt_s, sim_s)
            time_h = time_s / 3600.0
            actual_step_s = max(0.0, time_s - previous_time_s)
            previous_footprints: list[dict[str, Any]] = []
            if step > 0:
                if release_span_s > 0.0:
                    release_start = max(previous_time_s, 0.0)
                    release_end = min(time_s, release_span_s)
                    if release_end > release_start:
                        substeps = max(1, int(math.ceil((release_end - release_start) / MAX_RELEASE_BATCH_INTERVAL_S)))
                        substep_s = (release_end - release_start) / substeps
                        for sub_index in range(substeps):
                            sub_start = release_start + sub_index * substep_s
                            sub_end = sub_start + substep_s
                            mass = total_mass * (sub_end - sub_start) / release_span_s
                            batch = self._new_batch((sub_start + sub_end) / 2.0, mass, validated)
                            batch["batch_id"] = len(batches) + 1
                            batches.append(batch)

                for batch in batches:
                    batch["previous_x"] = float(batch.get("x", 0.0))
                    batch["previous_y"] = float(batch.get("y", 0.0))
                    batch["previous_surface_mass_kg"] = float(batch.get("surface_mass_kg", 0.0))

                previous_footprints = _build_batch_contact_footprints(
                    batches,
                    time_s=previous_time_s,
                    density_kg_m3=density,
                    slick_thickness_m=float(validated["assumed_slick_thickness_m"]),
                    diffusion_enabled=bool(validated["diffusion_enabled"]),
                    diffusivity_m2_s=float(validated["horizontal_diffusivity_m2_s"]),
                    x_key="previous_x",
                    y_key="previous_y",
                    mass_key="previous_surface_mass_kg",
                )

                steady_u = current_u + wind_u
                steady_v = current_v + wind_v
                for particle in particles:
                    active_start_s = max(previous_time_s, float(particle["release_time_s"]))
                    active_dt_s = max(0.0, time_s - active_start_s)
                    if active_dt_s <= 0.0:
                        continue
                    particle["active"] = True
                    tide_dx, tide_dy = _tidal_displacement(validated, active_start_s, time_s)
                    particle["x"] += steady_u * active_dt_s + tide_dx
                    particle["y"] += steady_v * active_dt_s + tide_dy
                    if diffusion_per_sqrt_s > 0.0:
                        diffusion_scale = diffusion_per_sqrt_s * math.sqrt(active_dt_s)
                        particle["x"] += rng.gauss(0.0, diffusion_scale)
                        particle["y"] += rng.gauss(0.0, diffusion_scale)

                for batch in batches:
                    active_start_s = max(previous_time_s, float(batch["release_time_s"]))
                    active_dt_s = max(0.0, time_s - active_start_s)
                    if active_dt_s > 0.0:
                        tide_dx, tide_dy = _tidal_displacement(validated, active_start_s, time_s)
                        batch["x"] = float(batch.get("x", 0.0)) + steady_u * active_dt_s + tide_dx
                        batch["y"] = float(batch.get("y", 0.0)) + steady_v * active_dt_s + tide_dy
                    self._weather_batch(batch, previous_time_s, time_s, validated)

            active_particles = [particle for particle in particles if float(particle["release_time_s"]) <= time_s + 1e-9]
            if active_particles:
                particle_center_x = sum(float(particle["x"]) for particle in active_particles) / len(active_particles)
                particle_center_y = sum(float(particle["y"]) for particle in active_particles) / len(active_particles)
                particle_cloud_radius = max(math.hypot(float(particle["x"]) - particle_center_x, float(particle["y"]) - particle_center_y) for particle in active_particles)
            else:
                particle_center_x = particle_center_y = particle_cloud_radius = 0.0

            aggregate = self._aggregate_batches(batches)
            surface_weight = sum(max(0.0, float(batch["surface_mass_kg"])) for batch in batches)
            if surface_weight > SURFACE_SLICK_MASS_EPSILON_KG:
                center_x = sum(float(batch.get("x", 0.0)) * max(0.0, float(batch["surface_mass_kg"])) for batch in batches) / surface_weight
                center_y = sum(float(batch.get("y", 0.0)) * max(0.0, float(batch["surface_mass_kg"])) for batch in batches) / surface_weight
            else:
                center_x = particle_center_x
                center_y = particle_center_y
            surface_mass = aggregate["surface_mass_kg"]
            surface_volume = surface_mass / density if density > 0.0 else 0.0
            slick_physical_area = surface_volume / float(validated["assumed_slick_thickness_m"]) if surface_volume > 0.0 else 0.0
            slick_equivalent_radius = math.sqrt(slick_physical_area / math.pi) if slick_physical_area > 0.0 else 0.0
            slick_display_radius = max(slick_equivalent_radius, float(validated["initial_slick_radius_m"] or 0.0)) if surface_mass > SURFACE_SLICK_MASS_EPSILON_KG else 0.0
            radius_basis = "physical_equivalent_radius" if slick_equivalent_radius >= float(validated["initial_slick_radius_m"] or 0.0) else "display_minimum_radius"

            current_footprints = _build_batch_contact_footprints(
                batches,
                time_s=time_s,
                density_kg_m3=density,
                slick_thickness_m=float(validated["assumed_slick_thickness_m"]),
                diffusion_enabled=bool(validated["diffusion_enabled"]),
                diffusivity_m2_s=float(validated["horizontal_diffusivity_m2_s"]),
            )
            footprint_by_batch = {int(row["batch_index"]): row for row in current_footprints}
            previous_by_batch = {int(row["batch_index"]): row for row in previous_footprints}
            current_union = _combine_footprint_geometries(current_footprints, "geometry", "contact_radius_m")
            current_physical_union = _combine_footprint_geometries(current_footprints, "physical_geometry", "physical_radius_m")
            probability_geometry_steps.append(_probability_geometry_step_record(time_s=time_s, time_h=time_h, footprints=current_footprints))

            swept_rows: list[dict[str, Any]] = []
            for batch_index, current_row in footprint_by_batch.items():
                previous_row = previous_by_batch.get(batch_index)
                start_time_s = previous_time_s
                if previous_row is None:
                    batch = current_row["batch"]
                    release_time_s = float(batch.get("release_time_s", previous_time_s))
                    if release_time_s > time_s:
                        continue
                    start_time_s = max(previous_time_s, release_time_s)
                    contact_radius_m, physical_radius_m, diffusion_radius_m = _batch_contact_radius_m(
                        batch,
                        time_s=start_time_s,
                        density_kg_m3=density,
                        slick_thickness_m=float(validated["assumed_slick_thickness_m"]),
                        diffusion_enabled=bool(validated["diffusion_enabled"]),
                        diffusivity_m2_s=float(validated["horizontal_diffusivity_m2_s"]),
                    )
                    if contact_radius_m <= 0.0:
                        continue
                    previous_surface_mass = max(0.0, float(batch.get("previous_surface_mass_kg", batch.get("surface_mass_kg", 0.0)) or 0.0))
                    previous_beaching_mass = previous_surface_mass + max(0.0, float(batch.get("stranded_mass_kg", 0.0) or 0.0))
                    previous_beaching_radius_m = (
                        math.sqrt(((previous_beaching_mass / density) / float(validated["assumed_slick_thickness_m"])) / math.pi)
                        if previous_beaching_mass > 0.0 and density > 0.0 and float(validated["assumed_slick_thickness_m"]) > 0.0
                        else physical_radius_m
                    )
                    previous_row = {
                        "batch_index": batch_index,
                        "batch": batch,
                        "x": float(batch.get("previous_x", 0.0)),
                        "y": float(batch.get("previous_y", 0.0)),
                        "time_s": start_time_s,
                        "surface_mass_kg": previous_surface_mass,
                        "geometry": _buffer_point(float(batch.get("previous_x", 0.0)), float(batch.get("previous_y", 0.0)), contact_radius_m),
                        "physical_geometry": _buffer_point(float(batch.get("previous_x", 0.0)), float(batch.get("previous_y", 0.0)), physical_radius_m),
                        "base_physical_radius_m": physical_radius_m,
                        "physical_radius_m": physical_radius_m,
                        "beaching_physical_radius_m": max(physical_radius_m, previous_beaching_radius_m),
                        "diffusion_radius_m": diffusion_radius_m,
                        "contact_radius_m": contact_radius_m,
                    }
                swept_geometry = _swept_batch_footprint(previous_row, current_row, radius_key="contact_radius_m")
                physical_swept_geometry = _swept_batch_footprint(previous_row, current_row, radius_key="beaching_physical_radius_m")
                if swept_geometry is not None:
                    swept_rows.append(
                        {
                            "batch_index": batch_index,
                            "previous": previous_row,
                            "current": current_row,
                            "geometry": swept_geometry,
                            "physical_geometry": physical_swept_geometry,
                            "start_time_s": start_time_s,
                            "end_time_s": time_s,
                        }
                    )
            swept_union = unary_union([row["geometry"] for row in swept_rows]) if swept_rows else None
            for footprint_row in current_footprints:
                max_contact_extent_m = max(
                    max_contact_extent_m,
                    max(abs(float(footprint_row["x"])), abs(float(footprint_row["y"]))) + float(footprint_row["contact_radius_m"]),
                )

            current_min_shore = math.inf
            contact_length_this_step = 0.0
            contact_fraction_this_step = 0.0
            contact_zone_mass_kg = 0.0
            stranded_delta = 0.0
            beaching_ledger: list[dict[str, Any]] = []
            shoreline_status_recorded = False
            if validated["shoreline_enabled"] and shoreline_master_measure_geometry is not None and (current_union is not None or swept_union is not None):
                current_intersections: list[Any] = []
                current_physical_intersections: list[Any] = []
                confirmed_step_footprints: list[Any] = []
                physical_confirmed_step_footprints: list[Any] = []
                confirmed_contact_intersections: list[Any] = []
                physical_confirmed_contact_intersections: list[Any] = []
                contact_interval_records: list[dict[str, Any]] = []
                physical_contact_interval_records: list[dict[str, Any]] = []
                eligible_by_batch: dict[int, dict[str, Any]] = {}
                first_contact_event_s: float | None = None
                physical_first_contact_event_s: float | None = None
                if current_union is not None:
                    edge_distance = max(0.0, float(shoreline_master_measure_geometry.distance(current_union)))
                    current_min_shore = min(current_min_shore, edge_distance)
                    minimum_shoreline_distance = min(minimum_shoreline_distance, edge_distance)

                for footprint_row in current_footprints:
                    intersection = shoreline_master_measure_geometry.intersection(footprint_row["geometry"])
                    if intersection.is_empty or float(intersection.length) <= 1.0e-9:
                        pass
                    else:
                        current_intersections.append(intersection)
                        confirmed_contact_intersections.append(intersection)
                        confirmed_step_footprints.append(footprint_row["geometry"])
                    physical_intersection = shoreline_master_measure_geometry.intersection(footprint_row["physical_geometry"])
                    if not physical_intersection.is_empty and float(physical_intersection.length) > 1.0e-9:
                        current_physical_intersections.append(physical_intersection)
                        physical_confirmed_contact_intersections.append(physical_intersection)
                        physical_confirmed_step_footprints.append(footprint_row["physical_geometry"])

                for swept_row in swept_rows:
                    previous_row = swept_row["previous"]
                    current_row = swept_row["current"]
                    swept_min_distance, _ = _minimum_swept_edge_distance(
                        start_xy=(float(previous_row["x"]), float(previous_row["y"])),
                        end_xy=(float(current_row["x"]), float(current_row["y"])),
                        start_radius_m=float(previous_row["contact_radius_m"]),
                        end_radius_m=float(current_row["contact_radius_m"]),
                        target_geometry=shoreline_master_measure_geometry,
                    )
                    if swept_min_distance < current_min_shore:
                        current_min_shore = swept_min_distance
                        minimum_shoreline_distance = min(minimum_shoreline_distance, swept_min_distance)
                    if not swept_row["geometry"].intersects(shoreline_master_measure_geometry):
                        continue
                    possible_intervals = _contact_intervals(
                        start_xy=(float(previous_row["x"]), float(previous_row["y"])),
                        end_xy=(float(current_row["x"]), float(current_row["y"])),
                        start_radius_m=float(previous_row["contact_radius_m"]),
                        end_radius_m=float(current_row["contact_radius_m"]),
                        target_geometry=shoreline_master_measure_geometry,
                        start_time_s=float(swept_row.get("start_time_s", previous_time_s)),
                        end_time_s=float(swept_row.get("end_time_s", time_s)),
                    )
                    for interval in possible_intervals:
                        interval_footprint = _swept_circle_footprint(
                            start_xy=(float(previous_row["x"]), float(previous_row["y"])),
                            end_xy=(float(current_row["x"]), float(current_row["y"])),
                            start_radius_m=float(previous_row["contact_radius_m"]),
                            end_radius_m=float(current_row["contact_radius_m"]),
                            start_fraction=interval.entry_fraction,
                            end_fraction=interval.exit_fraction,
                        )
                        if interval_footprint is None:
                            continue
                        interval_intersection = shoreline_master_measure_geometry.intersection(interval_footprint)
                        if interval_intersection.is_empty or float(interval_intersection.length) <= 1.0e-9:
                            continue
                        batch_index = int(swept_row["batch_index"])
                        batch = current_row["batch"]
                        length_m = float(interval_intersection.length)
                        radius_m = max(1.0, float(current_row["contact_radius_m"]))
                        circumference = max(2.0 * math.pi * radius_m, 1.0)
                        fraction = min(1.0, length_m / circumference)
                        batch.setdefault("shoreline_contact_intervals", []).append(interval.as_dict())
                        first_contact_event_s = interval.entry_time_s if first_contact_event_s is None else min(first_contact_event_s, interval.entry_time_s)
                        confirmed_contact_intersections.append(interval_intersection)
                        confirmed_step_footprints.append(interval_footprint)
                        contact_interval_records.append(
                            {
                                "batch_id": batch.get("batch_id"),
                                "interval": interval,
                                "intersection": interval_intersection,
                                "intersection_length_m": length_m,
                                "contact_fraction": fraction,
                            }
                        )
                    if swept_row.get("physical_geometry") is not None and swept_row["physical_geometry"].intersects(shoreline_master_measure_geometry):
                        physical_intervals = _contact_intervals(
                            start_xy=(float(previous_row["x"]), float(previous_row["y"])),
                            end_xy=(float(current_row["x"]), float(current_row["y"])),
                            start_radius_m=float(previous_row["beaching_physical_radius_m"]),
                            end_radius_m=float(current_row["beaching_physical_radius_m"]),
                            target_geometry=shoreline_master_measure_geometry,
                            start_time_s=float(swept_row.get("start_time_s", previous_time_s)),
                            end_time_s=float(swept_row.get("end_time_s", time_s)),
                        )
                        for physical_interval in physical_intervals:
                            fraction_hours, max_fraction, max_length_m = _integrate_contact_fraction_hours(
                                start_xy=(float(previous_row["x"]), float(previous_row["y"])),
                                end_xy=(float(current_row["x"]), float(current_row["y"])),
                                start_radius_m=float(previous_row["beaching_physical_radius_m"]),
                                end_radius_m=float(current_row["beaching_physical_radius_m"]),
                                target_geometry=shoreline_master_measure_geometry,
                                interval=physical_interval,
                                total_step_duration_s=max(1.0e-12, float(swept_row.get("end_time_s", time_s)) - float(swept_row.get("start_time_s", previous_time_s))),
                            )
                            if fraction_hours <= 0.0 or max_fraction <= 0.0:
                                continue
                            batch_index = int(swept_row["batch_index"])
                            batch = current_row["batch"]
                            row = eligible_by_batch.setdefault(
                                batch_index,
                                {
                                    "batch": batch,
                                    "contact_fraction": 0.0,
                                    "contact_fraction_hours": 0.0,
                                    "confirmed_contact_duration_h": 0.0,
                                    "contact_radius_m": max(1.0, float(current_row["beaching_physical_radius_m"])),
                                    "intersection_length_m": 0.0,
                                    "source_feature_ids": ["deduplicated_shoreline_master"],
                                    "contact_intervals": [],
                                    "beaching_geometry_basis": "physical_slick_geometry",
                                },
                            )
                            row["contact_fraction"] = max(float(row["contact_fraction"]), max_fraction)
                            row["contact_fraction_hours"] = float(row["contact_fraction_hours"]) + fraction_hours
                            row["confirmed_contact_duration_h"] = float(row["confirmed_contact_duration_h"]) + physical_interval.duration_s / 3600.0
                            row["intersection_length_m"] = max(float(row["intersection_length_m"]), max_length_m)
                            row["contact_intervals"].append(physical_interval.as_dict())
                            physical_first_contact_event_s = physical_interval.entry_time_s if physical_first_contact_event_s is None else min(physical_first_contact_event_s, physical_interval.entry_time_s)
                            physical_interval_footprint = _swept_circle_footprint(
                                start_xy=(float(previous_row["x"]), float(previous_row["y"])),
                                end_xy=(float(current_row["x"]), float(current_row["y"])),
                                start_radius_m=float(previous_row["beaching_physical_radius_m"]),
                                end_radius_m=float(current_row["beaching_physical_radius_m"]),
                                start_fraction=physical_interval.entry_fraction,
                                end_fraction=physical_interval.exit_fraction,
                            )
                            if physical_interval_footprint is not None:
                                physical_interval_intersection = shoreline_master_measure_geometry.intersection(physical_interval_footprint)
                                if not physical_interval_intersection.is_empty and float(physical_interval_intersection.length) > 1.0e-9:
                                    physical_confirmed_contact_intersections.append(physical_interval_intersection)
                                    physical_confirmed_step_footprints.append(physical_interval_footprint)
                                    physical_contact_interval_records.append(
                                        {
                                            "batch_id": batch.get("batch_id"),
                                            "interval": physical_interval,
                                            "intersection": physical_interval_intersection,
                                            "intersection_length_m": float(physical_interval_intersection.length),
                                            "contact_fraction": max_fraction,
                                        }
                                    )

                currently_contacting_shoreline = bool(current_intersections)
                physical_currently_contacting_shoreline = bool(current_physical_intersections)
                if current_intersections:
                    contact_length_this_step = float(unary_union(current_intersections).length)
                    shoreline_max_instantaneous_length_m = max(shoreline_max_instantaneous_length_m, contact_length_this_step)
                physical_contact_length_this_step = 0.0
                if current_physical_intersections:
                    physical_contact_length_this_step = float(unary_union(current_physical_intersections).length)
                    physical_shoreline_max_instantaneous_length_m = max(physical_shoreline_max_instantaneous_length_m, physical_contact_length_this_step)

                if confirmed_step_footprints:
                    step_contact_footprint = _precision_geometry(unary_union(confirmed_step_footprints))
                    cumulative_confirmed_contact_footprint = (
                        step_contact_footprint
                        if cumulative_confirmed_contact_footprint is None
                        else _precision_geometry(unary_union([cumulative_confirmed_contact_footprint, step_contact_footprint]))
                    )
                    cumulative_intersection = shoreline_master_measure_geometry.intersection(cumulative_confirmed_contact_footprint)
                    shoreline_cumulative_unique_length_m = float(cumulative_intersection.length)
                    shoreline_affected_length_m = shoreline_cumulative_unique_length_m
                if physical_confirmed_step_footprints:
                    physical_step_contact_footprint = _precision_geometry(unary_union(physical_confirmed_step_footprints))
                    cumulative_physical_confirmed_contact_footprint = (
                        physical_step_contact_footprint
                        if cumulative_physical_confirmed_contact_footprint is None
                        else _precision_geometry(unary_union([cumulative_physical_confirmed_contact_footprint, physical_step_contact_footprint]))
                    )
                    physical_cumulative_intersection = shoreline_master_measure_geometry.intersection(cumulative_physical_confirmed_contact_footprint)
                    physical_shoreline_cumulative_unique_length_m = float(physical_cumulative_intersection.length)
                    physical_shoreline_affected_length_m = physical_shoreline_cumulative_unique_length_m

                if confirmed_contact_intersections:
                    if not ever_shoreline_contacted:
                        first_event_s = first_contact_event_s if first_contact_event_s is not None else time_s
                        first_shoreline_contact_h = first_event_s / 3600.0
                    ever_shoreline_contacted = True
                    if physical_confirmed_contact_intersections:
                        if not ever_physical_shoreline_contacted:
                            physical_event_s = physical_first_contact_event_s if physical_first_contact_event_s is not None else time_s
                            physical_first_shoreline_contact_h = physical_event_s / 3600.0
                        ever_physical_shoreline_contacted = True
                    minimum_shoreline_distance = 0.0
                    current_min_shore = 0.0 if currently_contacting_shoreline else current_min_shore

                    if contact_length_this_step > 0.0:
                        total_circumference = sum(max(2.0 * math.pi * float(row["contact_radius_m"]), 1.0) for row in (eligible_by_batch.values()))
                        contact_fraction_this_step = min(1.0, contact_length_this_step / max(total_circumference, 1.0))
                    else:
                        contact_fraction_this_step = max((float(row["contact_fraction"]) for row in eligible_by_batch.values()), default=0.0)
                    contact_zone_mass_kg = sum(float(row["batch"]["surface_mass_kg"]) * float(row["contact_fraction"]) for row in eligible_by_batch.values())
                    pre_beach_surface = surface_mass
                    pre_beach_radius = slick_equivalent_radius
                    if validated["shoreline_beaching_enabled"] and step > 0 and eligible_by_batch:
                        stranded_delta, beaching_ledger = _apply_empirical_shoreline_beaching(
                            list(eligible_by_batch.values()),
                            rate_per_h=float(validated["shoreline_beaching_rate_per_h"]),
                            step_dt_h=actual_step_s / 3600.0,
                        )
                        for ledger_row in beaching_ledger:
                            batch_id = ledger_row.get("batch_id")
                            for batch in batches:
                                if batch.get("batch_id") == batch_id:
                                    batch.setdefault("fate_transfer_ledger", []).append({"process": "shoreline_beaching", **ledger_row})

                    aggregate = self._aggregate_batches(batches)
                    surface_mass = aggregate["surface_mass_kg"]
                    surface_volume = surface_mass / density if density > 0.0 else 0.0
                    slick_physical_area = surface_volume / float(validated["assumed_slick_thickness_m"]) if surface_volume > 0.0 else 0.0
                    slick_equivalent_radius = math.sqrt(slick_physical_area / math.pi) if slick_physical_area > 0.0 else 0.0
                    slick_display_radius = max(slick_equivalent_radius, float(validated["initial_slick_radius_m"] or 0.0)) if surface_mass > SURFACE_SLICK_MASS_EPSILON_KG else 0.0
                    radius_basis = "physical_equivalent_radius" if slick_equivalent_radius >= float(validated["initial_slick_radius_m"] or 0.0) else "display_minimum_radius"

                    feature_geometry = unary_union(confirmed_contact_intersections)
                    possible_temporal_intervals = _merge_time_intervals(
                        [
                            (float(row["interval"].entry_time_s), float(row["interval"].exit_time_s))
                            for row in contact_interval_records
                        ]
                    )
                    physical_temporal_intervals = _merge_time_intervals(
                        [
                            (float(row["interval"].entry_time_s), float(row["interval"].exit_time_s))
                            for row in physical_contact_interval_records
                        ]
                    )
                    possible_temporal_union_duration_h = sum(end - start for start, end in possible_temporal_intervals) / 3600.0
                    physical_temporal_union_duration_h = sum(end - start for start, end in physical_temporal_intervals) / 3600.0
                    batch_exposure_duration_h_sum = sum(float(row["interval"].duration_s) for row in contact_interval_records) / 3600.0

                    contact_point = feature_geometry.representative_point()
                    earliest_record = min(contact_interval_records, key=lambda row: float(row["interval"].entry_time_s), default=None)
                    if earliest_record is not None:
                        interval = earliest_record["interval"]
                        for swept_row in swept_rows:
                            if swept_row["current"]["batch"].get("batch_id") != earliest_record.get("batch_id"):
                                continue
                            previous_row = swept_row["previous"]
                            current_row = swept_row["current"]
                            entry_geometry = _interpolated_batch_geometry(
                                start_xy=(float(previous_row["x"]), float(previous_row["y"])),
                                end_xy=(float(current_row["x"]), float(current_row["y"])),
                                start_radius_m=float(previous_row["contact_radius_m"]),
                                end_radius_m=float(current_row["contact_radius_m"]),
                                fraction=float(interval.entry_fraction),
                            )
                            if entry_geometry is not None:
                                entry_intersection = shoreline_master_measure_geometry.intersection(entry_geometry)
                                if not entry_intersection.is_empty:
                                    contact_point = entry_intersection.representative_point()
                                    break
                    contact_lat, contact_lon = coords.to_wgs84(float(contact_point.x), float(contact_point.y))
                    centre_lat, centre_lon = coords.to_wgs84(center_x, center_y)
                    if first_shoreline_contact_latitude is None:
                        first_shoreline_contact_latitude = contact_lat
                        first_shoreline_contact_longitude = contact_lon
                    feature_props = _safe_round(
                        {
                            "feature_role": "shoreline_contact",
                            "time_h": time_h,
                            "first_contact_time_h": first_shoreline_contact_h,
                            "contact_flag": True,
                            "current_contact_flag": currently_contacting_shoreline,
                            "event_center_latitude": centre_lat,
                            "event_center_longitude": centre_lon,
                            "contact_latitude": contact_lat,
                            "contact_longitude": contact_lon,
                            "instantaneous_unique_intersection_length_m": contact_length_this_step if currently_contacting_shoreline else 0.0,
                            "swept_intersection_length_m": float(unary_union([row["intersection"] for row in contact_interval_records]).length) if contact_interval_records else 0.0,
                            "cumulative_unique_intersection_length_m": shoreline_cumulative_unique_length_m,
                            "possible_cumulative_unique_length_m": shoreline_cumulative_unique_length_m,
                            "physical_instantaneous_unique_intersection_length_m": physical_contact_length_this_step if physical_currently_contacting_shoreline else 0.0,
                            "physical_swept_intersection_length_m": float(unary_union([row["intersection"] for row in physical_contact_interval_records]).length) if physical_contact_interval_records else 0.0,
                            "physical_cumulative_unique_length_m": physical_shoreline_cumulative_unique_length_m,
                            "contact_mass_fraction": contact_fraction_this_step,
                            "contact_zone_mass_kg": contact_zone_mass_kg,
                            "confirmed_contact_duration_h": possible_temporal_union_duration_h,
                            "temporal_union_contact_duration_h": possible_temporal_union_duration_h,
                            "physical_temporal_union_contact_duration_h": physical_temporal_union_duration_h,
                            "batch_exposure_duration_h_sum": batch_exposure_duration_h_sum,
                            "segment_id": "deduplicated_shoreline_master",
                            "source_feature_ids": sorted({item["feature_id"] for item in shoreline_local}),
                            "pre_beaching_surface_mass_kg": pre_beach_surface,
                            "post_beaching_surface_mass_kg": surface_mass,
                            "stranded_delta_kg": stranded_delta,
                            "stranded_mass_kg": aggregate["stranded_mass_kg"],
                            "slick_equivalent_radius_m": pre_beach_radius,
                            "post_beaching_slick_equivalent_radius_m": slick_equivalent_radius,
                            "slick_display_radius_m": slick_display_radius,
                            "beaching_model": "empirical_screening_first_order_contact_batch",
                            "beaching_rate_per_h": validated["shoreline_beaching_rate_per_h"],
                            "beaching_rate_basis": validated["shoreline_beaching_rate_basis"],
                        }
                    )
                    shoreline_contact_features.append({"type": "Feature", "properties": feature_props, "geometry": _wgs84_mapping(feature_geometry, coords)})
                    shoreline_event_rows.append(
                        _safe_round(
                            {
                                "time_h": time_h,
                                "first_contact_time_h": first_shoreline_contact_h,
                                "current_contact_flag": currently_contacting_shoreline,
                                "centre_latitude": centre_lat,
                                "centre_longitude": centre_lon,
                                "contact_latitude": contact_lat,
                                "contact_longitude": contact_lon,
                                "segment_id": "deduplicated_shoreline_master",
                                "source_feature_ids": sorted({item["feature_id"] for item in shoreline_local}),
                                "intersection_length_m": contact_length_this_step if currently_contacting_shoreline else 0.0,
                                "swept_intersection_length_m": feature_props["swept_intersection_length_m"],
                                "physical_swept_intersection_length_m": feature_props["physical_swept_intersection_length_m"],
                                "instantaneous_unique_intersection_length_m": contact_length_this_step if currently_contacting_shoreline else 0.0,
                                "cumulative_unique_intersection_length_m": shoreline_cumulative_unique_length_m,
                                "possible_cumulative_unique_intersection_length_m": shoreline_cumulative_unique_length_m,
                                "physical_cumulative_unique_intersection_length_m": physical_shoreline_cumulative_unique_length_m,
                                "confirmed_contact_duration_h": feature_props["confirmed_contact_duration_h"],
                                "temporal_union_contact_duration_h": feature_props["temporal_union_contact_duration_h"],
                                "physical_temporal_union_contact_duration_h": feature_props["physical_temporal_union_contact_duration_h"],
                                "batch_exposure_duration_h_sum": feature_props["batch_exposure_duration_h_sum"],
                                "contact_intervals": [row["interval"].as_dict() for row in contact_interval_records],
                                "physical_contact_intervals": [row["interval"].as_dict() for row in physical_contact_interval_records],
                                "contact_mass_fraction": contact_fraction_this_step,
                                "contact_zone_mass_kg": contact_zone_mass_kg,
                                "pre_beaching_surface_mass_kg": pre_beach_surface,
                                "post_beaching_surface_mass_kg": surface_mass,
                                "stranded_delta_kg": stranded_delta,
                                "stranded_mass_kg": aggregate["stranded_mass_kg"],
                                "slick_equivalent_radius_m": slick_equivalent_radius,
                                "slick_display_radius_m": slick_display_radius,
                                "beaching_ledger": beaching_ledger,
                            }
                        )
                    )
                    shoreline_results.append(
                        _safe_round(
                            {
                                "time_h": time_h,
                                "current_contact_flag": currently_contacting_shoreline,
                                "ever_contacted_flag": True,
                                "minimum_distance_m": 0.0 if currently_contacting_shoreline else current_min_shore,
                                "affected_shoreline_length_m": contact_length_this_step if currently_contacting_shoreline else 0.0,
                                "instantaneous_unique_intersection_length_m": contact_length_this_step if currently_contacting_shoreline else 0.0,
                                "swept_intersection_length_m": feature_props["swept_intersection_length_m"],
                                "cumulative_unique_intersection_length_m": shoreline_cumulative_unique_length_m,
                                "possible_cumulative_unique_intersection_length_m": shoreline_cumulative_unique_length_m,
                                "physical_cumulative_unique_intersection_length_m": physical_shoreline_cumulative_unique_length_m,
                                "physical_current_contact_flag": physical_currently_contacting_shoreline,
                                "physical_swept_intersection_length_m": feature_props["physical_swept_intersection_length_m"],
                                "physical_temporal_union_contact_duration_h": feature_props["physical_temporal_union_contact_duration_h"],
                                "contact_mass_fraction": contact_fraction_this_step,
                                "contact_zone_mass_kg": contact_zone_mass_kg,
                                "surface_mass_kg": surface_mass,
                                "slick_equivalent_radius_m": slick_equivalent_radius,
                                "slick_display_radius_m": slick_display_radius,
                                "stranded_mass_kg": aggregate["stranded_mass_kg"],
                                "beaching_model": "empirical_screening_first_order_contact_batch",
                            }
                        )
                    )
                    shoreline_status_recorded = True
                else:
                    currently_contacting_shoreline = False
            else:
                currently_contacting_shoreline = False

            if not shoreline_status_recorded and not currently_contacting_shoreline and validated["shoreline_enabled"] and not math.isinf(current_min_shore):
                shoreline_results.append(
                    _safe_round(
                        {
                            "time_h": time_h,
                            "current_contact_flag": False,
                            "ever_contacted_flag": ever_shoreline_contacted,
                            "minimum_distance_m": current_min_shore,
                            "affected_shoreline_length_m": 0.0,
                            "instantaneous_unique_intersection_length_m": 0.0,
                            "swept_intersection_length_m": 0.0,
                            "cumulative_unique_intersection_length_m": shoreline_cumulative_unique_length_m,
                            "contact_mass_fraction": 0.0,
                            "contact_zone_mass_kg": 0.0,
                            "surface_mass_kg": surface_mass,
                            "slick_equivalent_radius_m": slick_equivalent_radius,
                            "slick_display_radius_m": slick_display_radius,
                            "stranded_mass_kg": aggregate["stranded_mass_kg"],
                        }
                    )
                )

            for receptor in validated["receptor_features"]:
                name = str(receptor.get("name") or "Receptor")
                state = receptor_state[name]
                local_geom = receptor_local.get(name)
                if local_geom is None:
                    continue
                if current_physical_union is not None:
                    edge_distance = max(0.0, float(local_geom.distance(current_physical_union)))
                    geometric_contact = bool(surface_mass > SURFACE_SLICK_MASS_EPSILON_KG and current_physical_union.intersects(local_geom))
                else:
                    edge_distance = math.inf
                    geometric_contact = False
                possible_edge_distance = max(0.0, float(local_geom.distance(current_union))) if current_union is not None else math.inf
                receptor_intervals: list[dict[str, Any]] = []
                possible_interval_rows: list[dict[str, Any]] = []
                swept_minimum_distance_m = edge_distance
                swept_possible_minimum_distance_m = possible_edge_distance
                for swept_row in swept_rows:
                    previous_row = swept_row["previous"]
                    current_row = swept_row["current"]
                    physical_min_distance, physical_min_fraction = _minimum_swept_edge_distance(
                        start_xy=(float(previous_row["x"]), float(previous_row["y"])),
                        end_xy=(float(current_row["x"]), float(current_row["y"])),
                        start_radius_m=float(previous_row["physical_radius_m"]),
                        end_radius_m=float(current_row["physical_radius_m"]),
                        target_geometry=local_geom,
                    )
                    if physical_min_distance < swept_minimum_distance_m:
                        swept_minimum_distance_m = physical_min_distance
                    possible_min_distance, _ = _minimum_swept_edge_distance(
                        start_xy=(float(previous_row["x"]), float(previous_row["y"])),
                        end_xy=(float(current_row["x"]), float(current_row["y"])),
                        start_radius_m=float(previous_row["contact_radius_m"]),
                        end_radius_m=float(current_row["contact_radius_m"]),
                        target_geometry=local_geom,
                    )
                    if possible_min_distance < swept_possible_minimum_distance_m:
                        swept_possible_minimum_distance_m = possible_min_distance
                    if not swept_row.get("physical_geometry") or not swept_row["physical_geometry"].intersects(local_geom):
                        continue
                    intervals = _contact_intervals(
                        start_xy=(float(previous_row["x"]), float(previous_row["y"])),
                        end_xy=(float(current_row["x"]), float(current_row["y"])),
                        start_radius_m=float(previous_row["physical_radius_m"]),
                        end_radius_m=float(current_row["physical_radius_m"]),
                        target_geometry=local_geom,
                        start_time_s=float(swept_row.get("start_time_s", previous_time_s)),
                        end_time_s=float(swept_row.get("end_time_s", time_s)),
                    )
                    for interval in intervals:
                        record = {
                            "batch_id": current_row["batch"].get("batch_id"),
                            "receptor_feature_id": receptor.get("feature_id") or name,
                            "name": name,
                            **interval.as_dict(),
                        }
                        receptor_intervals.append(record)
                        current_row["batch"].setdefault("receptor_contact_intervals", []).append(record)
                merged_intervals = _merge_time_intervals([(float(row["entry_time_s"]), float(row["exit_time_s"])) for row in receptor_intervals])
                swept_contact = bool(merged_intervals)
                event_time_s = min((start for start, _ in merged_intervals), default=time_s)
                edge_distance = min(edge_distance, swept_minimum_distance_m)
                possible_edge_distance = min(possible_edge_distance, swept_possible_minimum_distance_m)
                within_buffer = edge_distance <= float(state["buffer_distance_m"])
                if geometric_contact or swept_contact:
                    state["minimum_distance_m"] = 0.0
                else:
                    state["minimum_distance_m"] = min(float(state["minimum_distance_m"]), edge_distance)
                state["minimum_physical_distance_m"] = min(float(state.get("minimum_physical_distance_m", math.inf)), edge_distance)
                state["minimum_possible_envelope_distance_m"] = min(float(state.get("minimum_possible_envelope_distance_m", math.inf)), possible_edge_distance)
                state["maximum_surface_mass_kg"] = max(float(state["maximum_surface_mass_kg"]), surface_mass)
                state["within_buffer_flag"] = bool(state["within_buffer_flag"] or within_buffer)
                if geometric_contact or swept_contact:
                    if not state["geometric_contact_flag"]:
                        state["first_contact_time_h"] = event_time_s / 3600.0
                    state["geometric_contact_flag"] = True
                    state["contact_flag"] = True
                    state["ever_contacted"] = True
                    interval_duration_s = sum(end - start for start, end in merged_intervals)
                    if not merged_intervals and geometric_contact and step > 0:
                        interval_duration_s = actual_step_s
                    state["contact_duration_h"] = float(state["contact_duration_h"]) + interval_duration_s / 3600.0
                    state["currently_contacting"] = geometric_contact
                    state["exposure_flag"] = "contact"
                    state.setdefault("contact_intervals", []).extend(
                        {"entry_time_h": start / 3600.0, "exit_time_h": end / 3600.0, "duration_h": (end - start) / 3600.0}
                        for start, end in merged_intervals
                    )
                    completed_exits = [end for _, end in merged_intervals if end < time_s - 1.0e-6 or not geometric_contact]
                    if completed_exits:
                        state["last_exit_time_h"] = max(completed_exits) / 3600.0
                    if geometric_contact and not merged_intervals:
                        state.setdefault("contact_intervals", []).append({"entry_time_h": previous_time_s / 3600.0, "exit_time_h": time_h, "duration_h": actual_step_s / 3600.0})
                        if not geometric_contact:
                            state["last_exit_time_h"] = time_h
                    event_feature = {
                        "type": "Feature",
                        "properties": {
                            "feature_role": "receptor_contact",
                            "receptor_feature_id": receptor.get("feature_id") or name,
                            "name": name,
                            "time_h": time_h,
                            "first_contact_time_h": state["first_contact_time_h"],
                            "current_contact_flag": geometric_contact,
                            "swept_contact_flag": swept_contact,
                            "exposure_flag": state["exposure_flag"],
                            "minimum_distance_m": 0.0,
                            "contact_duration_h": interval_duration_s / 3600.0,
                            "contact_intervals": [
                                {"entry_time_h": start / 3600.0, "exit_time_h": end / 3600.0, "duration_h": (end - start) / 3600.0}
                                for start, end in merged_intervals
                            ],
                        },
                        "geometry": receptor.get("geometry"),
                    }
                    receptor_contact_features.append(event_feature)
                    receptor_event_rows.append(_safe_round(event_feature["properties"]))
                else:
                    state["currently_contacting"] = False
                    if within_buffer:
                        if state["exposure_flag"] == "no_contact":
                            state["exposure_flag"] = "within_buffer"
                        receptor_contact_features.append({"type": "Feature", "properties": {"feature_role": "receptor_buffer", "name": name, "time_h": time_h, "exposure_flag": "within_buffer", "minimum_distance_m": edge_distance}, "geometry": receptor.get("geometry")})
                    elif edge_distance <= max(float(state["buffer_distance_m"]) * 2.0, 1000.0) and state["exposure_flag"] == "no_contact":
                        state["exposure_flag"] = "near_miss"
                        state["near_miss_flag"] = True

            if previous_surface_presence_mass_kg is None:
                if surface_mass > SURFACE_SLICK_MASS_EPSILON_KG:
                    surface_presence_end_s = time_s
            else:
                if surface_mass > SURFACE_SLICK_MASS_EPSILON_KG:
                    surface_presence_end_s = time_s
                elif previous_surface_presence_mass_kg > SURFACE_SLICK_MASS_EPSILON_KG and surface_mass <= SURFACE_SLICK_MASS_EPSILON_KG:
                    surface_presence_end_s = _surface_presence_crossing_time_s(
                        previous_time_s=previous_surface_presence_time_s,
                        current_time_s=time_s,
                        previous_surface_mass_kg=previous_surface_presence_mass_kg,
                        current_surface_mass_kg=surface_mass,
                        validated=validated,
                    )
            previous_surface_presence_mass_kg = surface_mass
            previous_surface_presence_time_s = time_s
            should_record = step == 0 or time_s + 1e-9 >= next_output_s or step == steps
            if should_record:
                lat, lon = coords.to_wgs84(center_x, center_y)
                tracked = aggregate["surface_mass_kg"] + aggregate["evaporated_mass_kg"] + aggregate["dispersed_mass_kg"] + aggregate["dissolved_mass_kg"] + aggregate["stranded_mass_kg"]
                residual = aggregate["released_mass_kg"] - tracked
                residual_percent = (residual / aggregate["released_mass_kg"] * 100.0) if aggregate["released_mass_kg"] else 0.0
                emulsion_volume = surface_volume / max(1e-9, 1.0 - aggregate["water_fraction"]) if surface_volume else 0.0
                max_contact_screening_radius_m = max((float(item["contact_radius_m"]) for item in current_footprints), default=0.0)
                max_diffusion_contact_radius_m = max((float(item["diffusion_radius_m"]) for item in current_footprints), default=0.0)
                row = {
                    "time_h": round(time_h, 6),
                    "centre_latitude": lat,
                    "centre_longitude": lon,
                    "centre_x_m": center_x,
                    "centre_y_m": center_y,
                    "released_mass_kg": aggregate["released_mass_kg"],
                    "surface_mass_kg": aggregate["surface_mass_kg"],
                    "surface_volume_m3": surface_volume,
                    "evaporated_mass_kg": aggregate["evaporated_mass_kg"],
                    "dispersed_mass_kg": aggregate["dispersed_mass_kg"],
                    "dissolved_mass_kg": aggregate["dissolved_mass_kg"],
                    "stranded_mass_kg": aggregate["stranded_mass_kg"],
                    "water_fraction": aggregate["water_fraction"],
                    "emulsified_volume_m3": emulsion_volume,
                    "slick_physical_area_m2": slick_physical_area,
                    "slick_equivalent_radius_m": slick_equivalent_radius,
                    "slick_display_radius_m": slick_display_radius,
                    "radius_basis": radius_basis,
                    "slick_area_m2": slick_physical_area,
                    "slick_radius_m": slick_equivalent_radius,
                    "particle_cloud_radius_m": particle_cloud_radius,
                    "possible_contact_envelope_radius_m": max_contact_screening_radius_m,
                    "diffusion_contact_radius_m": max_diffusion_contact_radius_m,
                    "current_shoreline_contact": currently_contacting_shoreline,
                    "physical_current_shoreline_contact": physical_currently_contacting_shoreline,
                    "ever_shoreline_contacted": ever_shoreline_contacted,
                    "physical_ever_shoreline_contacted": ever_physical_shoreline_contacted,
                    "minimum_shoreline_distance_m": None if math.isinf(current_min_shore) else current_min_shore,
                    "mass_balance_error_kg": residual,
                    "mass_balance_error_percent": residual_percent,
                }
                time_series.append(_safe_round(row))
                mass_balance_rows.append(
                    _safe_round(
                        {
                            "time_h": time_h,
                            "released_mass_kg": aggregate["released_mass_kg"],
                            "surface_mass_kg": aggregate["surface_mass_kg"],
                            "evaporated_mass_kg": aggregate["evaporated_mass_kg"],
                            "naturally_dispersed_mass_kg": aggregate["dispersed_mass_kg"],
                            "dissolved_mass_kg": aggregate["dissolved_mass_kg"],
                            "stranded_mass_kg": aggregate["stranded_mass_kg"],
                            "mass_balance_error_kg": residual,
                            "mass_balance_error_percent": residual_percent,
                        }
                    )
                )
                batch_history.append({"time_h": time_h, "batch_count": len(batches), **_safe_round(aggregate)})
                centreline_coords.append([lon, lat])
                if slick_equivalent_radius > 0.0:
                    slick_features.append(
                        {
                            "type": "Feature",
                            "properties": {
                                "feature_role": "slick_radius_polygon",
                                "time_h": time_h,
                                "slick_equivalent_radius_m": slick_equivalent_radius,
                                "slick_display_radius_m": slick_display_radius,
                                "slick_physical_area_m2": slick_physical_area,
                                "surface_mass_kg": aggregate["surface_mass_kg"],
                                "radius_basis": radius_basis,
                            },
                            "geometry": _circle_polygon_geojson_projected(center_x, center_y, slick_equivalent_radius, coords),
                        }
                    )
                if current_footprints:
                    envelope_radius_from_centre_m = max(
                        (
                            math.hypot(float(item["x"]) - center_x, float(item["y"]) - center_y)
                            + float(item["contact_radius_m"])
                            for item in current_footprints
                        ),
                        default=0.0,
                    )
                    contact_envelope_features.append(
                        {
                            "type": "Feature",
                            "properties": {
                                "feature_role": "possible_contact_envelope",
                                "time_h": time_h,
                                "basis": "conservative_bounding_circle_around_batch_contact_envelopes",
                                "screening_only": True,
                                "not_physical_slick_extent": True,
                                "possible_contact_envelope_radius_m": envelope_radius_from_centre_m,
                                "maximum_batch_contact_radius_m": max_contact_screening_radius_m,
                            },
                            "geometry": _circle_polygon_geojson_projected(center_x, center_y, envelope_radius_from_centre_m, coords),
                        }
                    )
                next_output_s += output_interval_s

            max_physical_area = max(max_physical_area, slick_physical_area)
            max_equivalent_radius = max(max_equivalent_radius, slick_equivalent_radius)
            max_display_radius = max(max_display_radius, slick_display_radius)
            previous_time_s = time_s

        final_row = time_series[-1] if time_series else {}
        receptor_results = []
        for state in receptor_state.values():
            row = dict(state)
            if math.isinf(float(row["minimum_distance_m"])):
                row["minimum_distance_m"] = None
            receptor_results.append(_safe_round(row))

        final_batch_ledger: list[dict[str, Any]] = []
        for batch in batches:
            contact_radius_m, physical_radius_m, diffusion_radius_m = _batch_contact_radius_m(
                batch,
                time_s=sim_s,
                density_kg_m3=density,
                slick_thickness_m=float(validated["assumed_slick_thickness_m"]),
                diffusion_enabled=bool(validated["diffusion_enabled"]),
                diffusivity_m2_s=float(validated["horizontal_diffusivity_m2_s"]),
            )
            batch_lat, batch_lon = coords.to_wgs84(float(batch.get("x", 0.0)), float(batch.get("y", 0.0)))
            final_batch_ledger.append(
                _safe_round(
                    {
                        "batch_id": batch.get("batch_id"),
                        "release_time_s": batch.get("release_time_s"),
                        "release_time_h": float(batch.get("release_time_s", 0.0)) / 3600.0,
                        "age_h": max(0.0, (sim_s - float(batch.get("release_time_s", 0.0))) / 3600.0),
                        "initial_mass_kg": batch.get("initial_mass_kg"),
                        "surface_mass_kg": batch.get("surface_mass_kg"),
                        "evaporated_mass_kg": batch.get("evaporated_mass_kg"),
                        "dispersed_mass_kg": batch.get("dispersed_mass_kg"),
                        "dissolved_mass_kg": batch.get("dissolved_mass_kg"),
                        "stranded_mass_kg": batch.get("stranded_mass_kg"),
                        "volatile_surface_mass_kg": batch.get("volatile_surface_mass_kg"),
                        "water_fraction": batch.get("water_fraction"),
                        "x_m": batch.get("x"),
                        "y_m": batch.get("y"),
                        "latitude": batch_lat,
                        "longitude": batch_lon,
                        "physical_radius_m": physical_radius_m,
                        "diffusion_radius_m": diffusion_radius_m,
                        "contact_screening_radius_m": contact_radius_m,
                        "shoreline_contact_intervals": batch.get("shoreline_contact_intervals", []),
                        "receptor_contact_intervals": batch.get("receptor_contact_intervals", []),
                        "fate_transfer_ledger": batch.get("fate_transfer_ledger", []),
                    }
                )
            )

        max_mass_error_percent = max((abs(float(row.get("mass_balance_error_percent") or 0.0)) for row in mass_balance_rows), default=0.0)
        if max_mass_error_percent > float(validated["mass_balance_tolerance_percent"]):
            warnings.append("Mass-balance error exceeds the configured tolerance; result is advisory.")
            validity_findings.append({"severity": "advisory", "code": "MASS_BALANCE_TOLERANCE_EXCEEDED", "message": "Mass-balance error exceeds the configured tolerance."})

        domain_extent_m = max(
            max_contact_extent_m,
            max(
                (
                    max(abs(float(row.get("centre_x_m") or 0.0)), abs(float(row.get("centre_y_m") or 0.0)))
                    + float(row.get("slick_equivalent_radius_m") or 0.0)
                    + float(row.get("particle_cloud_radius_m") or 0.0)
                    for row in time_series
                ),
                default=0.0,
            ),
        )
        if coords.mode == "equirectangular" and domain_extent_m > EQUIRECTANGULAR_WARNING_EXTENT_M:
            validity_findings.append({"severity": "advisory", "code": "EQUIRECTANGULAR_DOMAIN_WARNING", "message": f"Equirectangular domain extent {domain_extent_m:.0f} m exceeds the preferred screening extent."})
            warnings.append("Equirectangular fallback domain exceeds the preferred screening extent.")
        if coords.mode == "equirectangular" and domain_extent_m > EQUIRECTANGULAR_REJECT_EXTENT_M:
            validity_findings.append({"severity": "invalid", "code": "EQUIRECTANGULAR_DOMAIN_LIMIT", "message": f"Equirectangular domain extent {domain_extent_m:.0f} m exceeds the configured limit."})

        risk = self._risk_evaluation(
            released_volume=float(validated["released_volume_m3"]),
            surface_oil_duration_h=surface_presence_end_s / 3600.0,
            ever_shoreline_contacted=ever_shoreline_contacted,
            first_shoreline_contact_h=first_shoreline_contact_h,
            minimum_shoreline_distance=minimum_shoreline_distance,
            receptor_results=receptor_results,
            response_mobilisation_time_h=float(validated["response_mobilisation_time_h"] or 0.0),
        )

        screening_run_status = "within_configured_limits"
        if any(row["severity"] == "invalid" for row in validity_findings):
            screening_run_status = "invalid"
        elif validity_findings:
            screening_run_status = "advisory"
        formal_validation_status = "not_validated"
        calculation_validity_status = screening_run_status
        model_validity_status = screening_run_status
        risk_result_status = "not_assessable_due_to_invalid_run" if screening_run_status == "invalid" else "screening_result"
        intended_use_status = "screening_only"
        input_data_quality_status = f"screening_quality_{str(validated.get('oil_quality_rating') or 'unknown').lower()}"
        geometry_provenance = [
            {
                "geometry_role": "shoreline",
                "feature_id": item["feature_id"],
                "geometry_type": item["source_geometry"].get("type") if isinstance(item.get("source_geometry"), dict) else None,
                "properties": item.get("properties", {}),
                "length_m": float(item["measure_geometry"].length) if item.get("measure_geometry") is not None else 0.0,
            }
            for item in shoreline_local
        ] + [
            {
                "geometry_role": "receptor",
                "feature_id": receptor.get("feature_id") or receptor.get("name"),
                "name": receptor.get("name"),
                "geometry_type": receptor.get("geometry", {}).get("type") if isinstance(receptor.get("geometry"), dict) else None,
                "properties": {
                    "type": receptor.get("type"),
                    "sensitivity": receptor.get("sensitivity"),
                    "buffer_distance_m": receptor.get("buffer_distance_m"),
                },
            }
            for receptor in validated["receptor_features"]
        ]

        geometry_layers = {
            "metadata": {
                "module_version": self.version,
                "reference_data_version": REFERENCE_DATA_VERSION,
                "risk_config_version": RISK_CONFIG_VERSION,
                "projection": coords.metadata,
            },
            "offshore_facility": {"type": "Feature", "properties": {"name": validated["facility_name"], "feature_role": "facility"}, "geometry": {"type": "Point", "coordinates": [validated["facility_longitude"], validated["facility_latitude"]]}},
            "spill_source": {"type": "Feature", "properties": {"scenario_name": validated["scenario_name"], "facility_name": validated["facility_name"], "feature_role": "spill_source"}, "geometry": {"type": "Point", "coordinates": [validated["spill_longitude"], validated["spill_latitude"]]}},
            "centreline_path": {"type": "Feature", "properties": {"scenario_name": validated["scenario_name"], "feature_role": "centreline"}, "geometry": {"type": "LineString", "coordinates": centreline_coords}},
            "shoreline_screening_geometry": {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"name": item.get("properties", {}).get("name") or f"Shoreline {index + 1}", "source_feature_id": item["feature_id"], "feature_role": "shoreline", **dict(item.get("properties") or {})}, "geometry": item["source_geometry"]} for index, item in enumerate(shoreline_local) if isinstance(item.get("source_geometry"), dict)]},
            "receptor_screening_features": {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"name": receptor.get("name"), "source_feature_id": receptor.get("feature_id"), "receptor_type": receptor.get("type"), "sensitivity": receptor.get("sensitivity"), "buffer_distance_m": receptor.get("buffer_distance_m"), "feature_role": "receptor"}, "geometry": receptor.get("geometry")} for receptor in validated["receptor_features"] if isinstance(receptor, dict) and isinstance(receptor.get("geometry"), dict)]},
            "slick_polygons": {"type": "FeatureCollection", "features": slick_features},
            "possible_contact_envelopes": {"type": "FeatureCollection", "features": contact_envelope_features},
            "shoreline_contact_segments": {"type": "FeatureCollection", "features": shoreline_contact_features},
            "shoreline_intersections": {"type": "FeatureCollection", "features": shoreline_contact_features},
            "receptor_contact_features": {"type": "FeatureCollection", "features": receptor_contact_features},
        }
        export_features: list[dict[str, Any]] = [
            geometry_layers["offshore_facility"],
            geometry_layers["spill_source"],
            geometry_layers["centreline_path"],
            *geometry_layers["shoreline_screening_geometry"]["features"],
            *geometry_layers["receptor_screening_features"]["features"],
            *slick_features,
            *contact_envelope_features,
            *shoreline_contact_features,
            *receptor_contact_features,
        ]
        for feature in export_features:
            if not isinstance(feature, dict):
                continue
            properties = dict(feature.get("properties") or {})
            properties.setdefault("feature_type", properties.get("feature_role") or properties.get("radius_basis") or "oil_spill_feature")
            properties.setdefault("module_version", self.version)
            properties.setdefault("formal_validation_status", formal_validation_status)
            properties.setdefault("intended_use_status", intended_use_status)
            properties.setdefault("screening_run_status", screening_run_status)
            feature["properties"] = properties
        geojson_export = {
            "type": "FeatureCollection",
            "features": export_features,
            "properties": {
                "geometry_schema_version": "oil-spill-geojson-v0.4.0",
                "module_version": self.version,
                "reference_data_version": REFERENCE_DATA_VERSION,
                "risk_config_version": RISK_CONFIG_VERSION,
                "formal_validation_status": formal_validation_status,
                "intended_use_status": intended_use_status,
                "screening_run_status": screening_run_status,
                "risk_result_status": risk_result_status,
                "disclaimer": DISCLAIMER,
                "feature_count": len(export_features),
            },
        }
        runtime_identity = _runtime_identity()
        risk_config_identity = {
            "path": RISK_CONFIG_BUNDLE.path,
            "sha256": RISK_CONFIG_BUNDLE.raw_bytes_sha256,
            "canonical_sha256": RISK_CONFIG_BUNDLE.canonical_sha256,
            "load_status": "loaded_fail_closed",
            "version": RISK_CONFIG_BUNDLE.version,
            "status": RISK_CONFIG_BUNDLE.status,
            "basis": RISK_CONFIG_BUNDLE.basis,
        }
        risk_config_content = _deep_thaw(RISK_CONFIG)
        ledger_released_mass = sum(float(batch.get("initial_mass_kg") or 0.0) for batch in batches)
        ledger_tracked_mass = sum(
            float(batch.get("surface_mass_kg") or 0.0)
            + float(batch.get("evaporated_mass_kg") or 0.0)
            + float(batch.get("dispersed_mass_kg") or 0.0)
            + float(batch.get("dissolved_mass_kg") or 0.0)
            + float(batch.get("stranded_mass_kg") or 0.0)
            for batch in batches
        )

        component_hashes = {
            "original_input": _canonical_hash(validated["original_input"]),
            "resolved_input": _canonical_hash(self._inputs_used(validated)),
            "geometry": _canonical_hash({"shoreline_geojson": validated["shoreline_geojson"], "receptors": validated["receptor_features"], "projection": coords.metadata}),
            "risk_config": _canonical_hash(risk_config_content),
            "risk_config_identity": _canonical_hash(risk_config_identity),
            "runtime_identity": _canonical_hash(runtime_identity),
            "time_series": _canonical_hash(time_series),
            "shoreline_events": _canonical_hash(shoreline_event_rows),
            "receptor_events": _canonical_hash(receptor_event_rows),
            "receptor_results": _canonical_hash(receptor_results),
            "batch_history": _canonical_hash(batch_history),
            "batch_ledger": _canonical_hash(final_batch_ledger),
            "probability_geometry_steps": _canonical_hash(probability_geometry_steps),
            "geometry_provenance": _canonical_hash(geometry_provenance),
            "geojson_content_without_result_hash": _canonical_hash(_canonical_geojson_content_for_hash(geojson_export)),
        }
        component_hashes["geojson_export"] = component_hashes["geojson_content_without_result_hash"]

        metrics = {
            "released_mass_kg": round(total_mass, 6),
            "released_volume_m3": round(float(validated["released_volume_m3"]), 6),
            "release_mass_source": validated["release_mass_source"],
            "final_surface_mass_kg": final_row.get("surface_mass_kg", 0.0),
            "evaporated_mass_kg": final_row.get("evaporated_mass_kg", 0.0),
            "dispersed_mass_kg": final_row.get("dispersed_mass_kg", 0.0),
            "dissolved_mass_kg": final_row.get("dissolved_mass_kg", 0.0),
            "stranded_mass_kg": final_row.get("stranded_mass_kg", 0.0),
            "final_water_fraction": final_row.get("water_fraction", 0.0),
            "emulsified_volume_m3": final_row.get("emulsified_volume_m3", 0.0),
            "max_slick_physical_area_m2": round(max_physical_area, 6),
            "max_slick_equivalent_radius_m": round(max_equivalent_radius, 6),
            "max_slick_display_radius_m": round(max_display_radius, 6),
            "max_slick_area_m2": round(max_physical_area, 6),
            "max_slick_radius_m": round(max_equivalent_radius, 6),
            "calculation_domain_extent_m": round(domain_extent_m, 6),
            "shoreline_contact": ever_shoreline_contacted,
            "ever_shoreline_contacted": ever_shoreline_contacted,
            "currently_contacting_shoreline": currently_contacting_shoreline,
            "first_shoreline_contact_h": first_shoreline_contact_h,
            "first_shoreline_contact_time_h": first_shoreline_contact_h,
            "possible_shoreline_contact": ever_shoreline_contacted,
            "possible_currently_contacting_shoreline": currently_contacting_shoreline,
            "possible_first_shoreline_contact_h": first_shoreline_contact_h,
            "possible_contact_coast_length_m": round(shoreline_affected_length_m, 6),
            "possible_cumulative_unique_length_m": round(shoreline_cumulative_unique_length_m, 6),
            "physical_shoreline_contact": ever_physical_shoreline_contacted,
            "physical_currently_contacting_shoreline": physical_currently_contacting_shoreline,
            "physical_first_shoreline_contact_h": physical_first_shoreline_contact_h,
            "physical_affected_coast_length_m": round(physical_shoreline_affected_length_m, 6),
            "physical_cumulative_unique_length_m": round(physical_shoreline_cumulative_unique_length_m, 6),
            "physical_max_instantaneous_intersection_length_m": round(physical_shoreline_max_instantaneous_length_m, 6),
            "shoreline_contact_latitude": None if first_shoreline_contact_latitude is None else round(first_shoreline_contact_latitude, 6),
            "shoreline_contact_longitude": None if first_shoreline_contact_longitude is None else round(first_shoreline_contact_longitude, 6),
            "shoreline_affected_length_m": round(shoreline_affected_length_m, 6),
            "affected_coast_length_m": round(shoreline_affected_length_m, 6),
            "shoreline_max_instantaneous_intersection_length_m": round(shoreline_max_instantaneous_length_m, 6),
            "shoreline_cumulative_unique_length_m": round(shoreline_cumulative_unique_length_m, 6),
            "minimum_shoreline_distance_m": None if math.isinf(minimum_shoreline_distance) else round(minimum_shoreline_distance, 6),
            "receptor_count": len(validated["receptor_features"]),
            "shoreline_geometry_count": len(validated["shoreline_geometries"]),
            "time_step_count": steps,
            "output_record_count": len(time_series),
            "risk_score": risk["raw_risk_score"],
            "risk_category": risk["final_risk_category"],
            "raw_risk_score": risk["raw_risk_score"],
            "raw_risk_category": risk["raw_risk_category"],
            "final_risk_category": risk["final_risk_category"],
            "overrides_applied": risk["overrides_applied"],
            "risk_config_version": RISK_CONFIG_VERSION,
            "model_validity_status": model_validity_status,
            "screening_run_status": screening_run_status,
            "formal_validation_status": formal_validation_status,
            "calculation_validity_status": calculation_validity_status,
            "risk_result_status": risk_result_status,
            "input_data_quality_status": input_data_quality_status,
            "intended_use_status": intended_use_status,
            "mass_balance_error_kg": final_row.get("mass_balance_error_kg", 0.0),
            "mass_balance_error_percent": final_row.get("mass_balance_error_percent", 0.0),
            "batch_ledger_mass_residual_kg": round(ledger_released_mass - ledger_tracked_mass, 9),
        }
        scientific_scalar_result_hash = _canonical_hash(
            {
                "hash_contract": "oil-spill-scientific-scalar-result-v0.4.0",
                "module_version": self.version,
                "resolved_input": self._inputs_used(validated),
                "metrics": metrics,
                "time_series": time_series,
                "mass_balance_rows": mass_balance_rows,
                "shoreline_events": shoreline_event_rows,
                "receptor_events": receptor_event_rows,
                "receptor_results": receptor_results,
                "batch_ledger": final_batch_ledger,
                "probability_geometry_steps": probability_geometry_steps,
                "risk_evaluation": risk,
            }
        )
        component_hashes["scientific_scalar_result"] = scientific_scalar_result_hash
        result_summary_seed = {"metrics": metrics, "component_hashes": component_hashes, "model_validity_findings": validity_findings}
        component_hashes["result_summary"] = _canonical_hash(result_summary_seed)
        result_hash = _canonical_hash({"component_hashes": component_hashes, "module_version": self.version, "reference_data_version": REFERENCE_DATA_VERSION})
        geojson_export["properties"]["geojson_content_without_result_hash"] = component_hashes["geojson_content_without_result_hash"]
        geojson_export["properties"]["result_hash"] = result_hash
        for feature in geojson_export["features"]:
            if isinstance(feature, dict):
                properties = dict(feature.get("properties") or {})
                properties.setdefault("geojson_content_without_result_hash", component_hashes["geojson_content_without_result_hash"])
                properties.setdefault("result_hash", result_hash)
                feature["properties"] = properties

        module_result = {
            "title": self.title,
            "module_version": self.version,
            "model_version": self.version,
            "reference_data_version": REFERENCE_DATA_VERSION,
            "risk_config_version": RISK_CONFIG_VERSION,
            "summary_lines": [
                f"Simulation duration was {validated['simulation_duration_h']} h.",
                f"Final surface oil mass is {metrics['final_surface_mass_kg']} kg.",
                f"Screening risk category is {risk['final_risk_category']}.",
                f"Screening run status is {screening_run_status}.",
                f"Formal validation status is {formal_validation_status}; intended use is {intended_use_status}.",
            ],
            "original_inputs": validated["original_input"],
            "inputs_used": self._inputs_used(validated),
            "assumptions": validated["assumptions"],
            "warnings": warnings,
            "method_lines": METHODOLOGY_LINES,
            "limitations": [DISCLAIMER],
            "projection": coords.metadata,
            "model_validity_status": model_validity_status,
            "screening_run_status": screening_run_status,
            "formal_validation_status": formal_validation_status,
            "calculation_validity_status": calculation_validity_status,
            "risk_result_status": risk_result_status,
            "input_data_quality_status": input_data_quality_status,
            "intended_use_status": intended_use_status,
            "model_validity_findings": validity_findings,
            "risk_evaluation": risk,
            "risk_config": risk_config_content,
            "risk_config_identity": risk_config_identity,
            "risk_factors": risk["risk_factors"],
            "time_series": time_series,
            "mass_balance_rows": mass_balance_rows,
            "batch_history": batch_history,
            "batch_ledger": final_batch_ledger,
            "probability_geometry_steps": probability_geometry_steps,
            "geometry_provenance": geometry_provenance,
            "runtime_identity": runtime_identity,
            "receptor_results": receptor_results,
            "shoreline_results": shoreline_results,
            "shoreline_events": shoreline_event_rows,
            "receptor_events": receptor_event_rows,
            "geometry_layers": geometry_layers,
            "geojson": geojson_export,
            "geojson_export": geojson_export,
            "component_hashes": component_hashes,
            "scientific_scalar_result_hash": scientific_scalar_result_hash,
            "result_hash": result_hash,
            "calculation_log": [
                "Validated Rev A oil-spill screening payload.",
                f"Resolved released inventory from {validated['release_mass_source']}.",
                f"Executed {self.version} batch-age advection/weathering simulation.",
                "Applied current-contact shoreline stranding using a time-based coefficient.",
                "Generated mass-balance, GeoJSON, receptor, shoreline, risk, and reproducibility outputs.",
            ],
        }
        return {
            "warning": self.warning,
            "metrics": metrics,
            "recommendations": {
                "review_note": "Use this as preliminary screening only; validate against specialist spill tools for emergency, regulatory, or final EIA use.",
                "workflow_hint": "Review warnings, confirm metocean/oil assumptions, then compare scenarios before using results in planning decisions.",
                "risk_category": risk["final_risk_category"],
                "model_validity_status": model_validity_status,
                "screening_run_status": screening_run_status,
                "formal_validation_status": formal_validation_status,
                "calculation_validity_status": calculation_validity_status,
                "risk_result_status": risk_result_status,
                "intended_use_status": intended_use_status,
            },
            "chart": {
                "title": "Final mass balance",
                "series": [
                    {"label": "Surface", "value": float(metrics["final_surface_mass_kg"] or 0.0)},
                    {"label": "Evaporated", "value": float(metrics["evaporated_mass_kg"] or 0.0)},
                    {"label": "Dispersed", "value": float(metrics["dispersed_mass_kg"] or 0.0)},
                    {"label": "Stranded", "value": float(metrics["stranded_mass_kg"] or 0.0)},
                ],
            },
            "risk_matrix": {"config": risk_config_content, "evaluation": risk},
            "log": module_result["calculation_log"],
            "module_version": self.version,
            "calculation_timestamp": _now_iso(),
            "run_by": actor_name,
            "module_result": module_result,
        }
