from __future__ import annotations

from pydantic import BaseModel, Field, model_validator


class ValidationCase(BaseModel):
    validation_case_name: str = Field(min_length=2)
    module_type: str = Field(min_length=2)
    gas_type: str = Field(min_length=2)
    cloud_volume_m3: float = Field(gt=0)
    confinement_category: str = "partially confined"
    congestion_category: str = "medium"
    ignition_location: str = "centre"
    target_distance_m: float = Field(gt=0)
    reference_pressure_kpa: float = Field(gt=0)
    reference_impulse_kpa_ms: float = Field(gt=0)
    bst_predicted_pressure_kpa: float = Field(gt=0)
    bst_predicted_impulse_kpa_ms: float = Field(gt=0)
    tno_predicted_pressure_kpa: float = Field(gt=0)
    tno_predicted_impulse_kpa_ms: float = Field(gt=0)
    pressure_correction_factor: float = Field(gt=0)
    impulse_correction_factor: float = Field(gt=0)
    source: str = ""
    quality_rating: str = "C"
    notes: str = ""

    @model_validator(mode="after")
    def validate_quality_rating(self) -> "ValidationCase":
        if self.quality_rating not in {"A", "B", "C", "D", "E"}:
            raise ValueError("Calibration quality rating must be one of A, B, C, D, or E.")
        return self
