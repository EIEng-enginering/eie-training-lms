"""Reusable internal consistency checks."""
from __future__ import annotations

import math


def all_finite_mapping(mapping: dict) -> bool:
    for value in mapping.values():
        if isinstance(value, (int, float)) and not math.isfinite(float(value)):
            return False
    return True


def probability_in_bounds(value) -> bool:
    return value is None or (0.0 <= float(value) <= 1.0)


def percentile_order_ok(summary: dict) -> bool:
    keys = ["p01", "p05", "p10", "p50", "p90", "p95", "p99"]
    values = [summary[k] for k in keys if k in summary]
    return all(a <= b for a, b in zip(values, values[1:]))
