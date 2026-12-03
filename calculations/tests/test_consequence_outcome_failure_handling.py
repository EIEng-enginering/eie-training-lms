"""Proves the Phase 1 shared-service extraction (consequence/scenario_service.py)
closed a real gap: before this pass, a kernel failure in dispersion/jet-fire/
explosion screening during a QRA or Fire and Explosion Study run propagated
as an unhandled exception (only pool-fire had a try/except). Now all four
outcome modes fail gracefully -- a warning is recorded and the scenario
keeps evaluating, matching the "one failed node must not corrupt the whole
scenario" principle already established for the orchestrator.
"""
from __future__ import annotations

import unittest
from unittest.mock import patch

from app.calculations.fire_explosion_study_module import (
    FireExplosionScenario,
    HazardousMaterial,
    _consequence_results_for_scenario,
)
from app.calculations.qra_module import (
    QRAConsequenceSettings,
    QRAMaterial,
    QRAScenarioDefinition,
    _evaluate_scenario_modes,
)
from types import SimpleNamespace


class QRAOutcomeFailureHandlingTests(unittest.TestCase):
    def test_a_dispersion_engine_failure_does_not_crash_the_whole_scenario(self):
        payload = SimpleNamespace(
            weather_sets=[],
            consequence_settings=QRAConsequenceSettings(enable_gas_dispersion=True, enable_jet_fire=True, enable_explosion_screening=False),
        )
        scenario = QRAScenarioDefinition(
            scenario_name="s1", tree_name="t1", material_name="Methane",
            selected_branch_names=["b1"], consequence_modes=["dispersion", "jet_fire"],
        )
        material = QRAMaterial(name="Methane", phase="gas", composition_lines=["Methane,16.043,1.0"])
        source_term = {
            "hole_mm": 10.0, "hole_m": 0.01, "release_height_m": 2.0,
            "operating_pressure_barg": 12.0, "operating_temperature_c": 45.0,
            "mass_rate_kg_s": 1.0, "released_mass_kg": 300.0, "inventory_kg": 500.0,
            "release_duration_s": 300.0, "regime": "choked gas", "density_kg_m3": None,
        }
        with patch(
            "app.calculations.qra_module.evaluate_dispersion_outcome",
            return_value=type("O", (), {"status": "FAILED", "result": None, "reason": "simulated engine failure"})(),
        ):
            result = _evaluate_scenario_modes(payload, scenario, material, source_term)
        self.assertNotIn("dispersion", result["mode_results"])
        self.assertIn("jet_fire", result["mode_results"])  # unaffected sibling mode still ran
        self.assertTrue(any("simulated engine failure" in w for w in result["warnings"]))


class FireExplosionStudyOutcomeFailureHandlingTests(unittest.TestCase):
    def test_a_jet_fire_engine_failure_does_not_crash_the_whole_scenario(self):
        material = HazardousMaterial(material_id="m1", name="Methane", phase="gas")
        scenario = FireExplosionScenario(
            scenario_id="s1", hazard_theme="fire", scenario_title="t", scenario_statement="s",
            representative_material_id="m1", release_kind="gas", release_rate_mode="manual",
            manual_mass_rate_kg_s=1.0, consequence_modes=["dispersion", "jet_fire"],
        )
        with patch(
            "app.calculations.fire_explosion_study_module.evaluate_jet_fire_outcome",
            return_value=type("O", (), {"status": "FAILED", "result": None, "reason": "simulated engine failure"})(),
        ):
            result = _consequence_results_for_scenario(scenario, material)
        self.assertIsNone(result["jet_fire_result"])
        self.assertIsNotNone(result["dispersion_result"])  # unaffected sibling mode still ran
        self.assertTrue(any("simulated engine failure" in w for w in result["warnings"]))


if __name__ == "__main__":
    unittest.main()
