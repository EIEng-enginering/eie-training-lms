"""Tests for consequence/scenario_service.py -- the shared outcome
evaluator extracted from qra_module.py's _evaluate_scenario_modes() and
fire_explosion_study_module.py's _consequence_results_for_scenario()
(Integrated Consequence/QRA programme, Phase 1).
"""
from __future__ import annotations

import unittest
from unittest.mock import patch

from app.calculations.consequence.applicability import Applicability
from app.calculations.consequence.scenario_service import (
    OutcomeOutput,
    evaluate_dispersion_outcome,
    evaluate_explosion_outcome,
    evaluate_jet_fire_outcome,
    evaluate_pool_fire_outcome,
)
from app.calculations.consequence.screening_kernels import estimate_source_term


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


class _Weather:
    name = "Neutral baseline"
    stability_class = "D"
    wind_speed_m_s = 3.5
    notes = ""


def _gas_source_term():
    return estimate_source_term(
        hole_mm=10.0, material=_GasMaterial(), pressure_barg=12.0, temperature_c=45.0,
        release_height_m=2.0, inventory_kg=500.0, release_duration_s=300.0,
    )


def _liquid_source_term():
    return estimate_source_term(
        hole_mm=15.0, material=_LiquidMaterial(), pressure_barg=8.0, temperature_c=20.0,
        release_height_m=1.0, inventory_kg=2000.0, release_duration_s=300.0,
    )


class OutcomeOutputTests(unittest.TestCase):
    def test_rejects_an_unknown_status(self):
        with self.assertRaises(ValueError):
            OutcomeOutput(status="MADE_UP_STATUS")

    def test_accepts_each_declared_status(self):
        for status in ("COMPLETE", "FAILED", "NOT_APPLICABLE"):
            OutcomeOutput(status=status)  # must not raise


class DispersionOutcomeTests(unittest.TestCase):
    def test_complete_case_returns_the_kernel_result_unchanged(self):
        source_term = _gas_source_term()
        outcome = evaluate_dispersion_outcome(_GasMaterial(), source_term, _Weather(), 50000.0)
        self.assertEqual(outcome.status, "COMPLETE")
        self.assertIn("distance_m", outcome.result)
        self.assertIsNone(outcome.reason)
        self.assertEqual(outcome.applicability, Applicability(status="VALID"))

    def test_kernel_valueerror_becomes_a_failed_outcome_not_an_exception(self):
        source_term = _gas_source_term()
        with patch(
            "app.calculations.consequence.scenario_service.run_dispersion_screening",
            side_effect=ValueError("gas-dispersion-screening failed: simulated engine error"),
        ):
            outcome = evaluate_dispersion_outcome(_GasMaterial(), source_term, _Weather(), 50000.0)
        self.assertEqual(outcome.status, "FAILED")
        self.assertIsNone(outcome.result)
        self.assertIn("simulated engine error", outcome.reason)
        self.assertIsNone(outcome.applicability)


class JetFireOutcomeTests(unittest.TestCase):
    def test_complete_case(self):
        source_term = _gas_source_term()
        outcome = evaluate_jet_fire_outcome(_GasMaterial(), source_term, 12.5)
        self.assertEqual(outcome.status, "COMPLETE")
        self.assertIn("radius_m", outcome.result)

    def test_kernel_valueerror_becomes_a_failed_outcome(self):
        source_term = _gas_source_term()
        with patch(
            "app.calculations.consequence.scenario_service.run_jet_fire_screening",
            side_effect=ValueError("jet-fire-radiation failed: simulated"),
        ):
            outcome = evaluate_jet_fire_outcome(_GasMaterial(), source_term, 12.5)
        self.assertEqual(outcome.status, "FAILED")
        self.assertIn("simulated", outcome.reason)


class ExplosionOutcomeTests(unittest.TestCase):
    def test_complete_case(self):
        source_term = _gas_source_term()
        outcome = evaluate_explosion_outcome(_GasMaterial(), source_term, {"distance_m": 10.0}, 7.0, 0.45)
        self.assertEqual(outcome.status, "COMPLETE")
        self.assertIn("radius_m", outcome.result)

    def test_kernel_valueerror_becomes_a_failed_outcome(self):
        source_term = _gas_source_term()
        with patch(
            "app.calculations.consequence.scenario_service.run_explosion_screening",
            side_effect=ValueError("simulated"),
        ):
            outcome = evaluate_explosion_outcome(_GasMaterial(), source_term, {"distance_m": 10.0}, 7.0, 0.45)
        self.assertEqual(outcome.status, "FAILED")


class PoolFireOutcomeTests(unittest.TestCase):
    def test_gas_phase_source_term_is_not_applicable(self):
        outcome = evaluate_pool_fire_outcome(
            _GasMaterial(), _gas_source_term(), 12.5, confinement_mode="unconfined", unconfined_depth_m=0.01,
        )
        self.assertEqual(outcome.status, "NOT_APPLICABLE")
        self.assertIn("liquid", outcome.reason)
        self.assertEqual(outcome.applicability.status, "NOT_APPLICABLE")
        self.assertEqual(outcome.applicability.reason, outcome.reason)

    def test_unconfigured_confinement_mode_is_not_applicable(self):
        outcome = evaluate_pool_fire_outcome(_LiquidMaterial(), _liquid_source_term(), 12.5, confinement_mode=None)
        self.assertEqual(outcome.status, "NOT_APPLICABLE")
        self.assertIn("confinement_mode", outcome.reason)

    def test_bunded_mode_without_bund_area_is_failed_not_an_exception(self):
        outcome = evaluate_pool_fire_outcome(_LiquidMaterial(), _liquid_source_term(), 12.5, confinement_mode="bunded")
        self.assertEqual(outcome.status, "FAILED")
        self.assertIn("bund_area_m2", outcome.reason)

    def test_unconfined_mode_completes(self):
        outcome = evaluate_pool_fire_outcome(
            _LiquidMaterial(), _liquid_source_term(), 12.5, confinement_mode="unconfined", unconfined_depth_m=0.01,
        )
        self.assertEqual(outcome.status, "COMPLETE")
        self.assertGreater(outcome.result["pool_area_m2"], 0)
        self.assertEqual(outcome.applicability.status, "VALID")

    def test_bunded_mode_completes(self):
        outcome = evaluate_pool_fire_outcome(
            _LiquidMaterial(), _liquid_source_term(), 12.5, confinement_mode="bunded", bund_area_m2=25.0,
        )
        self.assertEqual(outcome.status, "COMPLETE")
        self.assertEqual(outcome.result["pool_area_m2"], 25.0)


if __name__ == "__main__":
    unittest.main()
