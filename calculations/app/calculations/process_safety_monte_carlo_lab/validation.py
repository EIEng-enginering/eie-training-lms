from __future__ import annotations

import math

from .constants import CONFIG_VERSION


def _err(code, field, message):
    return {"code": code, "field": field, "message": message}


def _finite_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


def validate_process_safety_monte_carlo_lab(payload: dict) -> dict:
    errors = []
    warnings = []
    project = payload.get("project") or {}
    basis = payload.get("basis") or {}
    governance = payload.get("governance") or {}
    mode = payload.get("calculation_type")
    for field in ["project_name", "case_name", "case_purpose"]:
        if not str(project.get(field, "")).strip():
            errors.append(_err("PSMCL-E-001", f"project.{field}", f"{field.replace('_',' ').title()} is required."))
    if not str(basis.get("basis_notes", "")).strip():
        errors.append(_err("PSMCL-E-001", "basis.basis_notes", "Basis notes are required for traceability."))
    if governance.get("method_config_version", CONFIG_VERSION) != CONFIG_VERSION:
        errors.append(_err("PSMCL-E-015", "governance.method_config_version", f"Required local methodology configuration {governance.get('method_config_version')} is not installed."))
    if not bool(governance.get("development_status_ack", False)):
        errors.append(_err("PSMCL-E-001", "governance.development_status_ack", "Acknowledge the development-status limitation before running."))
    if mode not in {"release", "blowdown", "lopa_sis", "weibull"}:
        errors.append(_err("PSMCL-E-005", "calculation_type", f"Calculation mode {mode} is not available in module version v0.1.0."))
        return {"errors": errors, "warnings": warnings, "valid": False}

    data = payload.get(mode) or {}
    if mode == "release":
        phase = data.get("release_phase", "gas")
        required = ["orifice_diameter_m", "discharge_coefficient", "upstream_pressure_abs_pa", "downstream_pressure_abs_pa"]
        required += ["upstream_temperature_k", "molecular_weight_kg_per_mol", "heat_capacity_ratio", "compressibility_factor"] if phase == "gas" else ["liquid_density_kg_m3"]
        for f in required:
            if not _finite_number(data.get(f)):
                errors.append(_err("PSMCL-E-001", f"release.{f}", f"{f.replace('_',' ')} is required for release."))
        if _finite_number(data.get("upstream_pressure_abs_pa")) and _finite_number(data.get("downstream_pressure_abs_pa")):
            if float(data["upstream_pressure_abs_pa"]) <= float(data["downstream_pressure_abs_pa"]):
                errors.append(_err("PSMCL-E-004", "release.upstream_pressure_abs_pa", "Upstream pressure must be greater than downstream pressure for outward flow."))
    elif mode == "blowdown":
        phase = data.get("inventory_phase", "gas")
        required = ["vessel_volume_m3", "orifice_diameter_m", "discharge_coefficient", "backpressure_abs_pa", "max_simulation_time_s", "max_step_s", "rtol", "atol", "output_interval_s"]
        required += ["initial_pressure_abs_pa", "initial_temperature_k", "target_pressure_abs_pa", "molecular_weight_kg_per_mol", "heat_capacity_ratio", "compressibility_factor"] if phase == "gas" else ["liquid_density_kg_m3", "initial_liquid_mass_kg", "vessel_area_m2", "blanket_pressure_abs_pa"]
        for f in required:
            if not _finite_number(data.get(f)):
                errors.append(_err("PSMCL-E-001", f"blowdown.{f}", f"{f.replace('_',' ')} is required for blowdown."))
        if phase == "gas" and all(_finite_number(data.get(f)) for f in ["initial_pressure_abs_pa", "target_pressure_abs_pa", "backpressure_abs_pa"]):
            if not float(data["initial_pressure_abs_pa"]) > float(data["target_pressure_abs_pa"]) >= float(data["backpressure_abs_pa"]):
                errors.append(_err("PSMCL-E-004", "blowdown.target_pressure_abs_pa", "Target pressure must be between backpressure and initial pressure."))
    elif mode == "lopa_sis":
        if not str(data.get("scenario_description", "")).strip():
            errors.append(_err("PSMCL-E-001", "lopa_sis.scenario_description", "Scenario description is required."))
        ief = data.get("initiating_event_frequency_per_year")
        if not _finite_number(ief) or not (0 < float(ief) <= 100):
            errors.append(_err("PSMCL-E-006", "lopa_sis.initiating_event_frequency_per_year", "Initiating-event frequency must be positive and no more than 100 per year."))
        for group in ["enabling_conditions", "protection_layers", "conditional_modifiers"]:
            for i, row in enumerate(data.get(group, []) or []):
                value = row.get("probability_or_pfd", row.get("probability", row.get("pfd")))
                if row.get("enabled", True) and (not _finite_number(value) or not (0 < float(value) <= 1)):
                    errors.append(_err("PSMCL-E-006", f"lopa_sis.{group}[{i}]", "Probability/PFD values must be greater than 0 and no more than 1."))
        if not str(data.get("frequency_data_basis", "")).strip():
            errors.append(_err("PSMCL-E-001", "lopa_sis.frequency_data_basis", "Enter the source/basis for LOPA frequency/probability data."))
        if data.get("target_frequency_per_year") is not None and not str(data.get("risk_criteria_basis", "")).strip():
            errors.append(_err("PSMCL-E-001", "lopa_sis.risk_criteria_basis", "Enter the source/basis for the target frequency."))
    elif mode == "weibull":
        observations = data.get("observations") or []
        failures = 0
        for i, row in enumerate(observations):
            if not _finite_number(row.get("time_value")) or float(row["time_value"]) <= 0:
                errors.append(_err("PSMCL-E-008", f"weibull.observations[{i}].time_value", "Weibull observations require positive times."))
            if row.get("event_observed", True):
                failures += int(row.get("frequency_weight", 1))
        if len(observations) < 2 or failures < 2:
            errors.append(_err("PSMCL-E-008", "weibull.observations", "Weibull analysis requires valid observations and at least two uncensored failures for v0.1.0."))
        if not str(data.get("population_basis", "")).strip():
            errors.append(_err("PSMCL-E-001", "weibull.population_basis", "Population/data basis is required."))

    uncertainty = payload.get("uncertainty") or {}
    if uncertainty.get("enabled", False):
        n = uncertainty.get("sample_count", 5000)
        if not isinstance(n, int) or n < 100 or n > 100000:
            errors.append(_err("PSMCL-E-013", "uncertainty.sample_count", "Sample count must be between 100 and 100000."))
        if not uncertainty.get("uncertain_inputs"):
            errors.append(_err("PSMCL-E-012", "uncertainty.uncertain_inputs", "Add at least one uncertain input."))
        if uncertainty.get("sampling_method", "latin_hypercube") not in {"latin_hypercube", "pseudo_random", "sobol_sensitivity"}:
            errors.append(_err("PSMCL-E-012", "uncertainty.sampling_method", "Unsupported sampling method."))

    return {"errors": errors, "warnings": warnings, "valid": not errors}
