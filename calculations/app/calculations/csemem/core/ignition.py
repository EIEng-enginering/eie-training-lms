from __future__ import annotations

from pydantic import BaseModel, Field


class IgnitionDefinition(BaseModel):
    ignition_location: str = "centre"
    ignition_delay_s: float = Field(default=0.0, ge=0)
    notes: str = ""

