"""Tests for the one-authoritative-execution-path engine wrapper
(calculations/app/calculations/engine.py). Run from the calculations/
directory so `app.*` is importable, matching run_module.py's own
sys.path convention:

    python -m unittest discover -s tests
"""
from __future__ import annotations

import unittest

from app.calculations.engine import EngineExecutionError, run_engine
from app.calculations.gas_dispersion_screening import GasDispersionScreeningModule


def _schema_defaults(module) -> dict:
    defaults = {}
    for field in module.input_schema():
        if isinstance(field, dict) and isinstance(field.get("name"), str) and "default" in field:
            if field["default"] is not None:
                defaults[field["name"]] = field["default"]
    return defaults


class RunEngineTests(unittest.TestCase):
    def test_runs_a_real_module_and_wraps_its_result(self):
        payload = _schema_defaults(GasDispersionScreeningModule())
        result = run_engine("gas-dispersion-screening", payload, actor_name="engine-test")

        self.assertEqual(result.module_key, "gas-dispersion-screening")
        self.assertTrue(result.module_version)
        self.assertEqual(result.inputs, payload)
        self.assertIn("metrics", result.outputs)
        self.assertTrue(result.validity["applicable"])
        self.assertIsNone(result.validity["reason"])
        self.assertEqual(result.metadata["actor"], "engine-test")
        self.assertIsNone(result.metadata["nodeId"])

    def test_node_id_and_provenance_are_threaded_through(self):
        payload = _schema_defaults(GasDispersionScreeningModule())
        result = run_engine(
            "gas-dispersion-screening",
            payload,
            actor_name="engine-test",
            node_id="dispersion",
            provenance={"massRateKgS": {"type": "CALCULATED", "module": "release-flow-rates"}},
        )
        self.assertEqual(result.metadata["nodeId"], "dispersion")
        self.assertEqual(result.provenance["massRateKgS"]["module"], "release-flow-rates")

    def test_invalid_payload_raises_engine_execution_error_not_a_bare_exception(self):
        with self.assertRaises(EngineExecutionError) as ctx:
            run_engine("gas-dispersion-screening", {"mode": "Neutral Continuous Plume"}, actor_name="engine-test")
        self.assertEqual(ctx.exception.module_key, "gas-dispersion-screening")
        self.assertTrue(ctx.exception.error)

    def test_unknown_module_key_raises(self):
        with self.assertRaises(KeyError):
            run_engine("does-not-exist", {}, actor_name="engine-test")

    def test_to_dict_shape(self):
        payload = _schema_defaults(GasDispersionScreeningModule())
        result = run_engine("gas-dispersion-screening", payload, actor_name="engine-test")
        as_dict = result.to_dict()
        for key in ("moduleKey", "moduleVersion", "inputs", "normalizedInputs", "outputs", "warnings", "assumptions", "validity", "provenance", "metadata"):
            self.assertIn(key, as_dict)


if __name__ == "__main__":
    unittest.main()
