from __future__ import annotations

from typing import Any


def build_exceedance_curve(values: list[float], annual_frequencies: list[float]) -> list[dict[str, float]]:
    paired = sorted(zip(values, annual_frequencies, strict=False), key=lambda item: item[0], reverse=True)
    running = 0.0
    curve: list[dict[str, float]] = []
    for value, frequency in paired:
        running += frequency
        curve.append({"value": value, "exceedance_frequency_per_year": running})
    return curve


def select_design_accidental_load(curve: list[dict[str, float]], target_exceedance_frequency_per_year: float) -> float | None:
    if not curve:
        return None

    ordered = sorted(curve, key=lambda item: item["value"], reverse=True)
    qualifying = [
        row["value"]
        for row in ordered
        if row["exceedance_frequency_per_year"] <= target_exceedance_frequency_per_year
    ]
    if qualifying:
        return min(qualifying)

    return ordered[0]["value"]
