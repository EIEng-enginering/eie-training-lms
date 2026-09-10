from __future__ import annotations

from pydantic import BaseModel, Field, model_validator


class ModuleGeometry(BaseModel):
    module_name: str = Field(min_length=2)
    module_type: str = Field(min_length=2)
    module_length_m: float = Field(gt=0)
    module_width_m: float = Field(gt=0)
    module_height_m: float = Field(gt=0)
    deck_elevation_m: float = 0.0
    number_of_open_sides: int = Field(ge=0, le=4)
    wall_confinement_condition: str = "partially confined"
    roof_confinement_condition: str = "partially confined"
    deck_confinement_condition: str = "confined"
    ventilation_description: str = ""
    congestion_category: str = "medium"
    equipment_blockage_ratio: float = Field(ge=0.0, le=1.0, default=0.25)
    obstacle_spacing_m: float | None = Field(default=None, gt=0)
    pipe_rack_density: float | None = Field(default=None, ge=0)
    notes_and_assumptions: str = ""

    @property
    def module_volume_m3(self) -> float:
        return self.module_length_m * self.module_width_m * self.module_height_m

    @model_validator(mode="after")
    def validate_blockage(self) -> "ModuleGeometry":
        if self.pipe_rack_density is not None and self.pipe_rack_density > 1.0:
            raise ValueError("pipe_rack_density must be between 0 and 1 when provided.")
        return self

