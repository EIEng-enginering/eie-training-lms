"""Explicit local unit conversions used by UI/integration adapters."""
from __future__ import annotations

from .errors import ModuleValidationError

_PRESSURE_TO_PA = {
    "pa_abs": 1.0,
    "kpa_abs": 1.0e3,
    "mpa_abs": 1.0e6,
    "bar_abs": 1.0e5,
}
_LENGTH_TO_M = {"m": 1.0, "mm": 1.0e-3}
_TIME_TO_S = {"s": 1.0, "min": 60.0, "h": 3600.0, "day": 86400.0}
_MASS_TO_KG = {"kg": 1.0, "g": 1.0e-3}


def convert_pressure_to_pa(value: float, unit: str) -> float:
    try:
        return float(value) * _PRESSURE_TO_PA[unit.lower()]
    except KeyError as exc:
        raise ModuleValidationError(f"Unit {unit} is not supported for absolute pressure.") from exc


def convert_length_to_m(value: float, unit: str) -> float:
    try:
        return float(value) * _LENGTH_TO_M[unit.lower()]
    except KeyError as exc:
        raise ModuleValidationError(f"Unit {unit} is not supported for length.") from exc


def convert_time_to_s(value: float, unit: str) -> float:
    try:
        return float(value) * _TIME_TO_S[unit.lower()]
    except KeyError as exc:
        raise ModuleValidationError(f"Unit {unit} is not supported for time.") from exc


def convert_mass_to_kg(value: float, unit: str) -> float:
    try:
        return float(value) * _MASS_TO_KG[unit.lower()]
    except KeyError as exc:
        raise ModuleValidationError(f"Unit {unit} is not supported for mass.") from exc


def convert_temperature_to_k(value: float, unit: str) -> float:
    unit = unit.lower()
    value = float(value)
    if unit in {"k", "kelvin"}:
        return value
    if unit in {"c", "degc", "celsius"}:
        return value + 273.15
    raise ModuleValidationError(f"Unit {unit} is not supported for temperature.")
