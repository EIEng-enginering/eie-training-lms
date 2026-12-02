from __future__ import annotations

import unittest

from app.calculations.engine import run_engine
from app.calculations.process_thermodynamics import (
    MODE_BUBBLE_DEW,
    MODE_GAS_COMPRESSION,
    MODE_GAS_LINE,
    MODE_HEAT_DUTY,
    MODE_PH_FLASH,
    MODE_PRESSURE_REDUCTION,
    MODE_PT_FLASH,
    MODE_VESSEL_INVENTORY,
    ProcessThermodynamicsModule,
    ValidationError,
)
from app.calculations.release_flow_rates import ScreeningThermo


METHANE = [{"component": "Methane", "mole_fraction": 1.0}]


def base_payload(mode: str) -> dict:
    return {
        "problem_description": "Unit-test case",
        "calculation_mode": mode,
        "thermodynamic_method": "EIE Screening PR/Wilson",
        "upstream_pressure_bar_a": 50.0,
        "upstream_temperature_c": 30.0,
        "downstream_pressure_bar_a": 10.0,
        "target_enthalpy_kj_kg": 900.0,
        "mass_flow_kg_s": 10.0,
        "vessel_volume_m3": 50.0,
        "liquid_fill_fraction": 0.0,
        "compressor_efficiency": 0.75,
        "pipe_internal_diameter_mm": 300.0,
        "pipe_length_m": 1000.0,
        "outlet_temperature_c": 80.0,
        "composition": METHANE,
        "input_provenance": {"upstream_pressure_bar_a": {"type": "USER_SUPPLIED"}},
    }


class ProcessThermodynamicsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.module = ProcessThermodynamicsModule()

    def test_pt_flash_reuses_exact_existing_screening_thermo(self):
        payload = base_payload(MODE_PT_FLASH)
        result = self.module.execute(payload, actor_name="test")
        state = result["module_result"]["results"]["inlet_state"]

        direct = ScreeningThermo().phase_flash(50.0e5, 303.15, {"Methane": 1.0})
        self.assertAlmostEqual(state["z_factor"], direct.z_factor, places=12)
        self.assertAlmostEqual(state["vapor_density_kg_m3"], direct.rho_v_kg_m3, places=12)
        self.assertEqual(state["phase"], direct.phase)

    def test_all_v01_modes_execute_for_supported_methane_case(self):
        modes = [
            MODE_PT_FLASH,
            MODE_PH_FLASH,
            MODE_BUBBLE_DEW,
            MODE_VESSEL_INVENTORY,
            MODE_PRESSURE_REDUCTION,
            MODE_GAS_LINE,
            MODE_HEAT_DUTY,
        ]
        for mode in modes:
            with self.subTest(mode=mode):
                payload = base_payload(mode)
                if mode == MODE_PH_FLASH:
                    inlet = ScreeningThermo().phase_flash(50e5, 303.15, {"Methane": 1.0})
                    payload["target_enthalpy_kj_kg"] = inlet.h_j_kg / 1000.0
                    payload["downstream_pressure_bar_a"] = 50.0
                result = self.module.execute(payload, actor_name="test")
                self.assertIn("report_package", result["module_result"])

    def test_compression_requires_pressure_increase_and_runs_for_vapour(self):
        bad = base_payload(MODE_GAS_COMPRESSION)
        bad["downstream_pressure_bar_a"] = 40.0
        with self.assertRaises(ValidationError):
            self.module.execute(bad, actor_name="test")

        good = base_payload(MODE_GAS_COMPRESSION)
        good["downstream_pressure_bar_a"] = 100.0
        result = self.module.execute(good, actor_name="test")
        self.assertGreater(result["module_result"]["results"]["shaft_power_screening_kw"], 0.0)

    def test_report_package_preserves_provenance_and_ai_guardrails(self):
        result = self.module.execute(base_payload(MODE_PT_FLASH), actor_name="test")
        package = result["module_result"]["report_package"]
        self.assertTrue(package["authoritative_numeric_source"])
        self.assertEqual(package["input_provenance"]["upstream_pressure_bar_a"]["type"], "USER_SUPPLIED")
        self.assertTrue(any("Do not change" in line for line in package["reporting_instructions"]))

    def test_server_validation_rejects_unknown_component(self):
        payload = base_payload(MODE_PT_FLASH)
        payload["composition"] = [{"component": "Unobtainium", "mole_fraction": 1.0}]
        with self.assertRaises(ValidationError):
            self.module.execute(payload, actor_name="test")

    def test_registered_engine_path_executes_module(self):
        result = run_engine("process-thermodynamics", base_payload(MODE_PT_FLASH), actor_name="engine-test")
        self.assertEqual(result.module_key, "process-thermodynamics")
        self.assertEqual(result.metadata["actor"], "engine-test")
        self.assertIn("module_result", result.outputs)


if __name__ == "__main__":
    unittest.main()
