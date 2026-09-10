from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import re


_JOB_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")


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
