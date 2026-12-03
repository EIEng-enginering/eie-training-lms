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
        # _base_scenario() is a gas-phase release -- poolFire is
        # implemented but doesn't apply to this scenario.
        self.assertEqual(nodes["poolFire"]["status"], "NOT_APPLICABLE")

        # The release node's module/version match exactly what a standalone
        # run of that module reports -- same authoritative engine, not a
        # second implementation (development prompt section 34).
        self.assertEqual(nodes["release"]["result"]["moduleKey"], ReleaseFlowRatesModule().key)
        self.assertEqual(nodes["release"]["result"]["moduleVersion"], ReleaseFlowRatesModule().version)
        self.assertEqual(nodes["dispersion"]["result"]["moduleKey"], GasDispersionScreeningModule().key)
        self.assertEqual(nodes["jetFire"]["result"]["moduleKey"], JetFireRadiationModule().key)

        # Not-implemented outcome types are reported explicitly, never omitted.
        not_implemented = {n["nodeId"] for n in result["nodes"] if n["status"] == "NOT_IMPLEMENTED"}
        self.assertIn("vce", not_implemented)
        self.assertNotIn("poolFire", not_implemented)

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
        self.assertEqual(names, {"scenario_identity", "release", "meteorology", "dispersion_overrides", "jet_fire_overrides", "pool_overrides", "calculation_settings"})
        # every declared field's default must itself pass schema_defaults()
        # extraction without raising -- guards against a typo breaking the
        # module.py's own default-payload construction.
        defaults = schema_defaults(module)
        self.assertIn("release", defaults)
        self.assertIn("meteorology", defaults)

    def test_release_field_defaults_to_auto_regime_detected(self):
        # docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md follow-up item 6:
        # the scenario's release phase should be detected rather than
        # assumed by default, matching what qra_module.py and
        # fire_explosion_study_module.py already do via
        # consequence/screening_kernels.py.
        defaults = schema_defaults(ConsequenceScenarioModule())
        self.assertEqual(defaults["release"]["mode"], "Auto (Regime-Detected)")

    def test_default_release_mode_completes_end_to_end_for_a_gas_phase_composition(self):
        # Uses the orchestrator's own field default untouched (no explicit
        # mode override) with a pure-gas composition/P/T (release-flow-
        # rates' own schema default composition is a heavier multi-
        # component mix that partly condenses at its own default P/T --
        # not what this test is checking) -- Auto mode must detect a gas
        # regime and the chain must complete exactly as it did when "Gas
        # Leak / Restriction" was the hardcoded default.
        module = ConsequenceScenarioModule()
        release = dict(schema_defaults(ConsequenceScenarioModule())["release"])
        release.update({
            "P1_bar_a": 12.0,
            "T1_C": 45.0,
            "d_mm": 10.0,
            "separator_composition": [{"component": "Methane", "mole_fraction": 1.0}],
        })
        result = module.execute(_base_scenario(release=release), actor_name="test")
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["release"]["status"], "COMPLETE")
        self.assertEqual(nodes["dispersion"]["status"], "COMPLETE")
        self.assertEqual(nodes["jetFire"]["status"], "COMPLETE")
        regime = nodes["release"]["result"]["outputs"]["module_result"]["outputs"]["regime"]
        self.assertIn(regime, ("choked gas", "subcritical gas"))

    def test_default_release_mode_auto_detects_a_liquid_phase_composition(self):
        # The actual point of this default: a scenario with a liquid-phase
        # composition/P/T gets correctly routed to the liquid discharge
        # equation WITHOUT the caller having to already know to set
        # mode="Liquid Leak / Restriction" -- water at 25 C / 12 bar(a) is
        # well below its bubble point (same fixture as
        # test_release_flow_rates_auto_mode.py's liquid-phase case).
        module = ConsequenceScenarioModule()
        release = dict(schema_defaults(ConsequenceScenarioModule())["release"])
        release.update({
            "P1_bar_a": 12.0,
            "T1_C": 25.0,
            "d_mm": 10.0,
            "separator_composition": [{"component": "Water", "mole_fraction": 1.0}],
        })
        result = module.execute(_base_scenario(release=release), actor_name="test")
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["release"]["status"], "COMPLETE")
        release_outputs = nodes["release"]["result"]["outputs"]["module_result"]["outputs"]
        self.assertEqual(release_outputs["regime"], "liquid")
        self.assertGreater(release_outputs["mass_flow_kg_s"], 0)

    def test_vessel_blowdown_override_still_blocks_downstream_after_the_default_change(self):
        # Regression guard: an explicit Vessel Blowdown override must still
        # behave exactly as before -- the new default only changes what
        # happens when a scenario does NOT override mode.
        module = ConsequenceScenarioModule()
        result = module.execute(_base_scenario(release={"mode": "Vessel Blowdown"}), actor_name="test")
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["release"]["status"], "COMPLETE")
        self.assertEqual(nodes["dispersion"]["status"], "BLOCKED")
        self.assertEqual(nodes["poolFire"]["status"], "BLOCKED")


def _liquid_scenario(**overrides) -> dict:
    # Water at 25 C / 12 bar(a) is well below its bubble point -- stays
    # liquid (same fixture as test_release_flow_rates_auto_mode.py's
    # liquid-phase case).
    scenario = _base_scenario(
        release={
            "mode": "Liquid Leak / Restriction",
            "P1_bar_a": 12.0,
            "T1_C": 25.0,
            "d_mm": 10.0,
            "separator_composition": [{"component": "Water", "mole_fraction": 1.0}],
        },
    )
    scenario.update(overrides)
    return scenario


class PoolFireNodeTests(unittest.TestCase):
    """docs/consequence/POOL_FORMATION_MODEL_SCOPE.md's implemented
    release-flow-rates -> pool-fire-thermal-radiation edge
    (KNOWN_LIMITATIONS_AND_TODOS.md follow-up item 3)."""

    def test_gas_phase_release_reports_pool_fire_not_applicable(self):
        module = ConsequenceScenarioModule()
        result = module.execute(_base_scenario(), actor_name="test")
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["poolFire"]["status"], "NOT_APPLICABLE")
        self.assertIn("liquid", nodes["poolFire"]["reason"].lower())

    def test_liquid_release_with_no_pool_overrides_reports_not_applicable_not_an_error(self):
        # No confinement_mode configured -- must not raise a validation
        # error (there's no sensible default to fall back on), and must
        # not silently skip the node either.
        module = ConsequenceScenarioModule()
        result = module.execute(_liquid_scenario(), actor_name="test")
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["release"]["status"], "COMPLETE")
        self.assertEqual(nodes["poolFire"]["status"], "NOT_APPLICABLE")
        self.assertIn("confinement_mode", nodes["poolFire"]["reason"])

    def test_liquid_release_bunded_mode_completes_with_the_bund_footprint_as_pool_area(self):
        module = ConsequenceScenarioModule()
        result = module.execute(
            _liquid_scenario(pool_overrides={"confinement_mode": "bunded", "bund_area_m2": 25.0, "bund_wall_height_m": 0.5}),
            actor_name="test",
        )
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["poolFire"]["status"], "COMPLETE")
        # pool-fire-thermal-radiation is a non-standard-envelope module (no
        # module_result wrapper -- docs/consequence/EXISTING_MODULE_AUDIT.md)
        # so its outputs sit directly under "outputs", not
        # "outputs.module_result.outputs" like the other two edges.
        pool_fire_outputs = nodes["poolFire"]["result"]["outputs"]
        self.assertAlmostEqual(pool_fire_outputs["pool_area_m2"], 25.0)
        self.assertEqual(nodes["poolFire"]["result"]["moduleKey"], "pool-fire-thermal-radiation")

    def test_liquid_release_unconfined_mode_completes_with_a_mass_balance_pool_area(self):
        module = ConsequenceScenarioModule()
        result = module.execute(
            _liquid_scenario(pool_overrides={"confinement_mode": "unconfined", "unconfined_depth_m": 0.01}),
            actor_name="test",
        )
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["poolFire"]["status"], "COMPLETE")
        provenance = nodes["poolFire"]["result"]["provenance"]["pool_area_m2"]
        self.assertEqual(provenance["type"], "CALCULATED")
        # Same "module" convention as dispersion/jetFire's provenance --
        # records the upstream node's module, not the kernel that did the
        # derivation (that's named in outputPath instead).
        self.assertEqual(provenance["module"], "release-flow-rates")
        self.assertIn("estimate_pool_formation", provenance["outputPath"])

    def test_pool_area_m2_override_preserves_the_calculated_value_in_provenance(self):
        # docs/consequence/POOL_FORMATION_MODEL_SCOPE.md gap fix: pool_area_m2
        # must support the same override-with-preserved-provenance pattern
        # as mass_rate_kg_s/mass_flow_kg_s (development prompt section 25 --
        # never erase the original calculation).
        module = ConsequenceScenarioModule()
        result = module.execute(
            _liquid_scenario(
                pool_overrides={
                    "confinement_mode": "unconfined", "unconfined_depth_m": 0.01,
                    "pool_area_m2": 12.5, "pool_area_m2_override_reason": "measured spill footprint on site",
                },
            ),
            actor_name="test",
        )
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["poolFire"]["status"], "COMPLETE")
        self.assertEqual(nodes["poolFire"]["result"]["inputs"]["pool_area_m2"], 12.5)
        provenance = nodes["poolFire"]["result"]["provenance"]["pool_area_m2"]
        self.assertEqual(provenance["type"], "ASSUMED_USER_APPROVED")
        self.assertEqual(provenance["overrideValue"], 12.5)
        self.assertEqual(provenance["overrideReason"], "measured spill footprint on site")
        self.assertGreater(provenance["calculatedValue"], 0)
        self.assertNotEqual(provenance["calculatedValue"], 12.5)

    def test_bunded_mode_missing_bund_area_fails_the_node_not_the_whole_scenario(self):
        module = ConsequenceScenarioModule()
        result = module.execute(
            _liquid_scenario(pool_overrides={"confinement_mode": "bunded"}),
            actor_name="test",
        )
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["release"]["status"], "COMPLETE")
        self.assertEqual(nodes["poolFire"]["status"], "FAILED")
        self.assertIn("bund_area_m2", nodes["poolFire"]["error"]["message"])
        # A failed poolFire node must not corrupt dispersion/jetFire.
        self.assertIn(nodes["dispersion"]["status"], ("COMPLETE", "NOT_APPLICABLE"))

    def test_disabling_pool_fire_via_calculation_settings_reports_not_applicable(self):
        module = ConsequenceScenarioModule()
        result = module.execute(
            _liquid_scenario(
                pool_overrides={"confinement_mode": "unconfined", "unconfined_depth_m": 0.01},
                calculation_settings={"run_dispersion": True, "run_jet_fire": True, "run_pool_fire": False},
            ),
            actor_name="test",
        )
        nodes = {n["nodeId"]: n for n in result["nodes"]}
        self.assertEqual(nodes["poolFire"]["status"], "NOT_APPLICABLE")
        self.assertIn("run_pool_fire", nodes["poolFire"]["reason"])

    def test_invalid_confinement_mode_raises_at_validation_not_execution(self):
        module = ConsequenceScenarioModule()
        with self.assertRaises(ValueError):
            module.execute(_liquid_scenario(pool_overrides={"confinement_mode": "floating_roof"}), actor_name="test")


if __name__ == "__main__":
    unittest.main()
