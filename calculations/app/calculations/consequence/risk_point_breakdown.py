"""Risk-point breakdown contract (Integrated QRA programme, Phase 5 --
docs/consequence/INTEGRATED_QRA_PROGRAMME.md).

`GEOSPATIAL_RISK_MAPPING_SPEC.md` section 11 ("map-point interrogation")
and the master prompt's own required-capabilities list ("risk-map point
attribution mandatory -- must trace to stored numerical contribution
data, never inferred from the image") both ask for a real, queryable
decomposition of individual risk at any point into its scenario/hazard/
equipment/weather contributors. This module is that capability. Field
names in `to_dict()` match the supplied
`schemas/risk_point_breakdown.schema.json` exactly.

**Honest scope**: this is a pure function over already-computed
`qra_module.py` scenario rows (`source_location`, `consequence_results`,
`scenario_frequency_per_year`, `weather_case_name`, `system_name`,
`scenario_name`, `tree_name`, `frequency_record_id` -- all confirmed
present by reading a real scenario row via the live app before writing
this module). It recomputes each row's distance-based vulnerability at
the query point using the exact same
`vulnerability.legacy_radius_screening_vulnerability()` function QRA's
own risk grid uses, so the returned numbers are stored, traceable
contributions -- not a visual estimate off a rendered contour
(`GEOSPATIAL_RISK_MAPPING_SPEC.md` section 12: "These answers must come
from stored risk contributions, not visual inference from the rendered
map.").

It does **not** precompute or store a breakdown for every grid cell -- a
41x41 grid times dozens of scenario rows would be a large, mostly-empty
structure with no real consumer yet (no map-click UI exists in this
codebase, confirmed by reading `QRAResultWorkspace.tsx`).
`qra_module.py` wires this in for exactly one point per run -- the grid's
own peak individual-risk location -- so the capability is real, tested
and live-verified end to end without speculative bulk precomputation. A
future map-click UI can call this same function for any clicked point.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from math import hypot
from typing import Any

from .vulnerability import legacy_radius_screening_vulnerability


@dataclass(frozen=True)
class RiskPointBreakdown:
    x_m: float
    y_m: float
    total_individual_risk_per_year: float
    hazard_contributions: tuple[dict[str, Any], ...] = field(default_factory=tuple)
    equipment_contributions: tuple[dict[str, Any], ...] = field(default_factory=tuple)
    scenario_contributions: tuple[dict[str, Any], ...] = field(default_factory=tuple)
    weather_contributions: tuple[dict[str, Any], ...] = field(default_factory=tuple)
    calculation_refs: tuple[str, ...] = field(default_factory=tuple)

    def to_dict(self) -> dict[str, Any]:
        return {
            "location": {"xM": self.x_m, "yM": self.y_m},
            "totalIndividualRiskPerYear": self.total_individual_risk_per_year,
            "hazardContributions": list(self.hazard_contributions),
            "equipmentContributions": list(self.equipment_contributions),
            "scenarioContributions": list(self.scenario_contributions),
            "weatherContributions": list(self.weather_contributions),
            "calculationRefs": list(self.calculation_refs),
        }


def _grouped_contributions(rows: list[dict[str, Any]], *, key: str, total: float) -> list[dict[str, Any]]:
    totals: dict[str, float] = {}
    for row in rows:
        name = str(row.get(key) or "Unknown")
        totals[name] = totals.get(name, 0.0) + row["contribution_per_year"]
    ordered = sorted(totals.items(), key=lambda item: item[1], reverse=True)
    return [
        {
            "name": name,
            "contributionPerYear": contribution,
            "fraction": (contribution / total) if total > 0 else 0.0,
        }
        for name, contribution in ordered
    ]


def compute_risk_point_breakdown(scenario_rows: list[dict[str, Any]], x_m: float, y_m: float) -> RiskPointBreakdown:
    """Recomputes, from already-computed `scenario_rows`, exactly which
    scenarios/hazards/equipment/weather cases contribute individual risk
    at `(x_m, y_m)` -- the same distance-vulnerability-frequency
    arithmetic QRA's own risk-grid accumulation already uses, applied to
    one point instead of the whole grid. No new physics."""
    contributing_rows: list[dict[str, Any]] = []
    for row in scenario_rows:
        source = row.get("source_location") or {}
        source_x = float(source.get("x_m") or 0.0)
        source_y = float(source.get("y_m") or 0.0)
        distance_m = hypot(x_m - source_x, y_m - source_y)
        mode_results = row.get("consequence_results") or {}
        outcome = legacy_radius_screening_vulnerability(distance_m, mode_results)
        probability = outcome.probability or 0.0
        if probability <= 0.0:
            continue
        frequency_per_year = float(row.get("scenario_frequency_per_year") or 0.0)
        contribution_per_year = frequency_per_year * probability
        if contribution_per_year <= 0.0:
            continue
        contributing_rows.append(
            {
                **row,
                "contribution_per_year": contribution_per_year,
                "dominant_mode": outcome.dominant_mode or "unknown",
            }
        )

    total = sum(row["contribution_per_year"] for row in contributing_rows)

    calculation_refs = sorted(
        {
            str(row.get("frequency_record_id") or row.get("scenario_name"))
            for row in contributing_rows
        }
    )
    scenario_contributions = sorted(
        (
            {
                "name": row.get("scenario_name"),
                "contributionPerYear": row["contribution_per_year"],
                "fraction": (row["contribution_per_year"] / total) if total > 0 else 0.0,
            }
            for row in contributing_rows
        ),
        key=lambda entry: entry["contributionPerYear"],
        reverse=True,
    )

    return RiskPointBreakdown(
        x_m=x_m,
        y_m=y_m,
        total_individual_risk_per_year=total,
        hazard_contributions=tuple(_grouped_contributions(contributing_rows, key="dominant_mode", total=total)),
        equipment_contributions=tuple(_grouped_contributions(contributing_rows, key="system_name", total=total)),
        scenario_contributions=tuple(scenario_contributions),
        weather_contributions=tuple(_grouped_contributions(contributing_rows, key="weather_case_name", total=total)),
        calculation_refs=tuple(calculation_refs),
    )
