from __future__ import annotations

import csv
import hashlib
import io
import json
import math
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any


class WindDataError(ValueError):
    pass


@dataclass(frozen=True)
class WindRecord:
    timestamp: str
    speed_m_s: float
    direction_from_deg: float | None
    u_m_s: float
    v_m_s: float
    source_index: int
    weight: float = 1.0
    is_calm: bool = False
    observed_speed_m_s: float | None = None
    observed_direction_from_deg: float | None = None
    metadata: dict[str, Any] = field(default_factory=dict)


def _canonical_hash(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")).hexdigest()


def normalize_direction_deg(direction_deg: float) -> float:
    if not math.isfinite(direction_deg):
        raise WindDataError("Wind direction must be finite.")
    return float(direction_deg) % 360.0


def wind_from_speed_direction_to_uv(speed_m_s: float, direction_from_deg: float) -> tuple[float, float]:
    if not math.isfinite(speed_m_s) or speed_m_s < 0.0:
        raise WindDataError("Wind speed must be finite and non-negative.")
    direction_to_rad = math.radians(normalize_direction_deg(direction_from_deg) + 180.0)
    return speed_m_s * math.sin(direction_to_rad), speed_m_s * math.cos(direction_to_rad)


def uv_to_speed_direction_from(u_m_s: float, v_m_s: float, *, calm_threshold_m_s: float = 1.0e-12) -> tuple[float, float | None]:
    if not math.isfinite(u_m_s) or not math.isfinite(v_m_s):
        raise WindDataError("Wind vector components must be finite.")
    speed = math.hypot(u_m_s, v_m_s)
    if speed <= calm_threshold_m_s:
        return 0.0, None
    direction_to_deg = math.degrees(math.atan2(u_m_s, v_m_s)) % 360.0
    return speed, normalize_direction_deg(direction_to_deg + 180.0)


def sector_index_from_direction(direction_from_deg: float, sector_count: int = 16) -> int:
    if sector_count <= 0:
        raise WindDataError("Direction sector count must be positive.")
    width = 360.0 / sector_count
    return int(math.floor(((normalize_direction_deg(direction_from_deg) + width / 2.0) % 360.0) / width))


def speed_bin_index(speed_m_s: float, speed_bin_edges_m_s: list[float], *, calm_threshold_m_s: float = 0.5) -> int:
    if not math.isfinite(speed_m_s) or speed_m_s < 0.0:
        raise WindDataError("Wind speed must be finite and non-negative.")
    if speed_m_s < calm_threshold_m_s:
        return -1
    edges = _validate_speed_edges(speed_bin_edges_m_s)
    bins = _speed_bin_bounds(edges, calm_threshold_m_s)
    for index, (lower, upper) in enumerate(bins):
        if speed_m_s >= lower and speed_m_s < upper:
            return index
    return len(bins) - 1


def speed_bin_label(index: int, speed_bin_edges_m_s: list[float], *, calm_threshold_m_s: float = 0.5) -> str:
    if index < 0:
        return "calm"
    edges = _validate_speed_edges(speed_bin_edges_m_s)
    bins = _speed_bin_bounds(edges, calm_threshold_m_s)
    lower, upper = bins[index]
    if math.isinf(upper):
        return f">={lower:g} m/s"
    return f"{lower:g}-{upper:g} m/s"


def direction_sector_label(index: int, sector_count: int = 16) -> str:
    labels_16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]
    if sector_count == 16:
        return labels_16[index % 16]
    width = 360.0 / sector_count
    centre = (index * width) % 360.0
    return f"{centre:g} deg"


def _validate_speed_edges(edges: list[float] | tuple[float, ...]) -> list[float]:
    parsed = [float(edge) for edge in edges]
    if not parsed:
        raise WindDataError("At least one wind-speed bin edge is required.")
    if any(not math.isfinite(edge) or edge < 0.0 for edge in parsed):
        raise WindDataError("Wind-speed bin edges must be finite and non-negative.")
    if any(parsed[index] >= parsed[index + 1] for index in range(len(parsed) - 1)):
        raise WindDataError("Wind-speed bin edges must be strictly increasing.")
    return parsed


def _speed_bin_bounds(edges: list[float], calm_threshold_m_s: float) -> list[tuple[float, float]]:
    if edges[0] > calm_threshold_m_s:
        bounds = [(calm_threshold_m_s, edges[0])]
        bounds.extend((edges[index], edges[index + 1]) for index in range(len(edges) - 1))
        bounds.append((edges[-1], math.inf))
        return bounds
    bounds = []
    for index, lower in enumerate(edges):
        upper = edges[index + 1] if index + 1 < len(edges) else math.inf
        bounds.append((max(lower, calm_threshold_m_s), upper))
    return bounds


def parse_timestamp(value: Any, *, record_label: str) -> str:
    if value is None or str(value).strip() == "":
        raise WindDataError(f"{record_label} timestamp is required.")
    text = str(value).strip()
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise WindDataError(f"{record_label} timestamp must be ISO-8601.") from exc
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise WindDataError(f"{record_label} timestamp must include a timezone offset.")
    return parsed.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def load_wind_records_from_csv_text(text: str) -> list[dict[str, Any]]:
    reader = csv.DictReader(io.StringIO(text or ""))
    if not reader.fieldnames:
        raise WindDataError("Wind CSV must include a header row.")
    return [dict(row) for row in reader]


def normalize_wind_records(raw_records: Any, *, calm_threshold_m_s: float = 0.5) -> tuple[list[WindRecord], dict[str, Any]]:
    if isinstance(raw_records, str):
        raw_records = load_wind_records_from_csv_text(raw_records)
    if isinstance(raw_records, dict):
        raw_records = raw_records.get("records", [])
    if not isinstance(raw_records, list):
        raise WindDataError("Wind records must be a list, a {'records': [...]} object, or CSV text.")

    records: list[WindRecord] = []
    seen_timestamps: set[str] = set()
    for index, row in enumerate(raw_records):
        if not isinstance(row, dict):
            raise WindDataError(f"wind_records[{index}] must be an object.")
        label = f"wind_records[{index}]"
        timestamp = parse_timestamp(row.get("timestamp") or row.get("time") or row.get("datetime"), record_label=label)
        if timestamp in seen_timestamps:
            raise WindDataError(f"{label} duplicate timestamp after UTC normalisation: {timestamp}.")
        seen_timestamps.add(timestamp)

        if row.get("u_m_s") not in (None, "") and row.get("v_m_s") not in (None, ""):
            u_m_s = _finite_float(row.get("u_m_s"), f"{label}.u_m_s")
            v_m_s = _finite_float(row.get("v_m_s"), f"{label}.v_m_s")
            observed_speed_m_s, observed_direction_from_deg = uv_to_speed_direction_from(u_m_s, v_m_s, calm_threshold_m_s=calm_threshold_m_s)
            is_calm = observed_speed_m_s < calm_threshold_m_s or observed_direction_from_deg is None
            speed_m_s = 0.0 if is_calm else observed_speed_m_s
            direction_from_deg = None if is_calm else observed_direction_from_deg
            if is_calm:
                u_m_s, v_m_s = 0.0, 0.0
        else:
            observed_speed_m_s = _finite_float(_first_present(row, "speed_m_s", "wind_speed_m_s"), f"{label}.speed_m_s", minimum=0.0)
            observed_direction_from_deg = None
            is_calm = observed_speed_m_s < calm_threshold_m_s
            if is_calm and row.get("direction_from_deg") in (None, "") and row.get("direction_deg") in (None, ""):
                speed_m_s = 0.0
                direction_from_deg = None
                u_m_s, v_m_s = 0.0, 0.0
            else:
                observed_direction_from_deg = normalize_direction_deg(_finite_float(_first_present(row, "direction_from_deg", "direction_deg"), f"{label}.direction_from_deg", minimum=0.0, maximum=360.0))
                if is_calm:
                    speed_m_s = 0.0
                    direction_from_deg = None
                    u_m_s, v_m_s = 0.0, 0.0
                else:
                    speed_m_s = observed_speed_m_s
                    direction_from_deg = observed_direction_from_deg
                    u_m_s, v_m_s = wind_from_speed_direction_to_uv(speed_m_s, direction_from_deg)

        weight = _finite_float(row.get("weight", 1.0), f"{label}.weight", minimum=0.0)
        metadata = {key: value for key, value in row.items() if key not in {"timestamp", "time", "datetime", "speed_m_s", "wind_speed_m_s", "direction_from_deg", "direction_deg", "u_m_s", "v_m_s", "weight"}}
        records.append(
            WindRecord(
                timestamp=timestamp,
                speed_m_s=round(speed_m_s, 12),
                direction_from_deg=None if direction_from_deg is None else round(direction_from_deg, 12),
                u_m_s=round(u_m_s, 12),
                v_m_s=round(v_m_s, 12),
                source_index=index,
                weight=round(weight, 12),
                is_calm=is_calm,
                observed_speed_m_s=round(observed_speed_m_s, 12),
                observed_direction_from_deg=None if observed_direction_from_deg is None else round(observed_direction_from_deg, 12),
                metadata=metadata,
            )
        )

    if not records:
        raise WindDataError("At least one wind record is required when probability analysis is enabled.")
    total_weight = sum(record.weight for record in records)
    if total_weight <= 0.0:
        raise WindDataError("Wind record weights must sum to a positive value.")

    quality = {
        "record_count": len(records),
        "duplicate_timestamp_count": 0,
        "calm_record_count": sum(1 for record in records if record.is_calm),
        "calm_threshold_m_s": calm_threshold_m_s,
        "selected_period_count": len(records),
        "excluded_record_count": 0,
        "quality_status": "usable_for_development_screening",
        "dataset_hash": wind_records_hash(records),
    }
    return records, quality


def wind_records_hash(records: list[WindRecord]) -> str:
    return "sha256:" + _canonical_hash([asdict(record) for record in records])


def _finite_float(value: Any, name: str, *, minimum: float | None = None, maximum: float | None = None) -> float:
    try:
        parsed = float(value)
    except (TypeError, ValueError) as exc:
        raise WindDataError(f"{name} must be numeric.") from exc
    if not math.isfinite(parsed):
        raise WindDataError(f"{name} must be finite.")
    if minimum is not None and parsed < minimum:
        raise WindDataError(f"{name} must be >= {minimum}.")
    if maximum is not None and parsed > maximum:
        raise WindDataError(f"{name} must be <= {maximum}.")
    return parsed


def _first_present(row: dict[str, Any], *keys: str) -> Any:
    for key in keys:
        value = row.get(key)
        if value not in (None, ""):
            return value
    return None
