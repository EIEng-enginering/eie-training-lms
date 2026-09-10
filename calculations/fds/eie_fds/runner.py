from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
import signal
import subprocess
import time
from typing import Callable

from .manifest import directory_size_bytes
from .parser import read_progress_steps


@dataclass(frozen=True)
class RunResult:
    exit_code: int
    elapsed_wall_seconds: float
    cancelled: bool
    timed_out: bool
    output_quota_exceeded: bool = False


ProgressCallback = Callable[[float, float], None]
CancelCheck = Callable[[], bool]
HeartbeatCallback = Callable[[], None]


def run_fds(
    *,
    executable: Path,
    fds_file: Path,
    output_dir: Path,
    chid: str,
    t_end_s: float,
    max_wall_clock_s: float,
    max_output_bytes: int,
    heartbeat_seconds: float,
    cancel_check: CancelCheck,
    heartbeat: HeartbeatCallback,
    progress_callback: ProgressCallback,
) -> RunResult:
    if not executable.exists():
        raise FileNotFoundError(f"Configured FDS executable does not exist: {executable}")
    if not fds_file.exists():
        raise FileNotFoundError(f"FDS input does not exist: {fds_file}")

    # FDS writes output in its working directory. Prefer passing only the input
    # basename when the input has already been copied into output_dir. This keeps
    # all FDS-generated artifacts inside the isolated job directory while retaining
    # the safety property: an argument list with shell=False.
    output_dir_resolved = output_dir.resolve()
    fds_file_resolved = fds_file.resolve()
    input_arg = fds_file.name if fds_file_resolved.parent == output_dir_resolved else str(fds_file_resolved)
    creationflags = 0
    popen_kwargs: dict = {}
    if os.name == "nt":
        creationflags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    else:
        popen_kwargs["start_new_session"] = True

    stdout_path = output_dir / "fds.stdout.log"
    stderr_path = output_dir / "fds.stderr.log"
    started = time.monotonic()
    last_heartbeat = 0.0

    with stdout_path.open("wb") as stdout_handle, stderr_path.open("wb") as stderr_handle:
        proc = subprocess.Popen(
            [str(executable), input_arg],
            cwd=str(output_dir),
            stdout=stdout_handle,
            stderr=stderr_handle,
            stdin=subprocess.DEVNULL,
            shell=False,
            env=_minimal_env(executable),
            creationflags=creationflags,
            **popen_kwargs,
        )

        while True:
            code = proc.poll()
            now = time.monotonic()
            elapsed = now - started

            if now - last_heartbeat >= heartbeat_seconds:
                heartbeat()
                last_heartbeat = now
                progress = read_progress_steps(output_dir / f"{chid}_steps.csv")
                if progress:
                    sim_time = progress["simulationTimeS"]
                    fraction = min(1.0, max(0.0, sim_time / t_end_s)) if t_end_s > 0 else 0.0
                    progress_callback(sim_time, fraction)

                if directory_size_bytes(output_dir) > max_output_bytes:
                    _terminate_process_tree(proc)
                    exit_code = proc.wait(timeout=30)
                    return RunResult(exit_code, time.monotonic() - started, False, False, output_quota_exceeded=True)

            if code is not None:
                return RunResult(code, elapsed, False, False)

            if cancel_check():
                _terminate_process_tree(proc)
                code = proc.wait(timeout=30)
                return RunResult(code, time.monotonic() - started, True, False)

            if elapsed > max_wall_clock_s:
                _terminate_process_tree(proc)
                code = proc.wait(timeout=30)
                return RunResult(code, time.monotonic() - started, False, True)

            time.sleep(1.0)


def _minimal_env(executable: Path) -> dict:
    """A restricted environment for the FDS child process (audit item: process
    security). Keep only what the OS/OpenMP genuinely need; never inherit LMS
    secrets (DATABASE_URL, API keys, session secrets) into the solver process.

    FDS on Windows dynamically loads the Intel MPI runtime (impi.dll and
    friends) from a `mpi/` subdirectory next to fds.exe -- confirmed against
    a real FDS 6.11.1 installation: running fds.exe with an environment that
    has PATH but not that directory fails immediately with exit code
    0xC0000135 (STATUS_DLL_NOT_FOUND), even though bin/mpi is a subdirectory
    of the executable's own directory (Windows does not search
    subdirectories of the exe's directory automatically). This mirrors what
    the vendor's own fdsinit.bat/fdspath.bat scripts do
    (SET I_MPI_ROOT=%~dp0\\mpi; PATH=%I_MPI_ROOT%;%PATH%).
    """
    keep = ("SYSTEMROOT", "SYSTEMDRIVE", "TEMP", "TMP", "COMSPEC", "OMP_NUM_THREADS")
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}

    exe_dir = executable.parent
    mpi_dir = exe_dir / "mpi"
    path_entries = [str(exe_dir)]
    if mpi_dir.is_dir():
        path_entries.append(str(mpi_dir))
        env["I_MPI_ROOT"] = str(mpi_dir)
    if os.name == "nt":
        windir = os.environ.get("SYSTEMROOT", r"C:\Windows")
        path_entries.append(os.path.join(windir, "System32"))
    env["PATH"] = os.pathsep.join(path_entries)
    return env


def _terminate_process_tree(proc: subprocess.Popen) -> None:
    if proc.poll() is not None:
        return
    if os.name == "nt":
        # taskkill with an argument array avoids shell command injection and requests
        # termination of descendants (/T). Test this against the exact FDS/MPI build.
        subprocess.run(
            ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            shell=False,
        )
    else:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        except ProcessLookupError:
            return
        deadline = time.monotonic() + 10
        while proc.poll() is None and time.monotonic() < deadline:
            time.sleep(0.2)
        if proc.poll() is None:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except ProcessLookupError:
                pass
