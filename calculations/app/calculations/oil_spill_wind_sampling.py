from __future__ import annotations

import hashlib
import json
from dataclasses import asdict
from typing import Any

from .oil_spill_wind_data import WindRecord


def _canonical_hash(value: Any) -> str:
    return "sha256:" + hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")).hexdigest()


def build_member_plan(
    records: list[WindRecord],
    *,
    target_members: int,
    random_seed: int,
    max_members: int = 50,
    method: str = "exact_weighted_records",
) -> dict[str, Any]:
    if target_members <= 0:
        raise ValueError("target_members must be positive.")
    if not records:
        raise ValueError("At least one wind record is required for ensemble sampling.")
    requested_members = int(target_members)
    positive_records = [record for record in records if float(record.weight) > 0.0]
    if not positive_records:
        raise ValueError("At least one positive-weight wind record is required for ensemble sampling.")
    if len(positive_records) > int(max_members):
        raise ValueError("Exact weighted-record sampling requires max_members to be at least the number of positive-weight records.")
    if method not in {"exact_weighted_records", "deterministic_weighted_empirical_records"}:
        raise ValueError(f"Unsupported wind probability sampling method: {method}.")
    total_record_weight = sum(float(record.weight) for record in positive_records)
    if total_record_weight <= 0.0:
        raise ValueError("Positive wind record weights must sum to a positive value.")
    members = []
    for member_index, record in enumerate(positive_records):
        is_calm = bool(record.is_calm or record.direction_from_deg is None or record.speed_m_s <= 0.0)
        members.append(
            {
                "member_id": member_index + 1,
                "weight": round(float(record.weight) / total_record_weight, 12),
                "wind_speed_m_s": 0.0 if is_calm else record.speed_m_s,
                "wind_direction_from_deg": None if is_calm else record.direction_from_deg,
                "wind_direction_convention": "meteorological_from",
                "u_m_s": 0.0 if is_calm else record.u_m_s,
                "v_m_s": 0.0 if is_calm else record.v_m_s,
                "is_calm": is_calm,
                "observed_wind_speed_m_s": record.observed_speed_m_s,
                "observed_wind_direction_from_deg": record.observed_direction_from_deg,
                "source_record_index": record.source_index,
                "source_timestamp": record.timestamp,
                "forcing_hash": _canonical_hash(asdict(record)),
            }
        )
    plan = {
        "sampling_method": "exact_weighted_records",
        "requested_members": requested_members,
        "completed_members": len(members),
        "max_members": max_members,
        "random_seed": int(random_seed),
        "common_random_numbers": True,
        "excluded_zero_weight_record_count": len(records) - len(positive_records),
        "members": members,
        "total_weight": round(sum(float(member["weight"]) for member in members), 12),
        "record_hash": _canonical_hash([asdict(record) for record in records]),
    }
    plan["member_plan_hash"] = _canonical_hash(plan)
    return plan
