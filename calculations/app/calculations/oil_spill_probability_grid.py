from __future__ import annotations

import hashlib
import json
import math
from typing import Any

from shapely.geometry import LineString, Point, box
from shapely.ops import unary_union

try:  # pragma: no cover - exercised when pyproj is installed in the local runtime.
    from pyproj import CRS, Transformer
except Exception:  # pragma: no cover
    CRS = None
    Transformer = None


def _canonical_hash(value: Any) -> str:
    return "sha256:" + hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")).hexdigest()


def build_probability_grid(
    member_tracks: list[dict[str, Any]],
    *,
    cell_size_m: float = 1000.0,
    max_cells: int = 4000,
    intersection_area_threshold_m2: float = 0.0,
    allow_coarsening: bool = False,
    projection_metadata: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if not member_tracks:
        return {
            "grid_status": "no_members",
            "cell_size_m": cell_size_m,
            "physical_any_time_cells": [],
            "possible_any_time_cells": [],
            "grid_method": "swept_projected_geometry_intersection",
            "grid_hash": _canonical_hash({"member_tracks": [], "cell_size_m": cell_size_m}),
        }
    cell_size = max(1.0, float(cell_size_m))
    threshold = max(0.0, float(intersection_area_threshold_m2))
    extents = _track_extents(member_tracks)
    requested_cell_size = cell_size
    coarsening_factor = 1.0
    while _cell_count(extents, cell_size) > max_cells and allow_coarsening:
        cell_size *= 1.5
        coarsening_factor = cell_size / requested_cell_size
    required_cell_size = cell_size
    if _cell_count(extents, cell_size) > max_cells:
        while _cell_count(extents, required_cell_size) > max_cells:
            required_cell_size *= 1.5
        raise ValueError(f"Probability grid would exceed max_cells at requested resolution; required_cell_size_m is approximately {required_cell_size:.6g}.")

    x_min, x_max, y_min, y_max = extents
    i_min = math.floor(x_min / cell_size)
    i_max = math.ceil(x_max / cell_size)
    j_min = math.floor(y_min / cell_size)
    j_max = math.ceil(y_max / cell_size)
    physical: dict[tuple[int, int], float] = {}
    possible: dict[tuple[int, int], float] = {}
    total_weight = 0.0

    for member in member_tracks:
        weight = _finite_weight(member.get("weight"), f"member {member.get('member_id', '?')} weight")
        total_weight += weight
        physical_footprint = _member_swept_footprint(member, layer="physical")
        possible_footprint = _member_swept_footprint(member, layer="possible")
        physical_cells = _intersecting_cells(physical_footprint, cell_size, i_min, i_max, j_min, j_max, threshold)
        possible_cells = _intersecting_cells(possible_footprint, cell_size, i_min, i_max, j_min, j_max, threshold)
        for cell in physical_cells:
            physical[cell] = physical.get(cell, 0.0) + weight
        for cell in possible_cells:
            possible[cell] = possible.get(cell, 0.0) + weight

    if total_weight <= 0.0:
        raise ValueError("Probability grid member weights must sum to a positive value.")

    transform = _local_to_wgs84_transformer(projection_metadata)
    physical_rows = _cell_rows(physical, cell_size, total_weight, transform)
    possible_rows = _cell_rows(possible, cell_size, total_weight, transform)
    result = {
        "grid_status": "completed",
        "grid_method": "deterministic_internal_step_swept_footprint_intersection",
        "geometry_source": "probability_geometry_steps" if any(member.get("footprint_steps") for member in member_tracks) else "output_time_series_fallback",
        "requested_cell_size_m": round(requested_cell_size, 6),
        "cell_size_m": round(cell_size, 6),
        "coarsening_applied": bool(abs(cell_size - requested_cell_size) > 1.0e-9),
        "coarsening_factor": round(coarsening_factor, 12),
        "intersection_area_threshold_m2": round(threshold, 12),
        "total_valid_member_weight": round(total_weight, 12),
        "x_min_m": round(i_min * cell_size, 6),
        "x_max_m": round(i_max * cell_size, 6),
        "y_min_m": round(j_min * cell_size, 6),
        "y_max_m": round(j_max * cell_size, 6),
        "projection": projection_metadata or {},
        "cell_count": int((i_max - i_min + 1) * (j_max - j_min + 1)),
        "physical_any_time_cells": physical_rows,
        "possible_any_time_cells": possible_rows,
        "max_physical_probability": max((row["probability"] for row in physical_rows), default=0.0),
        "max_possible_probability": max((row["probability"] for row in possible_rows), default=0.0),
    }
    result["grid_hash"] = _canonical_hash(result)
    return result


def _track_extents(member_tracks: list[dict[str, Any]]) -> tuple[float, float, float, float]:
    x_min = y_min = math.inf
    x_max = y_max = -math.inf
    for member in member_tracks:
        if member.get("footprint_steps"):
            rows = _footprint_rows_from_steps(member.get("footprint_steps"), layer="possible") + _footprint_rows_from_steps(member.get("footprint_steps"), layer="physical")
        else:
            rows = _fallback_rows_from_time_series(member.get("time_series", []), layer="possible") + _fallback_rows_from_time_series(member.get("time_series", []), layer="physical")
        for row in rows:
            x = float(row["x"])
            y = float(row["y"])
            radius = max(float(row["radius"]), 1.0)
            x_min = min(x_min, x - radius)
            x_max = max(x_max, x + radius)
            y_min = min(y_min, y - radius)
            y_max = max(y_max, y + radius)
    if not math.isfinite(x_min):
        return -1.0, 1.0, -1.0, 1.0
    return x_min, x_max, y_min, y_max


def _cell_count(extents: tuple[float, float, float, float], cell_size: float) -> int:
    x_min, x_max, y_min, y_max = extents
    return int((math.ceil(x_max / cell_size) - math.floor(x_min / cell_size) + 1) * (math.ceil(y_max / cell_size) - math.floor(y_min / cell_size) + 1))


def _member_swept_footprint(member: dict[str, Any], *, layer: str):
    if member.get("footprint_steps"):
        return _member_swept_footprint_from_steps(member.get("footprint_steps"), layer=layer)
    clean_rows = _fallback_rows_from_time_series(member.get("time_series", []), layer=layer)
    return _union_rows_and_sweeps(clean_rows)


def _fallback_rows_from_time_series(rows: Any, *, layer: str) -> list[dict[str, Any]]:
    clean_rows: list[dict[str, Any]] = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        x = _float(row.get("centre_x_m"))
        y = _float(row.get("centre_y_m"))
        physical_radius = max(0.0, _float(row.get("slick_equivalent_radius_m") or row.get("slick_physical_radius_m")))
        possible_radius = max(physical_radius, _float(row.get("possible_contact_envelope_radius_m") or row.get("contact_envelope_radius_m") or physical_radius))
        radius = physical_radius if layer == "physical" else possible_radius
        clean_rows.append({"batch_key": "aggregate", "time_s": _float(row.get("time_h")) * 3600.0, "x": x, "y": y, "radius": radius})
    return clean_rows


def _footprint_rows_from_steps(steps: Any, *, layer: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    key = "physical_footprints" if layer == "physical" else "possible_contact_footprints"
    for step_index, step in enumerate(steps if isinstance(steps, list) else []):
        if not isinstance(step, dict):
            continue
        for item in step.get(key, []) if isinstance(step.get(key), list) else []:
            if not isinstance(item, dict):
                continue
            radius = max(0.0, _float(item.get("radius_m")))
            if radius <= 0.0:
                continue
            batch_key = item.get("batch_id")
            if batch_key in (None, ""):
                batch_key = item.get("batch_index", f"batch-{step_index}")
            rows.append(
                {
                    "batch_key": str(batch_key),
                    "time_s": _float(step.get("time_s")),
                    "x": _float(item.get("x_m")),
                    "y": _float(item.get("y_m")),
                    "radius": radius,
                }
            )
    return rows


def _member_swept_footprint_from_steps(steps: Any, *, layer: str):
    clean_rows = _footprint_rows_from_steps(steps, layer=layer)
    return _union_rows_and_sweeps(clean_rows)


def _union_rows_and_sweeps(clean_rows: list[dict[str, Any]]):
    if not clean_rows:
        return None
    geometries = [Point(float(row["x"]), float(row["y"])).buffer(float(row["radius"]), quad_segs=16) for row in clean_rows if float(row["radius"]) > 0.0]
    by_batch: dict[str, list[dict[str, Any]]] = {}
    for row in clean_rows:
        by_batch.setdefault(str(row["batch_key"]), []).append(row)
    for batch_rows in by_batch.values():
        batch_rows.sort(key=lambda row: float(row.get("time_s") or 0.0))
    for batch_rows in by_batch.values():
      for start, end in zip(batch_rows, batch_rows[1:]):
        x0, y0, r0 = float(start["x"]), float(start["y"]), float(start["radius"])
        x1, y1, r1 = float(end["x"]), float(end["y"]), float(end["radius"])
        radius = max(r0, r1)
        if radius <= 0.0:
            continue
        if x0 == x1 and y0 == y1:
            geometries.append(Point(x0, y0).buffer(radius, quad_segs=16))
        else:
            geometries.append(LineString([(x0, y0), (x1, y1)]).buffer(radius, cap_style="round", quad_segs=16))
    if not geometries:
        return None
    return unary_union(geometries)


def _intersecting_cells(footprint: Any, cell_size: float, i_min: int, i_max: int, j_min: int, j_max: int, threshold: float) -> set[tuple[int, int]]:
    cells: set[tuple[int, int]] = set()
    if footprint is None or footprint.is_empty:
        return cells
    minx, miny, maxx, maxy = footprint.bounds
    local_i_min = max(i_min, math.floor(minx / cell_size))
    local_i_max = min(i_max, math.floor(maxx / cell_size))
    local_j_min = max(j_min, math.floor(miny / cell_size))
    local_j_max = min(j_max, math.floor(maxy / cell_size))
    for i in range(local_i_min, local_i_max + 1):
        for j in range(local_j_min, local_j_max + 1):
            cell = box(i * cell_size, j * cell_size, (i + 1) * cell_size, (j + 1) * cell_size)
            if not footprint.intersects(cell):
                continue
            if footprint.intersection(cell).area > threshold:
                cells.add((i, j))
    return cells


def _cell_rows(values: dict[tuple[int, int], float], cell_size: float, total_weight: float, transform: Any | None) -> list[dict[str, Any]]:
    rows = []
    for (i, j), probability in sorted(values.items(), key=lambda item: (-item[1], item[0][0], item[0][1])):
        normalized = probability / total_weight
        if normalized < -1.0e-12 or normalized > 1.0 + 1.0e-12:
            raise ValueError("Probability grid normalisation produced a value outside [0, 1].")
        row = {
            "cell_i": i,
            "cell_j": j,
            "centre_x_m": round((i + 0.5) * cell_size, 6),
            "centre_y_m": round((j + 0.5) * cell_size, 6),
            "probability": round(normalized, 12),
            "weight_sum": round(probability, 12),
        }
        corners = [
            (i * cell_size, j * cell_size),
            ((i + 1) * cell_size, j * cell_size),
            ((i + 1) * cell_size, (j + 1) * cell_size),
            (i * cell_size, (j + 1) * cell_size),
        ]
        if transform is not None:
            row["wgs84_corners"] = [[round(lon, 8), round(lat, 8)] for lon, lat in (transform(x, y) for x, y in corners)]
        rows.append(row)
    return rows


def _local_to_wgs84_transformer(metadata: dict[str, Any] | None):
    if not isinstance(metadata, dict):
        return None
    mode = metadata.get("mode")
    ref_lat = _float(metadata.get("reference_latitude"))
    ref_lon = _float(metadata.get("reference_longitude"))
    if mode == "local_projected" and metadata.get("proj4") and CRS is not None and Transformer is not None:
        transformer = Transformer.from_crs(CRS.from_proj4(str(metadata["proj4"])), "EPSG:4326", always_xy=True)

        def projected(x: float, y: float) -> tuple[float, float]:
            lon, lat = transformer.transform(float(x), float(y))
            return float(lon), float(lat)

        return projected
    if mode == "equirectangular":
        earth_radius_m = 6_371_000.0
        cos_lat = max(math.cos(math.radians(ref_lat)), 0.01)

        def equirectangular(x: float, y: float) -> tuple[float, float]:
            lat = ref_lat + (float(y) / earth_radius_m) * (180.0 / math.pi)
            lon = ref_lon + (float(x) / (earth_radius_m * cos_lat)) * (180.0 / math.pi)
            return lon, lat

        return equirectangular
    return None


def _finite_weight(value: Any, name: str) -> float:
    try:
        parsed = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} must be a finite non-negative weight.") from exc
    if not math.isfinite(parsed) or parsed < 0.0:
        raise ValueError(f"{name} must be a finite non-negative weight.")
    return parsed


def _float(value: Any) -> float:
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return 0.0
    return parsed if math.isfinite(parsed) else 0.0
