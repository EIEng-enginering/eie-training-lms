import tempfile
import unittest
from pathlib import Path

from eie_fds.storage import job_paths, resolve_artifact_path


class StorageTests(unittest.TestCase):
    def test_valid_job_id_is_isolated(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            paths = job_paths(root, "job_ABC-123")
            self.assertEqual(paths.root.parent, root.resolve())
            self.assertTrue(paths.input_dir.is_dir())
            self.assertTrue(paths.output_dir.is_dir())

    def test_rejects_path_traversal_and_punctuation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for bad in ("../escape", "a/b", r"a\\b", "job.123", ""):
                with self.subTest(bad=bad):
                    with self.assertRaises(ValueError):
                        job_paths(root, bad)

    def test_resolve_artifact_path_allows_nested_valid_key(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            job_paths(root, "job1")
            resolved = resolve_artifact_path(root, "job1", "output/case_hrr.csv")
            self.assertTrue(str(resolved).endswith("output" + str(Path("/case_hrr.csv"))))

    def test_resolve_artifact_path_rejects_traversal(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            job_paths(root, "job1")
            with self.assertRaises(ValueError):
                resolve_artifact_path(root, "job1", "../job2/output/secret.fds")

    def test_resolve_artifact_path_rejects_absolute_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            job_paths(root, "job1")
            with self.assertRaises(ValueError):
                resolve_artifact_path(root, "job1", str(Path(tmp).anchor) + "Windows/System32/cmd.exe")


if __name__ == "__main__":
    unittest.main()
