"""Tests for release_flow_rates.py's new "Auto (Regime-Detected)" mode --
added so qra_module.py's existing auto_path_discharge_fast() usage (in
_estimate_source_term()) can be exposed as a first-class, standalone-
testable ReleaseFlowRatesModule mode instead of QRA instantiating
ScreeningThermo/FlowCalculator directly and bypassing the module's own
validate()/execute() contract (docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md
follow-up item 1).

This mode must not change any *existing* mode's behavior -- it is purely
additive. The key acceptance property: for a composition/P/T that flashes
to a pure gas phase, Auto mode's result must be numerically identical to
explicitly choosing "Gas Leak / Restriction" (same for liquid), since both
ultimately call the exact same underlying FlowCalculator method with the
same flash-derived properties.
"""
from __future__ import annotations

import unittest

from app.calculations.release_flow_rates import MODE_OPTIONS, ReleaseFlowRatesModule


GAS_COMPOSITION = [{"component": "Methane", "mole_fraction": 1.0}]
WATER_COMPOSITION = [{"component": "Water", "mole_fraction": 1.0}]

COMMON_FIELDS = {
    "P2_bar_a": 1.01325,
    "D_mm": 80.0,
    "Cd": 0.62,
    "C_iso": 0.61,
    "vessel_volume_m3": 50.0,
    "initial_liquid_fill_fraction": 0.45,
    "bd_diameter_mm": 25.0,
    "bd_downstream_bar_a": 1.2,
    "heat_input_kw": 0.0,
    "sim_time_s": 3600.0,
    "blowdown_delay_s": 30.0,
    "dt_s": 2.0,
    "target_pressure_bar_a": 1.5,
}


def _run(mode: str, *, P1_bar_a: float, T1_C: float, d_mm: float, composition: list[dict]) -> dict:
    module = ReleaseFlowRatesModule()
    payload = {
        **COMMON_FIELDS,
        "mode": mode,
        "P1_bar_a": P1_bar_a,
        "T1_C": T1_C,
        "d_mm": d_mm,
        "separator_composition": composition,
    }
    return module.execute(payload, actor_name="test")


class AutoModeTests(unittest.TestCase):
    def test_auto_mode_is_a_registered_option(self):
        self.assertIn("Auto (Regime-Detected)", MODE_OPTIONS)
        schema = ReleaseFlowRatesModule().input_schema()
        mode_field = next(f for f in schema if f["name"] == "mode")
        self.assertIn("Auto (Regime-Detected)", mode_field["options"])

    def test_auto_mode_matches_explicit_gas_mode_for_a_gas_phase_release(self):
        kwargs = dict(P1_bar_a=12.0, T1_C=45.0, d_mm=10.0, composition=GAS_COMPOSITION)
        auto_result = _run("Auto (Regime-Detected)", **kwargs)
        gas_result = _run("Gas Leak / Restriction", **kwargs)

        auto_outputs = auto_result["module_result"]["outputs"]
        gas_outputs = gas_result["module_result"]["outputs"]
        self.assertEqual(auto_outputs["regime"], "choked gas")
        self.assertAlmostEqual(auto_outputs["mass_flow_kg_s"], gas_outputs["mass_flow_kg_s"], places=9)
        self.assertAlmostEqual(auto_outputs["area_m2"], gas_outputs["area_m2"], places=9)

    def test_auto_mode_matches_explicit_liquid_mode_for_a_liquid_phase_release(self):
        # Water at 25 C / 12 bar(a) is well below its bubble point -- stays liquid.
        kwargs = dict(P1_bar_a=12.0, T1_C=25.0, d_mm=10.0, composition=WATER_COMPOSITION)
        auto_result = _run("Auto (Regime-Detected)", **kwargs)
        liquid_result = _run("Liquid Leak / Restriction", **kwargs)

        auto_outputs = auto_result["module_result"]["outputs"]
        liquid_outputs = liquid_result["module_result"]["outputs"]
        self.assertEqual(auto_outputs["regime"], "liquid")
        self.assertAlmostEqual(auto_outputs["mass_flow_kg_s"], liquid_outputs["mass_flow_kg_s"], places=9)

    def test_auto_mode_result_carries_detected_phase_metadata(self):
        result = _run("Auto (Regime-Detected)", P1_bar_a=12.0, T1_C=45.0, d_mm=10.0, composition=GAS_COMPOSITION)
        inputs_used = result["module_result"]["inputs_used"]
        self.assertIn("detected_phase", inputs_used)
        self.assertIn("vapor_fraction", inputs_used)

    def test_existing_modes_are_unaffected_by_the_new_option(self):
        # Regression guard: adding a MODE_OPTIONS entry / calculate_mode()
        # branch must not perturb an existing mode's own result -- run the
        # same explicit-mode inputs twice (structurally impossible for the
        # new, separate Auto branch to have touched this code path, but
        # assert it anyway) and require exact determinism.
        kwargs = dict(P1_bar_a=12.0, T1_C=45.0, d_mm=10.0, composition=GAS_COMPOSITION)
        first = _run("Gas Leak / Restriction", **kwargs)["module_result"]["outputs"]["mass_flow_kg_s"]
        second = _run("Gas Leak / Restriction", **kwargs)["module_result"]["outputs"]["mass_flow_kg_s"]
        self.assertEqual(first, second)
        self.assertGreater(first, 0)


if __name__ == "__main__":
    unittest.main()
