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


# Both mappings source from release-flow-rates directly -- dispersion and
# jet-fire are independent siblings fed by the same release node, not a
# release -> dispersion -> jet-fire series chain (matches the development
# prompt's own branching diagram: Release -> {Dispersion, Jet Fire}).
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
)


def mapping_for(from_module: str, to_module: str) -> VariableMapping | None:
    for mapping in CHAIN_MAPPINGS:
        if mapping.from_module == from_module and mapping.to_module == to_module:
            return mapping
    return None
