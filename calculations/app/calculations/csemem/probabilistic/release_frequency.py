from __future__ import annotations


def scenario_release_frequency_per_year(release_frequency_per_year: float, scenario_probability_factor: float) -> float:
    return max(release_frequency_per_year * scenario_probability_factor, 0.0)

