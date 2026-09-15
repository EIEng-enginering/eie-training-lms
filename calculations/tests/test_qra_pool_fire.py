"""Tests for qra_module.py's new pool-fire consequence mode
(docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md: give QRA and Fire and
Explosion Study a pool-fire mode too, reusing
consequence/screening_kernels.py::run_pool_fire_screening() rather than a
third independent implementation).
"""
from __future__ import annotations

import unittest
from types import SimpleNamespace

from app.calculations.qra_module import (
    QRAConsequenceSettings,
    QRAMaterial,
    QRAScenarioDefinition,
    _evaluate_scenario_modes,
)


def _payload(**settings_overrides) -> SimpleNamespace:
    settings = QRAConsequenceSettings(
        enable_gas_dispersion=False, enable_jet_fire=False, enable_explosion_screening=False,
        **settings_overrides,
    )
    return SimpleNamespace(weather_sets=[], consequence_settings=settings)


def _scenario(**overrides) -> QRAScenarioDefinition:
    fields = dict(
        scenario_name="Pool fire scenario", tree_name="Liquid release",
        material_name="Diesel", selected_branch_names=["Immediate ignition"],
        consequence_modes=["pool_fire"],
    )
    fields.update(overrides)
    return QRAScenarioDefinition(**fields)


def _liquid_source_term(mass_rate_kg_s: float = 4.0, released_mass_kg: float = 1200.0) -> dict:
    return {
        "hole_mm": 15.0, "hole_m": 0.015, "release_height_m": 1.0,
        "operating_pressure_barg": 8.0, "operating_temperature_c": 20.0,
        "mass_rate_kg_s": mass_rate_kg_s, "released_mass_kg": released_mass_kg,
        "inventory_kg": 2000.0, "release_duration_s": 300.0, "regime": "liquid",
        "density_kg_m3": 830.0,
    }


def _liquid_material() -> QRAMaterial:
    return QRAMaterial(name="Diesel", phase="liquid", hazard_class="flammable_liquid", liquid_density_kg_m3=830.0, lower_heating_value_mj_kg=42.8)


class QRAPoolFireModeTests(unittest.TestCase):
    def test_disabled_by_default_even_when_scenario_requests_it(self):
        payload = _payload()  # enable_pool_fire_screening defaults False
        result = _evaluate_scenario_modes(payload, _scenario(), _liquid_material(), _liquid_source_term())
        self.assertNotIn("pool_fire", result["mode_results"])

    def test_enabled_but_unconfigured_confinement_mode_produces_a_warning_not_a_crash(self):
        payload = _payload(enable_pool_fire_screening=True)  # pool_fire_confinement_mode still ""
        result = _evaluate_scenario_modes(payload, _scenario(), _liquid_material(), _liquid_source_term())
        self.assertNotIn("pool_fire", result["mode_results"])
        self.assertTrue(any("confinement_mode" in w for w in result["warnings"]))

    def test_gas_phase_source_term_produces_a_warning_not_a_pool_fire_result(self):
        payload = _payload(enable_pool_fire_screening=True, pool_fire_confinement_mode="unconfined", pool_fire_unconfined_depth_m=0.01)
        gas_source_term = {**_liquid_source_term(), "regime": "choked gas", "density_kg_m3": None}
        result = _evaluate_scenario_modes(payload, _scenario(), _liquid_material(), gas_source_term)
        self.assertNotIn("pool_fire", result["mode_results"])
        self.assertTrue(any("liquid" in w.lower() for w in result["warnings"]))

    def test_unconfined_mode_produces_a_real_pool_fire_result(self):
        payload = _payload(enable_pool_fire_screening=True, pool_fire_confinement_mode="unconfined", pool_fire_unconfined_depth_m=0.01)
        result = _evaluate_scenario_modes(payload, _scenario(), _liquid_material(), _liquid_source_term())
        self.assertIn("pool_fire", result["mode_results"])
        pool_fire = result["mode_results"]["pool_fire"]
        self.assertGreater(pool_fire["radius_m"], 0)
        self.assertGreater(pool_fire["pool_area_m2"], 0)
        self.assertEqual(pool_fire["confinement_mode"], "unconfined")

    def test_bunded_mode_produces_a_real_pool_fire_result(self):
        payload = _payload(enable_pool_fire_screening=True, pool_fire_confinement_mode="bunded", pool_fire_bund_area_m2=25.0, pool_fire_bund_wall_height_m=0.5)
        result = _evaluate_scenario_modes(payload, _scenario(), _liquid_material(), _liquid_source_term())
        pool_fire = result["mode_results"]["pool_fire"]
        self.assertEqual(pool_fire["pool_area_m2"], 25.0)

    def test_pool_fire_participates_in_dominant_radius_like_every_other_mode(self):
        # _dominant_radius()/_individual_vulnerability_by_mode() are
        # generic over mode_results -- confirms pool_fire needed no
        # changes there to be picked up correctly.
        from app.calculations.qra_module import _dominant_radius

        payload = _payload(enable_pool_fire_screening=True, pool_fire_confinement_mode="unconfined", pool_fire_unconfined_depth_m=0.01)
        result = _evaluate_scenario_modes(payload, _scenario(), _liquid_material(), _liquid_source_term())
        self.assertEqual(_dominant_radius(result["mode_results"]), result["mode_results"]["pool_fire"]["radius_m"])

    def test_pool_fire_not_requested_by_scenario_is_not_run_even_when_enabled(self):
        payload = _payload(enable_pool_fire_screening=True, pool_fire_confinement_mode="unconfined", pool_fire_unconfined_depth_m=0.01)
        scenario = _scenario(consequence_modes=["dispersion"])
        result = _evaluate_scenario_modes(payload, scenario, _liquid_material(), _liquid_source_term())
        self.assertNotIn("pool_fire", result["mode_results"])


if __name__ == "__main__":
    unittest.main()
