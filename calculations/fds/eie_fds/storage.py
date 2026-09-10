from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import re


_JOB_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")

# Windows' classic MAX_PATH is 260 characters, and FDS 6.11.1 on Windows was
# confirmed (against a real installation) to fail with a cryptic Fortran
# runtime crash -- "forrtl: severe (29): file not found, unit N,
# file <chid>_1_1.sf.bnd" -- rather than a clear error when a generated
# output filename's full path crosses that limit. The chid is capped at 52
# characters (safe_chid() in generator.py: "EIE_" + up to 48), and the
# longest suffix FDS appends for an output file observed in testing is
# around 11 characters (e.g. "_1_1.sf.bnd", ".stdout.log"). 70 is a
# conservative margin above that. Fail clearly here rather than let FDS
# crash deep inside its own I/O layer with no indication of the real cause.
_MAX_SAFE_OUTPUT_DIR_PATH_LENGTH = 260 - 70


@dataclass(frozen=True)
class JobPaths:
    root: Path
    input_dir: Path
    output_dir: Path
    processed_dir: Path
    logs_dir: Path

    @property
    def scenario_json(self) -> Path:
        return self.input_dir / "scenario.json"

    @property
    def fds_file(self) -> Path:
        return self.input_dir / "case.fds"

    @property
    def summary_json(self) -> Path:
        return self.processed_dir / "result-summary.json"

    @property
    def manifest_json(self) -> Path:
        return self.processed_dir / "artifact-manifest.json"


def job_paths(job_root: Path, job_id: str) -> JobPaths:
    """Return isolated local paths for one job without permitting traversal."""
    if not _JOB_ID_RE.fullmatch(job_id):
        raise ValueError("Invalid job id for filesystem path")

    job_root_resolved = job_root.resolve()
    root = (job_root_resolved / job_id).resolve()
    if root.parent != job_root_resolved:
        raise ValueError("Resolved job directory escapes configured root")

    paths = JobPaths(
        root=root,
        input_dir=root / "input",
        output_dir=root / "output",
        processed_dir=root / "processed",
        logs_dir=root / "logs",
    )

    if len(str(paths.output_dir)) > _MAX_SAFE_OUTPUT_DIR_PATH_LENGTH:
        raise ValueError(
            f"EIE_FDS_JOB_ROOT resolves to a path too long for FDS output filenames to stay "
            f"under Windows' MAX_PATH: {paths.output_dir} "
            f"({len(str(paths.output_dir))} chars; must be <= {_MAX_SAFE_OUTPUT_DIR_PATH_LENGTH}). "
            "Configure EIE_FDS_JOB_ROOT to a shorter absolute path."
        )

    for directory in (paths.input_dir, paths.output_dir, paths.processed_dir, paths.logs_dir):
        directory.mkdir(parents=True, exist_ok=True)
    return paths


def resolve_artifact_path(job_root: Path, job_id: str, relative_key: str) -> Path:
    """Resolve a manifest-listed artifact key to an absolute path with no traversal.

    Callers must authorize the job before calling this, and must only accept
    relative_key values that appear verbatim in that job's own artifact
    manifest (see docs/SECURITY.md, audit item 22.13) -- never a raw path
    supplied directly by an HTTP client.
    """
    paths = job_paths(job_root, job_id)
    candidate = (paths.root / relative_key).resolve()
    try:
        candidate.relative_to(paths.root)
    except ValueError:
        raise ValueError("Artifact key resolves outside the job directory") from None
    return candidate
