"""Typed, explicit, testable mappings from one module's output to
another's input (docs/consequence/ARCHITECTURE.md section 6). Deliberately
a plain tuple of records, not a generic query language -- there are two
edges in Phase 1, and this stays easy to unit-test one mapping at a time.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class VariableMapping:
    from_module: str
    from_path: str
    to_module: str
    to_path: str
    canonical_unit: str
    # False (the default) means to_path's value is `from_path`'s value,
    # copied verbatim via apply_mapping()/resolve_path() -- the
    # gas-dispersion-screening and jet-fire-radiation edges below. True
    # means to_path is instead computed FROM from_path (and possibly other
    # upstream fields/scenario overrides) by a kernel function -- the
    # pool-fire-thermal-radiation edge's pool_area_m2, computed by
    # consequence/screening_kernels.py::estimate_pool_formation() from both
    # mass_flow_kg_s and vol_flow_m3_s, not a literal passthrough of either.
    # Registered here regardless so the edge is still typed, testable, and
    # auditable (docs/consequence/POOL_FORMATION_MODEL_SCOPE.md) -- callers
    # must not call resolve_path(upstream, from_path) and expect that to
    # equal to_path's value when derived=True.
    derived: bool = False


def resolve_path(data: Any, dotted_path: str) -> Any:
    cursor = data
    for part in dotted_path.split("."):
        if isinstance(cursor, dict):
            cursor = cursor.get(part)
        else:
            return None
    return cursor


def apply_mapping(payload: dict[str, Any], to_path: str, value: Any) -> None:
    """Sets `value` at `to_path` inside `payload` (mutates in place). Every
    Phase 1 mapping's `to_path` is a single flat key; nested paths are
    supported for future edges without a signature change."""
    parts = to_path.split(".")
    cursor = payload
    for part in parts[:-1]:
        cursor = cursor.setdefault(part, {})
    cursor[parts[-1]] = value


# All three mappings source from release-flow-rates directly -- dispersion,
# jet-fire, and pool-fire are independent siblings fed by the same release
# node, not a series chain (matches the development prompt's own branching
# diagram: Release -> {Dispersion, Jet Fire, Pool Fire}).
CHAIN_MAPPINGS: tuple[VariableMapping, ...] = (
    VariableMapping(
        from_module="release-flow-rates",
        from_path="module_result.outputs.mass_flow_kg_s",
        to_module="gas-dispersion-screening",
        to_path="mass_rate_kg_s",
        canonical_unit="massFlowRate",
    ),
    VariableMapping(
        from_module="release-flow-rates",
        from_path="module_result.outputs.mass_flow_kg_s",
        to_module="jet-fire-radiation",
        to_path="mass_flow_kg_s",
        canonical_unit="massFlowRate",
    ),
    VariableMapping(
        from_module="release-flow-rates",
        from_path="module_result.outputs.mass_flow_kg_s",
        to_module="pool-fire-thermal-radiation",
        to_path="pool_area_m2",
        canonical_unit="poolArea",
        derived=True,
    ),
)


def mapping_for(from_module: str, to_module: str) -> VariableMapping | None:
    for mapping in CHAIN_MAPPINGS:
        if mapping.from_module == from_module and mapping.to_module == to_module:
            return mapping
    return None
