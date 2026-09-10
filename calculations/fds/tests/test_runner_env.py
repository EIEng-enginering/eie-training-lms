from pathlib import Path
import tempfile
import unittest

from eie_fds.runner import _minimal_env


class MinimalEnvTests(unittest.TestCase):
    """Regression test for a real bug found against an actual FDS 6.11.1
    install: fds.exe fails with STATUS_DLL_NOT_FOUND unless its sibling
    mpi/ directory (containing impi.dll) is on PATH, because Windows does
    not search subdirectories of the executable's own directory. See the
    docstring on _minimal_env for the full story."""

    def test_includes_executable_directory_on_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            exe = Path(tmp) / "fds.exe"
            exe.touch()
            env = _minimal_env(exe)
            self.assertIn(str(exe.parent), env["PATH"])

    def test_includes_mpi_subdirectory_when_present(self):
        with tempfile.TemporaryDirectory() as tmp:
            exe_dir = Path(tmp)
            (exe_dir / "mpi").mkdir()
            exe = exe_dir / "fds.exe"
            exe.touch()
            env = _minimal_env(exe)
            self.assertIn(str(exe_dir / "mpi"), env["PATH"])
            self.assertEqual(env["I_MPI_ROOT"], str(exe_dir / "mpi"))

    def test_does_not_fail_when_mpi_subdirectory_absent(self):
        with tempfile.TemporaryDirectory() as tmp:
            exe = Path(tmp) / "fds.exe"
            exe.touch()
            env = _minimal_env(exe)
            self.assertNotIn("I_MPI_ROOT", env)

    def test_never_leaks_database_url_or_other_secrets(self):
        with tempfile.TemporaryDirectory() as tmp:
            exe = Path(tmp) / "fds.exe"
            exe.touch()
            env = _minimal_env(exe)
            self.assertNotIn("DATABASE_URL", env)
            self.assertNotIn("OPENAI_API_KEY", env)
            self.assertNotIn("NEXTAUTH_SECRET", env)


if __name__ == "__main__":
    unittest.main()
