from __future__ import annotations

from importlib import import_module
from typing import Any

from .base import CalculationModule


REGISTERED_MODULE_SPECS: tuple[tuple[str, str], ...] = (
    ("app.calculations.c_semem_explosion", "CSEMEMExplosionModule"),
    ("app.calculations.hazid_module", "HAZIDModule"),
    ("app.calculations.fire_explosion_study_module", "FireExplosionStudyModule"),
    ("app.calculations.jet_fire_radiation", "JetFireRadiationModule"),
    ("app.calculations.smoke_fire_visibility", "SmokeFireVisibilityModule"),
    ("app.calculations.pool_fire_thermal_radiation", "PoolFireThermalRadiationModule"),
    ("app.calculations.gas_dispersion_screening", "GasDispersionScreeningModule"),
    ("app.calculations.leak_frequency_parts_count", "LeakFrequencyPartsCountModule"),
    ("app.calculations.oil_spill_dispersion", "OilSpillDispersionModule"),
    ("app.calculations.process_safety_monte_carlo_lab", "ProcessSafetyMonteCarloLabModule"),
    ("app.calculations.qra_module", "QRAModule"),
    ("app.calculations.release_flow_rates", "ReleaseFlowRatesModule"),
    ("app.calculations.process_thermodynamics", "ProcessThermodynamicsModule"),
    ("app.calculations.eera_tr_module", "EERATRModule"),
    ("app.calculations.consequence_scenario_module", "ConsequenceScenarioModule"),
)


def _safe_register(module_path: str, class_name: str, registry: dict[str, CalculationModule]) -> None:
    try:
        module = import_module(module_path)
        module_class: Any = getattr(module, class_name)
        instance = module_class()
        if isinstance(instance, CalculationModule):
            registry[instance.key] = instance
            return
        raise TypeError(f"{module_path}.{class_name} did not create a CalculationModule.")
    except ModuleNotFoundError as exc:
        missing = exc.name or "unknown module"
        raise RuntimeError(
            f"Calculation registry is incomplete because {module_path}.{class_name} "
            f"could not import dependency '{missing}'."
        ) from exc


MODULE_REGISTRY: dict[str, CalculationModule] = {}

for _module_path, _class_name in REGISTERED_MODULE_SPECS:
    _safe_register(_module_path, _class_name, MODULE_REGISTRY)


def get_module_runner(module_key: str) -> CalculationModule:
    return MODULE_REGISTRY[module_key]
