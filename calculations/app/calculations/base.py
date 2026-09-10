from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any


class CalculationModule(ABC):
    key: str
    version: str
    title: str
    warning: str

    @abstractmethod
    def input_schema(self) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError
