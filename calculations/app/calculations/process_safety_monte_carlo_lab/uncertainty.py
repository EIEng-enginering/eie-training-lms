"""Seeded pseudo-random and Latin-hypercube uncertainty propagation."""
from __future__ import annotations

import copy
import math
from dataclasses import dataclass

import numpy as np
from scipy import stats
from scipy.stats import qmc

from .errors import SampleDomainError
from .hashing import sha256_canonical
from .release import warning
from .sensitivity import spearman_rank_sensitivity


APPROVED_INPUT_PATHS = {
    "release": {
        "release.orifice_diameter_m", "release.discharge_coefficient", "release.upstream_pressure_abs_pa",
        "release.downstream_pressure_abs_pa", "release.upstream_temperature_k", "release.molecular_weight_kg_per_mol",
        "release.heat_capacity_ratio", "release.compressibility_factor", "release.liquid_density_kg_m3",
        "release.elevation_head_m", "release.duration_s",
    },
    "blowdown": {
        "blowdown.vessel_volume_m3", "blowdown.initial_pressure_abs_pa", "blowdown.initial_temperature_k",
        "blowdown.target_pressure_abs_pa", "blowdown.ambient_temperature_k", "blowdown.ua_w_per_k",
        "blowdown.molecular_weight_kg_per_mol", "blowdown.heat_capacity_ratio", "blowdown.compressibility_factor",
        "blowdown.orifice_diameter_m", "blowdown.discharge_coefficient", "blowdown.backpressure_abs_pa",
        "blowdown.liquid_density_kg_m3", "blowdown.initial_liquid_mass_kg", "blowdown.vessel_area_m2",
        "blowdown.outlet_elevation_m", "blowdown.blanket_pressure_abs_pa",
    },
    "lopa_sis": {
        "lopa_sis.initiating_event_frequency_per_year", "lopa_sis.target_frequency_per_year"
    },
    "weibull": {"weibull.mission_time"},
}


@dataclass
class SamplePlan:
    method: str
    seed: int
    requested_count: int
    parameter_order: list[str]
    rows: list[dict]
    definitions: list[dict]
    plan_hash: str


def _ppf_from_u(u: np.ndarray, definition: dict) -> np.ndarray:
    dist = definition["distribution"]
    p = definition.get("parameters", {})
    u = np.clip(np.asarray(u, dtype=float), np.finfo(float).eps, 1.0 - np.finfo(float).eps)
    if dist == "fixed":
        return np.full_like(u, float(p["value"]))
    if dist == "uniform":
        return float(p["minimum"]) + u * (float(p["maximum"]) - float(p["minimum"]))
    if dist == "triangular":
        a, c, b = float(p["minimum"]), float(p["mode"]), float(p["maximum"])
        shape = (c - a) / (b - a)
        return stats.triang.ppf(u, c=shape, loc=a, scale=b - a)
    if dist == "normal_truncated":
        mean, std = float(p["mean"]), float(p["std"])
        lower, upper = float(p["minimum"]), float(p["maximum"])
        a, b = (lower - mean) / std, (upper - mean) / std
        return stats.truncnorm.ppf(u, a, b, loc=mean, scale=std)
    if dist == "lognormal":
        if "median" in p and "geometric_sigma" in p:
            mu = math.log(float(p["median"]))
            sigma = math.log(float(p["geometric_sigma"]))
        elif "log_mean" in p and "log_sigma" in p:
            mu, sigma = float(p["log_mean"]), float(p["log_sigma"])
        else:
            raise ValueError("Lognormal requires median+geometric_sigma or log_mean+log_sigma")
        return np.exp(mu + sigma * stats.norm.ppf(u))
    if dist == "beta_scaled":
        a, b = float(p["alpha"]), float(p["beta"])
        lo, hi = float(p["minimum"]), float(p["maximum"])
        return lo + (hi - lo) * stats.beta.ppf(u, a, b)
    if dist == "weibull":
        beta, eta = float(p["shape_beta"]), float(p["scale_eta"])
        return eta * np.power(-np.log1p(-u), 1.0 / beta)
    if dist == "discrete":
        values = np.asarray(p["values"], dtype=float)
        probs = np.asarray(p["probabilities"], dtype=float)
        cdf = np.cumsum(probs / probs.sum())
        idx = np.searchsorted(cdf, u, side="right")
        idx = np.minimum(idx, len(values) - 1)
        return values[idx]
    raise ValueError(f"Unsupported distribution: {dist}")


def build_sample_plan(uncertainty: dict, calculation_type: str) -> SamplePlan:
    definitions = [d for d in uncertainty.get("uncertain_inputs", []) if d.get("enabled", True)]
    if not definitions:
        raise ValueError("Add at least one uncertain input.")
    for d in definitions:
        path = d["input_path"]
        if path not in APPROVED_INPUT_PATHS.get(calculation_type, set()):
            raise ValueError(f"Uncertain input path is not approved for {calculation_type}: {path}")
    method = uncertainty.get("sampling_method", "latin_hypercube")
    if method == "sobol_sensitivity":
        raise ValueError("Sobol sensitivity is feature-gated in the starter package; use SALib-compatible integration in Codex after SALib is installed and benchmarked.")
    n = int(uncertainty.get("sample_count", 5000))
    seed = int(uncertainty.get("random_seed", 12345))
    d = len(definitions)
    if method == "latin_hypercube":
        engine = qmc.LatinHypercube(d=d, scramble=True, seed=seed)
        u = engine.random(n=n)
    elif method == "pseudo_random":
        rng = np.random.default_rng(seed)
        u = rng.random((n, d))
    else:
        raise ValueError(f"Unsupported sampling method: {method}")

    physical = np.empty_like(u)
    parameter_order = []
    for j, definition in enumerate(definitions):
        parameter_order.append(str(definition["variable_id"]))
        physical[:, j] = _ppf_from_u(u[:, j], definition)
    rows = [{parameter_order[j]: float(physical[i, j]) for j in range(d)} for i in range(n)]
    identity = {
        "method": method,
        "seed": seed,
        "requested_count": n,
        "parameter_order": parameter_order,
        "definitions": definitions,
        "rows": rows,
    }
    return SamplePlan(method, seed, n, parameter_order, rows, definitions, sha256_canonical(identity))


def _set_path(payload: dict, path: str, value: float):
    parts = path.split(".")
    if len(parts) != 2:
        raise ValueError("Only governed two-part input paths are permitted in v0.1.0")
    obj, field = parts
    if obj not in payload or not isinstance(payload[obj], dict):
        raise ValueError(f"Input object {obj} is unavailable")
    payload[obj][field] = float(value)


def apply_sample(resolved: dict, definitions: list[dict], row: dict) -> dict:
    sample = copy.deepcopy(resolved)
    by_var = {str(d["variable_id"]): d for d in definitions}
    for variable_id, value in row.items():
        definition = by_var[variable_id]
        _set_path(sample, definition["input_path"], value)
    return sample


def aggregate_output(values: list[float]) -> dict:
    a = np.asarray(values, dtype=float)
    if len(a) == 0 or not np.all(np.isfinite(a)):
        raise SampleDomainError("No finite successful output samples were available.")
    mean = float(np.mean(a))
    std = float(np.std(a, ddof=1)) if len(a) > 1 else 0.0
    quantiles = np.quantile(a, [0.01, 0.05, 0.10, 0.50, 0.90, 0.95, 0.99])
    cov = None if abs(mean) < 1e-15 else std / abs(mean)
    return {
        "mean": mean,
        "std_dev": std,
        "coefficient_of_variation": cov,
        "standard_error_mean": std / math.sqrt(len(a)) if len(a) else None,
        "p01": float(quantiles[0]), "p05": float(quantiles[1]), "p10": float(quantiles[2]),
        "p50": float(quantiles[3]), "p90": float(quantiles[4]), "p95": float(quantiles[5]), "p99": float(quantiles[6]),
        "min": float(np.min(a)), "max": float(np.max(a)),
    }


def convergence_checkpoints(values: list[float]) -> list[dict]:
    n = len(values)
    if n < 4:
        return []
    fractions = [0.25, 0.5, 0.75, 1.0]
    checkpoints = sorted(set(max(2, min(n, int(round(n * f)))) for f in fractions))
    out = []
    for count in checkpoints:
        s = aggregate_output(values[:count])
        out.append({"successful_evaluations": count, **{k: s[k] for k in ["mean", "std_dev", "p05", "p50", "p95"]}})
    if len(out) >= 2:
        prev, last = out[-2], out[-1]
        rel = {}
        for key in ["mean", "p05", "p50", "p95"]:
            denom = max(abs(prev[key]), 1e-15)
            rel[key] = (last[key] - prev[key]) / denom
        last["relative_change_from_previous"] = rel
    return out


def run_uncertainty(resolved: dict, nominal: dict, run_deterministic, config: dict) -> dict:
    uncertainty = resolved["uncertainty"]
    calculation_type = resolved["calculation_type"]
    plan = build_sample_plan(uncertainty, calculation_type)
    output_metrics = uncertainty.get("output_metrics") or [next(iter(nominal["metrics"]))]
    successes = []
    failed = []
    output_by_metric = {m: [] for m in output_metrics}
    successful_parameter_rows = []

    for index, row in enumerate(plan.rows):
        try:
            sample_input = apply_sample(resolved, plan.definitions, row)
            sample_result = run_deterministic(sample_input)
            extracted = {}
            for metric in output_metrics:
                value = sample_result["metrics"].get(metric)
                if not isinstance(value, (int, float, np.number)) or not math.isfinite(float(value)):
                    raise SampleDomainError(f"Selected output metric {metric} is unavailable or non-finite for a sample.")
                extracted[metric] = float(value)
                output_by_metric[metric].append(float(value))
            successful_parameter_rows.append(row)
            successes.append({"sample_index": index, "inputs": row, "outputs": extracted})
        except Exception as exc:
            failed.append({"sample_index": index, "inputs": row, "error_type": type(exc).__name__, "message": str(exc)})

    failed_fraction = len(failed) / plan.requested_count
    max_failed = float(uncertainty.get("max_failed_fraction", config["uncertainty"].get("max_failed_fraction_default", 0.01)))
    summaries = {metric: aggregate_output(values) for metric, values in output_by_metric.items() if values}
    plot_data = {}
    for metric, values in output_by_metric.items():
        if not values:
            continue
        a = np.asarray(values, dtype=float)
        counts, edges = np.histogram(a, bins="auto")
        order = np.sort(a)
        max_points = 200
        if len(order) <= max_points:
            ecdf_x = order
            ecdf_p = np.arange(1, len(order)+1, dtype=float) / len(order)
        else:
            idx = np.linspace(0, len(order)-1, max_points).astype(int)
            ecdf_x = order[idx]
            ecdf_p = (idx + 1) / len(order)
        plot_data[metric] = {
            "histogram": {"bin_edges": [float(x) for x in edges], "counts": [int(x) for x in counts]},
            "ecdf": {"x": [float(x) for x in ecdf_x], "p": [float(x) for x in ecdf_p]},
        }
    sensitivity = {}
    if uncertainty.get("rank_sensitivity_enabled", True):
        for metric, values in output_by_metric.items():
            if values:
                sensitivity[metric] = spearman_rank_sensitivity(successful_parameter_rows, values, plan.parameter_order)
    convergence = {metric: convergence_checkpoints(values) for metric, values in output_by_metric.items() if values}

    warnings = [warning(
        "PSMCL-W-MC-001", "advisory", "monte_carlo",
        "Output uncertainty is conditional on the supplied input distributions; illustrative or expert-judgement distributions require engineering review."
    )]
    if failed_fraction > max_failed:
        warnings.append(warning(
            "PSMCL-W-MC-002", "high", "monte_carlo",
            "Failed sample fraction exceeds the configured threshold; the stochastic result is invalid."
        ))
    warnings.append(warning(
        "PSMCL-W-MC-004", "info", "sensitivity",
        "Spearman rank sensitivity measures monotonic association and does not prove causality."
    ))
    for metric, cps in convergence.items():
        if cps and cps[-1].get("relative_change_from_previous"):
            max_change = max(abs(v) for v in cps[-1]["relative_change_from_previous"].values())
            if max_change > 0.05:
                warnings.append(warning(
                    "PSMCL-W-MC-003", "advisory", "monte_carlo",
                    f"Convergence diagnostics for {metric} changed by more than 5% at the final checkpoint; consider more samples or review tail behaviour."
                ))

    raw_limit = int(uncertainty.get("raw_sample_inline_limit", config["uncertainty"].get("raw_sample_inline_limit_default", 5000)))
    store_raw = bool(uncertainty.get("store_raw_samples", True))
    raw_samples = successes if store_raw and len(successes) <= raw_limit else []
    result = {
        "sampling_method": plan.method,
        "random_seed": plan.seed,
        "sample_count_planned": plan.requested_count,
        "sample_count_successful": len(successes),
        "sample_count_failed": len(failed),
        "failed_fraction": failed_fraction,
        "max_failed_fraction": max_failed,
        "status": "invalid" if failed_fraction > max_failed else "completed",
        "parameter_order": plan.parameter_order,
        "distribution_definitions": plan.definitions,
        "sample_plan_hash": plan.plan_hash,
        "output_summaries": summaries,
        "sensitivity": sensitivity,
        "convergence": convergence,
        "plot_data": plot_data,
        "failed_samples": failed,
        "raw_samples": raw_samples,
        "raw_samples_omitted": bool(store_raw and len(successes) > raw_limit),
        "warnings": warnings,
    }
    result["stochastic_hash"] = sha256_canonical({k: v for k, v in result.items() if k != "warnings"})
    return result
