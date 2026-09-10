from __future__ import annotations

from typing import Any

import pandas as pd

from .pressure_impulse import (
    CurveInterpolationResult,
    build_pressure_time_curve,
    ensure_curve_columns,
    interpolate_curve,
    validate_curve_dataframe,
)


def filter_bst_curve(frame: pd.DataFrame, severity_class: str) -> pd.DataFrame:
    validated = validate_curve_dataframe(frame, class_column="severity_class", dataset_label="BST curve data")
    ensure_curve_columns(validated, ["severity_class", "scaled_distance", "side_on_overpressure"])
    subset = validated[validated["severity_class"].astype(str) == severity_class]
    if subset.empty:
        available = ", ".join(sorted(validated["severity_class"].astype(str).unique()))
        raise ValueError(f"BST severity category '{severity_class}' not found in loaded curve data. Available: {available}")
    return subset


def bst_scaled_distance(distance_m: float, equivalent_reactive_energy_mj: float) -> float:
    return distance_m / max(equivalent_reactive_energy_mj ** (1.0 / 3.0), 1e-9)


def calculate_bst_result(
    curve_frame: pd.DataFrame,
    *,
    severity_class: str,
    distance_m: float,
    equivalent_reactive_energy_mj: float,
) -> dict[str, Any]:
    subset = filter_bst_curve(curve_frame, severity_class)
    scaled_distance = bst_scaled_distance(distance_m, equivalent_reactive_energy_mj)
    interpolated: CurveInterpolationResult = interpolate_curve(subset, scaled_distance)
    return {
        "method": "BST",
        "severity_class": severity_class,
        "scaled_distance": interpolated.scaled_distance,
        "side_on_overpressure_kpa": interpolated.side_on_overpressure_kpa,
        "impulse_kpa_ms": interpolated.impulse_kpa_ms,
        "positive_phase_duration_ms": interpolated.positive_phase_duration_ms,
        "pressure_time_curve": build_pressure_time_curve(
            interpolated.side_on_overpressure_kpa,
            interpolated.impulse_kpa_ms,
            interpolated.positive_phase_duration_ms,
        ),
        "extrapolated": interpolated.extrapolated,
        "valid_scaled_distance_min": interpolated.valid_scaled_distance_min,
        "valid_scaled_distance_max": interpolated.valid_scaled_distance_max,
        "interpolation_basis": interpolated.interpolation_basis,
    }
