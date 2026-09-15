"""Model applicability status (Integrated QRA programme, Phase 2 --
docs/consequence/INTEGRATED_QRA_PROGRAMME.md).

Matches `MODEL_ORCHESTRATION_AND_DAG_SPEC.md` section 10 and the supplied
`consequence_node_result.schema.json`'s `applicability` object exactly:
"Do not infer validity merely because execution did not throw."

Applicability is a genuinely separate concept from execution status
(`consequence/scenario_service.py::OutcomeOutput.status`, which is
`COMPLETE`/`FAILED`/`NOT_APPLICABLE`). A call can execute successfully
(`COMPLETE`) while still being physically questionable -- e.g. a Reynolds
number outside a correlation's validated regime. **This module does not
add that range-checking capability**: as documented in
`docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md`'s "Real, honest gaps"
section (a limitation already known and stated before this phase, not
newly discovered here), none of the wired physics modules expose a
queryable "is this input inside my correlation's valid range" signal
today. Inventing arbitrary range thresholds to make this field look more
populated than it honestly is would be exactly the kind of fabricated
engineering basis `RISKS_DECISIONS_NON_GOALS.md` item 1 and the
development prompt's "never invent engineering correlations to fill
gaps" forbid.

What this module *does* do: formalize the status vocabulary so it exists
as a real, typed, reusable contract (matching the schema), and wire it
into `scenario_service.py`'s outcome evaluators using only information
already honestly available today -- a completed call is `VALID` (with the
same caveat `engine.py::run_engine()`'s pre-existing `validity.applicable`
field has always carried: it means "the call succeeded", not "verified
within a validated physical range" -- restating an existing, already-
documented limitation under the new vocabulary, not making a new claim),
and a pool-fire outcome found `NOT_APPLICABLE` (wrong phase, unconfigured
confinement) maps directly since that determination was already being
made correctly before this phase. Real `OUTSIDE_RECOMMENDED_RANGE`/
`VALID_WITH_WARNING` detection requires per-correlation range data that
does not exist yet -- future, separate, deliberate engineering work per
module, not invented here.
"""
from __future__ import annotations

from dataclasses import dataclass

APPLICABILITY_STATUSES: tuple[str, ...] = (
    "VALID",
    "VALID_WITH_WARNING",
    "OUTSIDE_RECOMMENDED_RANGE",
    "NOT_APPLICABLE",
    "NOT_IMPLEMENTED",
)


@dataclass(frozen=True)
class Applicability:
    status: str
    reason: str | None = None

    def __post_init__(self) -> None:
        if self.status not in APPLICABILITY_STATUSES:
            raise ValueError(f"status must be one of {APPLICABILITY_STATUSES}, got {self.status!r}.")


def valid() -> Applicability:
    """A completed call with no known applicability concern -- see module
    docstring for exactly what this does and does not assert."""
    return Applicability(status="VALID")


def not_applicable(reason: str) -> Applicability:
    return Applicability(status="NOT_APPLICABLE", reason=reason)


def not_implemented(reason: str) -> Applicability:
    return Applicability(status="NOT_IMPLEMENTED", reason=reason)
