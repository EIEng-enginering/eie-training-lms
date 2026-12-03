"""Tests for consequence/screening_kernels.py::run_pool_fire_screening() --
gives QRA and Fire and Explosion Study a pool-fire consequence mode
reusing the same kernel consequence_scenario_module.py's poolFire edge
already uses, instead of each module reimplementing pool-fire screening
independently.
"""
from __future__ import annotations

import unittest

from app.calculations.consequence.screening_kernels import estimate_source_term, run_pool_fire_screening


class _LiquidMaterial:
    name = "Diesel"
    representative_substance = "Diesel"
    phase = "liquid"
    hazard_class = "flammable_liquid"
    molecular_weight_g_mol = 170.0
    lower_heating_value_mj_kg = 42.8
    flammable_endpoint_ppm = 25000.0
    toxic_endpoint_ppm = None
    composition_lines: list[str] = []
    liquid_density_kg_m3 = 830.0


class _GasMaterial:
    name = "Methane"
    representative_substance = "Methane"
    phase = "gas"
    hazard_class = "flammable_gas"
    molecular_weight_g_mol = 16.043
    lower_heating_value_mj_kg = 50.0
    flammable_endpoint_ppm = 50000.0
    toxic_endpoint_ppm = None
    composition_lines = ["Methane,16.043,1.0"]


def _liquid_source_term():
    return estimate_source_term(
        hole_mm=15.0, material=_LiquidMaterial(), pressure_barg=8.0, temperature_c=20.0,
        release_height_m=1.0, inventory_kg=2000.0, release_duration_s=300.0,
    )


class PoolFireScreeningTests(unittest.TestCase):
    def test_unconfined_mode_returns_a_real_positive_radius_and_area(self):
        source_term = _liquid_source_term()
        result = run_pool_fire_screening(
            _LiquidMaterial(), source_term, threshold_kw_m2=12.5,
            confinement_mode="unconfined", unconfined_depth_m=0.01,
        )
        self.assertGreater(result["pool_area_m2"], 0)
        self.assertGreater(result["radius_m"], 0)
        self.assertGreater(result["max_selected_radiation_kw_m2"], 0)
        self.assertFalse(result["bund_overflow"])

    def test_bunded_mode_uses_the_bund_footprint_as_pool_area(self):
        source_term = _liquid_source_term()
        result = run_pool_fire_screening(
            _LiquidMaterial(), source_term, threshold_kw_m2=12.5,
            confinement_mode="bunded", bund_area_m2=30.0, bund_wall_height_m=0.5,
        )
        self.assertEqual(result["pool_area_m2"], 30.0)
        self.assertGreater(result["radius_m"], 0)

    def test_a_lower_threshold_gives_a_larger_or_equal_radius(self):
        # Sanity check on the contour search: a stricter (lower kW/m2)
        # threshold must never produce a smaller screening radius.
        source_term = _liquid_source_term()
        loose = run_pool_fire_screening(
            _LiquidMaterial(), source_term, threshold_kw_m2=25.0,
            confinement_mode="unconfined", unconfined_depth_m=0.01,
        )
        strict = run_pool_fire_screening(
            _LiquidMaterial(), source_term, threshold_kw_m2=5.0,
            confinement_mode="unconfined", unconfined_depth_m=0.01,
        )
        self.assertGreaterEqual(strict["radius_m"], loose["radius_m"])

    def test_gas_phase_source_term_raises_instead_of_producing_a_meaningless_pool(self):
        gas_source_term = estimate_source_term(
            hole_mm=10.0, material=_GasMaterial(), pressure_barg=12.0, temperature_c=45.0,
            release_height_m=2.0, inventory_kg=500.0, release_duration_s=300.0,
        )
        self.assertIsNone(gas_source_term["density_kg_m3"])
        with self.assertRaises(ValueError):
            run_pool_fire_screening(
                _GasMaterial(), gas_source_term, threshold_kw_m2=12.5,
                confinement_mode="unconfined", unconfined_depth_m=0.01,
            )

    def test_invalid_confinement_mode_raises(self):
        source_term = _liquid_source_term()
        with self.assertRaises(ValueError):
            run_pool_fire_screening(
                _LiquidMaterial(), source_term, threshold_kw_m2=12.5,
                confinement_mode="floating_roof",
            )

    def test_estimate_source_term_liquid_regime_reports_the_density_used(self):
        source_term = _liquid_source_term()
        self.assertEqual(source_term["density_kg_m3"], 830.0)


if __name__ == "__main__":
    unittest.main()
