"""Shared consequence-scenario outcome evaluator (Integrated Consequence /
QRA / ChatGPT Engineering Assistant programme, Phase 1 --
docs/consequence/INTEGRATED_QRA_PROGRAMME.md).

Before this module existed, `qra_module.py`'s `_evaluate_scenario_modes()`
and `fire_explosion_study_module.py`'s `_consequence_results_for_scenario()`
each independently called `consequence/screening_kernels.py`'s
`run_dispersion_screening()`/`run_jet_fire_screening()`/
`run_explosion_screening()`/`run_pool_fire_screening()` and each
re-implemented the same call-and-error-handling logic around them
(confirmed identical apart from cosmetic naming by direct comparison of
both functions). This module extracts that shared logic into one place,
used by both callers -- "QRA a consumer, Fire and Explosion Study a
consumer" of one shared evaluator, per the programme's Phase 1 goal.

This module does NOT duplicate physics: every function here is a thin
wrapper that calls the *same* `screening_kernels.py` functions QRA and
Fire and Explosion Study already called directly, which themselves call
`run_engine()` -- the one authoritative execution path. Nothing here
bypasses that.

`ConsequenceScenarioModule` (the orchestrator) is deliberately NOT
migrated onto this module in this pass -- see
docs/consequence/INTEGRATED_QRA_PROGRAMME.md's Phase 1 decision record
for why forcing that unification now would be unsafe, not why it was
overlooked.

A real, tested improvement is bundled here (documented, not hidden):
`evaluate_dispersion_outcome()`/`evaluate_jet_fire_outcome()`/
`evaluate_explosion_outcome()` now catch `ValueError` and return a
`FAILED` `OutcomeOutput` instead of letting the exception propagate
uncaught, matching the same pattern
`_run_pool_fire_screening`-based pool-fire handling already used in both
callers. Previously, an engine failure in dispersion/jet-fire/explosion
screening during a QRA or Fire and Explosion Study run would propagate
as an unhandled exception rather than a graceful per-mode `FAILED`
result with a warning -- this closes that gap for all four modes
consistently.

Phase 2 addition: `OutcomeOutput` now also carries an `applicability`
(`consequence/applicability.py::Applicability`) alongside its execution
`status` -- a genuinely separate concept (an outcome can execute
successfully while still being physically questionable). See
`applicability.py`'s own docstring for exactly what this does and does
not assert; it does not add real range-checking, only formalizes the
vocabulary and wires it using information already honestly available.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from .applicability import Applicability, not_applicable, valid
from .screening_kernels import (
    CONFINEMENT_MODES,
    ScreeningMaterial,
    ScreeningWeatherCase,
    run_dispersion_screening,
    run_explosion_screening,
    run_jet_fire_screening,
    run_pool_fire_screening,
)

# Matches the outcome-node status vocabulary established by
# consequence_scenario_module.py and extended by
# docs/consequence/INTEGRATED_QRA_PROGRAMME.md's adopted schemas
# (consequence_node_result.schema.json) -- only the subset actually
# reachable by this module's synchronous, single-call-per-outcome
# evaluators.
OUTCOME_STATUSES: tuple[str, ...] = ("COMPLETE", "FAILED", "NOT_APPLICABLE")


@dataclass(frozen=True)
class OutcomeOutput:
    """Uniform wrapper around one outcome-kernel call. `result` is the
    kernel's own native output dict (unchanged field names) when
    status == "COMPLETE"; both `result` and `reason` are optional so
    callers can build their own warning/log text from `reason` alone
    without needing to inspect `result`. `applicability` is `None` for a
    `FAILED` outcome (execution itself did not complete, so no
    applicability judgement is possible) and set for `COMPLETE`/
    `NOT_APPLICABLE`."""

    status: str
    result: dict[str, Any] | None = None
    reason: str | None = None
    applicability: Applicability | None = None

    def __post_init__(self) -> None:
        if self.status not in OUTCOME_STATUSES:
            raise ValueError(f"status must be one of {OUTCOME_STATUSES}, got {self.status!r}.")


def evaluate_dispersion_outcome(
    material: ScreeningMaterial,
    source_term: dict[str, Any],
    weather: ScreeningWeatherCase | None,
    target_concentration_ppm: float,
) -> OutcomeOutput:
    try:
        result = run_dispersion_screening(material, source_term, weather, target_concentration_ppm)
    except ValueError as exc:
        return OutcomeOutput(status="FAILED", reason=str(exc))
    return OutcomeOutput(status="COMPLETE", result=result, applicability=valid())


def evaluate_jet_fire_outcome(
    material: ScreeningMaterial,
    source_term: dict[str, Any],
    threshold_kw_m2: float,
) -> OutcomeOutput:
    try:
        result = run_jet_fire_screening(material, source_term, threshold_kw_m2)
    except ValueError as exc:
        return OutcomeOutput(status="FAILED", reason=str(exc))
    return OutcomeOutput(status="COMPLETE", result=result, applicability=valid())


def evaluate_explosion_outcome(
    material: ScreeningMaterial,
    source_term: dict[str, Any],
    dispersion_seed: dict[str, Any],
    threshold_kpa: float,
    damage_radius_factor: float,
) -> OutcomeOutput:
    try:
        result = run_explosion_screening(material, source_term, dispersion_seed, threshold_kpa, damage_radius_factor)
    except ValueError as exc:
        return OutcomeOutput(status="FAILED", reason=str(exc))
    return OutcomeOutput(status="COMPLETE", result=result, applicability=valid())


def evaluate_pool_fire_outcome(
    material: ScreeningMaterial,
    source_term: dict[str, Any],
    threshold_kw_m2: float,
    *,
    confinement_mode: str | None,
    bund_area_m2: float | None = None,
    bund_wall_height_m: float | None = None,
    unconfined_depth_m: float | None = None,
) -> OutcomeOutput:
    """Pool fire is the one outcome with real applicability preconditions
    (liquid-phase source term; a configured confinement mode) that were
    already checked, identically, by both callers before this extraction
    -- moved here verbatim, not altered."""
    if source_term.get("regime") != "liquid":
        reason = (
            f"the source term regime is {source_term.get('regime')!r}, not liquid; "
            "pool formation only applies to a clean liquid-phase release."
        )
        return OutcomeOutput(status="NOT_APPLICABLE", reason=reason, applicability=not_applicable(reason))
    if confinement_mode not in CONFINEMENT_MODES:
        reason = (
            "confinement_mode is not set to 'bunded' or 'unconfined' -- pool-fire screening is not "
            "configured (see docs/consequence/POOL_FORMATION_MODEL_SCOPE.md)."
        )
        return OutcomeOutput(status="NOT_APPLICABLE", reason=reason, applicability=not_applicable(reason))
    try:
        result = run_pool_fire_screening(
            material, source_term, threshold_kw_m2,
            confinement_mode=confinement_mode,
            bund_area_m2=bund_area_m2,
            bund_wall_height_m=bund_wall_height_m,
            unconfined_depth_m=unconfined_depth_m,
        )
    except ValueError as exc:
        return OutcomeOutput(status="FAILED", reason=str(exc))
    return OutcomeOutput(status="COMPLETE", result=result, applicability=valid())
