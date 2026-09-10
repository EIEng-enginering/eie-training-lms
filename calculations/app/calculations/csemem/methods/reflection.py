from __future__ import annotations


def apply_reflection_factor(side_on_overpressure_kpa: float, reflection_factor: float) -> float:
    return max(side_on_overpressure_kpa * max(reflection_factor, 1.0), 0.0)

