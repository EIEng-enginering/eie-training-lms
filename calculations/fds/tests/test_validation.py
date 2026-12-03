import json
from pathlib import Path
import unittest

from eie_fds.models import Scenario
from eie_fds.validation import Policy, validate_scenario

ROOT = Path(__file__).resolve().parents[1]


def load_example():
    return json.loads((ROOT / "examples" / "scenario.prescribed-pool-fire.json").read_text())


def load_policy():
    return Policy.from_dict(json.loads((ROOT / "policy.json").read_text()))


class ValidationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scenario_data = load_example()
        cls.policy = load_policy()

    def test_example_is_valid(self):
        result = validate_scenario(Scenario.from_dict(self.scenario_data), self.policy)
        self.assertTrue(result.is_valid, result.errors)
        self.assertIsNotNone(result.mesh)
        self.assertEqual(result.mesh.total_cells, 25 * 25 * 13)

    def test_huge_mesh_rejected(self):
        data = json.loads(json.dumps(self.scenario_data))
        data["mesh"]["requestedCellSizeM"] = 0.05
        data["domain"].update({"xMax": 10.0, "yMax": 10.0, "zMax": 5.0})
        result = validate_scenario(Scenario.from_dict(data), self.policy)
        self.assertFalse(result.is_valid)
        self.assertTrue(any("cells" in e.lower() for e in result.errors))

    def test_unconfirmed_required_ai_value_rejected(self):
        data = json.loads(json.dumps(self.scenario_data))
        data["provenance"].append({
            "path": "fire.hrrpuaKwM2",
            "status": "AI_SUGGESTED_UNCONFIRMED",
            "requiredForRun": True,
        })
        result = validate_scenario(Scenario.from_dict(data), self.policy)
        self.assertFalse(result.is_valid)
        self.assertTrue(any("unconfirmed" in e.lower() for e in result.errors))

    def test_heat_flux_requires_ior(self):
        data = json.loads(json.dumps(self.scenario_data))
        data["devices"].append({
            "id": "HF01", "quantity": "GAUGE HEAT FLUX", "xyz": [5.0, 2.5, 1.0]
        })
        result = validate_scenario(Scenario.from_dict(data), self.policy)
        self.assertFalse(result.is_valid)
        self.assertTrue(any("ior" in e.lower() for e in result.errors))

    def test_heat_flux_on_domain_boundary_with_ior_is_accepted(self):
        data = json.loads(json.dumps(self.scenario_data))
        # x = 5.0 is the XMAX domain boundary; IOR=-1 (facing -X, into the domain).
        data["devices"].append({
            "id": "HF01", "quantity": "GAUGE HEAT FLUX", "xyz": [5.0, 2.5, 1.0], "ior": -1
        })
        result = validate_scenario(Scenario.from_dict(data), self.policy)
        self.assertTrue(result.is_valid, result.errors)

    def test_heat_flux_floating_in_open_space_is_rejected(self):
        data = json.loads(json.dumps(self.scenario_data))
        # Mid-domain point, not on any boundary or obstruction surface.
        data["devices"].append({
            "id": "HF01", "quantity": "GAUGE HEAT FLUX", "xyz": [2.5, 2.5, 1.25], "ior": 1
        })
        result = validate_scenario(Scenario.from_dict(data), self.policy)
        self.assertFalse(result.is_valid)
        self.assertTrue(any("surface" in e.lower() for e in result.errors))

    def test_spec_id_rejected_for_non_species_quantity(self):
        data = json.loads(json.dumps(self.scenario_data))
        data["devices"].append({
            "id": "T01", "quantity": "TEMPERATURE", "xyz": [2.5, 2.5, 1.0], "specId": "PROPANE"
        })
        result = validate_scenario(Scenario.from_dict(data), self.policy)
        self.assertFalse(result.is_valid)
        self.assertTrue(any("specid" in e.lower() for e in result.errors))

    def test_fire_on_full_face_open_boundary_is_rejected(self):
        data = json.loads(json.dumps(self.scenario_data))
        # Move the fire onto ZMAX, which is a FULL_FACE OPEN opening in the example.
        data["fire"]["surfaceBounds"] = [2.0, 3.0, 2.0, 3.0, 2.5, 2.5]
        result = validate_scenario(Scenario.from_dict(data), self.policy)
        self.assertFalse(result.is_valid)
        self.assertTrue(any("open" in e.lower() for e in result.errors))

    def test_duplicate_ids_rejected(self):
        data = json.loads(json.dumps(self.scenario_data))
        data["obstructions"].append({"id": "MAIN_FIRE", "bounds": [0.1, 0.2, 0.1, 0.2, 0.0, 0.1]})
        result = validate_scenario(Scenario.from_dict(data), self.policy)
        self.assertFalse(result.is_valid)
        self.assertTrue(any("duplicate" in e.lower() for e in result.errors))

    def test_output_interval_below_policy_minimum_rejected(self):
        data = json.loads(json.dumps(self.scenario_data))
        data["simulation"]["dtDevcS"] = 0.01
        result = validate_scenario(Scenario.from_dict(data), self.policy)
        self.assertFalse(result.is_valid)
        self.assertTrue(any("dtdevcs" in e.lower() for e in result.errors))


if __name__ == "__main__":
    unittest.main()
