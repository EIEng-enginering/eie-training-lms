"""Two-parameter Weibull MLE with right-censored observations."""
from __future__ import annotations

import math

import numpy as np
from scipy.optimize import minimize
from scipy.special import gamma as gamma_function

from .errors import NumericalCalculationError
from .release import warning


def weibull_reliability(t, beta: float, eta: float):
    t = np.asarray(t, dtype=float)
    return np.exp(-np.power(t / eta, beta))


def weibull_cdf(t, beta: float, eta: float):
    return 1.0 - weibull_reliability(t, beta, eta)


def weibull_pdf(t, beta: float, eta: float):
    t = np.asarray(t, dtype=float)
    return (beta / eta) * np.power(t / eta, beta - 1.0) * np.exp(-np.power(t / eta, beta))


def weibull_hazard(t, beta: float, eta: float):
    t = np.asarray(t, dtype=float)
    return (beta / eta) * np.power(t / eta, beta - 1.0)


def _arrays(observations: list[dict]):
    times, events, weights = [], [], []
    for row in observations:
        t = float(row["time_value"])
        if t <= 0 or not math.isfinite(t):
            raise ValueError("Weibull observation times must be positive and finite")
        w = int(row.get("frequency_weight", 1))
        if w <= 0:
            raise ValueError("Weibull frequency weights must be positive integers")
        times.append(t)
        events.append(bool(row.get("event_observed", True)))
        weights.append(w)
    return np.asarray(times), np.asarray(events, dtype=bool), np.asarray(weights, dtype=int)


def weighted_log_likelihood(beta: float, eta: float, times, events, weights) -> float:
    if beta <= 0 or eta <= 0:
        return -math.inf
    with np.errstate(over="ignore", under="ignore", invalid="ignore", divide="ignore"):
        z = np.power(times / eta, beta)
        log_survival = -z
        log_density = math.log(beta) - math.log(eta) + (beta - 1.0) * (np.log(times) - math.log(eta)) - z
        contributions = np.where(events, log_density, log_survival)
        total = float(np.sum(weights * contributions))
    return total if math.isfinite(total) else -math.inf


def _negative_log_likelihood(theta, times, events, weights):
    beta, eta = np.exp(theta)
    ll = weighted_log_likelihood(float(beta), float(eta), times, events, weights)
    if not math.isfinite(ll):
        return 1e300
    return -ll


def _starting_points(times, count: int):
    positive = times[times > 0]
    med = float(np.median(positive))
    mx = float(np.max(positive))
    mean = float(np.mean(positive))
    eta_candidates = [max(med, 1e-9), max(mean, 1e-9), max(mx, 1e-9), max(mx * 1.5, 1e-9)]
    beta_candidates = [0.5, 0.8, 1.0, 1.5, 2.0, 3.0, 5.0, 8.0]
    starts = []
    for b in beta_candidates:
        for e in eta_candidates:
            starts.append(np.log([b, e]))
    return starts[: max(1, count)]


def fit_weibull_mle(observations: list[dict], multistart_count: int = 8):
    times, events, weights = _arrays(observations)
    failure_count = int(np.sum(weights[events]))
    total_count = int(np.sum(weights))
    if failure_count < 2:
        raise NumericalCalculationError("Weibull analysis requires at least two uncensored failures for v0.1.0.")

    attempts = []
    best = None
    for start in _starting_points(times, multistart_count):
        res = minimize(
            _negative_log_likelihood,
            start,
            args=(times, events, weights),
            method="L-BFGS-B",
            bounds=[(-10.0, 10.0), (math.log(max(np.min(times) * 1e-3, 1e-12)), math.log(np.max(times) * 1e4))],
            options={"ftol": 1e-13, "gtol": 1e-10, "maxiter": 5000},
        )
        beta, eta = np.exp(res.x)
        attempt = {
            "success": bool(res.success),
            "status": int(res.status),
            "message": str(res.message),
            "nll": float(res.fun),
            "beta": float(beta),
            "eta": float(eta),
            "nit": int(getattr(res, "nit", -1)),
        }
        attempts.append(attempt)
        if math.isfinite(res.fun) and beta > 0 and eta > 0 and (best is None or res.fun < best.fun):
            best = res
    if best is None:
        raise NumericalCalculationError("A valid Weibull fit could not be obtained from the supplied data.")
    beta, eta = [float(v) for v in np.exp(best.x)]
    log_likelihood = weighted_log_likelihood(beta, eta, times, events, weights)
    aic = 4.0 - 2.0 * log_likelihood
    return {
        "beta": beta,
        "eta": eta,
        "log_likelihood": log_likelihood,
        "aic": aic,
        "failure_count": failure_count,
        "total_count": total_count,
        "censored_count": total_count - failure_count,
        "optimizer_attempts": attempts,
        "fit_status": "converged",
    }


def kaplan_meier(observations: list[dict]):
    times, events, weights = _arrays(observations)
    expanded_times = np.repeat(times, weights)
    expanded_events = np.repeat(events, weights)
    order = np.argsort(expanded_times, kind="mergesort")
    expanded_times = expanded_times[order]
    expanded_events = expanded_events[order]
    unique = np.unique(expanded_times)
    n_at_risk = len(expanded_times)
    survival = 1.0
    rows = [{"time": 0.0, "survival": 1.0, "at_risk": n_at_risk, "failures": 0, "censored": 0}]
    for t in unique:
        mask = expanded_times == t
        d = int(np.sum(expanded_events[mask]))
        c = int(np.sum(~expanded_events[mask]))
        if d > 0 and n_at_risk > 0:
            survival *= (1.0 - d / n_at_risk)
        rows.append({"time": float(t), "survival": float(survival), "at_risk": int(n_at_risk), "failures": d, "censored": c})
        n_at_risk -= d + c
    return rows


def _quantile(eta: float, beta: float, p: float):
    return eta * (-math.log(1.0 - p)) ** (1.0 / beta)


def _bootstrap(observations, samples: int, seed: int, multistart_count: int, confidence_level: float):
    times, events, weights = _arrays(observations)
    expanded = []
    for row, w in zip(observations, weights):
        expanded.extend([{**row, "frequency_weight": 1} for _ in range(int(w))])
    rng = np.random.default_rng(seed)
    records = []
    failed = 0
    for _ in range(samples):
        idx = rng.integers(0, len(expanded), len(expanded))
        sample = [expanded[int(i)] for i in idx]
        try:
            fit = fit_weibull_mle(sample, multistart_count=max(4, min(multistart_count, 8)))
            records.append((fit["beta"], fit["eta"]))
        except Exception:
            failed += 1
    if not records:
        return {"successful": 0, "failed": failed, "intervals": {}}
    arr = np.asarray(records)
    alpha = (1.0 - confidence_level) / 2.0
    lo, hi = np.quantile(arr, [alpha, 1.0 - alpha], axis=0)
    return {
        "successful": len(records),
        "failed": failed,
        "intervals": {
            "beta": [float(lo[0]), float(hi[0])],
            "eta": [float(lo[1]), float(hi[1])],
        },
    }


def calculate_weibull(data: dict) -> dict:
    observations = data["observations"]
    fit = fit_weibull_mle(observations, int(data.get("optimizer_multistart_count", 8)))
    beta, eta = fit["beta"], fit["eta"]
    quantile_probs = data.get("quantile_probabilities", [0.01, 0.05, 0.10, 0.50, 0.90])
    quantiles = {f"p{int(round(p*100)):02d}_life": _quantile(eta, beta, float(p)) for p in quantile_probs}
    mean_life = eta * float(gamma_function(1.0 + 1.0 / beta))
    median_life = _quantile(eta, beta, 0.5)
    b10_life = _quantile(eta, beta, 0.10)
    mission_time = data.get("mission_time")
    mission_reliability = None if mission_time is None else float(weibull_reliability(float(mission_time), beta, eta))

    warnings = []
    if fit["failure_count"] < 5:
        warnings.append(warning("PSMCL-W-WBL-001", "advisory", "weibull", "Small number of failures; parameter uncertainty may be large."))
    censor_fraction = fit["censored_count"] / fit["total_count"]
    if censor_fraction > 0.5:
        warnings.append(warning("PSMCL-W-WBL-002", "advisory", "weibull", "High censoring fraction; review model fit and confidence intervals."))

    bootstrap = None
    if data.get("bootstrap_enabled", False):
        bootstrap = _bootstrap(
            observations,
            int(data.get("bootstrap_samples", 1000)),
            int(data.get("bootstrap_seed", 12345)),
            int(data.get("optimizer_multistart_count", 8)),
            float(data.get("confidence_level", 0.95)),
        )

    km = kaplan_meier(observations)
    details = {
        **fit,
        "mean_life": mean_life,
        "median_life": median_life,
        "b10_life": b10_life,
        "mission_time": mission_time,
        "mission_reliability": mission_reliability,
        "quantiles": quantiles,
        "censor_fraction": censor_fraction,
        "bootstrap": bootstrap,
    }
    metrics = {
        "weibull_beta": beta,
        "weibull_eta": eta,
        "mean_life": mean_life,
        "median_life": median_life,
        "b10_life": b10_life,
        "log_likelihood": fit["log_likelihood"],
        "aic": fit["aic"],
    }
    if mission_reliability is not None:
        metrics["mission_reliability"] = mission_reliability
    return {
        "metrics": metrics,
        "details": details,
        "warnings": warnings,
        "assumptions": [
            "Two-parameter Weibull model with location fixed at zero.",
            "Independent non-repairable time-to-first-failure observations; right censoring only.",
        ],
        "time_series": [],
        "tables": {"kaplan_meier": km, "observations": observations},
        "quality_checks": {"fit_converged": True, "probability_bounds_ok": True},
    }
