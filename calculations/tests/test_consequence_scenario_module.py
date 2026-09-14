"""Tests for the Phase 1 consequence orchestrator
(app/calculations/consequence_scenario_module.py). This is the acceptance
test named in the development prompt section 34: standalone and
integrated modes must call the same authoritative engine. Run from the
calculations/ directory: `python -m unittest discover -s tests`.
"""
from __future__ import annotations

import unittest

from app.calculations.consequence_scenario_module import ConsequenceScenarioModule
from app.calculations.engine import schema_defaults
from app.calculations.gas_dispersion_screening import GasDispersionScreeningModule
from app.calculations.jet_fire_radiation import JetFireRadiationModule
from app.calculations.release_flow_rates import ReleaseFlowRatesModule


def _base_scenario(**overrides) -> dict:
    scenario = {
        "scenario_identity": {"title": "Test scenario", "description": "", "case_reference": "T-1"},
        "release": {
            "mode": "Gas Leak / Restriction",
            "P1_bar_a": 12.0,
            "T1_C": 45.0,
            "d_mm": 10.0,
        },
        "meteorology": {"wind_speed_m_s": 5.0, "stability_class": "D"},
        "dispersion_overrides": {},
        "jet_fire_overrides": {},
        "calculation_settings": {"run_dispersion": True, "run_jet_fire": True},
    }
    scenario.update(overrides)
    return scenario


class ConsequenceScenarioModuleTests(unittest.TestCase):
    def test_full_chain_completes_and_uses_the_same_engine_standalone_would(self):
        module = ConsequenceScenarioModule()
        result = module.execute(_base_scenario(), actor_name="test")

        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["release"]["status"], "COMPLETE")
        self.assertEqual(nodes["dispersion"]["status"], "COMPLETE")
        self.assertEqual(nodes["jetFire"]["status"], "COMPLETE")

        # The release node's module/version match exactly what a standalone
        # run of that module reports -- same authoritative engine, not a
        # second implementation (development prompt section 34).
        self.assertEqual(nodes["release"]["result"]["moduleKey"], ReleaseFlowRatesModule().key)
        self.assertEqual(nodes["release"]["result"]["moduleVersion"], ReleaseFlowRatesModule().version)
        self.assertEqual(nodes["dispersion"]["result"]["moduleKey"], GasDispersionScreeningModule().key)
        self.assertEqual(nodes["jetFire"]["result"]["moduleKey"], JetFireRadiationModule().key)

        # Not-implemented outcome types are reported explicitly, never omitted.
        not_implemented = {n["nodeId"] for n in result["nodes"] if n["status"] == "NOT_IMPLEMENTED"}
        self.assertIn("poolFire", not_implemented)
        self.assertIn("vce", not_implemented)

    def test_mass_flow_is_actually_threaded_through_with_provenance(self):
        module = ConsequenceScenarioModule()
        result = module.execute(_base_scenario(), actor_name="test")
        nodes = {n["nodeId"]: n for n in result["nodes"]}

        release_mass_flow = nodes["release"]["result"]["outputs"]["module_result"]["outputs"]["mass_flow_kg_s"]
        self.assertGreater(release_mass_flow, 0)

        dispersion_inputs = nodes["dispersion"]["result"]["inputs"]
        self.assertAlmostEqual(dispersion_inputs["mass_rate_kg_s"], release_mass_flow)
        dispersion_provenance = nodes["dispersion"]["result"]["provenance"]["mass_rate_kg_s"]
        self.assertEqual(dispersion_provenance["type"], "CALCULATED")
        self.assertEqual(dispersion_provenance["module"], "release-flow-rates")

        jet_fire_inputs = nodes["jetFire"]["result"]["inputs"]
        self.assertAlmostEqual(jet_fire_inputs["mass_flow_kg_s"], release_mass_flow)
        self.assertEqual(jet_fire_inputs["mass_flow_source"], "entered_mass_flow")

    def test_meteorology_is_shared_across_dispersion_and_jet_fire(self):
        module = ConsequenceScenarioModule()
        result = module.execute(_base_scenario(meteorology={"wind_speed_m_s": 8.25, "stability_class": "F"}), actor_name="test")
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["dispersion"]["result"]["inputs"]["wind_speed_m_s"], 8.25)
        self.assertEqual(nodes["dispersion"]["result"]["inputs"]["stability_class"], "F")
        self.assertEqual(nodes["jetFire"]["result"]["inputs"]["wind_speed_m_s"], 8.25)

    def test_override_preserves_calculated_value_in_provenance(self):
        module = ConsequenceScenarioModule()
        result = module.execute(
            _base_scenario(dispersion_overrides={"mass_rate_kg_s": 2.5, "mass_rate_kg_s_override_reason": "engineer judgement"}),
            actor_name="test",
        )
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["dispersion"]["result"]["inputs"]["mass_rate_kg_s"], 2.5)
        provenance = nodes["dispersion"]["result"]["provenance"]["mass_rate_kg_s"]
        self.assertEqual(provenance["type"], "ASSUMED_USER_APPROVED")
        self.assertEqual(provenance["overrideValue"], 2.5)
        self.assertEqual(provenance["overrideReason"], "engineer judgement")
        self.assertGreater(provenance["calculatedValue"], 0)
        self.assertNotEqual(provenance["calculatedValue"], 2.5)
        self.assertEqual(provenance["supersedes"]["type"], "CALCULATED")

    def test_a_failed_release_blocks_both_downstream_nodes_but_does_not_raise(self):
        module = ConsequenceScenarioModule()
        # d_mm negative is nonsensical and should fail release-flow-rates'
        # own physics/validate() path -- confirms one failed node doesn't
        # corrupt the whole scenario (development prompt section 28).
        result = module.execute(_base_scenario(release={"mode": "Gas Leak / Restriction", "d_mm": -5.0}), actor_name="test")
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["release"]["status"], "FAILED")
        self.assertEqual(nodes["dispersion"]["status"], "BLOCKED")
        self.assertEqual(nodes["jetFire"]["status"], "BLOCKED")
        self.assertIn("error", nodes["release"])

    def test_disabling_a_node_reports_not_applicable_not_silently_skipped(self):
        module = ConsequenceScenarioModule()
        result = module.execute(
            _base_scenario(calculation_settings={"run_dispersion": False, "run_jet_fire": True}),
            actor_name="test",
        )
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["dispersion"]["status"], "NOT_APPLICABLE")
        self.assertEqual(nodes["jetFire"]["status"], "COMPLETE")

    def test_vessel_blowdown_mode_blocks_downstream_with_a_clear_reason_not_a_crash(self):
        module = ConsequenceScenarioModule()
        result = module.execute(_base_scenario(release={"mode": "Vessel Blowdown"}), actor_name="test")
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["release"]["status"], "COMPLETE")
        self.assertEqual(nodes["dispersion"]["status"], "BLOCKED")
        self.assertIn("mass_flow_kg_s", nodes["dispersion"]["reason"])

    def test_registered_in_module_registry_and_schema_is_well_formed(self):
        module = ConsequenceScenarioModule()
        self.assertEqual(module.key, "consequence-scenario")
        schema = module.input_schema()
        names = {f["name"] for f in schema}
        self.assertEqual(names, {"scenario_identity", "release", "meteorology", "dispersion_overrides", "jet_fire_overrides", "calculation_settings"})
        # every declared field's default must itself pass schema_defaults()
        # extraction without raising -- guards against a typo breaking the
        # module.py's own default-payload construction.
        defaults = schema_defaults(module)
        self.assertIn("release", defaults)
        self.assertIn("meteorology", defaults)


if __name__ == "__main__":
    unittest.main()
