from __future__ import annotations

import importlib
import json
import subprocess
import sys
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parent
RUN_MODULE = ROOT / "run_module.py"
EXPECTED_PYTHON = (3, 12)
EXPECTED_MODULE_KEYS = [
    "c-semem-explosion",
    "hazid-hazop-support",
    "consequence-modelling",
    "jet-fire-radiation",
    "smoke-fire-visibility",
    "pool-fire-thermal-radiation",
    "gas-dispersion-screening",
    "leak-frequency-parts-count",
    "oil-spill-dispersion",
    "process-safety-monte-carlo-lab",
    "qra",
    "release-flow-rates",
    "escape-evacuation-rescue",
    "consequence-scenario",
]
REQUIRED_IMPORTS = {
    "CoolProp": "coolprop",
    "SALib": "SALib",
    "numpy": "numpy",
    "pandas": "pandas",
    "pydantic": "pydantic",
    "docx": "python-docx",
    "openpyxl": "openpyxl",
    "pypdf": "pypdf",
    "pyproj": "pyproj",
    "reportlab": "reportlab",
    "scipy": "scipy",
    "shapely": "shapely",
}
REPRESENTATIVE_MODULE = "gas-dispersion-screening"


def _dumps(payload: Any) -> str:
    return json.dumps(payload, ensure_ascii=False, sort_keys=True)


def _run_module(args: list[str], stdin: str | None = None) -> dict[str, Any]:
    completed = subprocess.run(
        [sys.executable, str(RUN_MODULE), *args],
        input=stdin,
        cwd=ROOT.parent,
        text=True,
        capture_output=True,
        timeout=180,
        check=False,
    )
    if completed.returncode != 0:
        raise RuntimeError(
            _dumps(
                {
                    "command": ["run_module.py", *args],
                    "exitCode": completed.returncode,
                    "stdoutTail": completed.stdout[-1000:],
                    "stderrTail": completed.stderr[-1000:],
                }
            )
        )
    if not completed.stdout.strip():
        raise RuntimeError(_dumps({"command": ["run_module.py", *args], "error": "no stdout"}))
    return json.loads(completed.stdout)


def main() -> int:
    failures: list[str] = []
    schemas: dict[str, dict[str, Any]] = {}

    if sys.version_info[:2] != EXPECTED_PYTHON:
        failures.append(
            f"Expected Python {EXPECTED_PYTHON[0]}.{EXPECTED_PYTHON[1]}, "
            f"got {sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}."
        )

    if not RUN_MODULE.exists():
        failures.append(f"Missing calculation CLI at {RUN_MODULE.name}.")

    for import_name, package_name in REQUIRED_IMPORTS.items():
        try:
            importlib.import_module(import_name)
        except Exception as exc:
            failures.append(f"Missing or broken Python dependency {package_name}: {exc.__class__.__name__}: {exc}")

    if failures:
        sys.stderr.write(_dumps({"ok": False, "failures": failures}) + "\n")
        return 1

    try:
        listed = _run_module(["list"])
        modules = listed.get("modules")
        if not isinstance(modules, list):
            raise RuntimeError("list did not return a modules array")
        keys = [module.get("key") for module in modules if isinstance(module, dict)]
        if keys != EXPECTED_MODULE_KEYS:
            failures.append(_dumps({"expectedKeys": EXPECTED_MODULE_KEYS, "actualKeys": keys}))

        for key in EXPECTED_MODULE_KEYS:
            schema = _run_module(["schema", key])
            if schema.get("ok") is not True:
                failures.append(f"schema failed for {key}: {schema.get('error')}")
            schemas[key] = schema

        defaults = schemas[REPRESENTATIVE_MODULE].get("defaults")
        if not isinstance(defaults, dict):
            failures.append(f"{REPRESENTATIVE_MODULE} did not return object defaults.")
        else:
            result = _run_module(
                ["run", REPRESENTATIVE_MODULE],
                _dumps({"inputs": defaults, "actor": "EIE Training Preflight"}),
            )
            if result.get("ok") is not True:
                failures.append(f"representative run failed: {result.get('error')}")
    except Exception as exc:
        failures.append(str(exc))

    if failures:
        sys.stderr.write(_dumps({"ok": False, "failures": failures}) + "\n")
        return 1

    sys.stdout.write(
        _dumps(
            {
                "ok": True,
                "python": sys.version.split()[0],
                "modules": EXPECTED_MODULE_KEYS,
                "representativeRun": REPRESENTATIVE_MODULE,
            }
        )
        + "\n"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
