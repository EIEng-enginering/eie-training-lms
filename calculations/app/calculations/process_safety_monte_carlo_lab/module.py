from __future__ import annotations

import copy
import platform
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import scipy

from app.calculations.base import CalculationModule

from .blowdown import calculate_blowdown
from .charts import build_chart_specs
from .config import load_config
from .constants import CONFIG_VERSION, DEVELOPMENT_STATUS_WORDING, DISPLAY_NAME, MODULE_KEY, MODULE_VERSION
from .errors import ModuleValidationError
from .hashing import package_source_hash, sha256_canonical
from .lopa_sis import calculate_lopa
from .release import calculate_release, warning
from .uncertainty import run_uncertainty
from .validation import validate_process_safety_monte_carlo_lab
from .weibull import calculate_weibull


METRIC_METADATA = {
    "mass_flow_kg_s": ("Mass flow", "kg/s"),
    "volumetric_flow_m3_s": ("Volumetric flow", "m3/s"),
    "critical_pressure_ratio": ("Critical pressure ratio", "-"),
    "pressure_ratio": ("Pressure ratio", "-"),
    "effective_delta_p_pa": ("Effective pressure difference", "Pa"),
    "released_mass_constant_condition_kg": ("Constant-condition released mass", "kg"),
    "initial_inventory_kg": ("Initial inventory", "kg"),
    "final_inventory_kg": ("Final inventory", "kg"),
    "released_mass_kg": ("Released mass", "kg"),
    "time_to_stop_s": ("Time to stop", "s"),
    "final_pressure_abs_pa": ("Final pressure", "Pa abs"),
    "final_temperature_k": ("Final temperature", "K"),
    "minimum_temperature_k": ("Minimum temperature", "K"),
    "peak_mass_flow_kg_s": ("Peak mass flow", "kg/s"),
    "mass_balance_relative_error": ("Mass-balance relative error", "-"),
    "initiating_frequency_per_year": ("Initiating frequency", "1/year"),
    "conditioned_frequency_per_year": ("Conditioned frequency", "1/year"),
    "after_ipl_frequency_per_year": ("Frequency after IPLs", "1/year"),
    "mitigated_frequency_per_year": ("Mitigated frequency", "1/year"),
    "credited_rrf": ("Credited RRF", "-"),
    "additional_rrf_required": ("Additional RRF required", "-"),
    "required_pfd": ("Required PFD", "-"),
    "screening_sil_band": ("Screening SIL band", "-"),
    "weibull_beta": ("Weibull beta", "-"),
    "weibull_eta": ("Weibull eta", "input time unit"),
    "mean_life": ("Mean life", "input time unit"),
    "median_life": ("Median life", "input time unit"),
    "b10_life": ("B10 life", "input time unit"),
    "mission_reliability": ("Mission reliability", "fraction"),
    "log_likelihood": ("Log likelihood", "-"),
    "aic": ("AIC", "-"),
}


def run_deterministic(resolved_input: dict, config: dict | None = None) -> dict:
    config = config or load_config(CONFIG_VERSION)
    mode = resolved_input["calculation_type"]
    if mode == "release": return calculate_release(resolved_input["release"])
    if mode == "blowdown": return calculate_blowdown(resolved_input["blowdown"], config)
    if mode == "lopa_sis": return calculate_lopa(resolved_input["lopa_sis"], config)
    if mode == "weibull": return calculate_weibull(resolved_input["weibull"])
    raise ModuleValidationError(f"Calculation mode {mode} is not available in module version {MODULE_VERSION}.")


def _development_warning():
    return warning("PSMCL-W-DEV-001", "high", "run", DEVELOPMENT_STATUS_WORDING)


def _metric_objects(metrics: dict) -> list[dict]:
    rows = []
    for key, value in metrics.items():
        label, unit = METRIC_METADATA.get(key, (key.replace("_", " ").title(), ""))
        rows.append({"key": key, "label": label, "value": value, "unit": unit, "format_hint": "engineering", "status": "ok"})
    return rows


def _resolve_defaults(payload: dict, config: dict) -> dict:
    r = copy.deepcopy(payload)
    r.setdefault("governance", {})
    r["governance"].setdefault("method_config_version", CONFIG_VERSION)
    r.setdefault("uncertainty", {"enabled": False})
    u = r["uncertainty"]
    u.setdefault("enabled", False); u.setdefault("sampling_method", "latin_hypercube"); u.setdefault("sample_count", 5000)
    u.setdefault("random_seed", 12345); u.setdefault("failed_sample_policy", "record_and_continue")
    u.setdefault("max_failed_fraction", config["uncertainty"]["max_failed_fraction_default"])
    u.setdefault("rank_sensitivity_enabled", True); u.setdefault("store_raw_samples", True)
    u.setdefault("raw_sample_inline_limit", config["uncertainty"]["raw_sample_inline_limit_default"])
    if r.get("calculation_type") == "release":
        d = r.setdefault("release", {}); d.setdefault("release_phase", "gas"); d.setdefault("duration_s", 60.0)
    if r.get("calculation_type") == "blowdown":
        d = r.setdefault("blowdown", {}); d.setdefault("inventory_phase", "gas"); d.setdefault("thermal_model", "adiabatic")
        d.setdefault("max_simulation_time_s", 7200.0); d.setdefault("max_step_s", 5.0); d.setdefault("rtol", 1e-7); d.setdefault("atol", 1e-9); d.setdefault("output_interval_s", 10.0)
    if r.get("calculation_type") == "lopa_sis":
        d = r.setdefault("lopa_sis", {}); d.setdefault("enabling_conditions", []); d.setdefault("protection_layers", []); d.setdefault("conditional_modifiers", [])
        d.setdefault("proposed_new_sif_enabled", False); d.setdefault("sil_band_mapping_enabled", True)
    if r.get("calculation_type") == "weibull":
        d = r.setdefault("weibull", {}); d.setdefault("optimizer_multistart_count", 8); d.setdefault("bootstrap_enabled", False)
        d.setdefault("quantile_probabilities", [0.01,0.05,0.10,0.50,0.90])
    return r


def _runtime_identity(package_dir: Path):
    data = {
        "python": platform.python_version(),
        "numpy": np.__version__,
        "scipy": scipy.__version__,
        "platform": platform.platform(),
        "package_source_hash": package_source_hash(package_dir),
    }
    try:
        import SALib
        data["salib"] = getattr(SALib, "__version__", "installed")
    except Exception:
        data["salib"] = None
    try:
        import CoolProp
        data["coolprop"] = getattr(CoolProp, "__version__", "installed")
    except Exception:
        data["coolprop"] = None
    return data


class ProcessSafetyMonteCarloLabModule(CalculationModule):
    key = MODULE_KEY
    version = MODULE_VERSION
    title = DISPLAY_NAME
    warning = DEVELOPMENT_STATUS_WORDING

    def input_schema(self):
        return {
            "module_key": self.key,
            "module_version": self.version,
            "configuration_version": CONFIG_VERSION,
            "calculation_types": ["release", "blowdown", "lopa_sis", "weibull"],
            "uncertainty_sampling_methods": ["pseudo_random", "latin_hypercube", "sobol_sensitivity"],
            "status": "development_not_finalised",
        }

    def validate(self, payload):
        return validate_process_safety_monte_carlo_lab(payload)

    def execute(self, payload, actor_name=None):
        original = copy.deepcopy(payload)
        config = load_config(CONFIG_VERSION)
        resolved = _resolve_defaults(original, config)
        validation = self.validate(resolved)
        if validation["errors"]:
            raise ModuleValidationError("Input validation failed.", details={"errors": validation["errors"]})
        logs = [
            {"sequence": 1, "stage": "validate", "code": "PSMCL-L-001", "message": "Input validation completed.", "details": {"warning_count": len(validation["warnings"])}, "scientific": True},
            {"sequence": 2, "stage": "resolve", "code": "PSMCL-L-002", "message": "Defaults and governed configuration resolved.", "details": {"configuration_version": CONFIG_VERSION}, "scientific": True},
        ]
        original_hash = sha256_canonical(original)
        resolved_scientific = {k: v for k, v in resolved.items() if k not in {"ui_state", "presentation"}}
        resolved_hash = sha256_canonical(resolved_scientific)
        config_hash = sha256_canonical(config)
        nominal = run_deterministic(resolved, config)
        logs.append({"sequence": 3, "stage": "deterministic", "code": "PSMCL-L-003", "message": "Nominal deterministic calculation completed.", "details": {"calculation_type": resolved["calculation_type"]}, "scientific": True})
        deterministic_hash = sha256_canonical({"metrics": nominal["metrics"], "details": nominal["details"], "quality_checks": nominal["quality_checks"], "time_series": nominal["time_series"]})

        stochastic = None
        if resolved.get("uncertainty", {}).get("enabled", False):
            stochastic = run_uncertainty(resolved, nominal, lambda x: run_deterministic(x, config), config)
            logs.append({"sequence": 4, "stage": "aggregate", "code": "PSMCL-L-004", "message": "Uncertainty propagation completed.", "details": {"planned": stochastic["sample_count_planned"], "successful": stochastic["sample_count_successful"], "failed": stochastic["sample_count_failed"]}, "scientific": True})

        runtime = _runtime_identity(Path(__file__).parent)
        runtime_hash = sha256_canonical(runtime)
        stochastic_hash = stochastic.get("stochastic_hash") if stochastic else None
        sample_plan_hash = stochastic.get("sample_plan_hash") if stochastic else None
        component_hashes = {
            "original_input_hash": original_hash,
            "resolved_input_hash": resolved_hash,
            "configuration_hash": config_hash,
            "runtime_hash": runtime_hash,
            "sample_plan_hash": sample_plan_hash,
            "deterministic_result_hash": deterministic_hash,
            "stochastic_result_hash": stochastic_hash,
        }
        result_hash = sha256_canonical({"module_key": MODULE_KEY, "module_version": MODULE_VERSION, "configuration_version": CONFIG_VERSION, "calculation_type": resolved["calculation_type"], "hashes": component_hashes})

        warnings = [_development_warning(), *validation["warnings"], *nominal.get("warnings", [])]
        if stochastic: warnings.extend(stochastic.get("warnings", []))
        assumptions = list(nominal.get("assumptions", []))
        if resolved.get("basis", {}).get("assumption_notes"):
            assumptions.append(resolved["basis"]["assumption_notes"])
        timestamp = datetime.now(timezone.utc).isoformat()
        result = {
            "module_key": MODULE_KEY,
            "module_version": MODULE_VERSION,
            "configuration_version": CONFIG_VERSION,
            "warning": DEVELOPMENT_STATUS_WORDING,
            "metrics": _metric_objects(nominal["metrics"]),
            "recommendations": [],
            "chart": None,
            "risk_matrix": None,
            "log": logs,
            "calculation_timestamp": timestamp,
            "run_by": actor_name or resolved.get("project", {}).get("analyst") or "local-user",
            "module_result": {
                "calculation_type": resolved["calculation_type"],
                "deterministic": nominal,
                "uncertainty": stochastic,
                "sensitivity": None if not stochastic else stochastic.get("sensitivity"),
                "quality_checks": nominal.get("quality_checks", {}),
                "original_inputs": original,
                "resolved_inputs": resolved,
                "runtime_identity": runtime,
            },
            "warnings": warnings,
            "assumptions": assumptions,
            "calculation_log": logs,
            "time_series": nominal.get("time_series", []),
            "tables": nominal.get("tables", {}),
            "charts": build_chart_specs(resolved["calculation_type"], nominal, stochastic),
            "export_metadata": {
                "module_key": MODULE_KEY, "module_version": MODULE_VERSION, "configuration_version": CONFIG_VERSION,
                "calculation_type": resolved["calculation_type"], "development_status": DEVELOPMENT_STATUS_WORDING,
                "current_status": "portal_to_resolve", "result_hash": result_hash,
            },
            "hashes": component_hashes,
            "result_hash": result_hash,
        }
        return result

    def export_context(self, result):
        return {
            "title": DISPLAY_NAME,
            "warning": DEVELOPMENT_STATUS_WORDING,
            "module_key": MODULE_KEY,
            "module_version": MODULE_VERSION,
            "configuration_version": CONFIG_VERSION,
            "result": result,
        }
