from __future__ import annotations

from typing import Any

from .pressure_impulse import build_pressure_time_curve


def calculate_tnt_screening(
    *,
    distance_m: float,
    equivalent_reactive_energy_mj: float,
    parameters: dict[str, float],
) -> dict[str, Any]:
    equivalency_factor = max(float(parameters.get("equivalency_factor", 0.03)), 1e-6)
    tnt_equivalent_kg = max((equivalent_reactive_energy_mj * 1_000_000.0 * equivalency_factor) / 4_184_000.0, 1e-6)
    scaled_distance = distance_m / max(tnt_equivalent_kg ** (1.0 / 3.0), 1e-9)

    a = float(parameters.get("pressure_fit_a_kpa", 480.0))
    b = float(parameters.get("pressure_fit_b_kpa", 32.0))
    c = float(parameters.get("pressure_fit_c_kpa", 3.0))
    ia = float(parameters.get("impulse_fit_a_kpa_ms", 1600.0))
    ib = float(parameters.get("impulse_fit_b_kpa_ms", 40.0))

    side_on_overpressure_kpa = max((a / max(scaled_distance**3, 1e-9)) + (b / max(scaled_distance**2, 1e-9)) + (c / max(scaled_distance, 1e-9)), 0.0)
    impulse_kpa_ms = max((ia / max(scaled_distance**2, 1e-9)) + (ib / max(scaled_distance, 1e-9)), 0.0)
    positive_phase_duration_ms = (2.0 * impulse_kpa_ms / side_on_overpressure_kpa) if side_on_overpressure_kpa > 0 else None
    return {
        "method": "TNT Equivalent Screening",
        "scaled_distance": scaled_distance,
        "tnt_equivalent_kg": tnt_equivalent_kg,
        "side_on_overpressure_kpa": side_on_overpressure_kpa,
        "impulse_kpa_ms": impulse_kpa_ms,
        "positive_phase_duration_ms": positive_phase_duration_ms,
        "pressure_time_curve": build_pressure_time_curve(side_on_overpressure_kpa, impulse_kpa_ms, positive_phase_duration_ms),
        "extrapolated": False,
    }

