"""Proves qra_module.py and fire_explosion_study_module.py compute the
source term through the exact same authoritative implementation
(consequence/screening_kernels.py::estimate_source_term) for equivalent
inputs -- the real point of giving fire_explosion_study_module.py a stable
API instead of importing qra_module's private functions
(docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md follow-up item 2), and the
same "same underlying engine, standalone or integrated" property
docs/consequence/ARCHITECTURE.md section 34 establishes for the
release-flow/gas-dispersion/jet-fire chain.
"""
from __future__ import annotations

import unittest

from app.calculations.fire_explosion_study_module import HazardousMaterial, _source_term_from_scenario, FireExplosionScenario
from app.calculations.qra_module import QRAMaterial, QRASystem, _estimate_source_term


class CrossModuleSourceTermEquivalenceTests(unittest.TestCase):
    def test_gas_phase_source_term_matches_between_qra_and_fire_explosion_study(self):
        qra_material = QRAMaterial(name="Methane", phase="gas", composition_lines=["Methane,16.04,1.0"])
        qra_system = QRASystem(system_name="Test system", operating_pressure_barg=12.0, operating_temperature_c=45.0, inventory_kg=500.0, release_height_m=2.5)
        qra_result = _estimate_source_term({"representative_hole_mm": 10.0}, qra_system, None, qra_material)

        fea_material = HazardousMaterial(material_id="mat-1", name="Methane", phase="gas", composition_lines=["Methane,16.04,1.0"])
        scenario = FireExplosionScenario(
            scenario_id="s1",
            hazard_theme="fire",
            scenario_title="Equivalence check",
            scenario_statement="Equivalence check",
            representative_material_id="mat-1",
            release_kind="gas",
            release_rate_mode="calculated",
            nominal_hole_mm=10.0,
            operating_pressure_barg=12.0,
            operating_temperature_c=45.0,
            inventory_kg=500.0,
            release_duration_s=300.0,
            release_height_m=2.5,
        )
        fea_result = _source_term_from_scenario(scenario, fea_material)

        self.assertAlmostEqual(qra_result["mass_rate_kg_s"], fea_result["mass_rate_kg_s"], places=9)
        self.assertEqual(qra_result["regime"], fea_result["regime"])

    def test_liquid_phase_source_term_matches_between_qra_and_fire_explosion_study(self):
        qra_material = QRAMaterial(name="Diesel", phase="liquid", liquid_density_kg_m3=830.0)
        qra_system = QRASystem(system_name="Test system", operating_pressure_barg=8.0, operating_temperature_c=20.0, inventory_kg=2000.0, release_height_m=1.0)
        qra_result = _estimate_source_term({"representative_hole_mm": 15.0}, qra_system, None, qra_material)

        fea_material = HazardousMaterial(material_id="mat-2", name="Diesel", phase="liquid", liquid_density_kg_m3=830.0)
        scenario = FireExplosionScenario(
            scenario_id="s2",
            hazard_theme="fire",
            scenario_title="Equivalence check liquid",
            scenario_statement="Equivalence check liquid",
            representative_material_id="mat-2",
            release_kind="liquid",
            release_rate_mode="calculated",
            nominal_hole_mm=15.0,
            operating_pressure_barg=8.0,
            operating_temperature_c=20.0,
            inventory_kg=2000.0,
            release_duration_s=300.0,
            release_height_m=1.0,
        )
        fea_result = _source_term_from_scenario(scenario, fea_material)

        self.assertAlmostEqual(qra_result["mass_rate_kg_s"], fea_result["mass_rate_kg_s"], places=9)
        self.assertEqual(qra_result["regime"], fea_result["regime"])


if __name__ == "__main__":
    unittest.main()
