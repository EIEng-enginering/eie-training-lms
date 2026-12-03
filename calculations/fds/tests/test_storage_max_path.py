import tempfile
import unittest
from pathlib import Path

from eie_fds.storage import job_paths

# Regression test for a real bug found against an actual FDS 6.11.1 install:
# a job directory nested deep enough that FDS's own generated output
# filenames (e.g. "<chid>_1_1.sf.bnd") pushed the full path past Windows'
# 260-character MAX_PATH crashed FDS with a cryptic Fortran runtime error
# ("forrtl: severe (29): file not found") instead of a clear message. See
# docs/fds/REV_B_CHANGELOG.md for the full story (confirmed by re-running
# the identical scenario from a short path, which then completed cleanly).


class MaxPathGuardTests(unittest.TestCase):
    def test_rejects_a_job_root_deep_enough_to_risk_max_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            # Point at a (never created) deeply-nested path to simulate a
            # long EIE_FDS_JOB_ROOT. job_paths() must reject this before
            # attempting any real filesystem operation -- trying to actually
            # create a directory this deep would itself hit the same
            # underlying Windows MAX_PATH limit being tested for.
            deep_root = Path(tmp) / ("x" * 220)
            with self.assertRaises(ValueError) as ctx:
                job_paths(deep_root, "job1")
            self.assertIn("MAX_PATH", str(ctx.exception))

    def test_accepts_a_reasonably_short_job_root(self):
        with tempfile.TemporaryDirectory() as tmp:
            paths = job_paths(Path(tmp), "job1")
            self.assertTrue(paths.output_dir.is_dir())


if __name__ == "__main__":
    unittest.main()
