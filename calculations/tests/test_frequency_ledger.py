"""Tests for consequence/frequency_ledger.py (Integrated QRA programme,
Phase 3). The qra_scenario_row_to_frequency_ledger() tests use a
scenario_row shape copied field-for-field from qra_module.py's real
scenario-row assembly (confirmed by reading execute() directly before
writing this test), not an invented shape.
"""
from __future__ import annotations

import unittest
from dataclasses import dataclass

from app.calculations.consequence.frequency_ledger import (
    FrequencyFactor,
    FrequencyLedger,
    check_branch_group_probabilities,
    qra_scenario_row_to_frequency_ledger,
    reconcile_ledger,
)


class FrequencyFactorTests(unittest.TestCase):
    def test_negative_value_raises(self):
        with self.assertRaises(ValueError):
            FrequencyFactor(name="x", value=-0.1)

    def test_to_dict_shape(self):
        factor = FrequencyFactor(name="ignition_outcome: Immediate ignition", value=0.3, source_ref="REF-1", branch_group="ignition_outcome", notes="n")
        self.assertEqual(
            factor.to_dict(),
            {"name": "ignition_outcome: Immediate ignition", "value": 0.3, "sourceRef": "REF-1", "branchGroup": "ignition_outcome", "notes": "n"},
        )


class FrequencyLedgerTests(unittest.TestCase):
    def test_negative_base_frequency_raises(self):
        with self.assertRaises(ValueError):
            FrequencyLedger(ledger_id="l1", release_case_id="r1", base_frequency_per_year=-1.0, factors=(), outcome_frequency_per_year=0.0, formula="f")

    def test_negative_outcome_frequency_raises(self):
        with self.assertRaises(ValueError):
            FrequencyLedger(ledger_id="l1", release_case_id="r1", base_frequency_per_year=1.0, factors=(), outcome_frequency_per_year=-1.0, formula="f")

    def test_to_dict_shape(self):
        ledger = FrequencyLedger(
            ledger_id="l1", release_case_id="r1", base_frequency_per_year=1.0e-3,
            factors=(FrequencyFactor(name="a", value=0.5),), outcome_frequency_per_year=5.0e-4, formula="f",
            warnings=("w1",),
        )
        as_dict = ledger.to_dict()
        self.assertEqual(as_dict["ledgerId"], "l1")
        self.assertEqual(as_dict["baseFrequencyPerYear"], 1.0e-3)
        self.assertEqual(as_dict["outcomeFrequencyPerYear"], 5.0e-4)
        self.assertEqual(as_dict["warnings"], ["w1"])
        self.assertEqual(len(as_dict["factors"]), 1)


class ReconcileLedgerTests(unittest.TestCase):
    def test_a_correctly_multiplying_ledger_reconciles_with_no_warnings(self):
        ledger = FrequencyLedger(
            ledger_id="l1", release_case_id="r1", base_frequency_per_year=1.0e-3,
            factors=(FrequencyFactor(name="a", value=0.5), FrequencyFactor(name="b", value=0.2)),
            outcome_frequency_per_year=1.0e-3 * 0.5 * 0.2, formula="f",
        )
        self.assertEqual(reconcile_ledger(ledger), [])

    def test_a_mismatched_ledger_produces_a_warning(self):
        ledger = FrequencyLedger(
            ledger_id="l1", release_case_id="r1", base_frequency_per_year=1.0e-3,
            factors=(FrequencyFactor(name="a", value=0.5),),
            outcome_frequency_per_year=999.0,  # deliberately wrong
            formula="f",
        )
        warnings = reconcile_ledger(ledger)
        self.assertEqual(len(warnings), 1)
        self.assertIn("does not reconcile", warnings[0])

    def test_zero_outcome_with_zero_product_reconciles(self):
        ledger = FrequencyLedger(
            ledger_id="l1", release_case_id="r1", base_frequency_per_year=0.0,
            factors=(FrequencyFactor(name="a", value=0.5),), outcome_frequency_per_year=0.0, formula="f",
        )
        self.assertEqual(reconcile_ledger(ledger), [])


def _real_shaped_qra_scenario_row(**overrides) -> dict:
    # Field-for-field copy of qra_module.py's real scenario_row shape
    # (only the fields the adapter reads).
    row = {
        "scenario_name": "Immediate ignition jet fire",
        "system_name": "Separator Train A",
        "hole_size_class": "10–50 mm",
        "frequency_record_id": "pipe-1524-10to50",
        "leak_frequency_per_year": 1.0e-3,
        "event_tree_probability_product": 0.3 * 0.85 * 0.1,
        "weather_probability": 0.45,
        "wind_direction_probability": 0.25,
        "weather_multiplier": 0.45 * 0.25,
        "branch_trace": [
            {"tree_name": "Flammable gas release", "branch_group": "ignition_outcome", "branch_name": "Immediate ignition", "probability": 0.3, "source_ref": "REF-HSE-FRED"},
            {"tree_name": "Flammable gas release", "branch_group": "detection", "branch_name": "Detected", "probability": 0.85, "source_ref": "REF-HSE-FRED"},
            {"tree_name": "Flammable gas release", "branch_group": "isolation", "branch_name": "Isolation failure", "probability": 0.1, "source_ref": "REF-HSE-FRED"},
        ],
        "frequency_conditioning_trace": [
            {"tree_name": "Flammable gas release", "branch_group": "weather", "branch_name": "Neutral baseline", "probability": 0.45, "source_ref": "weather_set"},
            {"tree_name": "Flammable gas release", "branch_group": "wind_direction", "branch_name": "selected sector", "probability": 0.25, "source_ref": "scenario_definition"},
            {"tree_name": "Flammable gas release", "branch_group": "occupancy", "branch_name": "occupancy factor applied to exposure and PLL only", "probability": 0.35, "source_ref": "scenario_definition"},
        ],
    }
    row["physical_scenario_frequency_per_year"] = row["leak_frequency_per_year"] * row["event_tree_probability_product"]
    row["weather_conditioned_frequency_per_year"] = row["physical_scenario_frequency_per_year"] * row["weather_multiplier"]
    row["scenario_frequency_per_year"] = row["weather_conditioned_frequency_per_year"]
    row.update(overrides)
    return row


class QraScenarioRowAdapterTests(unittest.TestCase):
    def test_base_and_outcome_frequency_match_the_scenario_row_exactly(self):
        row = _real_shaped_qra_scenario_row()
        ledger = qra_scenario_row_to_frequency_ledger(row)
        self.assertEqual(ledger.base_frequency_per_year, row["leak_frequency_per_year"])
        self.assertEqual(ledger.outcome_frequency_per_year, row["scenario_frequency_per_year"])

    def test_occupancy_is_excluded_from_factors_but_surfaced_as_a_warning(self):
        row = _real_shaped_qra_scenario_row()
        ledger = qra_scenario_row_to_frequency_ledger(row)
        factor_groups = [f.branch_group for f in ledger.factors]
        self.assertNotIn("occupancy", factor_groups)
        self.assertTrue(any("occupancy_factor" in w for w in ledger.warnings))

    def test_branch_trace_and_weather_wind_entries_are_included_as_factors(self):
        row = _real_shaped_qra_scenario_row()
        ledger = qra_scenario_row_to_frequency_ledger(row)
        # 3 branch_trace entries + weather + wind_direction (occupancy excluded) = 5
        self.assertEqual(len(ledger.factors), 5)

    def test_a_real_shaped_row_reconciles_with_no_arithmetic_warnings(self):
        row = _real_shaped_qra_scenario_row()
        ledger = qra_scenario_row_to_frequency_ledger(row)
        arithmetic_warnings = [w for w in ledger.warnings if "does not reconcile" in w]
        self.assertEqual(arithmetic_warnings, [])

    def test_a_genuinely_inconsistent_row_produces_a_reconciliation_warning(self):
        row = _real_shaped_qra_scenario_row(scenario_frequency_per_year=999.0)
        ledger = qra_scenario_row_to_frequency_ledger(row)
        self.assertTrue(any("does not reconcile" in w for w in ledger.warnings))


@dataclass
class _FakeBranch:
    tree_name: str
    branch_group: str
    probability: float


class CheckBranchGroupProbabilitiesTests(unittest.TestCase):
    def test_a_group_summing_to_one_produces_no_warnings(self):
        branches = [
            _FakeBranch("T1", "ignition_outcome", 0.3),
            _FakeBranch("T1", "ignition_outcome", 0.5),
            _FakeBranch("T1", "ignition_outcome", 0.2),
        ]
        self.assertEqual(check_branch_group_probabilities(branches), [])

    def test_a_group_not_summing_to_one_produces_a_warning(self):
        branches = [
            _FakeBranch("T1", "ignition_outcome", 0.3),
            _FakeBranch("T1", "ignition_outcome", 0.3),
        ]
        warnings = check_branch_group_probabilities(branches)
        self.assertEqual(len(warnings), 1)
        self.assertIn("ignition_outcome", warnings[0])

    def test_different_trees_and_groups_are_reconciled_independently(self):
        branches = [
            _FakeBranch("T1", "ignition_outcome", 1.0),
            _FakeBranch("T2", "ignition_outcome", 0.5),  # only this one is short
        ]
        warnings = check_branch_group_probabilities(branches)
        self.assertEqual(len(warnings), 1)
        self.assertIn("T2", warnings[0])


if __name__ == "__main__":
    unittest.main()
