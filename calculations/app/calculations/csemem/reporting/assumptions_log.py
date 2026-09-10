from __future__ import annotations

from typing import Any


def build_assumptions_log(entries: list[dict[str, Any]] | None, extra_lines: list[str] | None = None) -> list[dict[str, str]]:
    rows = [
        {
            "assumption": str(entry.get("assumption", "")),
            "basis": str(entry.get("basis", "")),
            "source": str(entry.get("source", "")),
        }
        for entry in (entries or [])
        if isinstance(entry, dict)
    ]
    for line in extra_lines or []:
        rows.append({"assumption": line, "basis": "Portal execution", "source": "C-SEMEM v1.0.0"})
    return rows

