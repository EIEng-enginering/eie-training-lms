from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from scipy.interpolate import interp1d


@dataclass
class CurveInterpolationResult:
    scaled_distance: float
    side_on_overpressure_kpa: float
    impulse_kpa_ms: float | None
    positive_phase_duration_ms: float | None
    extrapolated: bool
    valid_scaled_distance_min: float
    valid_scaled_distance_max: float
    interpolation_basis: str


def ensure_curve_columns(frame: pd.DataFrame, required: list[str]) -> None:
    missing = [column for column in required if column not in frame.columns]
    if missing:
        raise ValueError(f"Required curve columns are missing: {', '.join(missing)}")


def validate_curve_dataframe(
    frame: pd.DataFrame,
    *,
    class_column: str,
    dataset_label: str,
) -> pd.DataFrame:
    ensure_curve_columns(frame, [class_column, "scaled_distance", "side_on_overpressure"])
    normalized = frame.copy()
    if normalized[class_column].isna().any():
        raise ValueError(f"{dataset_label} must contain a non-blank class identifier in column '{class_column}'.")
    normalized[class_column] = normalized[class_column].astype(str).str.strip()
    if normalized[class_column].isin(["", "nan", "None"]).any():
        raise ValueError(f"{dataset_label} must contain a non-blank class identifier in column '{class_column}'.")

    try:
        normalized["scaled_distance"] = pd.to_numeric(normalized["scaled_distance"], errors="raise")
    except Exception as exc:
        raise ValueError(f"{dataset_label} contains non-numeric scaled_distance values.") from exc
    try:
        normalized["side_on_overpressure"] = pd.to_numeric(normalized["side_on_overpressure"], errors="raise")
    except Exception as exc:
        raise ValueError(f"{dataset_label} contains non-numeric side_on_overpressure values.") from exc

    if not np.isfinite(normalized["scaled_distance"]).all():
        raise ValueError(f"{dataset_label} contains non-finite scaled_distance values.")
    if not np.isfinite(normalized["side_on_overpressure"]).all():
        raise ValueError(f"{dataset_label} contains non-finite side_on_overpressure values.")
    if (normalized["scaled_distance"] <= 0).any():
        raise ValueError(f"{dataset_label} requires scaled_distance values to be positive.")
    if (normalized["side_on_overpressure"] <= 0).any():
        raise ValueError(f"{dataset_label} requires side_on_overpressure values to be positive.")

    for optional_column in ("impulse", "positive_phase_duration"):
        if optional_column in normalized.columns:
            try:
                normalized[optional_column] = pd.to_numeric(normalized[optional_column], errors="raise")
            except Exception as exc:
                raise ValueError(f"{dataset_label} contains non-numeric {optional_column} values.") from exc
            if not np.isfinite(normalized[optional_column]).all():
                raise ValueError(f"{dataset_label} contains non-finite {optional_column} values.")
            if (normalized[optional_column] <= 0).any():
                raise ValueError(f"{dataset_label} requires {optional_column} values to be positive.")

    grouped_frames: list[pd.DataFrame] = []
    for class_name, subset in normalized.groupby(class_column, sort=False):
        ordered = subset.sort_values("scaled_distance").reset_index(drop=True)
        if len(ordered.index) < 2:
            raise ValueError(f"{dataset_label} class '{class_name}' must contain at least two curve points.")
        scaled = ordered["scaled_distance"].to_numpy(dtype=float)
        deltas = np.diff(scaled)
        if (deltas == 0).any():
            raise ValueError(f"{dataset_label} class '{class_name}' contains duplicate scaled_distance values.")
        if (deltas < 0).any() or not np.all(deltas > 0):
            raise ValueError(f"{dataset_label} class '{class_name}' must have strictly increasing scaled_distance values.")
        grouped_frames.append(ordered)

    return pd.concat(grouped_frames, ignore_index=True)


def interpolate_curve(frame: pd.DataFrame, scaled_distance: float) -> CurveInterpolationResult:
    ordered = frame.sort_values("scaled_distance").reset_index(drop=True)
    ensure_curve_columns(ordered, ["scaled_distance", "side_on_overpressure"])
    x = ordered["scaled_distance"].astype(float).to_numpy()
    overpressure = ordered["side_on_overpressure"].astype(float).to_numpy()
    impulse = ordered["impulse"].astype(float).to_numpy() if "impulse" in ordered.columns else None
    duration = (
        ordered["positive_phase_duration"].astype(float).to_numpy()
        if "positive_phase_duration" in ordered.columns
        else None
    )
    min_scaled_distance = float(np.min(x))
    max_scaled_distance = float(np.max(x))
    extrapolated = scaled_distance < min_scaled_distance or scaled_distance > max_scaled_distance

    overpressure_fn = interp1d(x, overpressure, kind="linear", fill_value="extrapolate")
    impulse_fn = interp1d(x, impulse, kind="linear", fill_value="extrapolate") if impulse is not None else None
    duration_fn = interp1d(x, duration, kind="linear", fill_value="extrapolate") if duration is not None else None

    return CurveInterpolationResult(
        scaled_distance=scaled_distance,
        side_on_overpressure_kpa=max(float(overpressure_fn(scaled_distance)), 0.0),
        impulse_kpa_ms=max(float(impulse_fn(scaled_distance)), 0.0) if impulse_fn is not None else None,
        positive_phase_duration_ms=max(float(duration_fn(scaled_distance)), 0.0) if duration_fn is not None else None,
        extrapolated=extrapolated,
        valid_scaled_distance_min=min_scaled_distance,
        valid_scaled_distance_max=max_scaled_distance,
        interpolation_basis="linear-linear",
    )


def build_pressure_time_curve(
    peak_overpressure_kpa: float,
    impulse_kpa_ms: float | None,
    positive_phase_duration_ms: float | None,
) -> list[dict[str, float]]:
    duration_ms = positive_phase_duration_ms
    if duration_ms is None or duration_ms <= 0:
        if impulse_kpa_ms is not None and peak_overpressure_kpa > 0:
            duration_ms = (2.0 * impulse_kpa_ms) / peak_overpressure_kpa
        else:
            duration_ms = 50.0
    return [
        {"time_ms": 0.0, "pressure_kpa": 0.0},
        {"time_ms": 0.05 * duration_ms, "pressure_kpa": peak_overpressure_kpa},
        {"time_ms": duration_ms, "pressure_kpa": 0.0},
    ]
