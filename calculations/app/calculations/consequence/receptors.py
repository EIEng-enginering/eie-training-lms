"""Common receptor contract (Integrated QRA programme, Phase 4 --
docs/consequence/INTEGRATED_QRA_PROGRAMME.md).

`CURRENT_STATE_AND_GAPS.md` item 4: "No common receptor model shared with
the consequence engine." `TARGET_ARCHITECTURE.md` section 3 lists
`Receptor` as a shared domain type between the QRA engine and the
consequence engine. This module is that shared type.

**Honest scope**: QRA's real, pre-existing `QRAPopulationPoint`
(`qra_module.py`) is not replaced or migrated by this module -- it keeps
computing exactly as before (see `docs/consequence/
INTEGRATED_QRA_PROGRAMME.md` Phase 4 decision record for why a full
migration is out of scope for this phase). `qra_population_point_to_receptor()`
is a pure, additive adapter representing an already-computed population
point in this shared contract, for traceability -- it does not feed back
into any QRA arithmetic. No other registered module (orchestrator,
Fire and Explosion Study) currently has a receptor/population concept to
adapt at all, confirmed by reading both before writing this module.

Receptor classes match `RECEPTOR_VULNERABILITY_SPEC.md` section 2 exactly.
Review states and provenance types reuse the vocabulary already defined in
`DATA_PROVENANCE_AND_REVIEW_SPEC.md` sections 2 and 8 rather than
inventing a new one.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .spatial import LOCAL_XY, CoordinateSpace

RECEPTOR_CLASSES: tuple[str, ...] = (
    "INDIVIDUAL_POINT",
    "WORKER_GROUP",
    "OUTDOOR_POPULATION_POINT",
    "OUTDOOR_POPULATION_AREA",
    "PUBLIC_RESIDENTIAL_POLYGON",
    "OCCUPIED_BUILDING",
    "EQUIPMENT_ITEM",
    "TEMPORARY_REFUGE",
    "MUSTER_POINT_AREA",
    "ESCAPE_ROUTE",
    "HELIDECK",
    "LIFEBOAT_STATION",
)

# DATA_PROVENANCE_AND_REVIEW_SPEC.md section 2.
PROVENANCE_TYPES: tuple[str, ...] = (
    "USER_ENTERED",
    "DOCUMENT_EXTRACTED",
    "IMPORTED_STRUCTURED_DATA",
    "AI_SUGGESTED_UNCONFIRMED",
    "ASSUMED_USER_APPROVED",
    "CONTROLLED_DATABASE",
    "CALCULATED",
    "OVERRIDDEN",
)

# DATA_PROVENANCE_AND_REVIEW_SPEC.md section 8.
REVIEW_STATES: tuple[str, ...] = (
    "DRAFT",
    "CALCULATED",
    "REVIEW_REQUIRED",
    "CHECKED",
    "APPROVED",
    "ISSUED",
)


@dataclass(frozen=True)
class Receptor:
    receptor_id: str
    name: str
    receptor_class: str
    x_m: float
    y_m: float
    elevation_m: float | None = None
    coordinate_space: CoordinateSpace = LOCAL_XY
    population: float | None = None
    occupancy_schedule: dict[str, Any] | None = None
    indoor_fraction: float = 0.0
    protection_factors: dict[str, Any] = field(default_factory=dict)
    source_ref: str | None = None
    provenance_type: str | None = None
    review_state: str = "DRAFT"
    notes: str = ""

    def __post_init__(self) -> None:
        if self.receptor_class not in RECEPTOR_CLASSES:
            raise ValueError(f"receptor_class must be one of {RECEPTOR_CLASSES}, got {self.receptor_class!r}.")
        if self.provenance_type is not None and self.provenance_type not in PROVENANCE_TYPES:
            raise ValueError(f"provenance_type must be one of {PROVENANCE_TYPES} or None, got {self.provenance_type!r}.")
        if self.review_state not in REVIEW_STATES:
            raise ValueError(f"review_state must be one of {REVIEW_STATES}, got {self.review_state!r}.")
        if self.population is not None and self.population < 0:
            raise ValueError(f"population must be >= 0, got {self.population!r}.")
        if not (0.0 <= self.indoor_fraction <= 1.0):
            raise ValueError(f"indoor_fraction must be between 0 and 1, got {self.indoor_fraction!r}.")

    def to_dict(self) -> dict[str, Any]:
        return {
            "receptorId": self.receptor_id,
            "name": self.name,
            "receptorClass": self.receptor_class,
            "xM": self.x_m,
            "yM": self.y_m,
            "elevationM": self.elevation_m,
            "coordinateSpace": self.coordinate_space.to_dict(),
            "population": self.population,
            "occupancySchedule": self.occupancy_schedule,
            "indoorFraction": self.indoor_fraction,
            "protectionFactors": self.protection_factors,
            "sourceRef": self.source_ref,
            "provenanceType": self.provenance_type,
            "reviewState": self.review_state,
            "notes": self.notes,
        }


def qra_population_point_to_receptor(point: dict[str, Any], *, receptor_id: str) -> Receptor:
    """Adapts an already-computed `qra_module.py::QRAPopulationPoint`
    (`{name, x_m, y_m, population, vulnerability_multiplier, indoor_fraction}`)
    into this programme's shared `Receptor` contract. Pure representation,
    no new computation -- `vulnerability_multiplier` is preserved verbatim
    under `protection_factors["vulnerabilityMultiplier"]` since that is
    already how QRA treats it (an exposure/vulnerability scaling factor,
    not a protection factor in the thermal/blast/toxic sense
    `RECEPTOR_VULNERABILITY_SPEC.md` section 3 describes -- recorded
    honestly rather than relabelled).

    `review_state` is `"CALCULATED"`, not `"DRAFT"`: the point already
    exists as an accepted, user-authored QRA project input -- it is not an
    unreviewed AI suggestion. `provenance_type` is left `None`: QRA does
    not currently track field-level provenance for population points
    (confirmed by reading `QRAPopulationPoint` -- it has no provenance
    field), so asserting one here would be a fabricated claim, not an
    honest adaptation.
    """
    return Receptor(
        receptor_id=receptor_id,
        name=str(point.get("name")),
        receptor_class="OUTDOOR_POPULATION_POINT",
        x_m=float(point.get("x_m") or 0.0),
        y_m=float(point.get("y_m") or 0.0),
        population=float(point.get("population") or 0.0),
        indoor_fraction=float(point.get("indoor_fraction") or 0.0),
        protection_factors={"vulnerabilityMultiplier": float(point.get("vulnerability_multiplier", 1.0))},
        review_state="CALCULATED",
        notes="Adapted from an existing QRA population point (Integrated QRA programme Phase 4).",
    )
