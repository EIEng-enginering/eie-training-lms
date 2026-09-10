from __future__ import annotations

from pydantic import BaseModel, Field, model_validator


class GasCloudDefinition(BaseModel):
    scenario_name: str = Field(min_length=2)
    gas_type: str = Field(min_length=2)
    gas_reactivity_category: str = "medium"
    lower_heating_value_mj_kg: float | None = Field(default=None, gt=0)
    combustion_energy_mj_m3: float = Field(default=3.5, gt=0)
    stoichiometric_cloud_volume_m3: float = Field(gt=0)
    equivalent_reactive_cloud_volume_m3: float = Field(gt=0)
    cloud_length_m: float = Field(gt=0)
    cloud_width_m: float = Field(gt=0)
    cloud_height_m: float = Field(gt=0)
    cloud_centre_x_m: float = 0.0
    cloud_centre_y_m: float = 0.0
    cloud_centre_z_m: float = Field(default=1.5, ge=0)
    release_direction: str = "x+"
    ignition_location: str = "centre"
    ignition_delay_s: float = Field(default=0.0, ge=0)
    cloud_region_overlap: str = "full"
    selected_bst_severity_category: str | None = None
    selected_tno_strength_class: str | None = None
    notes_and_assumptions: str = ""

    @property
    def cloud_volume_m3(self) -> float:
        return self.cloud_length_m * self.cloud_width_m * self.cloud_height_m

    @property
    def equivalent_reactive_energy_mj(self) -> float:
        return self.equivalent_reactive_cloud_volume_m3 * self.combustion_energy_mj_m3

    @property
    def equivalent_reactive_energy_kj(self) -> float:
        return self.equivalent_reactive_energy_mj * 1000.0

    @model_validator(mode="after")
    def validate_cloud(self) -> "GasCloudDefinition":
        if self.equivalent_reactive_cloud_volume_m3 > self.stoichiometric_cloud_volume_m3:
            raise ValueError("equivalent_reactive_cloud_volume_m3 cannot exceed stoichiometric_cloud_volume_m3.")
        return self
