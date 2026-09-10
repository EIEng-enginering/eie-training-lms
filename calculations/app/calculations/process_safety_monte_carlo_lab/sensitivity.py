"""Sensitivity diagnostics. Spearman is baseline; SALib Sobol is optional and feature-gated."""
from __future__ import annotations

import importlib
import math

import numpy as np
from scipy.stats import spearmanr


def spearman_rank_sensitivity(sample_rows: list[dict], output_values: list[float], parameter_order: list[str]) -> list[dict]:
    y = np.asarray(output_values, dtype=float)
    results = []
    for name in parameter_order:
        x = np.asarray([float(r[name]) for r in sample_rows], dtype=float)
        if len(x) < 3 or np.allclose(x, x[0]):
            rho = math.nan
            pvalue = math.nan
        else:
            rho, pvalue = spearmanr(x, y)
        results.append({
            "variable_id": name,
            "spearman_rho": None if not math.isfinite(float(rho)) else float(rho),
            "pvalue": None if not math.isfinite(float(pvalue)) else float(pvalue),
            "abs_rho": None if not math.isfinite(float(rho)) else abs(float(rho)),
        })
    results.sort(key=lambda r: (-1 if r["abs_rho"] is None else -r["abs_rho"], r["variable_id"]))
    return results


def salib_available() -> bool:
    return importlib.util.find_spec("SALib") is not None


def sobol_analyse_if_available(problem: dict, y: np.ndarray, *, calc_second_order: bool = False, seed: int = 12345):
    if not salib_available():
        return {"available": False, "reason": "SALib is not installed locally; Sobol analysis is feature-gated."}
    from SALib.analyze import sobol

    result = sobol.analyze(problem, np.asarray(y, dtype=float), calc_second_order=calc_second_order, seed=seed, print_to_console=False)
    rows = []
    for i, name in enumerate(problem["names"]):
        rows.append({
            "variable_id": name,
            "s1": float(result["S1"][i]),
            "s1_conf": float(result["S1_conf"][i]),
            "st": float(result["ST"][i]),
            "st_conf": float(result["ST_conf"][i]),
        })
    return {"available": True, "rows": rows}
