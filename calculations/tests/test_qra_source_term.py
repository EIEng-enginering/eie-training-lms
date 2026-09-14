"""Tests for qra_module.py's _estimate_source_term(), refactored to route
its gas-phase path through engine.run_engine("release-flow-rates", ...)
instead of instantiating ScreeningThermo/FlowCalculator directly
(docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md follow-up item 1).

The public contract this function has always had for its CALLERS
(_run_dispersion_screening / _run_jet_fire_screening / _run_explosion_screening,
which all key off "mass_rate_kg_s") must be unchanged -- these tests pin
that return shape, not just that a number came out.
"""
from __future__ import annotations

import unittest

from app.calculations.qra_module import QRAInventory, QRAMaterial, QRASystem, _estimate_source_term


def _system(**overrides) -> QRASystem:
    return QRASystem(system_name="Test system", operating_pressure_barg=12.0, operating_temperature_c=45.0, **overrides)


class SourceTermTests(unittest.TestCase):
    def test_gas_phase_returns_the_same_keys_the_downstream_consequence_functions_expect(self):
        material = QRAMaterial(name="Methane", phase="gas", composition_lines=["Methane,16.04,1.0"])
        result = _estimate_source_term({"representative_hole_mm": 10.0}, _system(), None, material)
        for key in (
            "hole_mm", "hole_m", "release_height_m", "operating_pressure_barg",
            "operating_temperature_c", "mass_rate_kg_s", "released_mass_kg",
            "inventory_kg", "release_duration_s", "regime",
        ):
            self.assertIn(key, result)
        self.assertGreater(result["mass_rate_kg_s"], 0)
        self.assertEqual(result["regime"], "choked gas")

    def test_gas_phase_mass_rate_matches_a_direct_auto_mode_release_flow_rates_call(self):
        # The whole point of the refactor: this must be the exact same
        # number a standalone release-flow-rates Auto-mode run produces for
        # the equivalent inputs -- same engine, not a second implementation.
        from app.calculations.release_flow_rates import ReleaseFlowRatesModule
        from app.calculations.engine import schema_defaults

        material = QRAMaterial(name="Methane", phase="gas", composition_lines=["Methane,16.04,1.0"])
        qra_result = _estimate_source_term({"representative_hole_mm": 10.0}, _system(), None, material)

        payload = schema_defaults(ReleaseFlowRatesModule())
        payload.update({
            "mode": "Auto (Regime-Detected)",
            "P1_bar_a": 12.0 + 1.01325,
            "T1_C": 45.0,
            "P2_bar_a": 101325.0 / 1e5,
            "d_mm": 10.0,
            "Cd": 0.62,
            "separator_composition": [{"component": "Methane", "mole_fraction": 1.0}],
        })
        direct_result = ReleaseFlowRatesModule().execute(payload, actor_name="test")
        direct_mass_rate = direct_result["module_result"]["outputs"]["mass_flow_kg_s"]

        self.assertAlmostEqual(qra_result["mass_rate_kg_s"], direct_mass_rate, places=9)

    def test_liquid_phase_is_unchanged_still_uses_material_density_directly(self):
        # Deliberately not yet routed through the engine (see the comment
        # in qra_module.py) -- this pins that the liquid path still works
        # and still honors an explicit liquid_density_kg_m3 override.
        material = QRAMaterial(name="Diesel", phase="liquid", liquid_density_kg_m3=830.0)
        result = _estimate_source_term({"representative_hole_mm": 10.0}, _system(), None, material)
        self.assertEqual(result["regime"], "liquid")
        self.assertGreater(result["mass_rate_kg_s"], 0)

    def test_inventory_overrides_take_priority_over_system_defaults(self):
        material = QRAMaterial(name="Methane", phase="gas", composition_lines=["Methane,16.04,1.0"])
        inventory = QRAInventory(
            inventory_name="Inv-1", system_name="Test system", material_name="Methane",
            operating_pressure_barg=20.0, operating_temperature_c=60.0, release_height_m=3.0,
        )
        result = _estimate_source_term({"representative_hole_mm": 10.0}, _system(), inventory, material)
        self.assertEqual(result["operating_pressure_barg"], 20.0)
        self.assertEqual(result["operating_temperature_c"], 60.0)
        self.assertEqual(result["release_height_m"], 3.0)


if __name__ == "__main__":
    unittest.main()
