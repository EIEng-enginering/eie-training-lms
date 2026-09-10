from __future__ import annotations

from typing import Any

from .validation_case import ValidationCase


DEFAULT_FACTOR_KEYS = [
    "C_module",
    "C_congestion",
    "C_confinement",
    "C_cloud",
    "C_target",
    "K_module",
    "K_congestion",
    "K_confinement",
    "K_cloud",
    "K_target",
]


def identity_factor_payload() -> dict[str, float]:
    return {key: 1.0 for key in DEFAULT_FACTOR_KEYS}


def normalise_factor_payload(
    payload: dict[str, Any] | None,
    matched_cases: list[ValidationCase],
    *,
    enabled: bool = True,
) -> dict[str, float]:
    if not enabled:
        return identity_factor_payload()
    payload = payload or {}
    mean_pressure = (
        sum(case.pressure_correction_factor for case in matched_cases) / len(matched_cases)
        if matched_cases
        else 1.0
    )
    mean_impulse = (
        sum(case.impulse_correction_factor for case in matched_cases) / len(matched_cases)
        if matched_cases
        else 1.0
    )
    factors = {
        "C_module": float(payload.get("C_module", mean_pressure)),
        "C_congestion": float(payload.get("C_congestion", 1.0)),
        "C_confinement": float(payload.get("C_confinement", 1.0)),
        "C_cloud": float(payload.get("C_cloud", 1.0)),
        "C_target": float(payload.get("C_target", 1.0)),
        "K_module": float(payload.get("K_module", mean_impulse)),
        "K_congestion": float(payload.get("K_congestion", 1.0)),
        "K_confinement": float(payload.get("K_confinement", 1.0)),
        "K_cloud": float(payload.get("K_cloud", 1.0)),
        "K_target": float(payload.get("K_target", 1.0)),
    }
    return {key: max(value, 1e-9) for key, value in factors.items()}


def apply_calibration(
    pressure_kpa: float,
    impulse_kpa_ms: float | None,
    factors: dict[str, float],
) -> dict[str, float | None]:
    pressure_factor = (
        factors["C_module"]
        * factors["C_congestion"]
        * factors["C_confinement"]
        * factors["C_cloud"]
        * factors["C_target"]
    )
    impulse_factor = (
        factors["K_module"]
        * factors["K_congestion"]
        * factors["K_confinement"]
        * factors["K_cloud"]
        * factors["K_target"]
    )
    return {
        "pressure_factor": pressure_factor,
        "impulse_factor": impulse_factor,
        "pressure_kpa": pressure_kpa * pressure_factor,
        "impulse_kpa_ms": impulse_kpa_ms * impulse_factor if impulse_kpa_ms is not None else None,
    }
