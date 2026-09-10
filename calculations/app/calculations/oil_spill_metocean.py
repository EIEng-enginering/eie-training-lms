from __future__ import annotations

import hashlib
import json
import math
from dataclasses import asdict, dataclass, field
from typing import Any

from .oil_spill_wind_data import (
    WindDataError,
    normalize_direction_deg,
    parse_timestamp,
    uv_to_speed_direction_from,
    wind_from_speed_direction_to_uv,
)


class MetoceanDataError(ValueError):
    pass


@dataclass(frozen=True)
class MatchedMetoceanRecord:
    timestamp: str
    wind_speed_m_s: float
    wind_direction_from_deg: float | None
    wind_u_m_s: float
    wind_v_m_s: float
    current_speed_m_s: float
    current_direction_to_deg: float | None
    current_u_m_s: float
    current_v_m_s: float
    source_index: int
    weight: float = 1.0
    record_id: str | None = None
    is_calm_wind: bool = False
    observed_wind_speed_m_s: float | None = None
    observed_wind_direction_from_deg: float | None = None
    tide_u_m_s: float = 0.0
    tide_v_m_s: float = 0.0
    tide_height_m: float | None = None
    total_current_u_m_s: float = 0.0
    total_current_v_m_s: float = 0.0
    total_current_speed_m_s: float = 0.0
    total_current_direction_to_deg: float | None = None
    current_composition: str = "residual_current_only"
    quality_status: str = "accepted"
    metadata: dict[str, Any] = field(default_factory=dict)


def canonical_hash(value: Any) -> str:
    return "sha256:" + hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")).hexdigest()


def current_speed_direction_to_uv(speed_m_s: float, direction_to_deg: float) -> tuple[float, float]:
    if not math.isfinite(speed_m_s) or speed_m_s < 0.0:
        raise MetoceanDataError("Current speed must be finite and non-negative.")
    theta = math.radians(normalize_direction_deg(direction_to_deg))
    return speed_m_s * math.sin(theta), speed_m_s * math.cos(theta)


def uv_to_current_speed_direction_to(u_m_s: float, v_m_s: float, *, calm_threshold_m_s: float = 1.0e-12) -> tuple[float, float | None]:
    if not math.isfinite(u_m_s) or not math.isfinite(v_m_s):
        raise MetoceanDataError("Current vector components must be finite.")
    speed = math.hypot(u_m_s, v_m_s)
    if speed <= calm_threshold_m_s:
        return 0.0, None
    return speed, normalize_direction_deg(math.degrees(math.atan2(u_m_s, v_m_s)))


def normalize_matched_metocean_records(raw_records: Any, *, calm_threshold_m_s: float = 0.5) -> tuple[list[MatchedMetoceanRecord], dict[str, Any]]:
    if isinstance(raw_records, dict):
        raw_records = raw_records.get("records", [])
    if not isinstance(raw_records, list):
        raise MetoceanDataError("Matched metocean records must be a list or a {'records': [...]} object.")

    records: list[MatchedMetoceanRecord] = []
    seen_timestamps: set[str] = set()
    for index, row in enumerate(raw_records):
        if not isinstance(row, dict):
            raise MetoceanDataError(f"matched_metocean_records[{index}] must be an object.")
        label = f"matched_metocean_records[{index}]"
        timestamp = parse_timestamp(row.get("timestamp_utc") or row.get("timestamp") or row.get("time"), record_label=label)
        if timestamp in seen_timestamps:
            raise MetoceanDataError(f"{label} duplicate timestamp after UTC normalisation: {timestamp}.")
        seen_timestamps.add(timestamp)

        wind_u, wind_v, observed_wind_speed, observed_wind_direction, wind_speed, wind_direction, is_calm = _parse_wind(row, label, calm_threshold_m_s)
        current_u, current_v, current_speed, current_direction = _parse_current(row, label)
        tide_u = _finite_float(row.get("tide_u_m_s", 0.0), f"{label}.tide_u_m_s")
        tide_v = _finite_float(row.get("tide_v_m_s", 0.0), f"{label}.tide_v_m_s")
        tide_height = None if row.get("tide_height_m") in (None, "") else _finite_float(row.get("tide_height_m"), f"{label}.tide_height_m")
        total_u = current_u + tide_u
        total_v = current_v + tide_v
        total_speed, total_direction = uv_to_current_speed_direction_to(total_u, total_v)
        has_tide = abs(tide_u) > 0.0 or abs(tide_v) > 0.0 or tide_height is not None
        composition = "residual_plus_record_tide" if has_tide else "residual_current_only"
        weight = _finite_float(row.get("weight", 1.0), f"{label}.weight", minimum=0.0)
        metadata = {
            key: value
            for key, value in row.items()
            if key
            not in {
                "timestamp",
                "timestamp_utc",
                "time",
                "wind_u_m_s",
                "wind_v_m_s",
                "u10_east_m_s",
                "v10_north_m_s",
                "wind_speed_m_s",
                "speed_m_s",
                "wind_direction_from_deg",
                "direction_from_deg",
                "current_u_m_s",
                "current_v_m_s",
                "residual_current_u_m_s",
                "residual_current_v_m_s",
                "current_speed_m_s",
                "current_direction_to_deg",
                "tide_u_m_s",
                "tide_v_m_s",
                "tide_height_m",
                "weight",
                "source_record_id",
                "record_id",
            }
        }
        records.append(
            MatchedMetoceanRecord(
                timestamp=timestamp,
                wind_speed_m_s=round(wind_speed, 12),
                wind_direction_from_deg=None if wind_direction is None else round(wind_direction, 12),
                wind_u_m_s=round(wind_u, 12),
                wind_v_m_s=round(wind_v, 12),
                current_speed_m_s=round(current_speed, 12),
                current_direction_to_deg=None if current_direction is None else round(current_direction, 12),
                current_u_m_s=round(current_u, 12),
                current_v_m_s=round(current_v, 12),
                source_index=index,
                weight=round(weight, 12),
                record_id=str(row.get("source_record_id") or row.get("record_id") or f"matched-{index + 1:06d}"),
                is_calm_wind=is_calm,
                observed_wind_speed_m_s=round(observed_wind_speed, 12),
                observed_wind_direction_from_deg=None if observed_wind_direction is None else round(observed_wind_direction, 12),
                tide_u_m_s=round(tide_u, 12),
                tide_v_m_s=round(tide_v, 12),
                tide_height_m=None if tide_height is None else round(tide_height, 12),
                total_current_u_m_s=round(total_u, 12),
                total_current_v_m_s=round(total_v, 12),
                total_current_speed_m_s=round(total_speed, 12),
                total_current_direction_to_deg=None if total_direction is None else round(total_direction, 12),
                current_composition=composition,
                quality_status=str(row.get("quality_status") or row.get("quality_flag") or "accepted"),
                metadata=metadata,
            )
        )

    if not records:
        raise MetoceanDataError("At least one matched metocean record is required.")
    total_weight = sum(record.weight for record in records)
    if total_weight <= 0.0:
        raise MetoceanDataError("Matched metocean record weights must sum to a positive value.")

    return records, {
        "record_count": len(records),
        "positive_weight_record_count": sum(1 for record in records if record.weight > 0.0),
        "duplicate_timestamp_count": 0,
        "calm_wind_record_count": sum(1 for record in records if record.is_calm_wind),
        "selected_period_count": len(records),
        "quality_status": "usable_for_development_screening",
        "current_pairing": "wind_and_current_from_same_utc_record",
        "dataset_hash": canonical_hash([asdict(record) for record in records]),
    }


def build_matched_member_plan(
    records: list[MatchedMetoceanRecord],
    *,
    target_members: int,
    random_seed: int,
    max_members: int = 50,
    method: str = "exact_matched_records",
) -> dict[str, Any]:
    if target_members <= 0:
        raise ValueError("target_members must be positive.")
    if method not in {"exact_matched_records", "deterministic_weighted_matched_records"}:
        raise ValueError(f"Unsupported matched metocean sampling method: {method}.")
    positive_records = [record for record in records if record.weight > 0.0]
    if not positive_records:
        raise ValueError("At least one positive-weight matched metocean record is required.")
    if len(positive_records) > int(max_members):
        raise ValueError("Exact matched-record sampling requires max_members to be at least the number of positive-weight records.")
    total_weight = sum(record.weight for record in positive_records)
    members = []
    for member_index, record in enumerate(positive_records):
        members.append(
            {
                "member_id": member_index + 1,
                "weight": round(record.weight / total_weight, 12),
                "source_record_index": record.source_index,
                "source_record_id": record.record_id,
                "source_timestamp": record.timestamp,
                "wind_speed_m_s": 0.0 if record.is_calm_wind else record.wind_speed_m_s,
                "wind_direction_from_deg": None if record.is_calm_wind else record.wind_direction_from_deg,
                "wind_direction_convention": "meteorological_from",
                "wind_u_m_s": 0.0 if record.is_calm_wind else record.wind_u_m_s,
                "wind_v_m_s": 0.0 if record.is_calm_wind else record.wind_v_m_s,
                "is_calm": record.is_calm_wind,
                "observed_wind_speed_m_s": record.observed_wind_speed_m_s,
                "observed_wind_direction_from_deg": record.observed_wind_direction_from_deg,
                "surface_current_speed_m_s": record.total_current_speed_m_s,
                "surface_current_direction_deg": 0.0 if record.total_current_direction_to_deg is None else record.total_current_direction_to_deg,
                "current_direction_convention": "oceanographic_to",
                "current_u_m_s": record.total_current_u_m_s,
                "current_v_m_s": record.total_current_v_m_s,
                "residual_current_u_m_s": record.current_u_m_s,
                "residual_current_v_m_s": record.current_v_m_s,
                "tide_u_m_s": record.tide_u_m_s,
                "tide_v_m_s": record.tide_v_m_s,
                "tide_height_m": record.tide_height_m,
                "current_composition": record.current_composition,
                "forcing_hash": canonical_hash(asdict(record)),
            }
        )
    plan = {
        "sampling_method": "exact_matched_records",
        "requested_members": int(target_members),
        "completed_members": len(members),
        "max_members": int(max_members),
        "random_seed": int(random_seed),
        "common_random_numbers": True,
        "excluded_zero_weight_record_count": len(records) - len(positive_records),
        "wind_current_pairing": "matched_same_record",
        "members": members,
        "total_weight": round(sum(float(member["weight"]) for member in members), 12),
        "record_hash": canonical_hash([asdict(record) for record in records]),
    }
    plan["member_plan_hash"] = canonical_hash(plan)
    return plan


def _parse_wind(row: dict[str, Any], label: str, calm_threshold_m_s: float) -> tuple[float, float, float, float | None, float, float | None, bool]:
    if _has_any(row, "wind_u_m_s", "u10_east_m_s") and _has_any(row, "wind_v_m_s", "v10_north_m_s"):
        u_m_s = _finite_float(_first_present(row, "wind_u_m_s", "u10_east_m_s"), f"{label}.wind_u_m_s")
        v_m_s = _finite_float(_first_present(row, "wind_v_m_s", "v10_north_m_s"), f"{label}.wind_v_m_s")
        try:
            observed_speed, observed_direction = uv_to_speed_direction_from(u_m_s, v_m_s, calm_threshold_m_s=calm_threshold_m_s)
        except WindDataError as exc:
            raise MetoceanDataError(str(exc)) from exc
        is_calm = observed_speed < calm_threshold_m_s or observed_direction is None
        return (0.0, 0.0, observed_speed, observed_direction, 0.0, None, True) if is_calm else (u_m_s, v_m_s, observed_speed, observed_direction, observed_speed, observed_direction, False)

    observed_speed = _finite_float(_first_present(row, "wind_speed_m_s", "speed_m_s"), f"{label}.wind_speed_m_s", minimum=0.0)
    is_calm = observed_speed < calm_threshold_m_s
    direction_value = _first_present(row, "wind_direction_from_deg", "direction_from_deg")
    if is_calm and direction_value in (None, ""):
        return 0.0, 0.0, observed_speed, None, 0.0, None, True
    observed_direction = normalize_direction_deg(_finite_float(direction_value, f"{label}.wind_direction_from_deg", minimum=0.0, maximum=360.0))
    if is_calm:
        return 0.0, 0.0, observed_speed, observed_direction, 0.0, None, True
    try:
        u_m_s, v_m_s = wind_from_speed_direction_to_uv(observed_speed, observed_direction)
    except WindDataError as exc:
        raise MetoceanDataError(str(exc)) from exc
    return u_m_s, v_m_s, observed_speed, observed_direction, observed_speed, observed_direction, False


def _parse_current(row: dict[str, Any], label: str) -> tuple[float, float, float, float | None]:
    if _has_any(row, "current_u_m_s", "residual_current_u_m_s") and _has_any(row, "current_v_m_s", "residual_current_v_m_s"):
        u_m_s = _finite_float(_first_present(row, "current_u_m_s", "residual_current_u_m_s"), f"{label}.current_u_m_s")
        v_m_s = _finite_float(_first_present(row, "current_v_m_s", "residual_current_v_m_s"), f"{label}.current_v_m_s")
        speed, direction = uv_to_current_speed_direction_to(u_m_s, v_m_s)
        return u_m_s, v_m_s, speed, direction
    speed = _finite_float(row.get("current_speed_m_s"), f"{label}.current_speed_m_s", minimum=0.0)
    direction = normalize_direction_deg(_finite_float(row.get("current_direction_to_deg"), f"{label}.current_direction_to_deg", minimum=0.0, maximum=360.0)) if speed > 0.0 else None
    if direction is None:
        return 0.0, 0.0, 0.0, None
    u_m_s, v_m_s = current_speed_direction_to_uv(speed, direction)
    return u_m_s, v_m_s, speed, direction


def _finite_float(value: Any, name: str, *, minimum: float | None = None, maximum: float | None = None) -> float:
    try:
        parsed = float(value)
    except (TypeError, ValueError) as exc:
        raise MetoceanDataError(f"{name} must be numeric.") from exc
    if not math.isfinite(parsed):
        raise MetoceanDataError(f"{name} must be finite.")
    if minimum is not None and parsed < minimum:
        raise MetoceanDataError(f"{name} must be >= {minimum}.")
    if maximum is not None and parsed > maximum:
        raise MetoceanDataError(f"{name} must be <= {maximum}.")
    return parsed


def _first_present(row: dict[str, Any], *keys: str) -> Any:
    for key in keys:
        value = row.get(key)
        if value not in (None, ""):
            return value
    return None


def _has_any(row: dict[str, Any], *keys: str) -> bool:
    return any(row.get(key) not in (None, "") for key in keys)
