from __future__ import annotations

from datetime import datetime, timezone
from hashlib import sha256
import json
import shutil
import time
import traceback

from .config import Settings
from .db import ClaimedJob, FdsJobDb
from .generator import generate_fds, write_fds
from .manifest import build_artifact_manifest
from .models import Scenario
from .postprocess import build_result_summary, write_slice_artifacts
from .raw_validation import validate_raw_fds_text
from .runner import run_fds
from .storage import job_paths
from .validation import ScenarioValidationError, validate_scenario


def canonical_text_sha256(value: str) -> str:
    return sha256(value.encode("utf-8")).hexdigest()


def _safe_manifest(paths) -> dict | None:
    """Best-effort artifact manifest for a failed job -- whatever partial
    output/.out/.smv/log files FDS wrote before failing. Never lets a
    manifest-building problem mask the real failure being recorded."""
    try:
        return build_artifact_manifest(paths.root)
    except Exception:
        return None


def sha256_file(path) -> str:
    digest = sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def run_worker_forever(settings: Settings) -> None:
    if not settings.fds_executable.exists():
        raise FileNotFoundError(
            f"Configured FDS executable does not exist: {settings.fds_executable}. "
            "Set FDS_EXECUTABLE_PATH / EIE_FDS_EXECUTABLE before starting the worker."
        )
    executable_sha256 = sha256_file(settings.fds_executable)

    db = FdsJobDb(settings.database_url, settings.worker_id, settings.lease_seconds)
    print(f"EIE FDS worker starting: {settings.worker_id}")
    print(f"Target FDS version: {settings.target_fds_version} (not independently verified against the binary)")
    print(f"Executable: {settings.fds_executable}")
    print(f"Executable SHA-256: {executable_sha256}")
    print(f"Job root: {settings.job_root}")

    while True:
        job = db.claim_next()
        if job is None:
            time.sleep(settings.poll_seconds)
            continue
        if job.attempt_count > settings.policy.max_worker_attempts:
            db.fail(
                job.id,
                status="FAILED_EXECUTION",
                error_code="MAX_WORKER_ATTEMPTS_EXCEEDED",
                message=(
                    f"Job was claimed {job.attempt_count} times (limit "
                    f"{settings.policy.max_worker_attempts}) without completing; likely repeated worker loss"
                ),
            )
            continue
        _process_job(settings, db, job, executable_sha256)


def _process_job(settings: Settings, db: FdsJobDb, job: ClaimedJob, executable_sha256: str) -> None:
    paths = job_paths(settings.job_root, job.id)
    try:
        actual_hash = canonical_text_sha256(job.scenario_canonical_json)
        if actual_hash != job.scenario_hash or actual_hash != job.approved_scenario_hash:
            db.fail(
                job.id,
                status="FAILED_VALIDATION",
                error_code="SCENARIO_HASH_MISMATCH",
                message="Approved scenario hash does not match the queued scenario snapshot",
            )
            return

        parsed_canonical = json.loads(job.scenario_canonical_json)
        if parsed_canonical != job.scenario_json:
            db.fail(
                job.id, status="FAILED_VALIDATION", error_code="SCENARIO_CANONICAL_MISMATCH",
                message="scenarioJson does not match scenarioCanonicalJson",
            )
            return
        is_raw = str(parsed_canonical.get("scenarioType", "")) == "RAW_FDS_TEXT"
        scenario: Scenario | None = None
        scenario_slices: tuple = ()

        if is_raw:
            raw_result, raw_generated = validate_raw_fds_text(
                str(parsed_canonical.get("rawFdsText", "")),
                settings.policy,
                title=str(parsed_canonical.get("title", "")),
                job_id=job.id,
            )
            raw_result.raise_if_invalid()
            assert raw_generated is not None
            generated = raw_generated
            t_end_s = raw_generated.simulation_time_s
        else:
            scenario = Scenario.from_dict(parsed_canonical)
            validation = validate_scenario(scenario, settings.policy)
            validation.raise_if_invalid()
            assert validation.mesh is not None
            scenario_slices = scenario.slices
            t_end_s = scenario.simulation.t_end_s

            generated_at = datetime.now(timezone.utc).isoformat()
            generated = generate_fds(
                scenario,
                settings.policy,
                job_id=job.id,
                generated_at=generated_at,
                generator_version=settings.generator_version,
                target_fds_version=settings.target_fds_version,
            )

        paths.scenario_json.write_text(
            json.dumps(parsed_canonical, indent=2, sort_keys=True), encoding="utf-8"
        )
        write_fds(paths.fds_file, generated)

        # Keep immutable input copy in input/ and an execution copy in output/ so
        # FDS writes all solver products into one isolated output directory.
        execution_fds = paths.output_dir / "case.fds"
        shutil.copy2(paths.fds_file, execution_fds)

        db.set_running(
            job.id,
            generator_version=settings.generator_version,
            fds_version=settings.target_fds_version,
            fds_executable_sha256=executable_sha256,
            input_sha256=generated.sha256,
        )

        run_result = run_fds(
            executable=settings.fds_executable,
            fds_file=execution_fds,
            output_dir=paths.output_dir,
            chid=generated.chid,
            t_end_s=t_end_s,
            max_wall_clock_s=settings.policy.max_wall_clock_s,
            max_output_bytes=settings.policy.max_job_output_bytes,
            heartbeat_seconds=settings.heartbeat_seconds,
            cancel_check=lambda: db.cancellation_requested(job.id),
            heartbeat=lambda: db.heartbeat(job.id),
            progress_callback=lambda sim, frac: db.set_progress(job.id, sim, frac),
        )

        if run_result.cancelled:
            db.fail(
                job.id, status="CANCELLED", error_code="USER_CANCELLED",
                message="Simulation cancelled by authorized user request",
                exit_code=run_result.exit_code, elapsed=run_result.elapsed_wall_seconds,
                artifact_manifest=_safe_manifest(paths),
            )
            return
        if run_result.output_quota_exceeded:
            db.fail(
                job.id, status="FAILED_EXECUTION", error_code="OUTPUT_QUOTA_EXCEEDED",
                message=f"Job output exceeded the policy limit of {settings.policy.max_job_output_bytes:,} bytes",
                exit_code=run_result.exit_code, elapsed=run_result.elapsed_wall_seconds,
                artifact_manifest=_safe_manifest(paths),
            )
            return
        if run_result.timed_out:
            db.fail(
                job.id, status="TIMED_OUT", error_code="WALL_CLOCK_TIMEOUT",
                message=f"Simulation exceeded wall-clock policy limit of {settings.policy.max_wall_clock_s} s",
                exit_code=run_result.exit_code, elapsed=run_result.elapsed_wall_seconds,
                artifact_manifest=_safe_manifest(paths),
            )
            return
        if run_result.exit_code != 0:
            db.fail(
                job.id, status="FAILED_EXECUTION", error_code="FDS_NONZERO_EXIT",
                message=f"FDS exited with code {run_result.exit_code}",
                exit_code=run_result.exit_code, elapsed=run_result.elapsed_wall_seconds,
                artifact_manifest=_safe_manifest(paths),
            )
            return

        db.set_postprocessing(job.id, run_result.exit_code, run_result.elapsed_wall_seconds)

        mesh_json = {
            "i": generated.mesh.i, "j": generated.mesh.j, "k": generated.mesh.k,
            "totalCells": generated.mesh.total_cells,
            "dxM": generated.mesh.dx_m, "dyM": generated.mesh.dy_m, "dzM": generated.mesh.dz_m,
        }
        summary = build_result_summary(
            output_dir=paths.output_dir,
            chid=generated.chid,
            solver_version=settings.target_fds_version,
            elapsed_wall_seconds=run_result.elapsed_wall_seconds,
            mesh=mesh_json,
        )
        if scenario_slices:
            # Only supported for the structured scenario: it relies on FDS's
            # "<chid>_<mesh>_<n>.sf" file numbering matching generate_fds's own
            # deterministic &SLCF emission order, which raw-mode input doesn't
            # have (see docs/fds/KNOWN_LIMITATIONS_AND_TODOS.md).
            slice_warnings = write_slice_artifacts(
                output_dir=paths.output_dir,
                processed_dir=paths.processed_dir,
                chid=generated.chid,
                scenario=scenario,
                dx_m=generated.mesh.dx_m,
                dy_m=generated.mesh.dy_m,
                dz_m=generated.mesh.dz_m,
            )
            summary["warnings"].extend(slice_warnings)
        elif is_raw:
            summary["warnings"].append(
                "Animated slice-field visualization is not available for RAW_FDS_TEXT jobs in this "
                "version; use the Smokeview 'Open in Smokeview' button to view slice output."
            )
        paths.summary_json.write_text(json.dumps(summary, indent=2), encoding="utf-8")
        manifest = build_artifact_manifest(paths.root)
        paths.manifest_json.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

        db.complete(
            job.id,
            result_summary=summary,
            artifact_manifest=manifest,
            postprocessor_version=settings.postprocessor_version,
        )

    except ScenarioValidationError as exc:
        db.fail(
            job.id,
            status="FAILED_VALIDATION",
            error_code="SCENARIO_VALIDATION_FAILED",
            message=" | ".join(exc.errors),
            artifact_manifest=_safe_manifest(paths),
        )
    except Exception as exc:
        traceback.print_exc()
        # Conservatively classify unexpected failures before/around FDS as execution failures.
        db.fail(
            job.id,
            status="FAILED_EXECUTION",
            error_code=type(exc).__name__.upper(),
            message=str(exc),
            artifact_manifest=_safe_manifest(paths),
        )


def main() -> None:
    run_worker_forever(Settings.from_env())


if __name__ == "__main__":
    main()
