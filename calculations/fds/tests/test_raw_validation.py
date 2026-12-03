import json
from pathlib import Path
import unittest

from eie_fds.raw_validation import validate_raw_fds_text
from eie_fds.validation import Policy

ROOT = Path(__file__).resolve().parents[1]

VALID_GAS_DISPERSION_TEXT = """
&MESH IJK=20,20,10, XB=0,20,0,20,0,10 /
&TIME T_END=60 /
&INIT XB=0,20,0,20,0,10, MASS_FRACTION_0=0 /
&VENT MB='XMIN', SURF_ID='OPEN' /
&VENT MB='XMAX', SURF_ID='OPEN' /
&VENT MB='ZMAX', SURF_ID='OPEN' /
&DEVC ID='MF_SENSOR', QUANTITY='MASS FRACTION', SPEC_ID='METHANE', XYZ=5,10,1 /
&SLCF PBY=10, QUANTITY='MASS FRACTION', SPEC_ID='METHANE' /
"""


class RawValidationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.policy = Policy.from_dict(json.loads((ROOT / "policy.json").read_text()))

    def test_valid_gas_dispersion_scenario_is_accepted(self):
        result, generated = validate_raw_fds_text(
            VALID_GAS_DISPERSION_TEXT, self.policy, title="Methane pipe release", job_id="job-raw-1"
        )
        self.assertTrue(result.is_valid, result.errors)
        self.assertIsNotNone(generated)
        self.assertIn("&HEAD CHID='EIE_job_raw_1', TITLE='Methane pipe release' /", generated.text)
        self.assertTrue(generated.text.rstrip().endswith("&TAIL /"))
        self.assertEqual(generated.mesh.total_cells, 20 * 20 * 10)
        self.assertEqual(generated.simulation_time_s, 60.0)

    def test_head_group_is_rejected(self):
        text = "&HEAD CHID='sneaky' /\n&MESH IJK=1,1,1, XB=0,1,0,1,0,1 /\n&TIME T_END=10 /"
        result, generated = validate_raw_fds_text(text, self.policy, title="t", job_id="job-2")
        self.assertFalse(result.is_valid)
        self.assertIsNone(generated)
        self.assertTrue(any("HEAD" in e for e in result.errors))

    def test_disallowed_namelist_group_is_rejected(self):
        text = "&MESH IJK=1,1,1, XB=0,1,0,1,0,1 /\n&TIME T_END=10 /\n&DUMP DT_HRR=1 /\n&HVAC ID='X' /"
        result, generated = validate_raw_fds_text(text, self.policy, title="t", job_id="job-3")
        self.assertFalse(result.is_valid)
        self.assertIsNone(generated)
        self.assertTrue(any("HVAC" in e for e in result.errors))

    def test_mesh_cell_count_over_policy_limit_is_rejected(self):
        huge = "&MESH IJK=1000,1000,1000, XB=0,100,0,100,0,100 /\n&TIME T_END=10 /"
        result, generated = validate_raw_fds_text(huge, self.policy, title="t", job_id="job-4")
        self.assertFalse(result.is_valid)
        self.assertIsNone(generated)

    def test_disallowed_fuel_is_rejected(self):
        text = "&MESH IJK=1,1,1, XB=0,1,0,1,0,1 /\n&TIME T_END=10 /\n&REAC FUEL='HYDROGEN' /"
        result, generated = validate_raw_fds_text(text, self.policy, title="t", job_id="job-5")
        self.assertFalse(result.is_valid)
        self.assertIsNone(generated)

    def test_disallowed_quantity_is_rejected(self):
        text = "&MESH IJK=1,1,1, XB=0,1,0,1,0,1 /\n&TIME T_END=10 /\n&SLCF PBX=0.5, QUANTITY='DENSITY' /"
        result, generated = validate_raw_fds_text(text, self.policy, title="t", job_id="job-6")
        self.assertFalse(result.is_valid)
        self.assertIsNone(generated)

    def test_unsafe_id_is_rejected(self):
        text = "&MESH IJK=1,1,1, XB=0,1,0,1,0,1 /\n&TIME T_END=10 /\n&DEVC ID='bad;id', QUANTITY='TEMPERATURE', XYZ=0.5,0.5,0.5 /"
        result, generated = validate_raw_fds_text(text, self.policy, title="t", job_id="job-7")
        self.assertFalse(result.is_valid)
        self.assertIsNone(generated)

    def test_missing_time_group_is_rejected(self):
        text = "&MESH IJK=1,1,1, XB=0,1,0,1,0,1 /"
        result, generated = validate_raw_fds_text(text, self.policy, title="t", job_id="job-8")
        self.assertFalse(result.is_valid)
        self.assertIsNone(generated)

    def test_no_fire_or_reac_is_required(self):
        # The whole point of raw mode: a scenario with no combustion at all
        # must be representable, unlike the structured PRESCRIBED_SURFACE_FIRE path.
        text = "&MESH IJK=2,2,2, XB=0,2,0,2,0,2 /\n&TIME T_END=5 /"
        result, generated = validate_raw_fds_text(text, self.policy, title="t", job_id="job-9")
        self.assertTrue(result.is_valid, result.errors)
        self.assertIsNotNone(generated)

    def test_syntax_error_is_reported_as_validation_error_not_exception(self):
        text = "&MESH IJK=1,1,1, XB=0,1,0,1,0,1"  # missing terminating '/'
        result, generated = validate_raw_fds_text(text, self.policy, title="t", job_id="job-10")
        self.assertFalse(result.is_valid)
        self.assertIsNone(generated)


if __name__ == "__main__":
    unittest.main()
