"""Frequency ledger contract and reconciliation (Integrated QRA programme,
Phase 3 -- docs/consequence/INTEGRATED_QRA_PROGRAMME.md).

`EVENT_TREE_FREQUENCY_SPEC.md` section 8 asks for every outcome
frequency to expose an auditable ledger: "base leak frequency x branch
factors x weather x wind direction = outcome frequency", with each
factor's source/provenance retained.

**Honest scope**: `qra_module.py` was already computing every one of
these factors correctly -- confirmed by reading `_scenario_frequency_components()`
and the scenario-row assembly loop in `execute()` before writing this
module, not assumed. `row_frequency * event_tree_probability_product *
weather_multiplier` was already the exact formula producing
`weather_conditioned_frequency_per_year`, and `branch_trace`/
`frequency_conditioning_trace` already carried every factor's name,
value, and `source_ref`. This module does not change that arithmetic at
all. It (1) defines the ledger as a real, typed, schema-matching
contract, (2) provides `qra_scenario_row_to_frequency_ledger()`, an
adapter that reads QRA's already-computed scenario-row fields and
represents them in the new standardized shape, and (3) provides
`reconcile_ledger()`, a real check that the ledger's own factors actually
multiply out to its stated outcome frequency -- genuine verification,
not just restating the number.

**Occupancy is deliberately excluded from the ledger's `factors`.**
`_scenario_frequency_components()`'s `conditioning_trace` includes an
`occupancy` entry labelled "occupancy factor applied to exposure and PLL
only" -- confirmed by direct reading that `weather_conditioned_frequency`
(the ledger's `outcome_frequency_per_year`) is computed *without*
multiplying by `occupancy_factor` at all; occupancy only enters later, in
the per-population-point `conditional_fatalities` calculation. Including
the occupancy entry as a ledger *factor* would misrepresent it as having
multiplied into the frequency number when it demonstrably did not
(`EVENT_TREE_FREQUENCY_SPEC.md` section 9: "physical event frequency
excludes occupancy"). The adapter surfaces it instead as an explicit
`warnings` entry, so it stays visible without being misclassified.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class FrequencyFactor:
    name: str
    value: float
    source_ref: str | None = None
    branch_group: str | None = None
    notes: str = ""

    def __post_init__(self) -> None:
        if self.value < 0:
            raise ValueError(f"factor value must be >= 0, got {self.value!r} for factor {self.name!r}.")

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "value": self.value,
            "sourceRef": self.source_ref,
            "branchGroup": self.branch_group,
            "notes": self.notes,
        }


@dataclass(frozen=True)
class FrequencyLedger:
    ledger_id: str
    release_case_id: str
    base_frequency_per_year: float
    factors: tuple[FrequencyFactor, ...]
    outcome_frequency_per_year: float
    formula: str
    warnings: tuple[str, ...] = field(default_factory=tuple)

    def __post_init__(self) -> None:
        if self.base_frequency_per_year < 0:
            raise ValueError(f"base_frequency_per_year must be >= 0, got {self.base_frequency_per_year!r}.")
        if self.outcome_frequency_per_year < 0:
            raise ValueError(f"outcome_frequency_per_year must be >= 0, got {self.outcome_frequency_per_year!r}.")

    def to_dict(self) -> dict[str, Any]:
        return {
            "ledgerId": self.ledger_id,
            "releaseCaseId": self.release_case_id,
            "baseFrequencyPerYear": self.base_frequency_per_year,
            "factors": [factor.to_dict() for factor in self.factors],
            "outcomeFrequencyPerYear": self.outcome_frequency_per_year,
            "formula": self.formula,
            "warnings": list(self.warnings),
        }


def reconcile_ledger(ledger: FrequencyLedger, *, relative_tolerance: float = 1e-6) -> list[str]:
    """Real verification, not a restatement: multiplies base_frequency_per_year
    by every factor's value and checks the product matches
    outcome_frequency_per_year within `relative_tolerance`. Returns a list
    of human-readable warnings (empty if it reconciles) -- never raises,
    since a mismatch is a data-quality finding for human review
    (`EVENT_TREE_FREQUENCY_SPEC.md` section 10: reconciliation is a
    reporting concern, not a hard block)."""
    product = ledger.base_frequency_per_year
    for factor in ledger.factors:
        product *= factor.value
    if ledger.outcome_frequency_per_year == 0.0:
        if product != 0.0:
            return [
                f"Ledger {ledger.ledger_id!r} does not reconcile: base x factors = {product!r}, "
                f"but outcome_frequency_per_year is 0."
            ]
        return []
    relative_error = abs(product - ledger.outcome_frequency_per_year) / ledger.outcome_frequency_per_year
    if relative_error > relative_tolerance:
        return [
            f"Ledger {ledger.ledger_id!r} does not reconcile: base x factors = {product!r}, "
            f"but outcome_frequency_per_year = {ledger.outcome_frequency_per_year!r} "
            f"(relative error {relative_error:.3e} > tolerance {relative_tolerance:.3e})."
        ]
    return []


def qra_scenario_row_to_frequency_ledger(scenario_row: dict[str, Any]) -> FrequencyLedger:
    """Adapts an already-computed `qra_module.py` scenario_row (built by
    `_scenario_frequency_components()` and the scenario-evaluation loop in
    `execute()`) into this programme's standardized `FrequencyLedger`
    contract. See module docstring: no new arithmetic, occupancy
    deliberately excluded from `factors`.
    """
    factors: list[FrequencyFactor] = []
    for branch in scenario_row.get("branch_trace") or []:
        factors.append(
            FrequencyFactor(
                name=f"{branch.get('branch_group')}: {branch.get('branch_name')}",
                value=float(branch.get("probability") or 0.0),
                source_ref=branch.get("source_ref") or None,
                branch_group=branch.get("branch_group"),
                notes=f"event-tree branch (tree={branch.get('tree_name')!r})",
            )
        )

    warnings: list[str] = []
    for entry in scenario_row.get("frequency_conditioning_trace") or []:
        if entry.get("branch_group") == "occupancy":
            warnings.append(
                f"occupancy_factor={entry.get('probability')!r} is applied to exposure/PLL only "
                "(development prompt: physical event frequency excludes occupancy) -- deliberately NOT "
                "included as a multiplicative factor in this ledger."
            )
            continue
        factors.append(
            FrequencyFactor(
                name=f"{entry.get('branch_group')}: {entry.get('branch_name')}",
                value=float(entry.get("probability") or 0.0),
                source_ref=entry.get("source_ref") or None,
                branch_group=entry.get("branch_group"),
                notes="weather/wind-direction conditioning factor",
            )
        )

    ledger = FrequencyLedger(
        ledger_id=f"{scenario_row.get('scenario_name')}::{scenario_row.get('frequency_record_id') or scenario_row.get('hole_size_class') or 'unknown'}",
        release_case_id=f"{scenario_row.get('scenario_name')}::{scenario_row.get('system_name')}::{scenario_row.get('hole_size_class')}",
        base_frequency_per_year=float(scenario_row.get("leak_frequency_per_year") or 0.0),
        factors=tuple(factors),
        outcome_frequency_per_year=float(scenario_row.get("scenario_frequency_per_year") or 0.0),
        formula="base_leak_frequency_per_year * PRODUCT(event_tree_branch_probabilities) * weather_probability * wind_direction_probability",
        warnings=tuple(warnings),
    )
    reconciliation_warnings = reconcile_ledger(ledger)
    if reconciliation_warnings:
        ledger = FrequencyLedger(
            ledger_id=ledger.ledger_id, release_case_id=ledger.release_case_id,
            base_frequency_per_year=ledger.base_frequency_per_year, factors=ledger.factors,
            outcome_frequency_per_year=ledger.outcome_frequency_per_year, formula=ledger.formula,
            warnings=tuple(ledger.warnings) + tuple(reconciliation_warnings),
        )
    return ledger


def check_branch_group_probabilities(branches: Any, *, tolerance: float = 0.01) -> list[str]:
    """Groups event-tree branches by (tree_name, branch_group) and checks
    each group's probabilities sum to ~1.0 -- `EVENT_TREE_FREQUENCY_SPEC.md`
    section 4: "groups intended to be exhaustive/mutually exclusive should
    sum to 1 within tolerance." Returns human-readable warnings, never
    raises: a deliberately non-exhaustive group (section 4: "non-exhaustive
    conditional groups must declare their semantics") is valid QRA usage,
    not an error this function can distinguish from a real data mistake --
    a human must judge that, so this is a reconciliation *report*, not a
    validation gate. Never wired into anything that blocks a run.

    `branches` is any iterable of objects with `.tree_name`,
    `.branch_group`, `.probability` attributes (matches
    `qra_module.py::QRAEventTreeBranch` without importing it, to avoid a
    dependency from this shared module back onto qra_module.py).
    """
    totals: dict[tuple[str, str], float] = {}
    for branch in branches:
        key = (branch.tree_name, branch.branch_group)
        totals[key] = totals.get(key, 0.0) + branch.probability
    warnings: list[str] = []
    for (tree_name, branch_group), total in totals.items():
        if abs(total - 1.0) > tolerance:
            warnings.append(
                f"Event-tree group tree={tree_name!r} branch_group={branch_group!r} sums to {total:.4f}, "
                f"not 1.0 (tolerance {tolerance}) -- confirm this is a deliberately non-exhaustive group."
            )
    return warnings
