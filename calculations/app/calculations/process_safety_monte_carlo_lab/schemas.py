"""Lightweight schema documentation objects.

The existing portal may use Pydantic models. Codex should adapt these documented
shapes to the repository's established Pydantic/schema conventions rather than
creating a second schema framework.
"""
from __future__ import annotations

COMMON_RESULT_FIELDS = [
    "warning", "metrics", "module_result", "warnings", "assumptions",
    "calculation_log", "time_series", "tables", "charts", "export_metadata",
    "hashes", "result_hash",
]

WARNING_FIELDS = [
    "code", "severity", "scope", "message", "technical_detail", "affected_fields",
    "sample_count_affected", "requires_acknowledgement", "reference_id",
]
