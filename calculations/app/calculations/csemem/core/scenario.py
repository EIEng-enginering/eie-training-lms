from __future__ import annotations

from pydantic import BaseModel, Field, model_validator


class ScenarioDefinition(BaseModel):
    scenario_name: str = Field(min_length=2)
    gas_cloud_name: str = Field(min_length=2)
    congested_region_name: str | None = None
    primary_method: str | None = None
    include_tno_comparison: bool = True
    include_tnt_screening: bool = True
    selected_target_names: list[str] = Field(default_factory=list)
    bst_severity_category: str | None = None
    bst_selection_reason: str = ""
    tno_strength_class: str | None = None
    use_calibration: bool = True
    calibration_profile_name: str = "Default"
    notes: str = ""
    release_frequency_per_year: float = Field(default=1.0e-3, ge=0)
    ignition_probability: float = Field(default=0.1, ge=0, le=1)
    wind_direction_probability: float = Field(default=1.0, gt=0, le=1)
    scenario_probability_factor: float = Field(default=1.0, gt=0)

    @model_validator(mode="after")
    def validate_method_selection(self) -> "ScenarioDefinition":
        if self.primary_method != "BST":
            raise ValueError("BST is the only allowed primary method for C-SEMEM scenarios. TNO is comparison-only and TNT is screening-only.")
        if not self.bst_severity_category or not self.bst_severity_category.strip():
            raise ValueError("BST severity category must be explicitly provided for every scenario.")
        if self.include_tno_comparison and (not self.tno_strength_class or not self.tno_strength_class.strip()):
            raise ValueError("TNO strength class must be explicitly provided when TNO comparison is enabled.")
        return self
