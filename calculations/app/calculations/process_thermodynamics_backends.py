"""Thermodynamics backend boundary for ProcessThermodynamicsModule.

Only the existing EIE screening PR/Wilson backend is enabled in V0.1.
This file deliberately separates the portal/module contract from the
property implementation so a future validated backend can be introduced
without changing user-facing input/result/report contracts.
"""
from __future__ import annotations

from typing import Any, Protocol

from .release_flow_rates import ScreeningThermo

SCREENING_PR_WILSON = "EIE Screening PR/Wilson"


class ThermodynamicsBackend(Protocol):
    name: str

    def phase_flash(self, pressure_pa: float, temperature_k: float, composition: dict[str, float]) -> Any: ...

    def bubble_dew_pressures(self, temperature_k: float, composition: dict[str, float]) -> tuple[float, float]: ...


class ScreeningPrWilsonBackend:
    name = SCREENING_PR_WILSON

    def __init__(self) -> None:
        self._thermo = ScreeningThermo()

    def phase_flash(self, pressure_pa: float, temperature_k: float, composition: dict[str, float]) -> Any:
        return self._thermo.phase_flash(pressure_pa, temperature_k, composition)

    def bubble_dew_pressures(self, temperature_k: float, composition: dict[str, float]) -> tuple[float, float]:
        return self._thermo.bubble_dew_pressures(temperature_k, composition)


def get_thermodynamics_backend(method: str) -> ThermodynamicsBackend:
    if method == SCREENING_PR_WILSON:
        return ScreeningPrWilsonBackend()
    raise ValueError(f"Unsupported thermodynamic backend: {method}")
