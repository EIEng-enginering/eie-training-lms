#!/usr/bin/env python3
"""Render deterministic figures from an exported QRA AI report JSON.

The renderer is intentionally conservative. Rev C figure specifications keep
heavy numerical arrays only once, under each scenario model's
``deterministicDetail``. Figure-register entries reference those data rather
than duplicating them. This renderer resolves the references and plots only
stored numerical geometry/fields. It never synthesizes CFD fields,
directional plumes, radiation contours, or dimensions.

Usage:
    python render_ai_report_figures.py QRA_AI_Consequence_Report_<run>.json output_dir

Requires matplotlib.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import textwrap
from pathlib import Path
from typing import Any

import matplotlib.pyplot as plt


def rec(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def arr(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def number(value: Any) -> float | None:
    try:
        out = float(value)
    except (TypeError, ValueError):
        return None
    return out if math.isfinite(out) else None


def safe_name(value: str) -> str:
    text = re.sub(r"[^A-Za-z0-9._-]+", "-", value).strip("-")
    return text[:160] or "figure"


def display_title(spec: dict[str, Any], fallback: str) -> str:
    """Wrap long engineering titles so they remain readable in exported figures."""
    return textwrap.fill(str(spec.get("title", fallback)), width=88)


def save(fig, path: Path) -> None:
    fig.tight_layout()
    fig.savefig(path, dpi=220, bbox_inches="tight")
    plt.close(fig)


def polyline_points(value: Any, *, x_keys: tuple[str, ...] = ("x_m", "x"), y_keys: tuple[str, ...] = ("y_m", "y")) -> list[tuple[float, float]]:
    points: list[tuple[float, float]] = []
    for item in arr(value):
        if isinstance(item, (list, tuple)) and len(item) >= 2:
            x, y = number(item[0]), number(item[1])
        else:
            row = rec(item)
            x = next((number(row.get(key)) for key in x_keys if number(row.get(key)) is not None), None)
            y = next((number(row.get(key)) for key in y_keys if number(row.get(key)) is not None), None)
        if x is not None and y is not None:
            points.append((x, y))
    return points


def numeric_list(value: Any) -> list[float]:
    out: list[float] = []
    for item in arr(value):
        parsed = number(item)
        if parsed is not None:
            out.append(parsed)
    return out


def numeric_grid(value: Any) -> list[list[float]]:
    grid: list[list[float]] = []
    for row in arr(value):
        parsed = numeric_list(row)
        if parsed:
            grid.append(parsed)
    return grid


def usable_grid(x: list[float], y: list[float], grid: list[list[float]]) -> bool:
    return len(x) >= 2 and len(y) >= 2 and len(grid) == len(y) and all(len(row) == len(x) for row in grid)


def positive_levels(values: Any) -> list[float]:
    levels: list[float] = []
    for item in arr(values):
        if isinstance(item, dict):
            row = rec(item)
            candidate = row.get("value_kw_m2", row.get("threshold_kw_m2", row.get("concentration_ppm", row.get("level_kW_m2"))))
        else:
            candidate = item
        parsed = number(candidate)
        if parsed is not None and parsed > 0:
            levels.append(parsed)
    return sorted(set(levels))


def add_polyline(ax, points: list[tuple[float, float]], label: str | None = None, *, linewidth: float = 1.6) -> None:
    if not points:
        return
    xs, ys = zip(*points)
    ax.plot(xs, ys, linewidth=linewidth, label=label)


def add_stored_contour_segments(ax, contour_lines: Any, *, unit: str) -> int:
    """Draw stored marching-squares segments without reconstructing a field."""
    drawn = 0
    for contour in arr(contour_lines):
        row = rec(contour)
        level = row.get("threshold_kw_m2", row.get("level_kW_m2", row.get("level", "contour")))
        label = f"{level} {unit}"
        first = True
        for segment in arr(row.get("segments")):
            seg = rec(segment)
            x1 = number(seg.get("x1_m", seg.get("x1")))
            y1 = number(seg.get("y1_m", seg.get("y1", seg.get("z1_m"))))
            x2 = number(seg.get("x2_m", seg.get("x2")))
            y2 = number(seg.get("y2_m", seg.get("y2", seg.get("z2_m"))))
            if None in (x1, y1, x2, y2):
                continue
            ax.plot([x1, x2], [y1, y2], linewidth=1.3, label=label if first else None)
            first = False
            drawn += 1
    return drawn




def hydrate_spec(report: dict[str, Any], spec: dict[str, Any]) -> dict[str, Any]:
    """Resolve a compact figure specification to its stored deterministic data."""
    scenario_id = str(spec.get("scenarioId", ""))
    mode = str(spec.get("consequenceMode", ""))
    scenario = next((rec(item) for item in arr(report.get("scenarios")) if str(rec(item).get("scenarioId", "")) == scenario_id), {})
    model = next((rec(item) for item in arr(scenario.get("consequenceModels")) if str(rec(item).get("consequenceMode", "")) == mode), {})
    detail = rec(model.get("deterministicDetail"))
    headline = rec(model.get("headlineResult"))
    hydrated = dict(spec)
    base = rec(spec.get("exactPlottingData"))
    figure_type = str(spec.get("figureType", ""))

    if mode == "dispersion":
        hydrated["exactPlottingData"] = {
            **base,
            "headline": rec(detail.get("headline")),
            "thresholdResults": arr(detail.get("threshold_results")),
            "spatialData": rec(detail.get("spatial_data")),
            "plotMetadata": rec(detail.get("plot_metadata")),
        }
    elif mode == "jet_fire":
        visual = rec(detail.get("visualisation"))
        data = {
            **base,
            "flameGeometry": rec(visual.get("flame_geometry")),
            "displayThresholds": arr(visual.get("display_thresholds")),
            "thresholdResults": arr(detail.get("threshold_results")),
        }
        if figure_type == "technical_elevation_plot":
            data["elevationView"] = rec(visual.get("elevation_view"))
            data["elevationSlices"] = arr(visual.get("elevation_slices"))
        else:
            data["planView"] = rec(visual.get("plan_view"))
            data["planSlices"] = arr(visual.get("plan_slices"))
        hydrated["exactPlottingData"] = data
    elif mode == "pool_fire":
        hydrated["exactPlottingData"] = {
            **base,
            "pool": rec(detail.get("pool")),
            "flame": rec(detail.get("flame")),
            "contours": arr(detail.get("contours")),
            "plot": rec(detail.get("plot")),
            "metrics": rec(detail.get("metrics")),
            "headline": rec(detail.get("headline")),
        }
    elif mode == "explosion":
        hydrated["exactPlottingData"] = {**base, "modeResult": headline}
    return hydrated

def plot_explosion(spec: dict[str, Any], output: Path) -> bool:
    data = rec(rec(spec.get("exactPlottingData")).get("modeResult"))
    radius = number(data.get("radius_m"))
    source = rec(spec.get("sourceCoordinate"))
    sx = number(source.get("x_m")) or 0.0
    sy = number(source.get("y_m")) or 0.0
    if radius is None or radius <= 0:
        return False
    fig, ax = plt.subplots(figsize=(8, 8))
    ax.add_patch(plt.Circle((sx, sy), radius, fill=False, linewidth=2))
    ax.scatter([sx], [sy], marker="x")
    ax.annotate("Source", (sx, sy))
    ax.set_xlim(sx - radius * 1.2, sx + radius * 1.2)
    ax.set_ylim(sy - radius * 1.2, sy + radius * 1.2)
    ax.set_aspect("equal", adjustable="box")
    ax.set_xlabel("Local X (m)")
    ax.set_ylabel("Local Y (m)")
    threshold = data.get("threshold_kpa")
    ax.set_title(f"{display_title(spec, 'Explosion screening')}\nRadius={radius:g} m; threshold={threshold} kPa")
    ax.grid(True, alpha=0.25)
    save(fig, output)
    return True


def plot_dispersion(spec: dict[str, Any], output: Path) -> bool:
    data = rec(spec.get("exactPlottingData"))
    spatial = rec(data.get("spatialData"))
    contour_grids = rec(spatial.get("contour_grids"))
    x = numeric_list(spatial.get("x_grid_m"))
    y = numeric_list(spatial.get("y_grid_m"))
    grid = numeric_grid(contour_grids.get("selected_case_concentration_ppm"))
    levels = positive_levels(spatial.get("contour_levels"))

    if usable_grid(x, y, grid):
        fig, ax = plt.subplots(figsize=(9, 7))
        values = [item for row in grid for item in row]
        grid_min = min(values) if values else 0.0
        grid_max = max(values) if values else 0.0
        in_range_levels = [level for level in levels if grid_min < level < grid_max]
        # Always show the deterministic concentration field. Overlay only
        # requested contours that actually intersect this stored slice.
        field = ax.contourf(x, y, grid, levels=12)
        fig.colorbar(field, ax=ax, label="Concentration (ppm)")
        if in_range_levels:
            cs = ax.contour(x, y, grid, levels=in_range_levels)
            ax.clabel(cs, inline=True, fontsize=8, fmt=lambda value: f"{value:g} ppm")
        release = rec(spatial.get("release_point"))
        rx = number(release.get("x_m", release.get("x")))
        ry = number(release.get("y_m", release.get("y")))
        if rx is not None and ry is not None:
            ax.scatter([rx], [ry], marker="x")
            ax.annotate("Release", (rx, ry))
        wind = rec(spatial.get("wind_vector"))
        dx, dy = number(wind.get("dx")), number(wind.get("dy"))
        if rx is not None and ry is not None and dx is not None and dy is not None:
            ax.arrow(rx, ry, dx, dy, length_includes_head=True)
        ax.set_xlabel("Downwind/local X (m)")
        ax.set_ylabel("Crosswind/local Y (m)")
        ax.set_title(display_title(spec, "Dispersion concentration contours"))
        ax.set_aspect("equal", adjustable="box")
        ax.grid(True, alpha=0.25)
        save(fig, output)
        return True

    # Fallback for legacy/headline-only runs: threshold distance chart.
    rows = arr(data.get("thresholdResults"))
    pairs: list[tuple[float, float]] = []
    for item in rows:
        row = rec(item)
        concentration = number(row.get("concentration_ppm", row.get("threshold_ppm")))
        distance = number(row.get("distance_m"))
        if concentration is not None and distance is not None:
            pairs.append((concentration, distance))
    if not pairs:
        headline = rec(data.get("headline"))
        distance = number(headline.get("distance_m"))
        if distance is None:
            return False
        fig, ax = plt.subplots(figsize=(8, 5))
        ax.bar(["Selected endpoint"], [distance])
        ax.set_ylabel("Distance (m)")
        ax.set_title(display_title(spec, "Dispersion screening"))
        ax.grid(True, axis="y", alpha=0.25)
        save(fig, output)
        return True
    pairs.sort(reverse=True)
    fig, ax = plt.subplots(figsize=(9, 5.5))
    ax.bar([f"{c:g} ppm" for c, _ in pairs], [d for _, d in pairs])
    ax.set_ylabel("Threshold distance (m)")
    ax.set_xlabel("Concentration threshold")
    ax.set_title(display_title(spec, "Dispersion threshold distances"))
    ax.tick_params(axis="x", rotation=35)
    ax.grid(True, axis="y", alpha=0.25)
    save(fig, output)
    return True


def _jet_levels(data: dict[str, Any]) -> list[float]:
    levels = positive_levels(data.get("displayThresholds"))
    if levels:
        return levels
    return positive_levels(data.get("thresholdResults"))


def plot_jet_plan(spec: dict[str, Any], output: Path) -> bool:
    data = rec(spec.get("exactPlottingData"))
    plan = rec(data.get("planView"))
    x = numeric_list(plan.get("x_values_m"))
    y = numeric_list(plan.get("y_values_m"))
    grid = numeric_grid(plan.get("flux_grid_kw_m2"))
    levels = _jet_levels(data)
    fig, ax = plt.subplots(figsize=(9, 7))
    if usable_grid(x, y, grid):
        cs = ax.contour(x, y, grid, levels=levels if levels else None)
        ax.clabel(cs, inline=True, fontsize=8, fmt=lambda value: f"{value:g} kW/m²")
    elif add_stored_contour_segments(ax, plan.get("contour_lines"), unit="kW/m²") == 0:
        plt.close(fig)
        return False
    geometry = rec(data.get("flameGeometry"))
    add_polyline(ax, polyline_points(geometry.get("plan_polygon")), "Flame envelope", linewidth=2)
    centreline = rec(geometry.get("centreline"))
    add_polyline(ax, polyline_points(centreline.get("plan")), "Flame centreline")
    source = rec(spec.get("sourceCoordinate"))
    if number(source.get("x_m")) is not None and number(source.get("y_m")) is not None:
        ax.annotate("Site source coordinate stored separately", (x[0], y[0]), fontsize=8)
    ax.set_xlabel("Jet-model local X (m)")
    ax.set_ylabel("Jet-model local Y (m)")
    ax.set_title(display_title(spec, "Jet fire thermal radiation"))
    ax.set_aspect("equal", adjustable="box")
    ax.grid(True, alpha=0.25)
    if geometry:
        ax.legend()
    save(fig, output)
    return True


def plot_jet_elevation(spec: dict[str, Any], output: Path) -> bool:
    data = rec(spec.get("exactPlottingData"))
    elevation = rec(data.get("elevationView"))
    x = numeric_list(elevation.get("x_values_m"))
    z = numeric_list(elevation.get("z_values_m"))
    grid = numeric_grid(elevation.get("flux_grid_kw_m2"))
    levels = positive_levels(data.get("thresholdResults"))
    fig, ax = plt.subplots(figsize=(9, 6))
    if usable_grid(x, z, grid):
        cs = ax.contour(x, z, grid, levels=levels if levels else None)
        ax.clabel(cs, inline=True, fontsize=8, fmt=lambda value: f"{value:g} kW/m²")
    elif add_stored_contour_segments(ax, elevation.get("contour_lines"), unit="kW/m²") == 0:
        plt.close(fig)
        return False
    geometry = rec(data.get("flameGeometry"))
    add_polyline(ax, polyline_points(geometry.get("elevation_polygon"), y_keys=("z_m", "z")), "Flame envelope", linewidth=2)
    centreline = rec(geometry.get("centreline"))
    add_polyline(ax, polyline_points(centreline.get("elevation"), y_keys=("z_m", "z")), "Flame centreline")
    ground = rec(elevation.get("ground_line"))
    ground_z = number(ground.get("z_m"))
    if ground_z is not None:
        ax.axhline(ground_z, linewidth=1)
    ax.set_xlabel("Jet-model local X (m)")
    ax.set_ylabel("Elevation Z (m)")
    ax.set_title(display_title(spec, "Jet fire elevation radiation"))
    ax.grid(True, alpha=0.25)
    if geometry:
        ax.legend()
    save(fig, output)
    return True


def extract_pool_contours(data: dict[str, Any]) -> list[tuple[str, list[tuple[float, float]]]]:
    curves: list[tuple[str, list[tuple[float, float]]]] = []
    for item in arr(data.get("contours")):
        row = rec(item)
        points = polyline_points(row.get("polyline_xy_m", row.get("polyline")))
        if points:
            level = row.get("level_kW_m2", row.get("level", row.get("threshold_kw_m2", "contour")))
            curves.append((str(level), points))
    return curves


def plot_pool_fire(spec: dict[str, Any], output: Path) -> bool:
    data = rec(spec.get("exactPlottingData"))
    curves = extract_pool_contours(data)
    pool = rec(data.get("pool"))
    pool_points = polyline_points(pool.get("polygon_xy_m"))
    if not pool_points:
        plot = rec(data.get("plot"))
        pool_points = polyline_points(rec(plot.get("pool")).get("polygon_xy_m"))
    if not curves and not pool_points:
        return False
    fig, ax = plt.subplots(figsize=(8, 8))
    add_polyline(ax, pool_points, "Pool boundary", linewidth=2)
    for level, points in curves:
        add_polyline(ax, points, f"{level} kW/m²")
    ax.set_xlabel("Local X from pool centre (m)")
    ax.set_ylabel("Local Y from pool centre (m)")
    ax.set_title(display_title(spec, "Pool fire radiation contours"))
    ax.set_aspect("equal", adjustable="box")
    ax.grid(True, alpha=0.25)
    if curves or pool_points:
        ax.legend()
    save(fig, output)
    return True


def render(spec: dict[str, Any], path: Path) -> bool:
    mode = str(spec.get("consequenceMode", ""))
    figure_type = str(spec.get("figureType", ""))
    if mode == "explosion":
        return plot_explosion(spec, path)
    if mode == "dispersion":
        return plot_dispersion(spec, path)
    if mode == "jet_fire" and figure_type == "technical_contour_map":
        return plot_jet_plan(spec, path)
    if mode == "jet_fire" and figure_type == "technical_elevation_plot":
        return plot_jet_elevation(spec, path)
    if mode == "pool_fire":
        return plot_pool_fire(spec, path)
    return False


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("report_json", type=Path)
    parser.add_argument("output_dir", type=Path)
    args = parser.parse_args()
    report = json.loads(args.report_json.read_text(encoding="utf-8"))
    specs = arr(report.get("figureRegister"))
    args.output_dir.mkdir(parents=True, exist_ok=True)
    rendered = 0
    skipped = 0
    used_names: set[str] = set()
    for index, value in enumerate(specs, start=1):
        spec = rec(value)
        stem = safe_name(str(spec.get("id", f"figure-{index}")))
        name = f"{stem}.png"
        if name in used_names:
            name = f"{stem}-{index}.png"
        used_names.add(name)
        hydrated = hydrate_spec(report, spec)
        if render(hydrated, args.output_dir / name):
            print(f"rendered {name}")
            rendered += 1
        else:
            print(f"skipped {name}: no supported exact plotting data")
            skipped += 1
    print(f"Done: {rendered} rendered, {skipped} skipped.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
