from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from .constants import CONFIG_VERSION
from .errors import ConfigurationError


@lru_cache(maxsize=4)
def load_config(version: str = CONFIG_VERSION) -> dict:
    if version != CONFIG_VERSION:
        raise ConfigurationError(f"Required local methodology configuration {version} is not installed.")
    path = Path(__file__).with_name("psmcl_config_v0_1_0.json")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        raise ConfigurationError(f"Unable to load local configuration {version}.", details={"path": str(path)}) from exc
    if data.get("configuration_version") != version:
        raise ConfigurationError(f"Configuration version mismatch: expected {version}.")
    return data
