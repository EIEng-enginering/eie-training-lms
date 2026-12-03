"""Spatial geometry contract (Integrated QRA programme, Phase 2 --
docs/consequence/INTEGRATED_QRA_PROGRAMME.md).

This formalizes the target spatial-result shape ahead of the Phase 5
geospatial risk-map subsystem (`GEOSPATIAL_RISK_MAPPING_SPEC.md`), per
`PHASED_IMPLEMENTATION_PLAN.md` Phase 2's "formalize spatial geometry
contract" task.

**Honest scope**: this module defines the contract as real, tested,
importable code. It does **not** retrofit any existing module to produce
one. No registered calculation module currently outputs anything richer
than a scalar radius/distance (confirmed by
`docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md`'s "Real, honest gaps"
section: "Only mass_flow_kg_s is mapped... no directional consequence
footprints yet"), so there is no real producer to wire this into yet.
Building the contract now, without a real producer, is deliberately
narrow scaffolding for a *future* phase (the geospatial subsystem needs
somewhere to converge every consequence model's spatial output on) -- not
a claim that directional footprints exist today. Retrofitting it into
`jet-fire-radiation`, `gas-dispersion-screening`, or
`pool-fire-thermal-radiation` to actually emit `SpatialGeometry` records
(e.g. a jet-fire's wind-tilted flame outline, a dispersion cloud's
directional footprint) is real future work, not done here.

`GEOMETRY_TYPES` and the field names below match the schema this
programme's own specification package supplied
(`schemas/spatial_geometry.schema.json`) so a future TypeScript mirror
can be generated/checked against the same shape without guessing field
names a second time -- see `to_dict()`.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

GEOMETRY_TYPES: tuple[str, ...] = (
    "POINT",
    "LINESTRING",
    "POLYGON",
    "MULTIPOLYGON",
    "GRID",
    "RADIAL_CONTOUR",
    "DIRECTIONAL_FOOTPRINT",
)

COORDINATE_SPACE_TYPES: tuple[str, ...] = ("LOCAL_XY", "PROJECTED_CRS", "GEOGRAPHIC")


@dataclass(frozen=True)
class CoordinateSpace:
    type: str
    crs: str | None = None
    origin: dict[str, float] | None = None
    plant_north_degrees: float | None = None

    def __post_init__(self) -> None:
        if self.type not in COORDINATE_SPACE_TYPES:
            raise ValueError(f"type must be one of {COORDINATE_SPACE_TYPES}, got {self.type!r}.")
        if self.type == "PROJECTED_CRS" and not self.crs:
            # GEOSPATIAL_RISK_MAPPING_SPEC.md section 2: "Never guess a CRS
            # from raw numbers" -- a projected space with no stated CRS is
            # a contradiction, not a permissive default.
            raise ValueError("crs is required when coordinate_space.type == 'PROJECTED_CRS'.")

    def to_dict(self) -> dict[str, Any]:
        return {
            "type": self.type,
            "crs": self.crs,
            "origin": self.origin,
            "plantNorthDegrees": self.plant_north_degrees,
        }


LOCAL_XY = CoordinateSpace(type="LOCAL_XY")
"""The coordinate space every existing spatial-ish value in this codebase
(QRA's population/equipment X/Y points, the risk grid) already implicitly
uses -- unitless local metres, no stated CRS. Use this constant rather
than constructing a fresh LOCAL_XY CoordinateSpace ad hoc."""


@dataclass(frozen=True)
class SpatialGeometry:
    geometry_id: str
    geometry_type: str
    coordinate_space: CoordinateSpace
    geometry: Any
    metric: str
    value: Any
    unit: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if self.geometry_type not in GEOMETRY_TYPES:
            raise ValueError(f"geometry_type must be one of {GEOMETRY_TYPES}, got {self.geometry_type!r}.")

    def to_dict(self) -> dict[str, Any]:
        """camelCase field names matching this programme's supplied
        spatial_geometry.schema.json exactly, for eventual JSON/TypeScript
        interchange (not yet consumed anywhere -- see module docstring)."""
        return {
            "geometryId": self.geometry_id,
            "geometryType": self.geometry_type,
            "coordinateSpace": self.coordinate_space.to_dict(),
            "geometry": self.geometry,
            "metric": self.metric,
            "value": self.value,
            "unit": self.unit,
            "metadata": self.metadata,
        }
