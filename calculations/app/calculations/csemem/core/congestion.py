from __future__ import annotations

from pydantic import BaseModel, Field


CONGESTION_CATEGORIES = ["low", "medium", "high", "very high"]


class CongestedRegion(BaseModel):
    region_name: str = Field(min_length=2)
    x_m: float
    y_m: float
    z_m: float = Field(ge=0)
    length_m: float = Field(gt=0)
    width_m: float = Field(gt=0)
    height_m: float = Field(gt=0)
    congestion_category: str = "medium"
    confinement_category: str = "partially confined"
    equipment_volume_m3: float | None = Field(default=None, ge=0)
    blockage_ratio: float | None = Field(default=None, ge=0, le=1)
    obstacle_spacing_m: float | None = Field(default=None, gt=0)
    region_notes: str = ""

    @property
    def region_volume_m3(self) -> float:
        return self.length_m * self.width_m * self.height_m

