from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def _json_default(value: Any) -> Any:
    if hasattr(value, "item") and callable(value.item):
        try:
            return value.item()
        except Exception:
            pass
    if hasattr(value, "tolist") and callable(value.tolist):
        return value.tolist()
    if isinstance(value, set):
        return list(value)
    if isinstance(value, Path):
        return str(value)
    raise TypeError(f"Object of type {type(value).__name__} is not JSON serializable")


SAMPLE_PAYLOADS = {
    "hazid-hazop-support": ROOT / "app" / "calculations" / "hazid_data" / "sample_payload.json",
    "consequence-modelling": ROOT / "app" / "calculations" / "fire_explosion_study_data" / "sample_payload.json",
    "escape-evacuation-rescue": ROOT / "app" / "calculations" / "eera_tr_data" / "sample_payload.json",
}


def _recommended_inputs(module_key: str, schema: list[dict[str, Any]]) -> dict[str, Any]:
    payload = _schema_defaults(schema)
    sample_path = SAMPLE_PAYLOADS.get(module_key)
    if sample_path and sample_path.exists():
        loaded = json.loads(sample_path.read_text(encoding="utf-8"))
        if isinstance(loaded, dict):
            payload.update(loaded)
    return payload

def dumps(payload: Any) -> str:
    return json.dumps(payload, default=_json_default, ensure_ascii=False)


def _schema_defaults(schema: list[dict[str, Any]]) -> dict[str, Any]:
    defaults: dict[str, Any] = {}
    for field in schema:
        if not isinstance(field, dict):
            continue
        name = field.get("name")
        if not isinstance(name, str) or not name:
            continue
        if "default" in field and field.get("default") is not None:
            defaults[name] = field.get("default")
    return defaults


def main() -> int:
    from app.calculations.registry import MODULE_REGISTRY, get_module_runner

    command = sys.argv[1] if len(sys.argv) > 1 else "list"
    if command == "list":
        modules = []
        for key, runner in MODULE_REGISTRY.items():
            modules.append(
                {
                    "key": runner.key,
                    "title": runner.title,
                    "version": runner.version,
                    "warning": runner.warning,
                }
            )
        sys.stdout.write(dumps({"modules": modules}))
        return 0

    if len(sys.argv) < 3:
        sys.stderr.write("usage: run_module.py list|schema|defaults|run <module-key>\n")
        return 2

    module_key = sys.argv[2]
    try:
        runner = get_module_runner(module_key)
    except KeyError:
        sys.stdout.write(dumps({"ok": False, "error": f"Unknown calculation module: {module_key}"}))
        return 1

    if command == "schema":
        schema = runner.input_schema()
        sys.stdout.write(
            dumps(
                {
                    "ok": True,
                    "key": runner.key,
                    "title": runner.title,
                    "version": runner.version,
                    "warning": runner.warning,
                    "inputSchema": schema,
                    "defaults": _recommended_inputs(module_key, schema),
                }
            )
        )
        return 0

    if command == "defaults":
        sys.stdout.write(dumps({"ok": True, "key": runner.key, "defaults": _schema_defaults(runner.input_schema())}))
        return 0

    if command == "run":
        from app.calculations.engine import EngineExecutionError, run_engine

        raw = sys.stdin.read()
        request = json.loads(raw) if raw.strip() else {}
        inputs = request.get("inputs") if isinstance(request, dict) else None
        if not isinstance(inputs, dict):
            inputs = request if isinstance(request, dict) else {}
        actor = "EIE Training"
        if isinstance(request, dict) and isinstance(request.get("actor"), str) and request["actor"].strip():
            actor = request["actor"].strip()
        # run_engine() is the one authoritative execution path (shared with
        # the consequence orchestrator, see docs/consequence/ARCHITECTURE.md
        # section 1) -- this CLI's own stdout contract is unchanged below.
        try:
            engine_result = run_engine(module_key, inputs, actor_name=actor)
        except EngineExecutionError as exc:
            sys.stdout.write(dumps({"ok": False, "error": exc.error, "validationError": exc.validation_error}))
            return 1
        sys.stdout.write(
            dumps(
                {
                    "ok": True,
                    "key": engine_result.module_key,
                    "version": engine_result.module_version,
                    "warning": engine_result.module_warning,
                    "result": engine_result.outputs,
                }
            )
        )
        return 0

    sys.stderr.write(f"unknown command: {command}\n")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())

