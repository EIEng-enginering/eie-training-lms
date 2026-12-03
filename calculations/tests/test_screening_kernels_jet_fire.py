"""Pins the mass_flow_source fix in
consequence/screening_kernels.py::run_jet_fire_screening()
(docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md follow-up item 2).

JetFireRadiationModule's own schema default for mass_flow_source is
"screening_orifice", which makes it ignore whatever mass_flow_kg_s is
passed in and instead recompute its own estimate from
hole_diameter_mm/upstream_pressure_bar. Neither qra_module.py's old
_run_jet_fire_screening() nor this kernel's payload ever set those two
fields, so a caller that forgot to also force
mass_flow_source="entered_mass_flow" would silently get a screening
estimate based on that module's own generic 10mm/10barg defaults instead
of the real computed source-term mass flow -- a real, pre-existing bug in
qra_module.py, not something introduced by this refactor. This test proves
the kernel's forced override actually changes the result (i.e. the
override is load-bearing, not a no-op) and that it produces the physically
expected "uses the real mass flow" behavior.
"""
from __future__ import annotations

import unittest

from app.calculations.consequence.screening_kernels import ScreeningMaterial, run_jet_fire_screening
from app.calculations.engine import schema_defaults
from app.calculations.jet_fire_radiation import JetFireRadiationModule


class _Material:
    name = "Methane"
    representative_substance = "Methane"
    phase = "gas"
    hazard_class = "flammable"
    molecular_weight_g_mol = 16.043
    lower_heating_value_mj_kg = 50.0
    flammable_endpoint_ppm = 50000.0
    toxic_endpoint_ppm = None
    composition_lines = ["Methane,16.043,1.0"]


class JetFireMassFlowSourceTests(unittest.TestCase):
    def test_material_satisfies_the_screening_material_protocol(self):
        self.assertIsInstance(_Material(), ScreeningMaterial)

    def test_forcing_entered_mass_flow_uses_the_real_source_term_not_a_generic_screening_default(self):
        material = _Material()
        source_term = {"mass_rate_kg_s": 5.0, "release_height_m": 2.0}

        kernel_result = run_jet_fire_screening(material, source_term, threshold_kw_m2=4.5)

        # Reproduce the bug this fix closes: the same payload shape but
        # WITHOUT forcing mass_flow_source -- i.e. what qra_module.py's old
        # private function actually sent.
        defaults = schema_defaults(JetFireRadiationModule())
        buggy_payload = dict(defaults)
        buggy_payload.update(
            {
                "case_name": "Buggy jet fire - Methane",
                "fuel_phase": "gas",
                "fuel_preset": "custom_gas",
                "mass_flow_kg_s": 5.0,
                "flow_basis": "burning_mass_flow",
                "release_height_m": 2.0,
                "gas_components": [
                    {"component": "Methane", "molecular_weight_kg_kmol": 16.043, "mole_fraction": 1.0, "lhv_mj_kg": 50.0}
                ],
                "liquid_components": [],
                "thresholds": [{"description": "Screening threshold", "threshold_kw_m2": 4.5}],
            }
        )
        self.assertEqual(buggy_payload.get("mass_flow_source"), "screening_orifice")
        buggy_result = JetFireRadiationModule().execute(buggy_payload, actor_name="test")
        buggy_radius = buggy_result["module_result"]["threshold_results"][0]["release_centreline_distance_m"]

        # The fixed kernel must NOT reproduce the buggy (generic
        # 10mm/10barg screening-estimate) radius, and must be
        # substantially larger given the real 5.0 kg/s source term used
        # here is far above what a 10mm/10barg screening orifice yields.
        self.assertNotAlmostEqual(kernel_result["radius_m"], buggy_radius, places=1)
        self.assertGreater(kernel_result["radius_m"], buggy_radius)


if __name__ == "__main__":
    unittest.main()
