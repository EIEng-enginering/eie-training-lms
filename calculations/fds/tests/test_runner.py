import os
import stat
import tempfile
import textwrap
import unittest
from pathlib import Path

from eie_fds.runner import run_fds


@unittest.skipIf(
    os.name == "nt",
    "POSIX fake-executable harness (chmod +x / shebang); Windows FDS process-tree "
    "behavior needs a target-runtime integration test against the real fds.exe "
    "(see docs/TEST_AND_ACCEPTANCE_PLAN.md, WP12/38) which has NOT been executed.",
)
class RunnerTests(unittest.TestCase):
    def test_runs_isolated_executable_and_reports_progress(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            output = root / "output"
            output.mkdir()
            fds_file = output / "case.fds"
            fds_file.write_text("&HEAD CHID='EIE_TEST'/\n&TAIL/\n", encoding="utf-8")

            fake = root / "fake_fds.py"
            fake.write_text(textwrap.dedent("""\
                #!/usr/bin/env python3
                import pathlib, sys, time
                cwd = pathlib.Path.cwd()
                assert sys.argv[1] == 'case.fds'
                p = cwd / 'EIE_TEST_steps.csv'
                p.write_text('"","","s","s","s"\\n"Time Step","Wall Time","Step Size","Simulation Time","CPU Time"\\n1,0.1,0.1,5,0.08\\n', encoding='utf-8')
                time.sleep(1.2)
                with p.open('a', encoding='utf-8') as h:
                    h.write('2,1.2,0.1,10,1.0\\n')
                sys.exit(0)
            """), encoding="utf-8")
            fake.chmod(fake.stat().st_mode | stat.S_IXUSR)

            progress = []
            heartbeats = []
            result = run_fds(
                executable=fake,
                fds_file=fds_file,
                output_dir=output,
                chid="EIE_TEST",
                t_end_s=10,
                max_wall_clock_s=10,
                max_output_bytes=10_000_000,
                heartbeat_seconds=0.2,
                cancel_check=lambda: False,
                heartbeat=lambda: heartbeats.append(True),
                progress_callback=lambda sim, frac: progress.append((sim, frac)),
            )

            self.assertEqual(result.exit_code, 0)
            self.assertFalse(result.cancelled)
            self.assertFalse(result.timed_out)
            self.assertFalse(result.output_quota_exceeded)
            self.assertTrue(heartbeats)
            self.assertTrue(progress)
            self.assertGreaterEqual(progress[-1][0], 5.0)
            self.assertEqual((output / "fds.stderr.log").read_text(), "")


if __name__ == "__main__":
    unittest.main()
