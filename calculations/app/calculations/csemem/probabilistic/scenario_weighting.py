from __future__ import annotations

from .ignition_probability import weighted_ignition_probability
from .release_frequency import scenario_release_frequency_per_year


def scenario_annual_frequency(
    release_frequency_per_year: float,
    ignition_probability: float,
    wind_direction_probability: float,
    scenario_probability_factor: float,
) -> float:
    return scenario_release_frequency_per_year(release_frequency_per_year, scenario_probability_factor) * weighted_ignition_probability(
        ignition_probability,
        wind_direction_probability,
    )

