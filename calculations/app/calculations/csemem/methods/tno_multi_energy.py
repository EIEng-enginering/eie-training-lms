from __future__ import annotations

from typing import Any

import pandas as pd

from .pressure_impulse import build_pressure_time_curve, ensure_curve_columns, interpolate_curve, validate_curve_dataframe


def filter_tno_curve(frame: pd.DataFrame, strength_class: str) -> pd.DataFrame:
    validated = validate_curve_dataframe(frame, class_column="strength_class", dataset_label="TNO curve data")
    ensure_curve_columns(validated, ["strength_class", "scaled_distance", "side_on_overpressure"])
    subset = validated[validated["strength_class"].astype(str) == strength_class]
    if subset.empty:
        available = ", ".join(sorted(validated["strength_class"].astype(str).unique()))
        raise ValueError(f"TNO strength class '{strength_class}' not found in loaded curve data. Available: {available}")
    return subset


def tno_scaled_distance(distance_m: float, equivalent_reactive_energy_mj: float) -> float:
    return distance_m / max(equivalent_reactive_energy_mj ** (1.0 / 3.0), 1e-9)


def calculate_tno_result(
    curve_frame: pd.DataFrame,
    *,
    strength_class: str,
    distance_m: float,
    equivalent_reactive_energy_mj: float,
) -> dict[str, Any]:
    subset = filter_tno_curve(curve_frame, strength_class)
    scaled_distance = tno_scaled_distance(distance_m, equivalent_reactive_energy_mj)
    interpolated = interpolate_curve(subset, scaled_distance)
    return {
        "method": "TNO Multi-Energy",
        "strength_class": strength_class,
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
