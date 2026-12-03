import json
from pathlib import Path
import unittest

from eie_fds.generator import generate_fds
from eie_fds.models import Scenario
from eie_fds.validation import Policy

ROOT = Path(__file__).resolve().parents[1]


class GeneratorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scenario = Scenario.from_dict(json.loads((ROOT / "examples" / "scenario.prescribed-pool-fire.json").read_text()))
        cls.policy = Policy.from_dict(json.loads((ROOT / "policy.json").read_text()))

    def test_generates_expected_core_namelists(self):
        generated = generate_fds(
            self.scenario,
            self.policy,
            job_id="00000000-0000-0000-0000-000000000001",
            generated_at="2026-09-10T00:00:00+00:00",
        )
        text = generated.text
        self.assertIn("&HEAD", text)
        self.assertIn("&MESH IJK=25,25,13", text)
        self.assertIn("&REAC FUEL='PROPANE', SOOT_YIELD=0.01 /", text)
        self.assertIn("HRRPUA=500", text)
        self.assertIn("RAMP_Q='EIE_FIRE_RAMP'", text)
        self.assertIn("QUANTITY='TEMPERATURE'", text)
        self.assertTrue(text.rstrip().endswith("&TAIL /"))

    def test_generation_is_deterministic_for_fixed_metadata(self):
        kwargs = dict(job_id="job-1", generated_at="2026-09-10T00:00:00+00:00")
        a = generate_fds(self.scenario, self.policy, **kwargs)
        b = generate_fds(self.scenario, self.policy, **kwargs)
        self.assertEqual(a.text, b.text)
        self.assertEqual(a.sha256, b.sha256)

    def test_single_quotes_in_title_are_escaped(self):
        data = json.loads((ROOT / "examples" / "scenario.prescribed-pool-fire.json").read_text())
        data["title"] = "Owner's warehouse fire"
        scenario = Scenario.from_dict(data)
        generated = generate_fds(scenario, self.policy, job_id="job-2", generated_at="2026-09-10T00:00:00+00:00")
        self.assertIn("Owner''s warehouse fire", generated.text)

    def test_chid_strips_unsafe_characters(self):
        generated = generate_fds(
            self.scenario, self.policy, job_id="../../etc/passwd; rm -rf", generated_at="2026-09-10T00:00:00+00:00"
        )
        self.assertNotIn("/", generated.chid)
        self.assertNotIn(" ", generated.chid)
        self.assertNotIn(";", generated.chid)

    def test_generator_refuses_invalid_scenario(self):
        data = json.loads((ROOT / "examples" / "scenario.prescribed-pool-fire.json").read_text())
        data["fire"]["hrrpuaKwM2"] = -1.0
        with self.assertRaises(Exception):
            generate_fds(Scenario.from_dict(data), self.policy, job_id="job-3", generated_at="2026-09-10T00:00:00+00:00")


if __name__ == "__main__":
    unittest.main()
