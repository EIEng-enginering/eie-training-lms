"""The one authoritative execution path for every calculation module.

Both the standalone CLI (calculations/run_module.py's `run` command) and
the consequence orchestrator (consequence_scenario_module.py) call
run_engine() -- never a module class directly, never HTTP. This is what
guarantees a standalone run and an orchestrated run of the same module
execute the exact same code (docs/consequence/ARCHITECTURE.md sections 1
and 34).

Every registered module's execute() already re-validates its own payload
internally (confirmed for every module audited in
docs/consequence/EXISTING_MODULE_AUDIT.md -- e.g. QRAModule.execute() calls
self.validate() itself) -- run_engine() therefore calls execute() directly,
matching run_module.py's existing pattern, rather than calling validate()
and execute() as two separate steps.
"""
from __future__ import annotations

import copy
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from .base import CalculationModule


def schema_defaults(module: CalculationModule) -> dict[str, Any]:
    """Same extraction logic as run_module.py's own private
    `_schema_defaults()` (kept independent rather than imported from there
    to avoid coupling this package to the CLI script), reused by the
    consequence orchestrator and the shared screening kernels
    (consequence/screening_kernels.py) to build a starting payload for a
    node before applying scenario overrides and mapped-in upstream values.

    Deep-copies each default: `input_schema()` returns the SAME list/dict
    objects on every call (they're typically module-level or
    instance-level constants), so a caller that builds several payloads in
    a loop -- e.g. a QRA run evaluating many scenarios in one execute()
    call -- must not get back shared mutable references it could
    accidentally corrupt across iterations.
    """
    defaults: dict[str, Any] = {}
    for entry in module.input_schema():
        if not isinstance(entry, dict):
            continue
        name = entry.get("name")
        if isinstance(name, str) and name and "default" in entry and entry.get("default") is not None:
            defaults[name] = copy.deepcopy(entry["default"])
    return defaults


class EngineExecutionError(Exception):
    """Raised when a module's execute() raises. Carries the same
    error/validationError detail run_module.py's `run` command has always
    emitted on stdout, so refactoring it to call run_engine() doesn't
    change its external JSON contract."""

    def __init__(self, module_key: str, exc: Exception):
        self.module_key = module_key
        self.error = str(exc) or exc.__class__.__name__
        self.validation_error = getattr(exc, "validation_error", None)
        super().__init__(self.error)


def _extract_list(outputs: dict[str, Any], *keys: str) -> list[str]:
    for key in keys:
        value = outputs.get(key)
        if isinstance(value, list):
            return [str(v) for v in value]
        if isinstance(value, str) and value:
            return [value]
    return []


@dataclass(frozen=True)
class EngineeringCalculationResult:
    """Shared result envelope wrapping any module's own (bespoke) output
    shape -- see docs/consequence/ARCHITECTURE.md section 2 for why the
    inner `outputs` dict is deliberately left untouched rather than
    normalized: the 13 existing modules do not share one output shape and
    forcing them to is separate, higher-risk work this phase does not do.
    """

    module_key: str
    module_version: str
    module_warning: str | None
    inputs: dict[str, Any]
    normalized_inputs: dict[str, Any]
    outputs: dict[str, Any]
    warnings: list[str]
    assumptions: list[str]
    validity: dict[str, Any]
    provenance: dict[str, Any] = field(default_factory=dict)
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "moduleKey": self.module_key,
            "moduleVersion": self.module_version,
            "moduleWarning": self.module_warning,
            "inputs": self.inputs,
            "normalizedInputs": self.normalized_inputs,
            "outputs": self.outputs,
            "warnings": self.warnings,
            "assumptions": self.assumptions,
            "validity": self.validity,
            "provenance": self.provenance,
            "metadata": self.metadata,
        }


def run_engine(
    module_key: str,
    payload: dict[str, Any],
    *,
    actor_name: str,
    node_id: str | None = None,
    provenance: dict[str, Any] | None = None,
) -> EngineeringCalculationResult:
    # Lazy import: registry.py builds MODULE_REGISTRY by instantiating every
    # registered module at import time, including ConsequenceScenarioModule,
    # which imports this file -- an eager top-level `from .registry import
    # get_module_runner` here would be a circular import at module-load
    # time. Deferring it until run_engine() is actually *called* (always
    # after registry.py has finished loading) breaks the cycle.
    from .registry import get_module_runner

    runner = get_module_runner(module_key)
    try:
        outputs = runner.execute(payload, actor_name=actor_name)
    except Exception as exc:  # noqa: BLE001 -- deliberately broad, mirrors run_module.py's existing catch-all
        raise EngineExecutionError(module_key, exc) from exc

    warnings = _extract_list(outputs, "warning", "warnings")
    assumptions = _extract_list(outputs, "assumptions")

    return EngineeringCalculationResult(
        module_key=runner.key,
        module_version=runner.version,
        module_warning=runner.warning,
        inputs=payload,
        # Best-effort only: no registered module's execute() returns its
        # post-validate() normalized payload separately from its result,
        # so "normalized" here just means "what was actually passed in".
        # See docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md.
        normalized_inputs=payload,
        outputs=outputs,
        warnings=warnings,
        assumptions=assumptions,
        # No registered module exposes a queryable "is this input inside my
        # correlation's valid physical range" signal today (confirmed by
        # the audit) -- applicable=False here only ever means "execute()
        # raised", not "ran but was physically out of range". Also an
        # explicit, named limitation, not silently papered over.
        validity={"applicable": True, "reason": None},
        provenance=provenance or {},
        metadata={
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "actor": actor_name,
            "nodeId": node_id,
        },
    )
