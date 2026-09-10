"""Stateless preview/validate entry point invoked from Next.js via child_process
(see src/lib/fds/pythonPreview.ts), mirroring how calculations/run_module.py is
invoked by src/lib/calculations/runner.ts for the existing synchronous modules.

Reads a JSON envelope from stdin: {"command": "validate"|"preview", "scenario": {...}}
Writes a JSON result to stdout and a non-zero exit code on failure. Never
touches the database or launches FDS -- this is the request-time preview
path, not the worker.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import sys
from datetime import datetime, timezone

from .generator import generate_fds
from .models import Scenario
from .validation import Policy, ScenarioValidationError, validate_scenario


def main() -> None:
    envelope = json.load(sys.stdin)
    command = str(envelope.get("command", "preview"))

    policy_path = Path(os.environ["EIE_FDS_POLICY_FILE"])
    policy = Policy.from_dict(json.loads(policy_path.read_text(encoding="utf-8")))

    try:
        scenario = Scenario.from_dict(envelope["scenario"])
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
                "mesh": result.mesh.__dict__ if result.mesh else None,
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
                "mesh": {
                    "i": generated.mesh.i,
                    "j": generated.mesh.j,
                    "k": generated.mesh.k,
                    "totalCells": generated.mesh.total_cells,
                    "dxM": generated.mesh.dx_m,
                    "dyM": generated.mesh.dy_m,
                    "dzM": generated.mesh.dz_m,
                },
            },
            sys.stdout,
        )
        raise SystemExit(0)

    json.dump({"ok": False, "errors": [f"Unknown command: {command}"], "warnings": []}, sys.stdout)
    raise SystemExit(2)


if __name__ == "__main__":
    main()
