import json
from pathlib import Path
import unittest

from eie_fds.models import Scenario

ROOT = Path(__file__).resolve().parents[1]


def load_example():
    return json.loads((ROOT / "examples" / "scenario.prescribed-pool-fire.json").read_text())


class StrictParsingTests(unittest.TestCase):
    """Audit item 22.3: the Python worker is a trust boundary. It must reject
    malformed input rather than silently coercing it."""

    def test_boolean_masquerading_as_number_is_rejected(self):
        data = load_example()
        data["fire"]["hrrpuaKwM2"] = True
        with self.assertRaises(TypeError):
            Scenario.from_dict(data)

    def test_nan_is_rejected(self):
        data = load_example()
        data["mesh"]["requestedCellSizeM"] = float("nan")
        with self.assertRaises(ValueError):
            Scenario.from_dict(data)

    def test_infinity_is_rejected(self):
        data = load_example()
        data["simulation"]["tEndS"] = float("inf")
        with self.assertRaises(ValueError):
            Scenario.from_dict(data)

    def test_string_where_number_expected_is_rejected(self):
        data = load_example()
        data["fire"]["hrrpuaKwM2"] = "500"
        with self.assertRaises(TypeError):
            Scenario.from_dict(data)

    def test_malformed_device_xyz_is_rejected(self):
        data = load_example()
        data["devices"].append({"id": "BAD", "quantity": "TEMPERATURE", "xyz": [1.0, 2.0]})
        with self.assertRaises(ValueError):
            Scenario.from_dict(data)

    def test_missing_required_field_raises_key_error(self):
        data = load_example()
        del data["fire"]["hrrpuaKwM2"]
        with self.assertRaises(KeyError):
            Scenario.from_dict(data)

    def test_non_dict_payload_is_rejected(self):
        with self.assertRaises(TypeError):
            Scenario.from_dict(["not", "a", "dict"])  # type: ignore[arg-type]


if __name__ == "__main__":
    unittest.main()
