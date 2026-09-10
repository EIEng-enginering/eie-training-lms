from __future__ import annotations

from typing import Any


def derive_uncertainty_factors(payload: dict[str, Any] | None) -> dict[str, float]:
    payload = payload or {}
    method_lower = float(payload.get("method_lower_factor", 0.85))
    method_upper = float(payload.get("method_upper_factor", 1.15))
    quality_lower = float(payload.get("quality_lower_factor", 0.9))
    quality_upper = float(payload.get("quality_upper_factor", 1.1))
    congestion_lower = float(payload.get("congestion_lower_factor", 0.95))
    congestion_upper = float(payload.get("congestion_upper_factor", 1.05))
    confinement_lower = float(payload.get("confinement_lower_factor", 0.95))
    confinement_upper = float(payload.get("confinement_upper_factor", 1.05))
    cloud_lower = float(payload.get("cloud_lower_factor", 0.9))
    cloud_upper = float(payload.get("cloud_upper_factor", 1.1))
    return {
        "lower_uncertainty_factor": method_lower * quality_lower * congestion_lower * confinement_lower * cloud_lower,
        "upper_uncertainty_factor": method_upper * quality_upper * congestion_upper * confinement_upper * cloud_upper,
        "method_lower_factor": method_lower,
        "method_upper_factor": method_upper,
        "quality_lower_factor": quality_lower,
        "quality_upper_factor": quality_upper,
        "congestion_lower_factor": congestion_lower,
        "congestion_upper_factor": congestion_upper,
        "confinement_lower_factor": confinement_lower,
        "confinement_upper_factor": confinement_upper,
        "cloud_lower_factor": cloud_lower,
        "cloud_upper_factor": cloud_upper,
    }


def apply_uncertainty(
    pressure_kpa: float,
    impulse_kpa_ms: float | None,
    factors: dict[str, float],
) -> dict[str, float | None]:
    lower = factors["lower_uncertainty_factor"]
    upper = factors["upper_uncertainty_factor"]
    return {
        "pressure_low_kpa": pressure_kpa * lower,
        "pressure_high_kpa": pressure_kpa * upper,
        "impulse_low_kpa_ms": impulse_kpa_ms * lower if impulse_kpa_ms is not None else None,
        "impulse_high_kpa_ms": impulse_kpa_ms * upper if impulse_kpa_ms is not None else None,
    }

