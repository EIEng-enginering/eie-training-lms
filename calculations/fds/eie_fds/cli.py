from __future__ import annotations

import argparse
import json
from pathlib import Path

from .generator import generate_fds, write_fds
from .models import Scenario
from .validation import Policy, validate_scenario


def main() -> None:
    parser = argparse.ArgumentParser(description="EIE FDS deterministic model utilities")
    sub = parser.add_subparsers(dest="command", required=True)

    generate = sub.add_parser("generate")
    generate.add_argument("scenario", type=Path)
    generate.add_argument("policy", type=Path)
    generate.add_argument("output", type=Path)
    generate.add_argument("--job-id", default="local_test")
    generate.add_argument("--generated-at", default="1970-01-01T00:00:00+00:00")

    validate = sub.add_parser("validate")
    validate.add_argument("scenario", type=Path)
    validate.add_argument("policy", type=Path)

    args = parser.parse_args()
    scenario = Scenario.from_dict(json.loads(args.scenario.read_text(encoding="utf-8")))
    policy = Policy.from_dict(json.loads(args.policy.read_text(encoding="utf-8")))

    result = validate_scenario(scenario, policy)
    if args.command == "validate":
        print(json.dumps({
            "valid": result.is_valid,
            "errors": result.errors,
            "warnings": result.warnings,
            "mesh": result.mesh.__dict__ if result.mesh else None,
        }, indent=2))
        raise SystemExit(0 if result.is_valid else 2)

    result.raise_if_invalid()
    generated = generate_fds(scenario, policy, job_id=args.job_id, generated_at=args.generated_at)
    write_fds(args.output, generated)
    print(json.dumps({
        "output": str(args.output),
        "chid": generated.chid,
        "sha256": generated.sha256,
        "mesh": generated.mesh.__dict__,
    }, indent=2))


if __name__ == "__main__":
    main()
