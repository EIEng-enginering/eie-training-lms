from __future__ import annotations

import hashlib
import json
from dataclasses import asdict
from typing import Any

from .oil_spill_wind_data import (
    WindRecord,
    direction_sector_label,
    sector_index_from_direction,
    speed_bin_index,
    speed_bin_label,
)


def _canonical_hash(value: Any) -> str:
    return "sha256:" + hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")).hexdigest()


def build_wind_rose(
    records: list[WindRecord],
    *,
    direction_sector_count: int = 16,
    speed_bin_edges_m_s: list[float] | None = None,
    calm_threshold_m_s: float = 0.5,
) -> dict[str, Any]:
    if not records:
        raise ValueError("At least one wind record is required for wind-rose analysis.")
    speed_edges = speed_bin_edges_m_s or [0.5, 2.0, 5.0, 8.0, 11.0, 14.0]
    total_weight = sum(float(record.weight) for record in records)
    if total_weight <= 0.0:
        raise ValueError("Wind record weights must sum to a positive value.")

    calm_weight = 0.0
    bin_weights: dict[tuple[int, int], float] = {}
    for record in records:
        weight = float(record.weight)
        if record.is_calm or record.speed_m_s < calm_threshold_m_s or record.direction_from_deg is None:
            calm_weight += weight
            continue
        sector = sector_index_from_direction(record.direction_from_deg, direction_sector_count)
        speed_bin = speed_bin_index(record.speed_m_s, speed_edges, calm_threshold_m_s=calm_threshold_m_s)
        bin_weights[(sector, speed_bin)] = bin_weights.get((sector, speed_bin), 0.0) + weight

    rows = []
    for (sector, speed_bin), weight in sorted(bin_weights.items()):
        rows.append(
            {
                "sector_index": sector,
                "sector_label": direction_sector_label(sector, direction_sector_count),
                "speed_bin_index": speed_bin,
                "speed_bin_label": speed_bin_label(speed_bin, speed_edges, calm_threshold_m_s=calm_threshold_m_s),
                "weight": round(weight, 12),
                "frequency": round(weight / total_weight, 12),
            }
        )

    summary = {
        "record_count": len(records),
        "direction_sector_count": direction_sector_count,
        "speed_bin_edges_m_s": speed_edges,
        "calm_threshold_m_s": calm_threshold_m_s,
        "calm_weight": round(calm_weight, 12),
        "calm_frequency": round(calm_weight / total_weight, 12),
        "noncalm_frequency": round(1.0 - calm_weight / total_weight, 12),
        "total_frequency_check": round((calm_weight + sum(item["weight"] for item in rows)) / total_weight, 12),
        "rows": rows,
    }
    summary["wind_rose_hash"] = _canonical_hash({"records": [asdict(record) for record in records], "summary": summary})
    return summary
