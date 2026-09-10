from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal


Number = int | float


@dataclass(frozen=True)
class Bounds3D:
    x_min: float
    x_max: float
    y_min: float
    y_max: float
    z_min: float
    z_max: float

    @classmethod
    def from_mapping(cls, value: dict[str, Any]) -> "Bounds3D":
        return cls(
            float(value["xMin"]), float(value["xMax"]),
            float(value["yMin"]), float(value["yMax"]),
            float(value["zMin"]), float(value["zMax"]),
        )

    @classmethod
    def from_sequence(cls, value: list[Number] | tuple[Number, ...]) -> "Bounds3D":
        if len(value) != 6:
            raise ValueError("Bounds must contain exactly 6 numbers")
        return cls(*(float(v) for v in value))

    def to_fds_tuple(self) -> tuple[float, float, float, float, float, float]:
        return (self.x_min, self.x_max, self.y_min, self.y_max, self.z_min, self.z_max)

    @property
    def lengths(self) -> tuple[float, float, float]:
        return (self.x_max - self.x_min, self.y_max - self.y_min, self.z_max - self.z_min)


@dataclass(frozen=True)
class MeshRequest:
    requested_cell_size_m: float


@dataclass(frozen=True)
class SimulationSettings:
    t_end_s: float
    dt_hrr_s: float = 1.0
    dt_devc_s: float = 1.0


@dataclass(frozen=True)
class Reaction:
    fuel: str
    soot_yield: float | None = None
    co_yield: float | None = None
    radiative_fraction: float | None = None


@dataclass(frozen=True)
class RampPoint:
    time_s: float
    fraction: float


@dataclass(frozen=True)
class Fire:
    id: str
    surface_bounds: Bounds3D
    hrrpua_kw_m2: float
    ramp: tuple[RampPoint, ...] = ()


@dataclass(frozen=True)
class Obstruction:
    id: str
    bounds: Bounds3D
    surface_id: str | None = None


@dataclass(frozen=True)
class Opening:
    id: str
    type: Literal["FULL_FACE", "RECTANGULAR"]
    face: str | None = None
    bounds: Bounds3D | None = None


@dataclass(frozen=True)
class Device:
    id: str
    quantity: str
    xyz: tuple[float, float, float]
    ior: int | None = None
    spec_id: str | None = None


@dataclass(frozen=True)
class Slice:
    id: str
    quantity: str
    plane_axis: Literal["X", "Y", "Z"]
    plane_value: float
    vector: bool = False
    spec_id: str | None = None


@dataclass(frozen=True)
class ProvenanceRecord:
    path: str
    status: str
    required_for_run: bool
    source_id: str | None = None
    note: str | None = None


@dataclass(frozen=True)
class Scenario:
    schema_version: str
    title: str
    scenario_type: str
    domain: Bounds3D
    mesh: MeshRequest
    simulation: SimulationSettings
    reaction: Reaction
    fire: Fire
    obstructions: tuple[Obstruction, ...] = ()
    openings: tuple[Opening, ...] = ()
    devices: tuple[Device, ...] = ()
    slices: tuple[Slice, ...] = ()
    assumptions: tuple[str, ...] = ()
    provenance: tuple[ProvenanceRecord, ...] = ()
    raw: dict[str, Any] = field(default_factory=dict, repr=False, compare=False)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "Scenario":
        if not isinstance(data, dict):
            raise TypeError("Scenario payload must be a JSON object")

        fire_data = data["fire"]
        reaction_data = data["reaction"]
        sim_data = data["simulation"]

        return cls(
            schema_version=str(data["schemaVersion"]),
            title=str(data["title"]),
            scenario_type=str(data["scenarioType"]),
            domain=Bounds3D.from_mapping(data["domain"]),
            mesh=MeshRequest(_strict_float(data["mesh"]["requestedCellSizeM"])),
            simulation=SimulationSettings(
                t_end_s=_strict_float(sim_data["tEndS"]),
                dt_hrr_s=_strict_float(sim_data.get("dtHrrS", 1.0)),
                dt_devc_s=_strict_float(sim_data.get("dtDevcS", 1.0)),
            ),
            reaction=Reaction(
                fuel=str(reaction_data["fuel"]),
                soot_yield=_opt_float(reaction_data.get("sootYield")),
                co_yield=_opt_float(reaction_data.get("coYield")),
                radiative_fraction=_opt_float(reaction_data.get("radiativeFraction")),
            ),
            fire=Fire(
                id=str(fire_data["id"]),
                surface_bounds=Bounds3D.from_sequence(fire_data["surfaceBounds"]),
                hrrpua_kw_m2=_strict_float(fire_data["hrrpuaKwM2"]),
                ramp=tuple(
                    RampPoint(_strict_float(p["timeS"]), _strict_float(p["fraction"]))
                    for p in fire_data.get("ramp", [])
                ),
            ),
            obstructions=tuple(
                Obstruction(
                    id=str(o["id"]),
                    bounds=Bounds3D.from_sequence(o["bounds"]),
                    surface_id=str(o["surfaceId"]) if o.get("surfaceId") else None,
                )
                for o in data.get("obstructions", [])
            ),
            openings=tuple(_opening_from_dict(o) for o in data.get("openings", [])),
            devices=tuple(_device_from_dict(d) for d in data.get("devices", [])),
            slices=tuple(_slice_from_dict(s) for s in data.get("slices", [])),
            assumptions=tuple(str(v) for v in data.get("assumptions", [])),
            provenance=tuple(
                ProvenanceRecord(
                    path=str(p["path"]),
                    status=str(p["status"]),
                    required_for_run=bool(p.get("requiredForRun", False)),
                    source_id=str(p["sourceId"]) if p.get("sourceId") else None,
                    note=str(p["note"]) if p.get("note") else None,
                )
                for p in data.get("provenance", [])
            ),
            raw=data,
        )


def _strict_float(value: Any) -> float:
    """Reject booleans (bool is a subclass of int in Python) and non-numeric types.

    A scenario coming from an untrusted trust boundary must not let JSON `true`
    silently become `1.0`.
    """
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError(f"Expected a number, got {type(value).__name__}: {value!r}")
    result = float(value)
    if result != result or result in (float("inf"), float("-inf")):
        raise ValueError("Non-finite numeric value is not allowed")
    return result


def _opt_float(value: Any) -> float | None:
    return None if value is None else _strict_float(value)


def _opening_from_dict(value: dict[str, Any]) -> Opening:
    opening_type = str(value["type"])
    bounds = Bounds3D.from_sequence(value["bounds"]) if value.get("bounds") else None
    return Opening(
        id=str(value["id"]),
        type=opening_type,  # type: ignore[arg-type]
        face=str(value["face"]) if value.get("face") else None,
        bounds=bounds,
    )


def _device_from_dict(value: dict[str, Any]) -> Device:
    xyz = value["xyz"]
    if not isinstance(xyz, (list, tuple)) or len(xyz) != 3:
        raise ValueError("Device xyz must contain exactly 3 numbers")
    return Device(
        id=str(value["id"]),
        quantity=str(value["quantity"]),
        xyz=(_strict_float(xyz[0]), _strict_float(xyz[1]), _strict_float(xyz[2])),
        ior=int(value["ior"]) if value.get("ior") is not None else None,
        spec_id=str(value["specId"]) if value.get("specId") else None,
    )


def _slice_from_dict(value: dict[str, Any]) -> Slice:
    return Slice(
        id=str(value["id"]),
        quantity=str(value["quantity"]),
        plane_axis=str(value["planeAxis"]),  # type: ignore[arg-type]
        plane_value=_strict_float(value["planeValue"]),
        vector=bool(value.get("vector", False)),
        spec_id=str(value["specId"]) if value.get("specId") else None,
    )
