from __future__ import annotations

from hashlib import sha256
from pathlib import Path
from typing import Any


def sha256_file(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def build_artifact_manifest(job_root: Path) -> dict[str, Any]:
    artifacts: list[dict[str, Any]] = []
    for path in sorted(p for p in job_root.rglob("*") if p.is_file()):
        rel = path.relative_to(job_root).as_posix()
        artifacts.append({"key": rel, "sizeBytes": path.stat().st_size, "sha256": sha256_file(path)})
    return {"artifacts": artifacts}


def directory_size_bytes(root: Path) -> int:
    """Sum file sizes under root. Used to enforce the output-volume quota
    (audit item 22.9) while FDS is still running, not only after it exits."""
    total = 0
    for path in root.rglob("*"):
        if path.is_file():
            try:
                total += path.stat().st_size
            except OSError:
                continue
    return total
