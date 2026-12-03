from __future__ import annotations

import csv
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class CsvSeries:
    units: dict[str, str]
    columns: dict[str, list[float]]


def read_fds_csv(path: Path) -> CsvSeries:
    """Read common FDS CSV format with units row followed by column-name row.

    FDS global/device outputs commonly write a units row first and a labels row
    second. This parser also tolerates a single-header CSV for test/future use.
    Non-numeric cells become NaN and are omitted from extrema calculations.
    """
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        rows = [row for row in csv.reader(handle) if any(cell.strip() for cell in row)]

    if not rows:
        raise ValueError(f"CSV is empty: {path}")

    if len(rows) >= 2 and any("time" in cell.strip().lower() for cell in rows[1]):
        units_row = [cell.strip().strip('"') for cell in rows[0]]
        header_row = [cell.strip().strip('"') for cell in rows[1]]
        data_rows = rows[2:]
    else:
        units_row = [""] * len(rows[0])
        header_row = [cell.strip().strip('"') for cell in rows[0]]
        data_rows = rows[1:]

    if len(set(header_row)) != len(header_row):
        header_row = _dedupe_headers(header_row)

    units = {header_row[i]: units_row[i] if i < len(units_row) else "" for i in range(len(header_row))}
    columns: dict[str, list[float]] = {h: [] for h in header_row}

    for row in data_rows:
        for i, header in enumerate(header_row):
            if i >= len(row) or row[i].strip() == "":
                columns[header].append(float("nan"))
                continue
            try:
                columns[header].append(float(row[i]))
            except ValueError:
                columns[header].append(float("nan"))

    return CsvSeries(units=units, columns=columns)


def summarize_hrr(series: CsvSeries) -> dict[str, Any]:
    time = series.columns.get("Time", [])
    hrr = series.columns.get("HRR", [])
    peak_value, peak_time = _extreme_with_time(time, hrr, want_max=True)
    return {
        "units": series.units.get("HRR", ""),
        "timeUnit": series.units.get("Time", ""),
        "timeS": time,
        "hrr": hrr,
        "peakHrr": peak_value,
        "peakHrrTimeS": peak_time,
    }


def summarize_devices(series: CsvSeries) -> dict[str, Any]:
    time = series.columns.get("Time", [])
    devices: dict[str, Any] = {}
    for name, values in series.columns.items():
        if name == "Time":
            continue
        max_value, max_time = _extreme_with_time(time, values, want_max=True)
        min_value, min_time = _extreme_with_time(time, values, want_max=False)
        devices[name] = {
            "unit": series.units.get(name, ""),
            "values": values,
            "max": max_value,
            "maxTimeS": max_time,
            "min": min_value,
            "minTimeS": min_time,
        }
    return {"timeUnit": series.units.get("Time", ""), "timeS": time, "devices": devices}


def read_progress_steps(path: Path) -> dict[str, float] | None:
    """Return last known simulation time/wall time from `<CHID>_steps.csv`.

    Current FDS source writes a units row and a header row including
    `Wall Time`, `Step Size`, `Simulation Time`, `CPU Time`.
    """
    if not path.exists():
        return None
    data = read_fds_csv(path)
    sim = data.columns.get("Simulation Time", [])
    wall = data.columns.get("Wall Time", [])
    if not sim:
        return None
    return {"simulationTimeS": _last_finite(sim) or 0.0, "wallTimeS": _last_finite(wall) or 0.0}


def _dedupe_headers(headers: list[str]) -> list[str]:
    seen: dict[str, int] = {}
    result: list[str] = []
    for header in headers:
        count = seen.get(header, 0) + 1
        seen[header] = count
        result.append(header if count == 1 else f"{header}__{count}")
    return result


def _extreme_with_time(time: list[float], values: list[float], *, want_max: bool) -> tuple[float | None, float | None]:
    finite_pairs = [(t, v) for t, v in zip(time, values) if _is_finite(t) and _is_finite(v)]
    if not finite_pairs:
        return None, None
    key = lambda pair: pair[1]
    selected = max(finite_pairs, key=key) if want_max else min(finite_pairs, key=key)
    return selected[1], selected[0]


def _last_finite(values: list[float]) -> float | None:
    for value in reversed(values):
        if _is_finite(value):
            return value
    return None


def _is_finite(value: float) -> bool:
    return value == value and value not in (float("inf"), float("-inf"))
