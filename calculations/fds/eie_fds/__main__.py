"""Stateless preview/validate entry point invoked from Next.js via child_process
(see src/lib/fds/pythonPreview.ts), mirroring how calculations/run_module.py is
invoked by src/lib/calculations/runner.ts for the existing synchronous modules.

Reads a JSON envelope from stdin: {"command": "validate"|"preview", "scenario": {...}}
Writes a JSON result to stdout and a non-zero exit code on failure. Never
touches the database or launches FDS -- this is the request-time preview
path, not the worker.

Dispatches on scenario["scenarioType"]: "PRESCRIBED_SURFACE_FIRE" (the
original, structured scenario) or "RAW_FDS_TEXT" (AI-authored raw FDS
namelist text, parsed/validated/re-serialized by raw_validation.py).
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import sys
from datetime import datetime, timezone

from .generator import generate_fds
from .models import Scenario
from .raw_validation import validate_raw_fds_text
from .validation import MeshMetrics, Policy, ScenarioValidationError, validate_scenario


def _mesh_json(mesh: MeshMetrics) -> dict:
    """camelCase mesh shape matching src/lib/fds/contracts.ts's MeshEstimate.

    MeshMetrics.__dict__ would emit Python's own snake_case field names
    (total_cells, dx_m, ...) instead -- a real bug found by actually
    submitting a job through the live web app: the validate command emitted
    the raw __dict__ while the preview command (below) already did this
    conversion, so validate's mesh silently didn't match what
    repository.ts::createQueuedJob expects, and BigInt(undefined) crashed
    with a 500 on every real submission.
    """
    return {
        "i": mesh.i,
        "j": mesh.j,
        "k": mesh.k,
        "totalCells": mesh.total_cells,
        "dxM": mesh.dx_m,
        "dyM": mesh.dy_m,
        "dzM": mesh.dz_m,
    }


def _handle_raw(command: str, scenario_data: dict, envelope: dict, policy: Policy) -> None:
    title = str(scenario_data.get("title", ""))
    raw_text = scenario_data.get("rawFdsText")
    if not isinstance(raw_text, str):
        json.dump({"ok": False, "errors": ["Malformed scenario: rawFdsText must be a string"], "warnings": []}, sys.stdout)
        raise SystemExit(2)

    job_id = str(envelope.get("jobId", "preview"))
    result, generated = validate_raw_fds_text(raw_text, policy, title=title, job_id=job_id)

    if command == "validate":
        json.dump(
            {
                "ok": result.is_valid,
                "errors": result.errors,
                "warnings": result.warnings,
                "mesh": _mesh_json(result.mesh) if result.mesh else None,
                "simulationTimeS": generated.simulation_time_s if generated else None,
            },
            sys.stdout,
        )
        raise SystemExit(0 if result.is_valid else 2)

    if command == "preview":
        if not result.is_valid or generated is None:
            json.dump({"ok": False, "errors": result.errors, "warnings": result.warnings}, sys.stdout)
            raise SystemExit(2)
        json.dump(
            {
                "ok": True,
                "fdsText": generated.text,
                "chid": generated.chid,
                "sha256": generated.sha256,
                "mesh": _mesh_json(generated.mesh),
                "simulationTimeS": generated.simulation_time_s,
            },
            sys.stdout,
        )
        raise SystemExit(0)

    json.dump({"ok": False, "errors": [f"Unknown command: {command}"], "warnings": []}, sys.stdout)
    raise SystemExit(2)


def _handle_structured(command: str, scenario_data: dict, envelope: dict, policy: Policy) -> None:
    try:
        scenario = Scenario.from_dict(scenario_data)
    except (KeyError, TypeError, ValueError) as exc:
        json.dump({"ok": False, "errors": [f"Malformed scenario: {exc}"], "warnings": []}, sys.stdout)
        raise SystemExit(2)

    if command == "validate":
        result = validate_scenario(scenario, policy)
        json.dump(
            {
                "ok": result.is_valid,
                "errors": result.errors,
                "warnings": result.warnings,
                "mesh": _mesh_json(result.mesh) if result.mesh else None,
                "simulationTimeS": scenario.simulation.t_end_s,
            },
            sys.stdout,
        )
        raise SystemExit(0 if result.is_valid else 2)

    if command == "preview":
        try:
            generated = generate_fds(
                scenario,
                policy,
                job_id=str(envelope.get("jobId", "preview")),
                generated_at=str(envelope.get("generatedAt") or datetime.now(timezone.utc).isoformat()),
                generator_version=os.getenv("EIE_FDS_GENERATOR_VERSION", "eie-fds-generator-0.1.0"),
                target_fds_version=os.getenv("EIE_FDS_TARGET_VERSION", "6.11.1"),
            )
        except ScenarioValidationError as exc:
            json.dump({"ok": False, "errors": exc.errors, "warnings": exc.warnings}, sys.stdout)
            raise SystemExit(2)

        json.dump(
            {
                "ok": True,
                "fdsText": generated.text,
                "chid": generated.chid,
                "sha256": generated.sha256,
                "mesh": _mesh_json(generated.mesh),
                "simulationTimeS": scenario.simulation.t_end_s,
            },
            sys.stdout,
        )
        raise SystemExit(0)

    json.dump({"ok": False, "errors": [f"Unknown command: {command}"], "warnings": []}, sys.stdout)
    raise SystemExit(2)


def main() -> None:
    envelope = json.load(sys.stdin)
    command = str(envelope.get("command", "preview"))

    policy_path = Path(os.environ["EIE_FDS_POLICY_FILE"])
    policy = Policy.from_dict(json.loads(policy_path.read_text(encoding="utf-8")))

    scenario_data = envelope.get("scenario")
    if not isinstance(scenario_data, dict):
        json.dump({"ok": False, "errors": ["Malformed scenario: expected a JSON object"], "warnings": []}, sys.stdout)
        raise SystemExit(2)

    if str(scenario_data.get("scenarioType", "")) == "RAW_FDS_TEXT":
        _handle_raw(command, scenario_data, envelope, policy)
    else:
        _handle_structured(command, scenario_data, envelope, policy)


if __name__ == "__main__":
    main()
