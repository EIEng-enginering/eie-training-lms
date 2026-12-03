"""Tests for consequence/risk_point_breakdown.py (Integrated QRA
programme, Phase 5).
"""
from __future__ import annotations

import unittest

from app.calculations.consequence.risk_point_breakdown import RiskPointBreakdown, compute_risk_point_breakdown


def _scenario_row(**overrides) -> dict:
    row = {
        "scenario_name": "Immediate ignition jet fire",
        "system_name": "Separator Train A",
        "tree_name": "Flammable gas release",
        "weather_case_name": "Neutral baseline",
        "frequency_record_id": "manual-1524-50to150",
        "scenario_frequency_per_year": 1.0e-6,
        "source_location": {"x_m": 0.0, "y_m": 0.0},
        "consequence_results": {"jet_fire": {"radius_m": 100.0}},
    }
    row.update(overrides)
    return row


class RiskPointBreakdownDataclassTests(unittest.TestCase):
    def test_to_dict_shape_matches_the_supplied_schema(self):
        breakdown = RiskPointBreakdown(
            x_m=10.0, y_m=20.0, total_individual_risk_per_year=1.0e-6,
            hazard_contributions=({"name": "jet_fire", "contributionPerYear": 1.0e-6, "fraction": 1.0},),
            equipment_contributions=({"name": "Separator Train A", "contributionPerYear": 1.0e-6, "fraction": 1.0},),
            scenario_contributions=({"name": "Immediate ignition jet fire", "contributionPerYear": 1.0e-6, "fraction": 1.0},),
            weather_contributions=({"name": "Neutral baseline", "contributionPerYear": 1.0e-6, "fraction": 1.0},),
            calculation_refs=("manual-1524-50to150",),
        )
        as_dict = breakdown.to_dict()
        self.assertEqual(
            set(as_dict.keys()),
            {"location", "totalIndividualRiskPerYear", "hazardContributions", "equipmentContributions", "scenarioContributions", "weatherContributions", "calculationRefs"},
        )
        self.assertEqual(as_dict["location"], {"xM": 10.0, "yM": 20.0})
        self.assertEqual(as_dict["totalIndividualRiskPerYear"], 1.0e-6)


class ComputeRiskPointBreakdownTests(unittest.TestCase):
    def test_a_point_inside_the_hazard_radius_gets_a_nonzero_total(self):
        breakdown = compute_risk_point_breakdown([_scenario_row()], 10.0, 0.0)
        self.assertGreater(breakdown.total_individual_risk_per_year, 0.0)
        self.assertEqual(len(breakdown.scenario_contributions), 1)
        self.assertEqual(breakdown.scenario_contributions[0]["name"], "Immediate ignition jet fire")

    def test_a_point_outside_every_hazard_radius_is_zero_with_no_contributors(self):
        breakdown = compute_risk_point_breakdown([_scenario_row()], 1000.0, 1000.0)
        self.assertEqual(breakdown.total_individual_risk_per_year, 0.0)
        self.assertEqual(breakdown.scenario_contributions, ())
        self.assertEqual(breakdown.calculation_refs, ())

    def test_contribution_fractions_sum_to_one_across_two_contributing_scenarios(self):
        rows = [
            _scenario_row(scenario_name="A", frequency_record_id="ref-a", scenario_frequency_per_year=2.0e-6),
            _scenario_row(scenario_name="B", frequency_record_id="ref-b", scenario_frequency_per_year=1.0e-6),
        ]
        breakdown = compute_risk_point_breakdown(rows, 10.0, 0.0)
        total_fraction = sum(entry["fraction"] for entry in breakdown.scenario_contributions)
        self.assertAlmostEqual(total_fraction, 1.0)

    def test_scenario_contributions_are_sorted_highest_first(self):
        rows = [
            _scenario_row(scenario_name="Small", frequency_record_id="ref-small", scenario_frequency_per_year=1.0e-7),
            _scenario_row(scenario_name="Large", frequency_record_id="ref-large", scenario_frequency_per_year=5.0e-6),
        ]
        breakdown = compute_risk_point_breakdown(rows, 10.0, 0.0)
        names = [entry["name"] for entry in breakdown.scenario_contributions]
        self.assertEqual(names, ["Large", "Small"])

    def test_hazard_and_equipment_and_weather_contributions_are_grouped_and_labelled(self):
        rows = [
            _scenario_row(
                scenario_name="Jet fire A", frequency_record_id="ref-a", system_name="System A",
                weather_case_name="Case 1", consequence_results={"jet_fire": {"radius_m": 100.0}},
            ),
            _scenario_row(
                scenario_name="Explosion B", frequency_record_id="ref-b", system_name="System B",
                weather_case_name="Case 2", consequence_results={"explosion": {"radius_m": 100.0}},
            ),
        ]
        breakdown = compute_risk_point_breakdown(rows, 10.0, 0.0)
        hazard_names = {entry["name"] for entry in breakdown.hazard_contributions}
        equipment_names = {entry["name"] for entry in breakdown.equipment_contributions}
        weather_names = {entry["name"] for entry in breakdown.weather_contributions}
        self.assertEqual(hazard_names, {"jet_fire", "explosion"})
        self.assertEqual(equipment_names, {"System A", "System B"})
        self.assertEqual(weather_names, {"Case 1", "Case 2"})

    def test_calculation_refs_trace_back_to_the_contributing_rows(self):
        breakdown = compute_risk_point_breakdown([_scenario_row(frequency_record_id="manual-1524-50to150")], 10.0, 0.0)
        self.assertEqual(breakdown.calculation_refs, ("manual-1524-50to150",))

    def test_missing_source_location_defaults_to_origin_rather_than_raising(self):
        row = _scenario_row()
        del row["source_location"]
        breakdown = compute_risk_point_breakdown([row], 10.0, 0.0)
        self.assertGreater(breakdown.total_individual_risk_per_year, 0.0)


if __name__ == "__main__":
    unittest.main()
