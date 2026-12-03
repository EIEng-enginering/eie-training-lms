"""Tests for fire_explosion_study_module.py's new pool-fire consequence
mode (docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md: give QRA and Fire
and Explosion Study a pool-fire mode too, reusing
consequence/screening_kernels.py::run_pool_fire_screening()).
"""
from __future__ import annotations

import unittest

from app.calculations.fire_explosion_study_module import (
    FireExplosionScenario,
    HazardousMaterial,
    _consequence_results_for_scenario,
)


def _liquid_material() -> HazardousMaterial:
    return HazardousMaterial(material_id="mat-1", name="Diesel", phase="liquid", liquid_density_kg_m3=830.0, lower_heating_value_mj_kg=42.8)


def _gas_material() -> HazardousMaterial:
    return HazardousMaterial(material_id="mat-2", name="Methane", phase="gas", lower_heating_value_mj_kg=50.0)


def _scenario(**overrides) -> FireExplosionScenario:
    fields = dict(
        scenario_id="s1", hazard_theme="fire", scenario_title="Pool fire scenario",
        scenario_statement="Liquid release pool fire screening.", representative_material_id="mat-1",
        release_kind="liquid", release_rate_mode="calculated",
        nominal_hole_mm=15.0, operating_pressure_barg=8.0, operating_temperature_c=20.0,
        inventory_kg=2000.0, release_duration_s=300.0, release_height_m=1.0,
        consequence_modes=["pool_fire"],
    )
    fields.update(overrides)
    return FireExplosionScenario(**fields)


class FireExplosionPoolFireModeTests(unittest.TestCase):
    def test_unconfigured_confinement_mode_produces_a_warning_not_a_crash(self):
        result = _consequence_results_for_scenario(_scenario(), _liquid_material())
        self.assertIsNone(result["pool_fire_result"])
        self.assertTrue(any("confinement_mode" in w for w in result["warnings"]))

    def test_unconfined_mode_produces_a_real_result_and_becomes_dominant(self):
        scenario = _scenario(pool_fire_confinement_mode="unconfined", pool_fire_unconfined_depth_m=0.01)
        result = _consequence_results_for_scenario(scenario, _liquid_material())
        self.assertIsNotNone(result["pool_fire_result"])
        self.assertGreater(result["pool_fire_result"]["radius_m"], 0)
        self.assertGreater(result["pool_fire_result"]["pool_area_m2"], 0)
        self.assertEqual(result["dominant_mode"], "pool_fire")
        self.assertEqual(result["dominant_radius_m"], result["pool_fire_result"]["radius_m"])

    def test_bunded_mode_uses_the_bund_footprint(self):
        scenario = _scenario(pool_fire_confinement_mode="bunded", pool_fire_bund_area_m2=20.0, pool_fire_bund_wall_height_m=0.4)
        result = _consequence_results_for_scenario(scenario, _liquid_material())
        self.assertEqual(result["pool_fire_result"]["pool_area_m2"], 20.0)

    def test_gas_phase_scenario_produces_a_warning_not_a_pool_fire_result(self):
        scenario = _scenario(
            representative_material_id="mat-2", release_kind="gas",
            pool_fire_confinement_mode="unconfined", pool_fire_unconfined_depth_m=0.01,
        )
        result = _consequence_results_for_scenario(scenario, _gas_material())
        self.assertIsNone(result["pool_fire_result"])
        self.assertTrue(any("liquid" in w.lower() for w in result["warnings"]))

    def test_pool_fire_not_requested_is_not_run_even_when_configured(self):
        scenario = _scenario(
            consequence_modes=["dispersion"],
            pool_fire_confinement_mode="unconfined", pool_fire_unconfined_depth_m=0.01,
        )
        result = _consequence_results_for_scenario(scenario, _liquid_material())
        self.assertIsNone(result["pool_fire_result"])

    def test_invalid_consequence_mode_string_still_rejected_at_validation(self):
        # Regression guard: VALID_CONSEQUENCE_MODES gained "pool_fire" but
        # must still reject genuinely unknown mode strings.
        with self.assertRaises(ValueError):
            _scenario(consequence_modes=["not_a_real_mode"])


if __name__ == "__main__":
    unittest.main()
