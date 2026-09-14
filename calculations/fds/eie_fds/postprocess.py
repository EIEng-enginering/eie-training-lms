from __future__ import annotations

import json
from pathlib import Path
from typing import Any
import math

from .models import Scenario
from .parser import read_fds_csv, summarize_devices, summarize_hrr
from .slice_reader import SliceFormatError, downsample_to_grid_json, read_slice_file


def build_result_summary(
    *,
    output_dir: Path,
    chid: str,
    solver_version: str,
    elapsed_wall_seconds: float,
    mesh: dict[str, Any],
) -> dict[str, Any]:
    summary: dict[str, Any] = {
        "schemaVersion": "1.0",
        "solver": {"name": "NIST FDS", "version": solver_version},
        "elapsedWallSeconds": elapsed_wall_seconds,
        "mesh": mesh,
        "hrr": None,
        "devices": None,
        "warnings": [],
    }

    hrr_path = output_dir / f"{chid}_hrr.csv"
    if hrr_path.exists():
        summary["hrr"] = summarize_hrr(read_fds_csv(hrr_path))
    else:
        summary["warnings"].append(f"Expected HRR file not found: {hrr_path.name}")

    devc_candidates = sorted(output_dir.glob(f"{chid}*_devc.csv"))
    if devc_candidates:
        # V1 returns the first file. Extend by merging multiple FDS device CSV files if needed.
        summary["devices"] = summarize_devices(read_fds_csv(devc_candidates[0]))
        if len(devc_candidates) > 1:
            summary["warnings"].append(
                f"Multiple device CSV files were produced ({len(devc_candidates)}); V1 parsed only the first"
            )
    else:
        summary["warnings"].append("No device CSV file was produced")

    return _json_safe(summary)


def write_slice_artifacts(
    *,
    output_dir: Path,
    processed_dir: Path,
    chid: str,
    scenario: Scenario,
    dx_m: float,
    dy_m: float,
    dz_m: float,
) -> list[str]:
    """Parse each requested SLCF's binary .sf output and write a downsampled,
    animation-ready JSON grid to processed/slice_<sliceId>.json for each one.

    FDS names slice files "<chid>_<mesh>_<n>.sf" where n is the 1-based
    order the &SLCF lines appear in the generated .fds file -- the same
    order generator.py writes scenario.slices in, and V1 only supports a
    single mesh, so mesh number is always 1. Returns non-fatal warnings
    (e.g. a missing or corrupt slice file); a slice problem must not fail
    an otherwise-successful job, matching how a missing HRR/device CSV is
    handled in build_result_summary above.
    """
    warnings: list[str] = []
    domain_origin = (scenario.domain.x_min, scenario.domain.y_min, scenario.domain.z_min)
    cell_size = (dx_m, dy_m, dz_m)

    for index, slc in enumerate(scenario.slices, start=1):
        sf_path = output_dir / f"{chid}_1_{index}.sf"
        if not sf_path.exists():
            warnings.append(f"Expected slice file not found for {slc.id}: {sf_path.name}")
            continue
        try:
            meta, frames = read_slice_file(sf_path)
            grid = downsample_to_grid_json(meta, frames, domain_origin=domain_origin, cell_size=cell_size)
        except SliceFormatError as exc:
            warnings.append(f"Could not parse slice file for {slc.id} ({sf_path.name}): {exc}")
            continue
        grid["sliceId"] = slc.id
        out_path = processed_dir / f"slice_{slc.id}.json"
        out_path.write_text(json.dumps(_json_safe(grid)), encoding="utf-8")

    return warnings


def _json_safe(value: Any) -> Any:
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, list):
        return [_json_safe(v) for v in value]
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items()}
    return value
