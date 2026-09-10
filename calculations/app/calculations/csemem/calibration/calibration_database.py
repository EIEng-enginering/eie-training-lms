from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from .validation_case import ValidationCase


@dataclass
class CalibrationCaseSelection:
    cases: list[ValidationCase]
    applicability: str


def parse_validation_cases(frame: pd.DataFrame) -> list[ValidationCase]:
    records = frame.to_dict(orient="records")
    return [ValidationCase.model_validate(record) for record in records]


def calibration_statistics(cases: list[ValidationCase]) -> dict[str, Any]:
    if not cases:
        return {
            "pressure": _empty_stats(),
            "impulse": _empty_stats(),
            "warning": "No calibration cases are available.",
        }
    pressure = np.array([case.pressure_correction_factor for case in cases], dtype=float)
    impulse = np.array([case.impulse_correction_factor for case in cases], dtype=float)
    return {
        "pressure": _stats_payload(pressure, len(cases)),
        "impulse": _stats_payload(impulse, len(cases)),
        "warning": "Calibration data count is low." if len(cases) < 3 else None,
    }


def filter_matching_cases(
    cases: list[ValidationCase],
    *,
    module_type: str,
    gas_type: str,
    congestion_category: str,
    confinement_category: str,
) -> list[ValidationCase]:
    exact = [
        case
        for case in cases
        if case.module_type == module_type
        and case.gas_type == gas_type
        and case.congestion_category == congestion_category
        and case.confinement_category == confinement_category
    ]
    if exact:
        return exact
    module_and_gas = [case for case in cases if case.module_type == module_type and case.gas_type == gas_type]
    return module_and_gas or cases


def select_calibration_cases(
    cases: list[ValidationCase],
    *,
    module_type: str,
    gas_type: str,
    congestion_category: str,
    confinement_category: str,
) -> CalibrationCaseSelection:
    exact = [
        case
        for case in cases
        if case.module_type == module_type
        and case.gas_type == gas_type
        and case.congestion_category == congestion_category
        and case.confinement_category == confinement_category
    ]
    if exact:
        return CalibrationCaseSelection(exact, "exact categorical match")

    close = [
        case
        for case in cases
        if case.module_type == module_type
        and case.gas_type == gas_type
        and (case.congestion_category == congestion_category or case.confinement_category == confinement_category)
    ]
    if close:
        return CalibrationCaseSelection(close, "close categorical match")

    partial = [case for case in cases if case.module_type == module_type and case.gas_type == gas_type]
    if partial:
        return CalibrationCaseSelection(partial, "partial categorical match")

    module_only = [case for case in cases if case.module_type == module_type]
    if module_only:
        return CalibrationCaseSelection(module_only, "generic fallback")

    gas_only = [case for case in cases if case.gas_type == gas_type]
    if gas_only:
        return CalibrationCaseSelection(gas_only, "generic fallback")

    if cases:
        return CalibrationCaseSelection(cases, "generic fallback")

    return CalibrationCaseSelection([], "no match")


def scenario_inside_calibration_range(
    cases: list[ValidationCase],
    *,
    cloud_volume_m3: float,
    target_distance_m: float,
) -> bool:
    if not cases:
        return False
    min_cloud = min(case.cloud_volume_m3 for case in cases)
    max_cloud = max(case.cloud_volume_m3 for case in cases)
    min_distance = min(case.target_distance_m for case in cases)
    max_distance = max(case.target_distance_m for case in cases)
    return min_cloud <= cloud_volume_m3 <= max_cloud and min_distance <= target_distance_m <= max_distance


def _stats_payload(values: np.ndarray, count: int) -> dict[str, Any]:
    return {
        "mean_correction_factor": float(np.mean(values)),
        "median_correction_factor": float(np.median(values)),
        "minimum_correction_factor": float(np.min(values)),
        "maximum_correction_factor": float(np.max(values)),
        "p10_correction_factor": float(np.percentile(values, 10)),
        "p90_correction_factor": float(np.percentile(values, 90)),
        "standard_deviation": float(np.std(values)),
        "number_of_validation_cases": count,
    }


def _empty_stats() -> dict[str, Any]:
    return {
        "mean_correction_factor": None,
        "median_correction_factor": None,
        "minimum_correction_factor": None,
        "maximum_correction_factor": None,
        "p10_correction_factor": None,
        "p90_correction_factor": None,
        "standard_deviation": None,
        "number_of_validation_cases": 0,
    }
