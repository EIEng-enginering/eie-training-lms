from __future__ import annotations

from typing import Any


def scenario_rows_for_export(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [dict(row) for row in rows]

