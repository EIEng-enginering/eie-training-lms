"""Integrated Consequence Scenario orchestrator -- Phase 1 of
docs/consequence/ARCHITECTURE.md, extended by follow-up item 3
(docs/consequence/POOL_FORMATION_MODEL_SCOPE.md). Registered as an
ordinary CalculationModule (see registry.py), not a bespoke subsystem, so
it gets the existing Project/Case/Run persistence, role access, and
catalog listing for free (ARCHITECTURE.md section 5).

Wires three edges, all sourced from a single release node (matching the
development prompt's own branching diagram: siblings off one release
node, not a series chain):

    release-flow-rates ---> gas-dispersion-screening
    release-flow-rates ---> jet-fire-radiation
    release-flow-rates ---> [pool formation] ---> pool-fire-thermal-radiation

The third edge is liquid-phase only: pool formation (a fixed-depth mass-
balance estimate, consequence/screening_kernels.py::estimate_pool_formation())
only applies when release-flow-rates' own output shows a liquid
volumetric flow -- gas and two-phase/flashing releases report poolFire as
NOT_APPLICABLE with a clear reason, not silently skipped.

Every node is executed through engine.run_engine() -- the exact same
function a standalone run of that module goes through via
calculations/run_module.py's `run` command -- so standalone and
orchestrated invocations are provably the same code
(docs/consequence/EXISTING_MODULE_AUDIT.md's headline finding: no physics
code needed to change for this).
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .base import CalculationModule
from .consequence.mappings import apply_mapping, mapping_for, resolve_path
from .consequence.screening_kernels import CONFINEMENT_MODES, estimate_pool_formation, safe_float
from .engine import EngineExecutionError, run_engine, schema_defaults
from .gas_dispersion_screening import GasDispersionScreeningModule
from .jet_fire_radiation import JetFireRadiationModule
from .pool_fire_thermal_radiation import PoolFireThermalRadiationModule
from .release_flow_rates import ReleaseFlowRatesModule

MODULE_VERSION = "v0.2.0"
MODULE_WARNING = (
    "Architectural proof-of-concept: release -> gas dispersion, release -> "
    "jet fire, and release -> pool fire (liquid-phase only) are wired. "
    "Flash fire, VCE, toxic, BLEVE and other outcome types are not "
    "implemented -- see docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md."
)

# Outcome types the development prompt names that have no registered model
# at all yet (confirmed absent by EXISTING_MODULE_AUDIT.md's "what is not
# modelled anywhere yet" section). Always reported, never silently omitted
# (development prompt section 29: "do not fake missing models").
NOT_IMPLEMENTED_OUTCOMES: tuple[tuple[str, str], ...] = (
    ("flashFire", "Flash fire is not modelled anywhere in this codebase yet."),
    ("vce", "VCE consequence modelling is not connected to this scenario chain yet (c-semem-explosion exists standalone but is not wired here)."),
    ("toxicDispersion", "Toxic dose/effect modelling is not implemented anywhere in this codebase yet."),
)


def _node(node_id: str, module_key: str | None, status: str, *, result=None, reason: str | None = None, error: dict[str, Any] | None = None) -> dict[str, Any]:
    entry: dict[str, Any] = {"nodeId": node_id, "moduleKey": module_key, "status": status}
    if result is not None:
        entry["result"] = result.to_dict()
    if reason is not None:
        entry["reason"] = reason
    if error is not None:
        entry["error"] = error
    return entry


def _build_node_payload(module: CalculationModule, overrides: dict[str, Any]) -> dict[str, Any]:
    payload = schema_defaults(module)
    payload.update({k: v for k, v in overrides.items() if not k.endswith("_override_reason")})
    return payload


def _apply_mapped_value(
    payload: dict[str, Any],
    to_path: str,
    calculated_value: Any,
    overrides: dict[str, Any],
    *,
    from_module: str,
    from_node_id: str,
    from_path: str,
) -> dict[str, Any]:
    """Applies an upstream-calculated value, then lets an explicit override
    win if the scenario supplied one for the same field -- the calculated
    value is never discarded, only shadowed, per development prompt
    section 25 ("case overrides... never erase the original calculation")."""
    apply_mapping(payload, to_path, calculated_value)
    provenance = {
        "type": "CALCULATED",
        "module": from_module,
        "nodeId": from_node_id,
        "outputPath": from_path,
    }
    if to_path in overrides:
        override_value = overrides[to_path]
        apply_mapping(payload, to_path, override_value)
        provenance = {
            "type": "ASSUMED_USER_APPROVED",
            "calculatedValue": calculated_value,
            "overrideValue": override_value,
            "overrideReason": overrides.get(f"{to_path}_override_reason"),
            "supersedes": provenance,
        }
    return {to_path: provenance}


class ConsequenceScenarioModule(CalculationModule):
    key = "consequence-scenario"
    version = MODULE_VERSION
    title = "Integrated Consequence Scenario"
    warning = MODULE_WARNING

    def input_schema(self) -> list[dict[str, Any]]:
        return [
            {
                "name": "scenario_identity",
                "label": "Scenario identity",
                "type": "json",
                "required": True,
                "default": {"title": "New consequence scenario", "description": "", "case_reference": ""},
            },
            {
                "name": "release",
                "label": "Release (overrides on top of release-flow-rates' own defaults)",
                "type": "json",
                "required": True,
                # "Auto (Regime-Detected)" flashes the scenario's own P1/T1/
                # composition and dispatches to the matching gas/liquid/
                # screening two-phase discharge equation -- the same mode
                # qra_module.py and fire_explosion_study_module.py already
                # use via consequence/screening_kernels.py (see
                # docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md follow-up
                # item 6). Safe as the default here because
                # auto_path_discharge_fast()'s three possible branches
                # (gas_discharge/liquid_discharge/screening two-phase) all
                # return a "mass_flow_kg_s" key, so the mapping this
                # orchestrator relies on (module_result.outputs.mass_flow_kg_s)
                # still resolves regardless of which phase is detected --
                # unlike "Vessel Blowdown", which was never the default and
                # still correctly reports BLOCKED (it produces a time series,
                # not this key). A scenario can still force a specific mode
                # by overriding release.mode.
                "default": {"mode": "Auto (Regime-Detected)"},
                "help_text": "Merged onto release-flow-rates' own schema defaults; set any field that module accepts.",
            },
            {
                "name": "meteorology",
                "label": "Meteorology (shared across dispersion and jet fire)",
                "type": "json",
                "required": True,
                "default": {"wind_speed_m_s": 3.5, "stability_class": "D"},
            },
            {
                "name": "dispersion_overrides",
                "label": "Gas dispersion overrides",
                "type": "json",
                "required": False,
                "default": {},
            },
            {
                "name": "jet_fire_overrides",
                "label": "Jet fire overrides",
                "type": "json",
                "required": False,
                "default": {},
            },
            {
                "name": "pool_overrides",
                "label": "Pool fire overrides (liquid-phase releases only)",
                "type": "json",
                "required": False,
                "default": {},
                # No default confinement_mode on purpose
                # (docs/consequence/POOL_FORMATION_MODEL_SCOPE.md, Decision
                # 2's open sub-question was resolved as "no default,
                # require the field") -- an empty/unconfigured
                # pool_overrides means poolFire reports NOT_APPLICABLE with
                # a clear reason, not a validation error and not a silent
                # guess. Required keys once configured: confinement_mode
                # ("bunded" needs bund_area_m2, optionally
                # bund_wall_height_m; "unconfined" needs
                # unconfined_depth_m -- no built-in default). Also accepts
                # inventory_kg/release_duration_s (mirrors
                # consequence/screening_kernels.py::estimate_source_term's
                # own released-mass logic) and any
                # pool-fire-thermal-radiation field to forward
                # (material_id, heat_of_combustion_kJ_kg, etc. -- defaults
                # to that module's own validated diesel path if not set).
                "help_text": "Set confinement_mode to 'bunded' (with bund_area_m2) or 'unconfined' (with unconfined_depth_m) to enable pool-fire consequence screening for a liquid-phase release.",
            },
            {
                "name": "calculation_settings",
                "label": "Calculation settings",
                "type": "json",
                "required": True,
                "default": {"run_dispersion": True, "run_jet_fire": True, "run_pool_fire": True},
            },
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(payload, dict):
            raise ValueError("Scenario payload must be a JSON object.")
        validated: dict[str, Any] = {}
        required_json_fields = ("scenario_identity", "release", "meteorology", "calculation_settings")
        for name in required_json_fields:
            value = payload.get(name)
            if not isinstance(value, dict):
                raise ValueError(f"{name} is required and must be a JSON object.")
            validated[name] = value
        for name in ("dispersion_overrides", "jet_fire_overrides", "pool_overrides"):
            value = payload.get(name, {})
            if not isinstance(value, dict):
                raise ValueError(f"{name} must be a JSON object.")
            validated[name] = value

        meteorology = validated["meteorology"]
        if "wind_speed_m_s" in meteorology:
            try:
                if float(meteorology["wind_speed_m_s"]) <= 0:
                    raise ValueError
            except (TypeError, ValueError):
                raise ValueError("meteorology.wind_speed_m_s must be a positive number.") from None
        settings = validated["calculation_settings"]
        for flag in ("run_dispersion", "run_jet_fire", "run_pool_fire"):
            if flag in settings and not isinstance(settings[flag], bool):
                raise ValueError(f"calculation_settings.{flag} must be true or false.")
        pool_overrides = validated["pool_overrides"]
        if "confinement_mode" in pool_overrides and pool_overrides["confinement_mode"] not in CONFINEMENT_MODES:
            raise ValueError(f"pool_overrides.confinement_mode must be one of {CONFINEMENT_MODES}.")
        return validated

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        validated = self.validate(payload)
        settings = validated["calculation_settings"]
        nodes: list[dict[str, Any]] = []

        release_payload = _build_node_payload(ReleaseFlowRatesModule(), validated["release"])
        try:
            release_result = run_engine("release-flow-rates", release_payload, actor_name=actor_name, node_id="release")
        except EngineExecutionError as exc:
            nodes.append(_node("release", "release-flow-rates", "FAILED", error={"code": exc.__class__.__name__, "message": exc.error, "validationError": exc.validation_error}))
            nodes.append(_node("dispersion", "gas-dispersion-screening", "BLOCKED", reason="release node failed"))
            nodes.append(_node("jetFire", "jet-fire-radiation", "BLOCKED", reason="release node failed"))
            nodes.append(_node("poolFire", "pool-fire-thermal-radiation", "BLOCKED", reason="release node failed"))
            for outcome_id, reason in NOT_IMPLEMENTED_OUTCOMES:
                nodes.append(_node(outcome_id, None, "NOT_IMPLEMENTED", reason=reason))
            return self._result(validated, nodes, actor_name)

        nodes.append(_node("release", "release-flow-rates", "COMPLETE", result=release_result))

        release_mapping = mapping_for("release-flow-rates", "gas-dispersion-screening")
        assert release_mapping is not None
        mass_flow_kg_s = resolve_path(release_result.outputs, release_mapping.from_path)

        if mass_flow_kg_s is None:
            reason = (
                f"release-flow-rates did not produce a value at "
                f"{release_mapping.from_path} for mode={release_payload.get('mode')!r} "
                "(e.g. Vessel Blowdown produces a time series, not a single mass flow rate)."
            )
            nodes.append(_node("dispersion", "gas-dispersion-screening", "BLOCKED", reason=reason))
            nodes.append(_node("jetFire", "jet-fire-radiation", "BLOCKED", reason=reason))
            nodes.append(_node("poolFire", "pool-fire-thermal-radiation", "BLOCKED", reason=reason))
        else:
            if settings.get("run_dispersion", True):
                nodes.append(self._run_dispersion_node(validated, mass_flow_kg_s, actor_name))
            else:
                nodes.append(_node("dispersion", "gas-dispersion-screening", "NOT_APPLICABLE", reason="Disabled by calculation_settings.run_dispersion."))

            if settings.get("run_jet_fire", True):
                nodes.append(self._run_jet_fire_node(validated, mass_flow_kg_s, actor_name))
            else:
                nodes.append(_node("jetFire", "jet-fire-radiation", "NOT_APPLICABLE", reason="Disabled by calculation_settings.run_jet_fire."))

            if settings.get("run_pool_fire", True):
                nodes.append(self._run_pool_fire_node(validated, release_result, mass_flow_kg_s, actor_name))
            else:
                nodes.append(_node("poolFire", "pool-fire-thermal-radiation", "NOT_APPLICABLE", reason="Disabled by calculation_settings.run_pool_fire."))

        for outcome_id, reason in NOT_IMPLEMENTED_OUTCOMES:
            nodes.append(_node(outcome_id, None, "NOT_IMPLEMENTED", reason=reason))

        return self._result(validated, nodes, actor_name)

    def _run_dispersion_node(self, validated: dict[str, Any], mass_flow_kg_s: float, actor_name: str) -> dict[str, Any]:
        overrides = validated["dispersion_overrides"]
        payload = _build_node_payload(GasDispersionScreeningModule(), overrides)
        provenance = _apply_mapped_value(
            payload, "mass_rate_kg_s", mass_flow_kg_s, overrides,
            from_module="release-flow-rates", from_node_id="release", from_path="module_result.outputs.mass_flow_kg_s",
        )
        meteorology = validated["meteorology"]
        if "wind_speed_m_s" not in overrides and "wind_speed_m_s" in meteorology:
            payload["wind_speed_m_s"] = meteorology["wind_speed_m_s"]
        if "stability_class" not in overrides and "stability_class" in meteorology:
            payload["stability_class"] = meteorology["stability_class"]
        try:
            result = run_engine("gas-dispersion-screening", payload, actor_name=actor_name, node_id="dispersion", provenance=provenance)
        except EngineExecutionError as exc:
            return _node("dispersion", "gas-dispersion-screening", "FAILED", error={"code": exc.__class__.__name__, "message": exc.error, "validationError": exc.validation_error})
        return _node("dispersion", "gas-dispersion-screening", "COMPLETE", result=result)

    def _run_jet_fire_node(self, validated: dict[str, Any], mass_flow_kg_s: float, actor_name: str) -> dict[str, Any]:
        overrides = validated["jet_fire_overrides"]
        payload = _build_node_payload(JetFireRadiationModule(), overrides)
        # Deliberately always force entered_mass_flow when a real upstream
        # value is available -- that's the whole point of this edge, and
        # is strictly better physics than jet-fire's own hardcoded-methane
        # screening_orifice estimate (EXISTING_MODULE_AUDIT.md finding #1).
        payload["mass_flow_source"] = "entered_mass_flow"
        provenance = _apply_mapped_value(
            payload, "mass_flow_kg_s", mass_flow_kg_s, overrides,
            from_module="release-flow-rates", from_node_id="release", from_path="module_result.outputs.mass_flow_kg_s",
        )
        meteorology = validated["meteorology"]
        if "wind_speed_m_s" not in overrides and "wind_speed_m_s" in meteorology:
            payload["wind_speed_m_s"] = meteorology["wind_speed_m_s"]
        try:
            result = run_engine("jet-fire-radiation", payload, actor_name=actor_name, node_id="jetFire", provenance=provenance)
        except EngineExecutionError as exc:
            return _node("jetFire", "jet-fire-radiation", "FAILED", error={"code": exc.__class__.__name__, "message": exc.error, "validationError": exc.validation_error})
        return _node("jetFire", "jet-fire-radiation", "COMPLETE", result=result)

    def _run_pool_fire_node(self, validated: dict[str, Any], release_result: Any, mass_flow_kg_s: float, actor_name: str) -> dict[str, Any]:
        overrides = validated["pool_overrides"]
        # Pool formation only applies to a genuine liquid-phase release.
        # release-flow-rates' liquid_discharge() is the only branch of any
        # mode (explicit "Liquid Leak / Restriction", or "Auto
        # (Regime-Detected)" resolving to liquid) that ever reports
        # vol_flow_m3_s -- gas_discharge() never does, and the "screening
        # two-phase / flashing" branch doesn't either (it's already
        # partially vapour, so a clean mass-balance liquid pool would
        # overstate it). This is a more robust signal than string-matching
        # the "regime" output field, which "Liquid Leak / Restriction"
        # mode doesn't always populate (docs/consequence/
        # POOL_FORMATION_MODEL_SCOPE.md).
        vol_flow_m3_s = safe_float(resolve_path(release_result.outputs, "module_result.outputs.vol_flow_m3_s"))
        if not vol_flow_m3_s or vol_flow_m3_s <= 0.0:
            regime = resolve_path(release_result.outputs, "module_result.outputs.regime")
            return _node(
                "poolFire", "pool-fire-thermal-radiation", "NOT_APPLICABLE",
                reason=(
                    f"release-flow-rates did not report a liquid volumetric flow for this release "
                    f"(detected regime={regime!r}); pool formation only applies to a clean liquid-phase release."
                ),
            )

        confinement_mode = overrides.get("confinement_mode")
        if confinement_mode not in CONFINEMENT_MODES:
            return _node(
                "poolFire", "pool-fire-thermal-radiation", "NOT_APPLICABLE",
                reason=(
                    "pool_overrides.confinement_mode is not set to 'bunded' or 'unconfined' -- pool-fire "
                    "consequence screening is not configured for this scenario "
                    "(see docs/consequence/POOL_FORMATION_MODEL_SCOPE.md)."
                ),
            )

        density_kg_m3 = mass_flow_kg_s / vol_flow_m3_s
        inventory_kg = safe_float(overrides.get("inventory_kg")) or 0.0
        release_duration_s = safe_float(overrides.get("release_duration_s")) or 300.0
        released_mass_kg = min(
            inventory_kg if inventory_kg > 0 else mass_flow_kg_s * release_duration_s,
            mass_flow_kg_s * release_duration_s if mass_flow_kg_s > 0 else inventory_kg,
        )

        try:
            formation = estimate_pool_formation(
                released_mass_kg=released_mass_kg,
                density_kg_m3=density_kg_m3,
                confinement_mode=confinement_mode,
                bund_area_m2=safe_float(overrides.get("bund_area_m2")),
                bund_wall_height_m=safe_float(overrides.get("bund_wall_height_m")),
                unconfined_depth_m=safe_float(overrides.get("unconfined_depth_m")),
            )
        except ValueError as exc:
            return _node("poolFire", "pool-fire-thermal-radiation", "FAILED", error={"code": "PoolFormationError", "message": str(exc), "validationError": None})

        payload = _build_node_payload(PoolFireThermalRadiationModule(), overrides)
        # pool_shape is a mode selector, not a mapped physics value -- always
        # forced, same pattern as jet-fire's mass_flow_source force above.
        payload["pool_shape"] = "equivalent_area"
        # Registered edge (consequence/mappings.py CHAIN_MAPPINGS,
        # derived=True since pool_area_m2 is computed from mass_flow_kg_s
        # AND vol_flow_m3_s by estimate_pool_formation(), not a literal
        # passthrough) -- routed through the same _apply_mapped_value()
        # helper as dispersion/jet-fire so a scenario can override
        # pool_overrides.pool_area_m2 directly while the calculated value
        # is preserved in provenance, exactly like every other mapped value
        # (development prompt section 25 -- never erase the original
        # calculation).
        pool_fire_mapping = mapping_for("release-flow-rates", "pool-fire-thermal-radiation")
        assert pool_fire_mapping is not None
        provenance = _apply_mapped_value(
            payload, pool_fire_mapping.to_path, formation["pool_area_m2"], overrides,
            from_module=pool_fire_mapping.from_module, from_node_id="release",
            from_path="module_result.outputs.mass_flow_kg_s, module_result.outputs.vol_flow_m3_s (derived via consequence.screening_kernels.estimate_pool_formation)",
        )
        meteorology = validated["meteorology"]
        if "wind_speed_m_s" not in overrides and "wind_speed_m_s" in meteorology:
            payload["wind_speed_m_s"] = meteorology["wind_speed_m_s"]
        try:
            result = run_engine("pool-fire-thermal-radiation", payload, actor_name=actor_name, node_id="poolFire", provenance=provenance)
        except EngineExecutionError as exc:
            return _node("poolFire", "pool-fire-thermal-radiation", "FAILED", error={"code": exc.__class__.__name__, "message": exc.error, "validationError": exc.validation_error})
        return _node("poolFire", "pool-fire-thermal-radiation", "COMPLETE", result=result)

    def _result(self, validated: dict[str, Any], nodes: list[dict[str, Any]], actor_name: str) -> dict[str, Any]:
        status_counts: dict[str, int] = {}
        for node in nodes:
            status_counts[node["status"]] = status_counts.get(node["status"], 0) + 1
        warnings: list[str] = []
        for node in nodes:
            if node["status"] == "COMPLETE":
                warnings.extend(node["result"]["warnings"])
        return {
            "warning": self.warning,
            "scenario_identity": validated["scenario_identity"],
            "nodes": nodes,
            "summary": {
                "statusCounts": status_counts,
                "warnings": warnings,
            },
            "module_version": self.version,
            "calculation_timestamp": datetime.now(timezone.utc).isoformat(),
            "run_by": actor_name,
        }

    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        return result
