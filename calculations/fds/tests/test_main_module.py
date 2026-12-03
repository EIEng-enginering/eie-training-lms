import json
import os
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]

# Regression test for a real bug found by submitting a job through the live
# web app (not by unit testing in isolation): __main__.py's "validate"
# command returned MeshMetrics.__dict__ directly, which uses Python's own
# snake_case field names (total_cells, dx_m, ...) instead of the camelCase
# shape src/lib/fds/contracts.ts's MeshEstimate expects. This didn't matter
# for /api/fds/validate (which just forwards the JSON to the browser
# unread), but /api/fds/jobs's route.ts reads pythonResult.mesh.totalCells
# to build the FdsJob row and crashed with "TypeError: Cannot convert
# undefined to a BigInt" on every real submission -- a 500 no unit test
# caught because no unit test invokes __main__.py as the real subprocess
# Next.js spawns.


def run_main(command: str, scenario: dict) -> dict:
    env = dict(os.environ)
    env["EIE_FDS_POLICY_FILE"] = str(ROOT / "policy.json")
    env["PYTHONPATH"] = str(ROOT)
    result = subprocess.run(
        [sys.executable, "-m", "eie_fds"],
        input=json.dumps({"command": command, "scenario": scenario}),
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        env=env,
    )
    return json.loads(result.stdout)


class MainModuleMeshShapeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scenario = json.loads((ROOT / "examples" / "scenario.prescribed-pool-fire.json").read_text())

    def test_validate_mesh_is_camel_case(self):
        data = run_main("validate", self.scenario)
        self.assertTrue(data["ok"], data)
        mesh = data["mesh"]
        for key in ("i", "j", "k", "totalCells", "dxM", "dyM", "dzM"):
            self.assertIn(key, mesh, f"missing camelCase key {key!r} in {mesh!r}")
        for key in ("total_cells", "dx_m", "dy_m", "dz_m"):
            self.assertNotIn(key, mesh, f"leaked snake_case key {key!r} in {mesh!r}")

    def test_preview_mesh_is_camel_case(self):
        data = run_main("preview", self.scenario)
        self.assertTrue(data["ok"], data)
        mesh = data["mesh"]
        for key in ("i", "j", "k", "totalCells", "dxM", "dyM", "dzM"):
            self.assertIn(key, mesh, f"missing camelCase key {key!r} in {mesh!r}")


if __name__ == "__main__":
    unittest.main()
