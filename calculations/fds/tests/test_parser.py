from pathlib import Path
import unittest

from eie_fds.parser import read_fds_csv, read_progress_steps, summarize_devices, summarize_hrr

FIXTURES = Path(__file__).resolve().parent / "fixtures"


class ParserTests(unittest.TestCase):
    def test_hrr(self):
        summary = summarize_hrr(read_fds_csv(FIXTURES / "sample_hrr.csv"))
        self.assertEqual(summary["peakHrr"], 250.0)
        self.assertEqual(summary["peakHrrTimeS"], 2.0)
        self.assertEqual(summary["units"], "kW")

    def test_devices(self):
        summary = summarize_devices(read_fds_csv(FIXTURES / "sample_devc.csv"))
        self.assertEqual(summary["devices"]["TEMP_CEILING"]["max"], 80.0)
        self.assertEqual(summary["devices"]["TEMP_CEILING"]["maxTimeS"], 2.0)
        self.assertEqual(summary["devices"]["VEL_01"]["unit"], "m/s")

    def test_steps(self):
        progress = read_progress_steps(FIXTURES / "sample_steps.csv")
        self.assertIsNotNone(progress)
        self.assertAlmostEqual(progress["simulationTimeS"], 0.05)
        self.assertAlmostEqual(progress["wallTimeS"], 0.3)

    def test_missing_steps_file_returns_none(self):
        self.assertIsNone(read_progress_steps(FIXTURES / "does_not_exist_steps.csv"))

    def test_empty_csv_raises(self):
        empty = FIXTURES / "_empty.csv"
        empty.write_text("", encoding="utf-8")
        try:
            with self.assertRaises(ValueError):
                read_fds_csv(empty)
        finally:
            empty.unlink()


if __name__ == "__main__":
    unittest.main()
