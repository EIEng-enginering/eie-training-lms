from __future__ import annotations

from dataclasses import dataclass
import json
import os
from pathlib import Path

from .validation import Policy


@dataclass(frozen=True)
class Settings:
    database_url: str
    fds_executable: Path
    job_root: Path
    policy: Policy
    worker_id: str
    poll_seconds: float
    heartbeat_seconds: float
    lease_seconds: float
    generator_version: str
    postprocessor_version: str
    target_fds_version: str

    @classmethod
    def from_env(cls) -> "Settings":
        policy_path = Path(_required("EIE_FDS_POLICY_FILE"))
        policy = Policy.from_dict(json.loads(policy_path.read_text(encoding="utf-8")))
        heartbeat_seconds = float(os.getenv("EIE_FDS_HEARTBEAT_SECONDS", "10"))
        return cls(
            database_url=_required("DATABASE_URL"),
            fds_executable=Path(_required("EIE_FDS_EXECUTABLE")),
            job_root=Path(_required("EIE_FDS_JOB_ROOT")),
            policy=policy,
            worker_id=os.getenv("EIE_FDS_WORKER_ID", "local-worker"),
            poll_seconds=float(os.getenv("EIE_FDS_POLL_SECONDS", "2")),
            heartbeat_seconds=heartbeat_seconds,
            # A lease must comfortably outlive the heartbeat interval so a live
            # worker never loses its own claim between heartbeats.
            lease_seconds=float(os.getenv("EIE_FDS_LEASE_SECONDS", str(max(60.0, heartbeat_seconds * 4)))),
            generator_version=os.getenv("EIE_FDS_GENERATOR_VERSION", "eie-fds-generator-0.1.0"),
            postprocessor_version=os.getenv("EIE_FDS_POSTPROCESSOR_VERSION", "eie-fds-postprocessor-0.1.0"),
            target_fds_version=os.getenv("EIE_FDS_TARGET_VERSION", "6.11.1"),
        )


def _required(name: str) -> str:
    value = os.getenv(name)
    if not value:
        raise RuntimeError(f"Required environment variable is missing: {name}")
    return value
