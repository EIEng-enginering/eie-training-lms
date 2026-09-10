"""Canonical SHA-256 helpers. Scientific hashes exclude wall-clock timestamps."""
from __future__ import annotations

import dataclasses
import hashlib
import json
import math
from pathlib import Path
from typing import Any

import numpy as np


def _normalise(obj: Any) -> Any:
    if dataclasses.is_dataclass(obj):
        return _normalise(dataclasses.asdict(obj))
    if isinstance(obj, dict):
        return {str(k): _normalise(v) for k, v in sorted(obj.items(), key=lambda kv: str(kv[0]))}
    if isinstance(obj, (list, tuple)):
        return [_normalise(v) for v in obj]
    if isinstance(obj, np.ndarray):
        return [_normalise(v) for v in obj.tolist()]
    if isinstance(obj, np.generic):
        return _normalise(obj.item())
    if isinstance(obj, float):
        if not math.isfinite(obj):
            raise ValueError("Non-finite values cannot be hashed canonically")
        if obj == 0.0:
            return 0.0
        return float(format(obj, ".17g"))
    if isinstance(obj, Path):
        return str(obj)
    return obj


def canonical_json_bytes(obj: Any) -> bytes:
    normalised = _normalise(obj)
    return json.dumps(
        normalised,
        ensure_ascii=True,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    ).encode("utf-8")


def sha256_canonical(obj: Any) -> str:
    return "sha256:" + hashlib.sha256(canonical_json_bytes(obj)).hexdigest()


def sha256_file(path: str | Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return "sha256:" + h.hexdigest()


def package_source_hash(package_dir: str | Path) -> str:
    package_dir = Path(package_dir)
    records = []
    for path in sorted(package_dir.glob("*.py")):
        records.append({"name": path.name, "sha256": sha256_file(path)})
    for path in sorted(package_dir.glob("*.json")):
        records.append({"name": path.name, "sha256": sha256_file(path)})
    return sha256_canonical(records)
