from __future__ import annotations


def weighted_ignition_probability(ignition_probability: float, wind_direction_probability: float) -> float:
    return max(ignition_probability * wind_direction_probability, 0.0)

