from __future__ import annotations

from pathlib import Path
from typing import Any
import math

from .parser import read_fds_csv, summarize_devices, summarize_hrr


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


def _json_safe(value: Any) -> Any:
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, list):
        return [_json_safe(v) for v in value]
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items()}
    return value
