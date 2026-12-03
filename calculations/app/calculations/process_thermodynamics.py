"""EIE Process & Thermodynamics screening calculation module.

Purpose
-------
Provides a process-safety-focused, HYSYS-like *screening* workspace for
common stream/property and equipment calculations without representing
itself as a replacement for Aspen HYSYS or another validated commercial
process simulator.

Thermodynamic basis
-------------------
V0.1 deliberately reuses the exact ``ScreeningThermo`` implementation
already used by ``release_flow_rates.py`` so the two modules do not
silently diverge. That existing kernel uses:

* Peng-Robinson cubic EOS for vapour compressibility/density;
* Wilson K-value correlation plus a Rachford-Rice flash for phase split;
* simple mass-weighted heat-capacity/latent-heat screening properties.

The component property table, interaction treatment and simplified
enthalpy model are screening approximations. They are not a validated
property database. Final design, relief certification, rotating-equipment
selection, cryogenic design and safety-critical process simulation require
an approved rigorous thermodynamic package and verified project data.

The module is intentionally structured so a future rigorous backend can
replace the screening backend without changing the portal workflow or AI
proposal/report contracts.
"""
from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any

from .base import CalculationModule
from .process_thermodynamics_backends import SCREENING_PR_WILSON, ThermodynamicsBackend, get_thermodynamics_backend
from .release_flow_rates import COMPONENTS, normalized_default_composition_rows

MODULE_KEY = "process-thermodynamics"
MODULE_VERSION = "v0.1.0"
THERMO_METHOD = SCREENING_PR_WILSON

MODE_PT_FLASH = "PT Flash & Stream Properties"
MODE_PH_FLASH = "PH Flash"
MODE_BUBBLE_DEW = "Bubble / Dew Pressure"
MODE_VESSEL_INVENTORY = "Vessel Inventory"
MODE_GAS_COMPRESSION = "Gas Compression"
MODE_PRESSURE_REDUCTION = "Pressure Reduction (Isenthalpic)"
MODE_GAS_LINE = "Gas Line Inventory & Velocity"
MODE_HEAT_DUTY = "Sensible Heat Duty"

MODE_OPTIONS = [
    MODE_PT_FLASH,
    MODE_PH_FLASH,
    MODE_BUBBLE_DEW,
    MODE_VESSEL_INVENTORY,
    MODE_GAS_COMPRESSION,
    MODE_PRESSURE_REDUCTION,
    MODE_GAS_LINE,
    MODE_HEAT_DUTY,
]

DEFAULTS: dict[str, Any] = {
    "problem_description": "Screening process-thermodynamic calculation for process-safety design support.",
    "calculation_mode": MODE_PT_FLASH,
    "thermodynamic_method": THERMO_METHOD,
    "upstream_pressure_bar_a": 50.0,
    "upstream_temperature_c": 30.0,
    "downstream_pressure_bar_a": 10.0,
    "target_enthalpy_kj_kg": 600.0,
    "mass_flow_kg_s": 10.0,
    "vessel_volume_m3": 50.0,
    "liquid_fill_fraction": 0.25,
    "compressor_efficiency": 0.75,
    "pipe_internal_diameter_mm": 300.0,
    "pipe_length_m": 1000.0,
    "outlet_temperature_c": 80.0,
    "input_provenance": {},
}

MODULE_WARNING = (
    "Screening-level process thermodynamics only. V0.1 reuses the EIE release-flow screening Peng-Robinson/Wilson "
    "property model and simplified caloric properties; it is not a validated HYSYS-equivalent property package. "
    "Use an approved rigorous simulator/property package for final design and safety-critical certification."
)

LIMITATIONS = [
    "V0.1 component coverage is limited to the component table already used by the EIE Release Flow module.",
    "Peng-Robinson mixing uses the existing screening implementation without binary interaction parameters.",
    "Wilson K-values and simplified heat-capacity/latent-heat treatment are screening approximations.",
    "PH/isenthalpic calculations use the screening enthalpy basis; do not compare its absolute enthalpy directly with another simulator without reconciling reference states.",
    "Gas-compression calculations use a constant-k/constant-cp isentropic screening relation and user-entered efficiency; they are not a compressor vendor performance model.",
    "Gas line inventory/velocity mode is single-phase gas screening and does not solve frictional pressure drop or transient line pack.",
    "No electrolyte, association, petroleum assay/pseudocomponent, hydrate, wax, solids, reaction, column, recycle, or rigorous heat-exchanger model is included in V0.1.",
]

METHOD_BASIS = {
    MODE_PT_FLASH: "Existing EIE ScreeningThermo PT flash: Wilson K-values + Rachford-Rice phase split, PR vapour density/Z.",
    MODE_PH_FLASH: "Temperature root solve at specified pressure against the existing EIE screening enthalpy model.",
    MODE_BUBBLE_DEW: "Existing EIE screening Wilson-style bubble/dew pressure estimate at specified temperature.",
    MODE_VESSEL_INVENTORY: "Geometric vapour/liquid volume split using screening flash phase densities at the specified P/T.",
    MODE_GAS_COMPRESSION: "Ideal/real-gas screening isentropic temperature relation using inlet k and user-entered isentropic efficiency; duty from inlet cp.",
    MODE_PRESSURE_REDUCTION: "Isenthalpic downstream temperature root solve using the existing EIE screening enthalpy model.",
    MODE_GAS_LINE: "Pipe internal volume plus screening gas density; velocity from mass flow/(density*area).",
    MODE_HEAT_DUTY: "Sensible heat duty Q = m_dot * cp * delta-T using screening inlet bulk cp.",
}


class ValidationError(ValueError):
    pass


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _float(value: Any, name: str, *, minimum: float | None = None, maximum: float | None = None) -> float:
    try:
        number = float(value)
    except Exception as exc:  # noqa: BLE001
        raise ValidationError(f"{name} must be a valid number.") from exc
    if not math.isfinite(number):
        raise ValidationError(f"{name} must be finite.")
    if minimum is not None and number < minimum:
        raise ValidationError(f"{name} must be >= {minimum:g}.")
    if maximum is not None and number > maximum:
        raise ValidationError(f"{name} must be <= {maximum:g}.")
    return number


def _parse_composition(value: Any) -> list[dict[str, float]]:
    rows = value if value is not None else normalized_default_composition_rows()
    if not isinstance(rows, list) or not rows:
        raise ValidationError("composition must be a non-empty list of component rows.")
    parsed: list[dict[str, float]] = []
    seen: set[str] = set()
    for index, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            raise ValidationError(f"Composition row {index} must contain component and mole_fraction.")
        component = str(row.get("component", "")).strip()
        raw_fraction = row.get("mole_fraction", "")
        if not component and str(raw_fraction).strip() == "":
            continue
        if component not in COMPONENTS:
            supported = ", ".join(COMPONENTS)
            raise ValidationError(f"Unsupported component '{component}'. Supported V0.1 components: {supported}.")
        if component in seen:
            raise ValidationError(f"Duplicate component '{component}' in composition.")
        seen.add(component)
        parsed.append({"component": component, "mole_fraction": _float(raw_fraction, f"{component} mole_fraction", minimum=0.0)})
    total = sum(row["mole_fraction"] for row in parsed)
    if total <= 0.0:
        raise ValidationError("Composition total must be greater than zero.")
    return parsed


def _normalise_composition(rows: list[dict[str, float]]) -> list[dict[str, float]]:
    total = sum(row["mole_fraction"] for row in rows)
    mapping = {row["component"]: row["mole_fraction"] / total for row in rows}
    return [{"component": name, "mole_fraction": mapping.get(name, 0.0)} for name in COMPONENTS]


def _composition_map(rows: list[dict[str, float]]) -> dict[str, float]:
    return {row["component"]: float(row["mole_fraction"]) for row in rows}


def _state_dict(state: Any) -> dict[str, Any]:
    return {
        "pressure_bar_a": state.pressure_pa / 1e5,
        "temperature_c": state.temperature_k - 273.15,
        "phase": state.phase,
        "vapor_fraction": state.vapor_fraction,
        "molecular_weight_kg_kmol": state.mw_mix_kg_mol * 1000.0,
        "z_factor": state.z_factor,
        "vapor_density_kg_m3": state.rho_v_kg_m3,
        "liquid_density_kg_m3": state.rho_l_kg_m3,
        "bulk_density_kg_m3": state.rho_bulk_kg_m3,
        "cp_gas_kj_kgk": state.cp_gas_j_kgk / 1000.0,
        "cp_liquid_kj_kgk": state.cp_liq_j_kgk / 1000.0,
        "cp_bulk_kj_kgk": state.cp_bulk_j_kgk / 1000.0,
        "enthalpy_kj_kg": state.h_j_kg / 1000.0,
        "entropy_kj_kgk": state.s_j_kgk / 1000.0,
        "k_ratio": state.k_ratio,
        "bubble_pressure_bar_a": state.bubble_pressure_pa / 1e5,
        "dew_pressure_bar_a": state.dew_pressure_pa / 1e5,
        "liquid_composition": state.x,
        "vapor_composition": state.y,
    }


def _root_temperature_for_enthalpy(thermo: ThermodynamicsBackend, pressure_pa: float, z: dict[str, float], target_h_j_kg: float) -> Any:
    """Bisection on the existing screening state function; no new property model."""
    lo = 120.0
    hi = 1000.0

    def residual(temp_k: float) -> tuple[float, Any]:
        state = thermo.phase_flash(pressure_pa, temp_k, z)
        return state.h_j_kg - target_h_j_kg, state

    r_lo, state_lo = residual(lo)
    r_hi, state_hi = residual(hi)
    if r_lo == 0:
        return state_lo
    if r_hi == 0:
        return state_hi
    if r_lo * r_hi > 0:
        raise ValidationError(
            "The requested PH/isenthalpic state could not be bracketed between 120 K and 1000 K using the V0.1 screening enthalpy model."
        )

    state_mid = state_lo
    for _ in range(60):
        mid = 0.5 * (lo + hi)
        r_mid, state_mid = residual(mid)
        if abs(r_mid) <= max(1.0, abs(target_h_j_kg) * 1e-8):
            break
        if r_lo * r_mid <= 0:
            hi = mid
            r_hi = r_mid
        else:
            lo = mid
            r_lo = r_mid
    return state_mid


def _metric_value(value: Any, unit: str = "") -> str | float:
    if isinstance(value, (int, float)) and math.isfinite(float(value)):
        if unit:
            return f"{float(value):.4g} {unit}"
        return float(value)
    return str(value)


class ProcessThermodynamicsModule(CalculationModule):
    key = MODULE_KEY
    version = MODULE_VERSION
    title = "Process & Thermodynamics"
    warning = MODULE_WARNING

    def input_schema(self) -> list[dict[str, Any]]:
        return [
            {
                "name": "problem_description",
                "label": "Problem Description",
                "type": "textarea",
                "unit": None,
                "required": False,
                "default": DEFAULTS["problem_description"],
                "help_text": "Describe the process/design question. The AI setup assistant can draft structured inputs from this text, but the calculation uses only reviewed structured inputs.",
            },
            {
                "name": "calculation_mode",
                "label": "Calculation Mode",
                "type": "select",
                "unit": None,
                "required": True,
                "default": DEFAULTS["calculation_mode"],
                "options": MODE_OPTIONS,
                "help_text": "Deterministic calculation path. AI may propose a mode, but the engineer controls the accepted value.",
            },
            {
                "name": "thermodynamic_method",
                "label": "Thermodynamic Method",
                "type": "select",
                "unit": None,
                "required": True,
                "default": THERMO_METHOD,
                "options": [THERMO_METHOD],
                "help_text": "V0.1 intentionally exposes only the existing EIE screening PR/Wilson method. Rigorous external backends are future work.",
            },
            {
                "name": "upstream_pressure_bar_a",
                "label": "Pressure / Inlet Pressure",
                "type": "number",
                "unit": "bar(a)",
                "required": True,
                "default": DEFAULTS["upstream_pressure_bar_a"],
                "help_text": "Absolute pressure for the primary/inlet state.",
            },
            {
                "name": "upstream_temperature_c",
                "label": "Temperature / Inlet Temperature",
                "type": "number",
                "unit": "°C",
                "required": True,
                "default": DEFAULTS["upstream_temperature_c"],
                "help_text": "Temperature for the primary/inlet state.",
            },
            {
                "name": "downstream_pressure_bar_a",
                "label": "Downstream / Target Pressure",
                "type": "number",
                "unit": "bar(a)",
                "required": False,
                "default": DEFAULTS["downstream_pressure_bar_a"],
                "help_text": "Used by PH, compression and pressure-reduction calculations.",
            },
            {
                "name": "target_enthalpy_kj_kg",
                "label": "Target Enthalpy",
                "type": "number",
                "unit": "kJ/kg",
                "required": False,
                "default": DEFAULTS["target_enthalpy_kj_kg"],
                "help_text": "PH Flash only. Must use the same screening enthalpy reference basis as this module.",
            },
            {
                "name": "mass_flow_kg_s",
                "label": "Mass Flow",
                "type": "number",
                "unit": "kg/s",
                "required": False,
                "default": DEFAULTS["mass_flow_kg_s"],
                "help_text": "Used by compression, line velocity and heat-duty modes.",
            },
            {
                "name": "vessel_volume_m3",
                "label": "Vessel Volume",
                "type": "number",
                "unit": "m³",
                "required": False,
                "default": DEFAULTS["vessel_volume_m3"],
                "help_text": "Internal volume used by Vessel Inventory mode.",
            },
            {
                "name": "liquid_fill_fraction",
                "label": "Liquid Fill Fraction",
                "type": "number",
                "unit": "fraction",
                "required": False,
                "default": DEFAULTS["liquid_fill_fraction"],
                "help_text": "Geometric fraction of vessel volume occupied by liquid for inventory screening.",
            },
            {
                "name": "compressor_efficiency",
                "label": "Compressor Isentropic Efficiency",
                "type": "number",
                "unit": "fraction",
                "required": False,
                "default": DEFAULTS["compressor_efficiency"],
                "help_text": "Gas Compression mode. Screening isentropic efficiency, 0 < eta <= 1.",
            },
            {
                "name": "pipe_internal_diameter_mm",
                "label": "Pipe Internal Diameter",
                "type": "number",
                "unit": "mm",
                "required": False,
                "default": DEFAULTS["pipe_internal_diameter_mm"],
                "help_text": "Gas Line Inventory & Velocity mode.",
            },
            {
                "name": "pipe_length_m",
                "label": "Pipe Length",
                "type": "number",
                "unit": "m",
                "required": False,
                "default": DEFAULTS["pipe_length_m"],
                "help_text": "Gas Line Inventory & Velocity mode.",
            },
            {
                "name": "outlet_temperature_c",
                "label": "Outlet / Target Temperature",
                "type": "number",
                "unit": "°C",
                "required": False,
                "default": DEFAULTS["outlet_temperature_c"],
                "help_text": "Sensible Heat Duty mode target outlet temperature.",
            },
            {
                "name": "composition",
                "label": "Fluid Composition (Mole Fractions)",
                "type": "table",
                "unit": None,
                "required": True,
                "default": normalized_default_composition_rows(),
                "help_text": "V0.1 uses the same supported component set as Release Flow. Fractions are normalised after validation.",
            },
            {
                "name": "input_provenance",
                "label": "Input Provenance",
                "type": "json",
                "unit": None,
                "required": False,
                "default": {},
                "help_text": "Optional structured provenance populated by the AI review UI and/or project integrations.",
            },
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        data = dict(payload)
        mode = str(data.get("calculation_mode", DEFAULTS["calculation_mode"])).strip()
        if mode not in MODE_OPTIONS:
            raise ValidationError("Invalid calculation_mode.")
        method = str(data.get("thermodynamic_method", THERMO_METHOD)).strip()
        if method != THERMO_METHOD:
            raise ValidationError(f"V0.1 supports only '{THERMO_METHOD}'.")

        validated: dict[str, Any] = {
            "problem_description": str(data.get("problem_description", "")).strip(),
            "calculation_mode": mode,
            "thermodynamic_method": method,
            "upstream_pressure_bar_a": _float(data.get("upstream_pressure_bar_a", DEFAULTS["upstream_pressure_bar_a"]), "upstream_pressure_bar_a", minimum=0.01),
            "upstream_temperature_c": _float(data.get("upstream_temperature_c", DEFAULTS["upstream_temperature_c"]), "upstream_temperature_c", minimum=-153.0, maximum=726.0),
            "downstream_pressure_bar_a": _float(data.get("downstream_pressure_bar_a", DEFAULTS["downstream_pressure_bar_a"]), "downstream_pressure_bar_a", minimum=0.01),
            "target_enthalpy_kj_kg": _float(data.get("target_enthalpy_kj_kg", DEFAULTS["target_enthalpy_kj_kg"]), "target_enthalpy_kj_kg", minimum=-1e5, maximum=1e5),
            "mass_flow_kg_s": _float(data.get("mass_flow_kg_s", DEFAULTS["mass_flow_kg_s"]), "mass_flow_kg_s", minimum=0.0),
            "vessel_volume_m3": _float(data.get("vessel_volume_m3", DEFAULTS["vessel_volume_m3"]), "vessel_volume_m3", minimum=1e-6),
            "liquid_fill_fraction": _float(data.get("liquid_fill_fraction", DEFAULTS["liquid_fill_fraction"]), "liquid_fill_fraction", minimum=0.0, maximum=1.0),
            "compressor_efficiency": _float(data.get("compressor_efficiency", DEFAULTS["compressor_efficiency"]), "compressor_efficiency", minimum=0.01, maximum=1.0),
            "pipe_internal_diameter_mm": _float(data.get("pipe_internal_diameter_mm", DEFAULTS["pipe_internal_diameter_mm"]), "pipe_internal_diameter_mm", minimum=0.01),
            "pipe_length_m": _float(data.get("pipe_length_m", DEFAULTS["pipe_length_m"]), "pipe_length_m", minimum=0.0),
            "outlet_temperature_c": _float(data.get("outlet_temperature_c", DEFAULTS["outlet_temperature_c"]), "outlet_temperature_c", minimum=-153.0, maximum=726.0),
        }

        composition = _parse_composition(data.get("composition"))
        validated["composition"] = _normalise_composition(composition)
        provenance = data.get("input_provenance", {})
        validated["input_provenance"] = provenance if isinstance(provenance, dict) else {}

        if mode in {MODE_PH_FLASH, MODE_GAS_COMPRESSION, MODE_PRESSURE_REDUCTION} and validated["downstream_pressure_bar_a"] <= 0:
            raise ValidationError("downstream_pressure_bar_a is required and must be positive for the selected mode.")
        if mode == MODE_GAS_COMPRESSION and validated["downstream_pressure_bar_a"] <= validated["upstream_pressure_bar_a"]:
            raise ValidationError("Gas Compression requires downstream_pressure_bar_a > upstream_pressure_bar_a.")
        if mode == MODE_GAS_LINE and validated["mass_flow_kg_s"] < 0:
            raise ValidationError("mass_flow_kg_s cannot be negative.")
        return validated

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        data = self.validate(payload)
        mode = data["calculation_mode"]
        thermo = get_thermodynamics_backend(data["thermodynamic_method"])
        composition = _composition_map(data["composition"])
        p1 = data["upstream_pressure_bar_a"] * 1e5
        t1 = data["upstream_temperature_c"] + 273.15
        inlet = thermo.phase_flash(p1, t1, composition)

        result: dict[str, Any]
        chart: dict[str, Any] = {"title": "", "series": []}
        warnings: list[str] = []
        assumptions: list[str] = [
            "Thermodynamic properties use the existing EIE screening PR/Wilson implementation and its component property table.",
        ]

        if mode == MODE_PT_FLASH:
            result = {"inlet_state": _state_dict(inlet)}
        elif mode == MODE_PH_FLASH:
            p2 = data["downstream_pressure_bar_a"] * 1e5
            target_h = data["target_enthalpy_kj_kg"] * 1000.0
            outlet = _root_temperature_for_enthalpy(thermo, p2, composition, target_h)
            result = {
                "target_pressure_bar_a": data["downstream_pressure_bar_a"],
                "target_enthalpy_kj_kg": data["target_enthalpy_kj_kg"],
                "outlet_state": _state_dict(outlet),
            }
            warnings.append("PH Flash uses the V0.1 screening enthalpy reference basis; reconcile reference states before comparing absolute enthalpy with other software.")
        elif mode == MODE_BUBBLE_DEW:
            bubble_pa, dew_pa = thermo.bubble_dew_pressures(t1, composition)
            result = {
                "temperature_c": data["upstream_temperature_c"],
                "bubble_pressure_bar_a": bubble_pa / 1e5,
                "dew_pressure_bar_a": dew_pa / 1e5,
                "reference_state": _state_dict(inlet),
            }
        elif mode == MODE_VESSEL_INVENTORY:
            fill = data["liquid_fill_fraction"]
            volume = data["vessel_volume_m3"]
            liquid_volume = fill * volume
            vapor_volume = (1.0 - fill) * volume
            liquid_mass = inlet.rho_l_kg_m3 * liquid_volume
            vapor_mass = inlet.rho_v_kg_m3 * vapor_volume
            result = {
                "state": _state_dict(inlet),
                "vessel_volume_m3": volume,
                "liquid_fill_fraction": fill,
                "liquid_volume_m3": liquid_volume,
                "vapor_volume_m3": vapor_volume,
                "liquid_inventory_kg": liquid_mass,
                "vapor_inventory_kg": vapor_mass,
                "total_inventory_kg": liquid_mass + vapor_mass,
            }
            if inlet.vapor_fraction >= 0.999 and fill > 0:
                warnings.append("PT flash predicts essentially all vapour while a non-zero geometric liquid fill fraction was supplied; review the vessel state/fill assumption.")
            if inlet.vapor_fraction <= 0.001 and fill < 1:
                warnings.append("PT flash predicts essentially all liquid while vapour space was supplied; review the vessel state/fill assumption.")
            chart = {
                "title": "Vessel inventory split",
                "series": [
                    {"label": "Liquid inventory (kg)", "value": liquid_mass},
                    {"label": "Vapour inventory (kg)", "value": vapor_mass},
                ],
            }
        elif mode == MODE_GAS_COMPRESSION:
            if inlet.vapor_fraction < 0.95:
                raise ValidationError("Gas Compression mode requires a predominantly vapour inlet (screening vapour fraction >= 0.95).")
            p2 = data["downstream_pressure_bar_a"] * 1e5
            pressure_ratio = p2 / p1
            k = inlet.k_ratio
            eta = data["compressor_efficiency"]
            t2s = t1 * pressure_ratio ** ((k - 1.0) / k)
            t2 = t1 + (t2s - t1) / eta
            cp = inlet.cp_gas_j_kgk
            specific_work = cp * (t2 - t1)
            power_w = data["mass_flow_kg_s"] * specific_work
            outlet = thermo.phase_flash(p2, t2, composition)
            result = {
                "inlet_state": _state_dict(inlet),
                "outlet_state": _state_dict(outlet),
                "pressure_ratio": pressure_ratio,
                "isentropic_efficiency": eta,
                "isentropic_discharge_temperature_c": t2s - 273.15,
                "predicted_discharge_temperature_c": t2 - 273.15,
                "specific_work_kj_kg": specific_work / 1000.0,
                "shaft_power_screening_kw": power_w / 1000.0,
            }
            assumptions.append("Compression uses constant inlet k and cp over the pressure ratio; mechanical losses beyond the entered isentropic efficiency are not modelled.")
            chart = {
                "title": "Compression state summary",
                "series": [
                    {"label": "Inlet temperature (C)", "value": data["upstream_temperature_c"]},
                    {"label": "Discharge temperature (C)", "value": t2 - 273.15},
                ],
            }
        elif mode == MODE_PRESSURE_REDUCTION:
            p2 = data["downstream_pressure_bar_a"] * 1e5
            outlet = _root_temperature_for_enthalpy(thermo, p2, composition, inlet.h_j_kg)
            result = {
                "inlet_state": _state_dict(inlet),
                "outlet_state": _state_dict(outlet),
                "enthalpy_target_kj_kg": inlet.h_j_kg / 1000.0,
                "temperature_change_c": (outlet.temperature_k - t1),
            }
            warnings.append("Pressure-reduction temperature is based on the screening enthalpy model, not a validated Joule-Thomson/property package.")
            chart = {
                "title": "Pressure-reduction temperature",
                "series": [
                    {"label": "Inlet temperature (C)", "value": data["upstream_temperature_c"]},
                    {"label": "Outlet temperature (C)", "value": outlet.temperature_k - 273.15},
                ],
            }
        elif mode == MODE_GAS_LINE:
            if inlet.vapor_fraction < 0.95:
                raise ValidationError("Gas Line Inventory & Velocity mode requires a predominantly vapour state (screening vapour fraction >= 0.95).")
            diameter_m = data["pipe_internal_diameter_mm"] / 1000.0
            area = math.pi * diameter_m**2 / 4.0
            volume = area * data["pipe_length_m"]
            gas_inventory = inlet.rho_v_kg_m3 * volume
            velocity = 0.0 if data["mass_flow_kg_s"] == 0 else data["mass_flow_kg_s"] / (inlet.rho_v_kg_m3 * area)
            actual_volume_flow = 0.0 if inlet.rho_v_kg_m3 <= 0 else data["mass_flow_kg_s"] / inlet.rho_v_kg_m3
            result = {
                "state": _state_dict(inlet),
                "pipe_internal_area_m2": area,
                "pipe_internal_volume_m3": volume,
                "gas_inventory_kg": gas_inventory,
                "actual_volume_flow_m3_s": actual_volume_flow,
                "gas_velocity_m_s": velocity,
            }
            assumptions.append("Line mode assumes uniform P/T/density along the stated length; pressure drop and transient line pack are out of scope.")
        elif mode == MODE_HEAT_DUTY:
            cp = inlet.cp_bulk_j_kgk
            delta_t = data["outlet_temperature_c"] - data["upstream_temperature_c"]
            duty_w = data["mass_flow_kg_s"] * cp * delta_t
            outlet = thermo.phase_flash(p1, data["outlet_temperature_c"] + 273.15, composition)
            result = {
                "inlet_state": _state_dict(inlet),
                "outlet_state_at_same_pressure": _state_dict(outlet),
                "delta_temperature_c": delta_t,
                "cp_used_kj_kgk": cp / 1000.0,
                "sensible_duty_kw": duty_w / 1000.0,
            }
            assumptions.append("Sensible Heat Duty holds cp constant at the inlet screening value and does not include latent heat or exchanger UA/LMTD effects.")
            if inlet.phase != outlet.phase or abs(inlet.vapor_fraction - outlet.vapor_fraction) > 0.05:
                warnings.append("The screening flash indicates a material phase change over the requested temperature range; the simple sensible-duty result omits latent heat and should not be used for design.")
        else:  # pragma: no cover - validate() prevents this
            raise ValidationError("Unsupported calculation mode.")

        metrics = self._metrics(mode, result)
        recommendations = {
            "status": "screening_only",
            "next_steps": self._next_steps(mode, warnings),
            "method": METHOD_BASIS[mode],
        }
        report_package = {
            "schema_version": "eie.process-thermodynamics.report.v1",
            "authoritative_numeric_source": True,
            "module": {"key": self.key, "version": self.version, "title": self.title},
            "problem_description": data["problem_description"],
            "calculation_mode": mode,
            "thermodynamic_method": data["thermodynamic_method"],
            "method_basis": METHOD_BASIS[mode],
            "inputs": data,
            "results": result,
            "assumptions": assumptions,
            "warnings": warnings,
            "limitations": LIMITATIONS,
            "input_provenance": data["input_provenance"],
            "reporting_instructions": [
                "Do not change or recalculate authoritative numeric values in this package.",
                "Clearly distinguish deterministic calculated results from AI interpretation.",
                "Do not invent missing engineering inputs, standards, acceptance criteria or equipment limits.",
                "Preserve assumptions, warnings, limitations, method basis and provenance in any comprehensive report.",
                "If a conclusion requires a criterion not contained in the package, state that the criterion must be supplied/verified by the engineer.",
            ],
        }

        return {
            "warning": self.warning,
            "warnings": warnings,
            "assumptions": assumptions,
            "metrics": metrics,
            "recommendations": recommendations,
            "chart": chart,
            "risk_matrix": None,
            "log": [
                f"Validated Process & Thermodynamics inputs for '{mode}'.",
                f"Executed deterministic V0.1 method: {METHOD_BASIS[mode]}",
                "Generated authoritative structured report package for downstream reporting/AI interpretation.",
            ],
            "module_version": self.version,
            "calculation_timestamp": _now_iso(),
            "run_by": actor_name,
            "module_result": {
                "mode": mode,
                "method_basis": METHOD_BASIS[mode],
                "composition": data["composition"],
                "results": result,
                "assumptions": assumptions,
                "warnings": warnings,
                "limitations": LIMITATIONS,
                "report_package": report_package,
            },
        }

    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        module_result = result.get("module_result") if isinstance(result.get("module_result"), dict) else {}
        return {
            "title": self.title,
            "module_version": result.get("module_version", self.version),
            "warning": result.get("warning", self.warning),
            "report_package": module_result.get("report_package", {}),
            "metrics": result.get("metrics", {}),
            "chart": result.get("chart", {}),
        }

    @staticmethod
    def _metrics(mode: str, result: dict[str, Any]) -> dict[str, Any]:
        metrics: dict[str, Any] = {"Mode": mode}
        state = result.get("inlet_state") or result.get("state") or result.get("reference_state") or result.get("outlet_state")
        if isinstance(state, dict):
            metrics.update(
                {
                    "Phase": state.get("phase"),
                    "Vapour fraction": _metric_value(state.get("vapor_fraction", 0.0)),
                    "MW": _metric_value(state.get("molecular_weight_kg_kmol", 0.0), "kg/kmol"),
                    "Z": _metric_value(state.get("z_factor", 0.0)),
                }
            )
        if "total_inventory_kg" in result:
            metrics["Total inventory"] = _metric_value(result["total_inventory_kg"], "kg")
        if "shaft_power_screening_kw" in result:
            metrics["Compressor power"] = _metric_value(result["shaft_power_screening_kw"], "kW")
        if "gas_velocity_m_s" in result:
            metrics["Gas velocity"] = _metric_value(result["gas_velocity_m_s"], "m/s")
        if "sensible_duty_kw" in result:
            metrics["Sensible duty"] = _metric_value(result["sensible_duty_kw"], "kW")
        if "bubble_pressure_bar_a" in result:
            metrics["Bubble pressure"] = _metric_value(result["bubble_pressure_bar_a"], "bar(a)")
            metrics["Dew pressure"] = _metric_value(result["dew_pressure_bar_a"], "bar(a)")
        return metrics

    @staticmethod
    def _next_steps(mode: str, warnings: list[str]) -> list[str]:
        steps = ["Review the method basis, assumptions, warnings and input provenance before using the result in design work."]
        if warnings:
            steps.append("Resolve or formally accept the calculation warnings before checking/approval.")
        if mode in {MODE_PT_FLASH, MODE_PH_FLASH, MODE_PRESSURE_REDUCTION, MODE_GAS_COMPRESSION}:
            steps.append("For final design, reproduce the case in an approved rigorous thermodynamic/process simulator and reconcile the results.")
        if mode == MODE_GAS_LINE:
            steps.append("Use a validated hydraulic model if pressure drop, line pack or transient behaviour is required.")
        if mode == MODE_HEAT_DUTY:
            steps.append("Use a rigorous enthalpy/exchanger calculation if phase change or detailed exchanger design is possible.")
        return steps
