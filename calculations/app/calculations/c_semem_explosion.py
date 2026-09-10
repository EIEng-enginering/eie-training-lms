from __future__ import annotations

import csv
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
from pydantic import BaseModel, Field, ValidationError, model_validator

from .base import CalculationModule
from .csemem.calibration.calibration_database import (
    calibration_statistics,
    filter_matching_cases,
    parse_validation_cases,
    select_calibration_cases,
    scenario_inside_calibration_range,
)
from .csemem.calibration.calibration_factors import (
    DEFAULT_FACTOR_KEYS,
    apply_calibration,
    identity_factor_payload,
    normalise_factor_payload,
)
from .csemem.calibration.uncertainty import apply_uncertainty, derive_uncertainty_factors
from .csemem.calibration.validation_case import ValidationCase
from .csemem.core.confinement import CONFINEMENT_CATEGORIES, confinement_score
from .csemem.core.congestion import CONGESTION_CATEGORIES, CongestedRegion
from .csemem.core.gas_cloud import GasCloudDefinition
from .csemem.core.module_geometry import ModuleGeometry
from .csemem.core.scenario import ScenarioDefinition
from .csemem.core.targets import TargetDefinition
from .csemem.methods.bst import calculate_bst_result, filter_bst_curve
from .csemem.methods.reflection import apply_reflection_factor
from .csemem.methods.tno_multi_energy import calculate_tno_result, filter_tno_curve
from .csemem.methods.tnt_screening import calculate_tnt_screening
from .csemem.methods.pressure_impulse import validate_curve_dataframe
from .csemem.probabilistic.exceedance_curve import build_exceedance_curve, select_design_accidental_load
from .csemem.probabilistic.scenario_weighting import scenario_annual_frequency
from .csemem.reporting.assumptions_log import build_assumptions_log
from .csemem.reporting.limitations import GLOBAL_WARNINGS, MANDATORY_LIMITATION_TEXT

DATA_DIR = Path(__file__).resolve().parent / "csemem" / "data"
MODULE_VERSION = "v1.0.1"
DATASET_KIND_OPTIONS = {
    "bst_curves": "BST curve data",
    "tno_curves": "TNO Multi-Energy curve data",
    "calibration_cases": "Calibration / validation cases",
    "fuel_library": "Fuel reference data",
    "module_templates": "Module template data",
}
DEMO_DATASET_FILES = {
    "bst_curves": "demo_bst_curves.csv",
    "tno_curves": "demo_tno_curves.csv",
    "calibration_cases": "demo_calibration_data.csv",
    "fuel_library": "demo_fuels.csv",
    "module_templates": "demo_modules.csv",
}
TARGET_TYPE_OPTIONS = ["wall", "deck", "equipment", "escape route", "blast wall", "structural member", "other"]
PRIMARY_METHOD_OPTIONS = ["BST"]
QUALITY_RATINGS = ["A", "B", "C", "D", "E"]
BST_SUGGESTION_TEXT = (
    "Suggested from gas reactivity, congestion, and confinement only. The engineer must review and confirm or override."
)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def safe_float(value: Any, fallback: float = 0.0) -> float:
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return fallback
    if not math.isfinite(parsed):
        return fallback
    return parsed


def safe_int(value: Any, fallback: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return fallback


class ProjectSetup(BaseModel):
    project_title: str = "C-SEMEM Demonstration Project"
    calculation_purpose: str = "Preliminary offshore module vapour-cloud explosion overpressure screening."
    project_reference: str = "CSEMEM-DEMO-001"
    analyst: str = "Portal User"
    notes: str = "DEMONSTRATION DATA ONLY — NOT FOR DESIGN USE."


class DatasetReference(BaseModel):
    source_type: str = "demo"
    dataset_kind: str
    file_name: str
    row_count: int = 0
    rows: list[dict[str, Any]] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    imported_at: str = Field(default_factory=now_iso)


class DatasetCollection(BaseModel):
    use_demo_datasets: bool = True
    bst_curves: DatasetReference | None = None
    tno_curves: DatasetReference | None = None
    calibration_cases: DatasetReference | None = None
    fuel_library: DatasetReference | None = None
    module_templates: DatasetReference | None = None


class MethodSelection(BaseModel):
    primary_method: str | None = None
    include_tno_comparison: bool = True
    include_tnt_screening: bool = True
    bst_vs_tno_warning_threshold_percent: float = Field(default=50.0, gt=0)
    tnt_parameters: dict[str, float] = Field(
        default_factory=lambda: {
            "equivalency_factor": 0.03,
            "pressure_fit_a_kpa": 480.0,
            "pressure_fit_b_kpa": 32.0,
            "pressure_fit_c_kpa": 3.0,
            "impulse_fit_a_kpa_ms": 1600.0,
            "impulse_fit_b_kpa_ms": 40.0,
        }
    )
    reflected_pressure_factor: float = Field(default=2.0, ge=1.0)

    @model_validator(mode="after")
    def validate_primary_method(self) -> "MethodSelection":
        if self.primary_method != "BST":
            raise ValueError("BST is the only allowed primary_method for C-SEMEM. TNO is comparison-only and TNT is screening-only.")
        return self


class CalibrationConfiguration(BaseModel):
    enabled: bool = True
    selected_case_names: list[str] = Field(default_factory=list)
    factor_overrides: dict[str, float] = Field(default_factory=dict)
    quality_override: str | None = None


class UncertaintyConfiguration(BaseModel):
    method_lower_factor: float = Field(default=0.85, gt=0)
    method_upper_factor: float = Field(default=1.15, gt=0)
    quality_lower_factor: float = Field(default=0.9, gt=0)
    quality_upper_factor: float = Field(default=1.1, gt=0)
    congestion_lower_factor: float = Field(default=0.95, gt=0)
    congestion_upper_factor: float = Field(default=1.05, gt=0)
    confinement_lower_factor: float = Field(default=0.95, gt=0)
    confinement_upper_factor: float = Field(default=1.05, gt=0)
    cloud_lower_factor: float = Field(default=0.9, gt=0)
    cloud_upper_factor: float = Field(default=1.1, gt=0)


class SensitivityConfiguration(BaseModel):
    cloud_volume_factors: list[float] = Field(default_factory=lambda: [0.5, 0.75, 1.0, 1.25, 1.5])
    target_distance_factors: list[float] = Field(default_factory=lambda: [0.75, 1.0, 1.25, 1.5])
    calibration_factor_multipliers: list[float] = Field(default_factory=lambda: [0.8, 1.0, 1.2])
    severity_categories: list[str] = Field(default_factory=lambda: ["S1", "S2", "S3"])


class ProbabilisticConfiguration(BaseModel):
    enabled: bool = True
    target_exceedance_frequency_per_year: float = Field(default=1.0e-4, gt=0)
    design_accidental_load_basis: str = "User-defined exceedance frequency"


class AssumptionEntry(BaseModel):
    assumption: str
    basis: str
    source: str


class CSEMEMPayload(BaseModel):
    project_setup: ProjectSetup = Field(default_factory=ProjectSetup)
    module_geometry: ModuleGeometry
    congested_regions: list[CongestedRegion] = Field(default_factory=list)
    gas_clouds: list[GasCloudDefinition] = Field(default_factory=list)
    targets: list[TargetDefinition] = Field(default_factory=list)
    method_selection: MethodSelection = Field(default_factory=MethodSelection)
    datasets: DatasetCollection = Field(default_factory=DatasetCollection)
    calibration: CalibrationConfiguration = Field(default_factory=CalibrationConfiguration)
    uncertainty: UncertaintyConfiguration = Field(default_factory=UncertaintyConfiguration)
    scenarios: list[ScenarioDefinition] = Field(default_factory=list)
    sensitivity: SensitivityConfiguration = Field(default_factory=SensitivityConfiguration)
    probabilistic: ProbabilisticConfiguration = Field(default_factory=ProbabilisticConfiguration)
    assumptions_log: list[AssumptionEntry] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_links(self) -> "CSEMEMPayload":
        gas_names = {row.scenario_name for row in self.gas_clouds}
        region_names = {row.region_name for row in self.congested_regions}
        target_names = {row.target_name for row in self.targets}

        if not self.congested_regions:
            raise ValueError("At least one congested region is required.")
        if not self.gas_clouds:
            raise ValueError("At least one gas cloud definition is required.")
        if not self.targets:
            raise ValueError("At least one target is required.")
        if not self.scenarios:
            raise ValueError("At least one scenario is required.")

        for scenario in self.scenarios:
            if scenario.gas_cloud_name not in gas_names:
                raise ValueError(f"Scenario '{scenario.scenario_name}' references unknown gas cloud '{scenario.gas_cloud_name}'.")
            if scenario.congested_region_name and scenario.congested_region_name not in region_names:
                raise ValueError(
                    f"Scenario '{scenario.scenario_name}' references unknown congested region '{scenario.congested_region_name}'."
                )
            if scenario.selected_target_names:
                missing = [name for name in scenario.selected_target_names if name not in target_names]
                if missing:
                    raise ValueError(
                        f"Scenario '{scenario.scenario_name}' references unknown target(s): {', '.join(missing)}."
                    )
        if self.module_geometry.module_volume_m3 <= 0:
            raise ValueError("Module volume must be positive.")
        return self


def demo_dataset_reference(dataset_kind: str) -> DatasetReference:
    frame, warning = load_dataset_frame_from_path(DATA_DIR / DEMO_DATASET_FILES[dataset_kind], dataset_kind)
    return DatasetReference(
        source_type="demo",
        dataset_kind=dataset_kind,
        file_name=DEMO_DATASET_FILES[dataset_kind],
        row_count=len(frame.index),
        rows=_frame_to_rows(frame),
        warnings=warning,
    )


def default_payload_dict() -> dict[str, Any]:
    module_geometry = {
        "module_name": "Compression Train Demonstration Module",
        "module_type": "Compression Module",
        "module_length_m": 24.0,
        "module_width_m": 16.0,
        "module_height_m": 10.0,
        "deck_elevation_m": 22.0,
        "number_of_open_sides": 1,
        "wall_confinement_condition": "partially confined",
        "roof_confinement_condition": "partially confined",
        "deck_confinement_condition": "confined",
        "ventilation_description": "Mechanical ventilation plus single dominant open side.",
        "congestion_category": "high",
        "equipment_blockage_ratio": 0.35,
        "obstacle_spacing_m": 2.5,
        "pipe_rack_density": 0.4,
        "notes_and_assumptions": "DEMONSTRATION DATA ONLY — NOT FOR DESIGN USE.",
    }
    congested_regions = [
        {
            "region_name": "Primary Compressor Bay",
            "x_m": 8.0,
            "y_m": 0.0,
            "z_m": 0.0,
            "length_m": 14.0,
            "width_m": 10.0,
            "height_m": 8.0,
            "congestion_category": "high",
            "confinement_category": "partially confined",
            "equipment_volume_m3": 120.0,
            "blockage_ratio": 0.32,
            "obstacle_spacing_m": 2.0,
            "region_notes": "Demonstration congested region.",
        }
    ]
    gas_clouds = [
        {
            "scenario_name": "Methane Cloud A",
            "gas_type": "Methane",
            "gas_reactivity_category": "medium",
            "lower_heating_value_mj_kg": 50.0,
            "combustion_energy_mj_m3": 3.5,
            "stoichiometric_cloud_volume_m3": 180.0,
            "equivalent_reactive_cloud_volume_m3": 150.0,
            "cloud_length_m": 18.0,
            "cloud_width_m": 10.0,
            "cloud_height_m": 3.0,
            "cloud_centre_x_m": 12.0,
            "cloud_centre_y_m": 0.0,
            "cloud_centre_z_m": 1.5,
            "release_direction": "x+",
            "ignition_location": "centre",
            "ignition_delay_s": 6.0,
            "cloud_region_overlap": "full",
            "selected_bst_severity_category": "S2",
            "selected_tno_strength_class": "Class 5",
            "notes_and_assumptions": "Demonstration methane cloud.",
        },
        {
            "scenario_name": "Propane Cloud B",
            "gas_type": "Propane",
            "gas_reactivity_category": "high",
            "lower_heating_value_mj_kg": 46.4,
            "combustion_energy_mj_m3": 4.7,
            "stoichiometric_cloud_volume_m3": 120.0,
            "equivalent_reactive_cloud_volume_m3": 95.0,
            "cloud_length_m": 15.0,
            "cloud_width_m": 8.0,
            "cloud_height_m": 2.8,
            "cloud_centre_x_m": 10.0,
            "cloud_centre_y_m": 2.0,
            "cloud_centre_z_m": 1.5,
            "release_direction": "x+",
            "ignition_location": "end",
            "ignition_delay_s": 4.0,
            "cloud_region_overlap": "partial",
            "selected_bst_severity_category": "S3",
            "selected_tno_strength_class": "Class 6",
            "notes_and_assumptions": "Demonstration propane cloud.",
        },
    ]
    targets = [
        {
            "target_name": "Escape Route A",
            "target_type": "escape route",
            "x_m": 22.0,
            "y_m": 0.0,
            "z_m": 1.5,
            "orientation": "normal",
            "side_on_pressure_required": True,
            "reflected_pressure_required": False,
            "impulse_required": True,
            "notes": "Main escape route check point.",
        },
        {
            "target_name": "Blast Wall 1",
            "target_type": "blast wall",
            "x_m": 28.0,
            "y_m": 0.0,
            "z_m": 2.0,
            "orientation": "normal",
            "side_on_pressure_required": True,
            "reflected_pressure_required": True,
            "impulse_required": True,
            "notes": "Primary blast wall.",
        },
        {
            "target_name": "Equipment Item 1",
            "target_type": "equipment",
            "x_m": 18.0,
            "y_m": 4.0,
            "z_m": 2.0,
            "orientation": "normal",
            "side_on_pressure_required": True,
            "reflected_pressure_required": False,
            "impulse_required": True,
            "notes": "Representative equipment target.",
        },
    ]
    scenarios = [
        {
            "scenario_name": "Methane Demo Scenario",
            "gas_cloud_name": "Methane Cloud A",
            "congested_region_name": "Primary Compressor Bay",
            "primary_method": "BST",
            "include_tno_comparison": True,
            "include_tnt_screening": True,
            "selected_target_names": ["Escape Route A", "Blast Wall 1", "Equipment Item 1"],
            "bst_severity_category": "S2",
            "bst_selection_reason": BST_SUGGESTION_TEXT,
            "tno_strength_class": "Class 5",
            "use_calibration": True,
            "calibration_profile_name": "Default",
            "notes": "Demonstration methane explosion scenario.",
            "release_frequency_per_year": 1.2e-3,
            "ignition_probability": 0.12,
            "wind_direction_probability": 1.0,
            "scenario_probability_factor": 1.0,
        },
        {
            "scenario_name": "Propane Demo Scenario",
            "gas_cloud_name": "Propane Cloud B",
            "congested_region_name": "Primary Compressor Bay",
            "primary_method": "BST",
            "include_tno_comparison": True,
            "include_tnt_screening": True,
            "selected_target_names": ["Escape Route A", "Blast Wall 1", "Equipment Item 1"],
            "bst_severity_category": "S3",
            "bst_selection_reason": BST_SUGGESTION_TEXT,
            "tno_strength_class": "Class 6",
            "use_calibration": True,
            "calibration_profile_name": "Default",
            "notes": "Demonstration propane explosion scenario.",
            "release_frequency_per_year": 8.0e-4,
            "ignition_probability": 0.15,
            "wind_direction_probability": 1.0,
            "scenario_probability_factor": 1.0,
        },
    ]
    return {
        "project_setup": ProjectSetup().model_dump(),
        "module_geometry": module_geometry,
        "congested_regions": congested_regions,
        "gas_clouds": gas_clouds,
        "targets": targets,
        "method_selection": MethodSelection(primary_method="BST").model_dump(),
        "datasets": DatasetCollection(use_demo_datasets=True).model_dump(),
        "calibration": CalibrationConfiguration().model_dump(),
        "uncertainty": UncertaintyConfiguration().model_dump(),
        "scenarios": scenarios,
        "sensitivity": SensitivityConfiguration().model_dump(),
        "probabilistic": ProbabilisticConfiguration().model_dump(),
        "assumptions_log": [
            {
                "assumption": "Bundled demonstration datasets are used until the user imports project-specific curve and calibration files.",
                "basis": "Portal default for v1 module usability",
                "source": f"C-SEMEM {MODULE_VERSION}",
            }
        ],
    }


def _frame_to_rows(frame: pd.DataFrame) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for record in frame.to_dict(orient="records"):
        normalized: dict[str, Any] = {}
        for key, value in record.items():
            if pd.isna(value):
                normalized[key] = None
            elif hasattr(value, "item"):
                normalized[key] = value.item()
            else:
                normalized[key] = value
        rows.append(normalized)
    return rows


def load_dataset_frame_from_path(path: Path, dataset_kind: str) -> tuple[pd.DataFrame, list[str]]:
    warnings: list[str] = []
    suffix = path.suffix.lower()
    if suffix not in {".csv", ".xlsx", ".xls"}:
        raise ValueError("Only CSV and Excel datasets are supported.")

    if suffix == ".csv":
        with path.open("r", encoding="utf-8", errors="ignore") as handle:
            first_line = handle.readline().strip().lower()
        skiprows = 1 if first_line.startswith("banner,") else 0
        frame = pd.read_csv(path, skiprows=skiprows)
    else:
        preview = pd.read_excel(path, nrows=1, header=None)
        skiprows = 1 if not preview.empty and str(preview.iloc[0, 0]).strip().lower() == "banner" else 0
        frame = pd.read_excel(path, skiprows=skiprows)

    frame = frame.rename(columns={column: str(column).strip() for column in frame.columns})
    if "banner" in frame.columns:
        warnings.append(str(frame.iloc[0].get("banner") or "DEMONSTRATION DATA ONLY — NOT FOR DESIGN USE."))
        frame = frame.drop(columns=["banner"])

    expected_columns = {
        "bst_curves": ["severity_class", "scaled_distance", "side_on_overpressure"],
        "tno_curves": ["strength_class", "scaled_distance", "side_on_overpressure"],
        "calibration_cases": ["validation_case_name", "module_type", "gas_type", "cloud_volume_m3"],
        "fuel_library": ["gas_type", "gas_reactivity_category", "combustion_energy_mj_m3"],
        "module_templates": ["module_name", "module_type", "module_length_m"],
    }[dataset_kind]
    missing = [column for column in expected_columns if column not in frame.columns]
    if missing:
        raise ValueError(
            f"{DATASET_KIND_OPTIONS[dataset_kind]} is missing required column(s): {', '.join(missing)}."
        )
    if dataset_kind == "bst_curves":
        frame = validate_curve_dataframe(frame, class_column="severity_class", dataset_label=DATASET_KIND_OPTIONS[dataset_kind])
    elif dataset_kind == "tno_curves":
        frame = validate_curve_dataframe(frame, class_column="strength_class", dataset_label=DATASET_KIND_OPTIONS[dataset_kind])
    return frame, warnings


def parse_csemem_dataset_file(dataset_kind: str, path: Path) -> dict[str, Any]:
    if dataset_kind not in DATASET_KIND_OPTIONS:
        raise ValueError("Unsupported C-SEMEM dataset kind.")
    frame, warnings = load_dataset_frame_from_path(path, dataset_kind)
    return {
        "source_type": "upload",
        "dataset_kind": dataset_kind,
        "file_name": path.name,
        "row_count": len(frame.index),
        "rows": _frame_to_rows(frame),
        "warnings": warnings,
        "imported_at": now_iso(),
    }


def _dataset_frame_from_reference(reference: DatasetReference | None, dataset_kind: str, use_demo: bool) -> tuple[pd.DataFrame, list[str], str]:
    if reference and reference.rows:
        frame = pd.DataFrame(reference.rows)
        if dataset_kind == "bst_curves":
            frame = validate_curve_dataframe(frame, class_column="severity_class", dataset_label=DATASET_KIND_OPTIONS[dataset_kind])
        elif dataset_kind == "tno_curves":
            frame = validate_curve_dataframe(frame, class_column="strength_class", dataset_label=DATASET_KIND_OPTIONS[dataset_kind])
        return frame, list(reference.warnings), reference.file_name
    if use_demo:
        demo = demo_dataset_reference(dataset_kind)
        return pd.DataFrame(demo.rows), list(demo.warnings), demo.file_name
    raise ValueError(f"{DATASET_KIND_OPTIONS[dataset_kind]} has not been provided for this case.")


def _reactivity_score(label: str) -> int:
    lookup = {"low": 1, "medium": 2, "high": 3, "very high": 4}
    return lookup.get(label.strip().lower(), 2)


def suggest_bst_severity(
    *,
    gas_reactivity_category: str,
    congestion_category: str,
    confinement_category: str,
    available_categories: list[str],
) -> str:
    raw_score = _reactivity_score(gas_reactivity_category) + CONGESTION_CATEGORIES.index(congestion_category) + confinement_score(confinement_category)
    ordered = sorted(available_categories)
    if raw_score <= 4:
        preferred = "S1"
    elif raw_score <= 6:
        preferred = "S2"
    else:
        preferred = "S3"
    return preferred if preferred in ordered else ordered[min(len(ordered) - 1, 0)]


def _band_label_kpa(pressure_kpa: float) -> str:
    if pressure_kpa >= 300:
        return "Critical"
    if pressure_kpa >= 150:
        return "Severe"
    if pressure_kpa >= 70:
        return "High"
    if pressure_kpa >= 20:
        return "Moderate"
    return "Low"


def _quality_sort_key(rating: str | None) -> int:
    if rating in QUALITY_RATINGS:
        return QUALITY_RATINGS.index(rating)
    return len(QUALITY_RATINGS)


def _primary_method_result(
    method_name: str,
    *,
    bst_result: dict[str, Any],
    tno_result: dict[str, Any] | None,
    tnt_result: dict[str, Any] | None,
) -> dict[str, Any]:
    if method_name != "BST":
        raise ValueError(
            "BST must remain the governing primary method in C-SEMEM. "
            "TNO is comparison-only and TNT equivalent is screening-only."
    )
    return bst_result


def _dedupe_strings(values: list[str]) -> list[str]:
    return list(dict.fromkeys(value for value in values if value))


def _calibration_source_summary(cases: list[ValidationCase]) -> str:
    sources = sorted({case.source.strip() for case in cases if case.source.strip()})
    return ", ".join(sources) if sources else "Not available"


class CSEMEMExplosionModule(CalculationModule):
    key = "c-semem-explosion"
    version = MODULE_VERSION
    title = "Module Explosion (C-SEMEM)"
    warning = (
        "C-SEMEM is a semi-empirical preliminary engineering tool only. It is not a validated CFD replacement and "
        "is not a substitute for a certified offshore fire and explosion assessment."
    )

    def input_schema(self) -> list[dict[str, Any]]:
        defaults = default_payload_dict()
        return [
            {
                "name": "project_setup",
                "label": "Project setup",
                "type": "table",
                "required": True,
                "default": defaults["project_setup"],
                "helpText": "Project title, purpose, analyst details, and high-level notes for the C-SEMEM case.",
            },
            {
                "name": "module_geometry",
                "label": "Module geometry",
                "type": "table",
                "required": True,
                "default": defaults["module_geometry"],
                "helpText": "Offshore module dimensions, confinement, ventilation, and congestion basis.",
            },
            {
                "name": "congested_regions",
                "label": "Congested regions",
                "type": "table",
                "required": True,
                "default": defaults["congested_regions"],
                "helpText": "Structured row editor for congested-region definitions inside the module.",
            },
            {
                "name": "gas_clouds",
                "label": "Gas cloud scenarios",
                "type": "table",
                "required": True,
                "default": defaults["gas_clouds"],
                "helpText": "Structured row editor for gas-cloud definitions and reactive energy basis.",
            },
            {
                "name": "targets",
                "label": "Target points and surfaces",
                "type": "table",
                "required": True,
                "default": defaults["targets"],
                "helpText": "Structured row editor for target points, surfaces, and required blast outputs.",
            },
            {
                "name": "method_selection",
                "label": "Method selection",
                "type": "table",
                "required": True,
                "default": defaults["method_selection"],
                "helpText": "Primary method, comparison methods, TNT screening parameters, and warning thresholds.",
            },
            {
                "name": "datasets",
                "label": "Curve and calibration datasets",
                "type": "table",
                "required": True,
                "default": defaults["datasets"],
                "helpText": "Use bundled demonstration datasets or import case-scoped BST, TNO, and calibration files.",
            },
            {
                "name": "calibration",
                "label": "Calibration configuration",
                "type": "table",
                "required": True,
                "default": defaults["calibration"],
                "helpText": "Calibration factor overrides, selected validation cases, and quality handling.",
            },
            {
                "name": "uncertainty",
                "label": "Uncertainty configuration",
                "type": "table",
                "required": True,
                "default": defaults["uncertainty"],
                "helpText": "Transparent lower and upper deterministic uncertainty factors.",
            },
            {
                "name": "scenarios",
                "label": "Scenario runner definitions",
                "type": "table",
                "required": True,
                "default": defaults["scenarios"],
                "helpText": "Multiple scenarios can be executed in one case, each with explicit severity and method choices.",
            },
            {
                "name": "sensitivity",
                "label": "Sensitivity analysis",
                "type": "table",
                "required": True,
                "default": defaults["sensitivity"],
                "helpText": "Sensitivity factors for cloud volume, distance, calibration, and severity ranking.",
            },
            {
                "name": "probabilistic",
                "label": "Probabilistic extension",
                "type": "table",
                "required": True,
                "default": defaults["probabilistic"],
                "helpText": "Placeholder probabilistic design accidental load inputs for v1 weighted exceedance calculations.",
            },
            {
                "name": "assumptions_log",
                "label": "Assumptions log",
                "type": "table",
                "required": True,
                "default": defaults["assumptions_log"],
                "helpText": "No major engineering assumption should be hidden. Every critical assumption is recorded here.",
            },
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        merged = default_payload_dict()
        for key, value in payload.items():
            merged[key] = value

        try:
            model = CSEMEMPayload.model_validate(merged)
        except ValidationError as exc:
            first = exc.errors()[0]
            location = " -> ".join(str(part) for part in first.get("loc", []))
            raise ValueError(f"{location}: {first.get('msg')}") from exc

        normalized = model.model_dump()
        warnings: list[str] = []
        if model.method_selection.primary_method not in PRIMARY_METHOD_OPTIONS:
            raise ValueError("Primary method must be explicitly set to BST for C-SEMEM.")
        if model.calibration.quality_override and model.calibration.quality_override not in QUALITY_RATINGS:
            raise ValueError("Calibration quality override must be one of A, B, C, D, or E.")
        for cloud in model.gas_clouds:
            if cloud.cloud_volume_m3 > model.module_geometry.module_volume_m3:
                warnings.append(
                    f"Cloud '{cloud.scenario_name}' exceeds the gross module volume and should be reviewed."
                )
        gas_cloud_lookup = {cloud.scenario_name: cloud for cloud in model.gas_clouds}
        target_lookup = {target.target_name: target for target in model.targets}
        for scenario in model.scenarios:
            gas_cloud = gas_cloud_lookup[scenario.gas_cloud_name]
            selected_targets = (
                [target_lookup[name] for name in scenario.selected_target_names]
                if scenario.selected_target_names
                else list(model.targets)
            )
            for target in selected_targets:
                try:
                    distance_m = target.resolved_distance_m(
                        gas_cloud.cloud_centre_x_m,
                        gas_cloud.cloud_centre_y_m,
                        gas_cloud.cloud_centre_z_m,
                    )
                except ValueError as exc:
                    raise ValueError(str(exc)) from exc
                if distance_m < 1.0:
                    warnings.append(
                        f"Scenario '{scenario.scenario_name}' target '{target.target_name}' is very close to the explosion centre at {distance_m:.3f} m and should be reviewed carefully."
                    )
        normalized["_validation_warnings"] = warnings
        return normalized

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        validated = self.validate(payload)
        validation_warnings = list(validated.pop("_validation_warnings", []))
        model = CSEMEMPayload.model_validate(validated)

        datasets = model.datasets
        bst_frame, bst_dataset_warnings, bst_source_name = _dataset_frame_from_reference(
            datasets.bst_curves, "bst_curves", datasets.use_demo_datasets
        )
        tno_frame, tno_dataset_warnings, tno_source_name = _dataset_frame_from_reference(
            datasets.tno_curves, "tno_curves", datasets.use_demo_datasets
        )
        calibration_frame, calibration_dataset_warnings, calibration_dataset_source_name = _dataset_frame_from_reference(
            datasets.calibration_cases, "calibration_cases", datasets.use_demo_datasets
        )
        fuel_frame, fuel_dataset_warnings, fuel_source_name = _dataset_frame_from_reference(
            datasets.fuel_library, "fuel_library", datasets.use_demo_datasets
        )
        module_frame, module_dataset_warnings, module_source_name = _dataset_frame_from_reference(
            datasets.module_templates, "module_templates", datasets.use_demo_datasets
        )

        bst_available_categories = sorted({str(value) for value in bst_frame["severity_class"].astype(str).unique()})
        tno_available_classes = sorted({str(value) for value in tno_frame["strength_class"].astype(str).unique()})
        calibration_cases = parse_validation_cases(calibration_frame)

        method_selection = model.method_selection
        uncertainty_factors = derive_uncertainty_factors(model.uncertainty.model_dump())

        assumptions_extra = [
            f"Primary method selected: {method_selection.primary_method}",
            f"BST vs TNO warning threshold: ±{method_selection.bst_vs_tno_warning_threshold_percent:.1f}%",
            "TNT equivalent method retained for rough screening only.",
        ]
        assumptions_log = build_assumptions_log(
            [entry.model_dump() for entry in model.assumptions_log],
            extra_lines=assumptions_extra,
        )

        all_warnings: list[str] = list(GLOBAL_WARNINGS)
        all_warnings.extend(validation_warnings)
        all_warnings.extend(bst_dataset_warnings)
        all_warnings.extend(tno_dataset_warnings)
        all_warnings.extend(calibration_dataset_warnings)
        all_warnings.extend(fuel_dataset_warnings)
        all_warnings.extend(module_dataset_warnings)

        gas_cloud_lookup = {cloud.scenario_name: cloud for cloud in model.gas_clouds}
        region_lookup = {region.region_name: region for region in model.congested_regions}
        target_lookup = {target.target_name: target for target in model.targets}

        scenario_rows: list[dict[str, Any]] = []
        target_rows: list[dict[str, Any]] = []
        method_comparison_rows: list[dict[str, Any]] = []
        sensitivity_rows: list[dict[str, Any]] = []
        scenario_ranking_rows: list[dict[str, Any]] = []
        calculation_log: list[dict[str, Any]] = []
        scenario_calibration_statuses: list[str] = []

        if any(scenario.include_tno_comparison for scenario in model.scenarios):
            all_warnings.append("TNO Multi-Energy is a comparison/check method only and does not govern the C-SEMEM result.")
        if any(scenario.include_tnt_screening for scenario in model.scenarios):
            all_warnings.append("TNT equivalent is a screening-only method and must not be treated as a detailed offshore module explosion assessment.")
        if model.probabilistic.enabled:
            all_warnings.append("Probabilistic outputs and design accidental load values are placeholder/non-design results in C-SEMEM v1.")
        if datasets.use_demo_datasets:
            all_warnings.append("Demonstration datasets are in use. Results are not suitable for design.")

        for scenario in model.scenarios:
            gas_cloud = gas_cloud_lookup[scenario.gas_cloud_name]
            region = region_lookup.get(scenario.congested_region_name or model.congested_regions[0].region_name, model.congested_regions[0])
            selected_targets = (
                [target_lookup[name] for name in scenario.selected_target_names]
                if scenario.selected_target_names
                else list(model.targets)
            )

            suggested_severity = suggest_bst_severity(
                gas_reactivity_category=gas_cloud.gas_reactivity_category,
                congestion_category=region.congestion_category,
                confinement_category=region.confinement_category,
                available_categories=bst_available_categories,
            )
            selected_bst = scenario.bst_severity_category
            if selected_bst not in bst_available_categories:
                raise ValueError(
                    f"Scenario '{scenario.scenario_name}' selected BST severity '{selected_bst}' which is not available in the loaded curve data."
                )
            selected_tno = scenario.tno_strength_class if scenario.include_tno_comparison else None
            if selected_tno and selected_tno not in tno_available_classes:
                raise ValueError(
                    f"Scenario '{scenario.scenario_name}' selected TNO strength class '{selected_tno}' which is not available in the loaded curve data."
                )

            selected_calibration_cases = calibration_cases
            if model.calibration.selected_case_names:
                selected_names = set(model.calibration.selected_case_names)
                selected_calibration_cases = [
                    case for case in calibration_cases if case.validation_case_name in selected_names
                ]

            calibration_selection = select_calibration_cases(
                selected_calibration_cases,
                module_type=model.module_geometry.module_type,
                gas_type=gas_cloud.gas_type,
                congestion_category=region.congestion_category,
                confinement_category=region.confinement_category,
            )
            matched_cases = calibration_selection.cases
            matched_case_source_names = _calibration_source_summary(matched_cases)
            calibration_demo_only = bool(matched_cases and "demo" in matched_case_source_names.lower())
            calibration_enabled_for_scenario = bool(model.calibration.enabled and scenario.use_calibration)
            best_quality = min((case.quality_rating for case in matched_cases), key=_quality_sort_key, default="E")
            quality_rating = model.calibration.quality_override or (best_quality if matched_cases else None)

            if calibration_enabled_for_scenario and matched_cases:
                factor_payload = normalise_factor_payload(
                    model.calibration.factor_overrides,
                    matched_cases,
                    enabled=True,
                )
                calibration_applied_flag = True
                calibration_status = f"Calibration applied ({calibration_selection.applicability})."
                if calibration_selection.applicability not in {"exact categorical match", "close categorical match"}:
                    all_warnings.append(
                        f"Scenario '{scenario.scenario_name}' uses {calibration_selection.applicability} calibration data rather than an exact or close categorical match."
                    )
                if calibration_selection.applicability == "generic fallback":
                    all_warnings.append(
                        f"Scenario '{scenario.scenario_name}' uses generic fallback calibration data. Treat the calibrated result as low-confidence preliminary guidance only."
                    )
                if quality_rating in {"D", "E"}:
                    all_warnings.append(
                        f"Scenario '{scenario.scenario_name}' uses low-confidence calibration quality rating {quality_rating}."
                    )
                if calibration_demo_only:
                    all_warnings.append(
                        f"Scenario '{scenario.scenario_name}' uses demonstration-only calibration data and must not be treated as design-grade."
                    )
            elif calibration_enabled_for_scenario:
                factor_payload = identity_factor_payload()
                calibration_applied_flag = False
                calibration_status = (
                    "Calibration requested but no usable calibration cases were found. "
                    "Base semi-empirical results remain uncalibrated and all factors were reset to 1.0."
                )
                all_warnings.append(
                    f"Scenario '{scenario.scenario_name}' requested calibration but no usable calibration cases were found. "
                    "The result remains uncalibrated."
                )
            else:
                factor_payload = identity_factor_payload()
                calibration_applied_flag = False
                calibration_status = (
                    "Calibration disabled globally; uncalibrated results shown."
                    if not model.calibration.enabled
                    else "Calibration disabled for this scenario; uncalibrated results shown."
                )
                all_warnings.append(
                    f"Scenario '{scenario.scenario_name}' did not apply calibration. Review the uncalibrated result carefully before further use."
                )

            primary_max_pressure = -1.0
            primary_max_impulse = -1.0
            governing_target_name = ""
            governing_method = scenario.primary_method
            maximum_impulse_target_name = ""
            scenario_target_rows: list[dict[str, Any]] = []

            for target in selected_targets:
                warning_flags: list[str] = []
                target_distance_m = target.resolved_distance_m(
                    gas_cloud.cloud_centre_x_m,
                    gas_cloud.cloud_centre_y_m,
                    gas_cloud.cloud_centre_z_m,
                )
                if target_distance_m <= 0:
                    raise ValueError(f"Target '{target.target_name}' resolved distance must be positive.")
                if target_distance_m < 1.0:
                    warning_message = (
                        f"Scenario '{scenario.scenario_name}' target '{target.target_name}' is very close to the explosion centre "
                        f"at {target_distance_m:.3f} m and should be reviewed carefully."
                    )
                    all_warnings.append(warning_message)
                    warning_flags.append("Very close target distance")

                bst_result = calculate_bst_result(
                    bst_frame,
                    severity_class=selected_bst,
                    distance_m=target_distance_m,
                    equivalent_reactive_energy_mj=gas_cloud.equivalent_reactive_energy_mj,
                )
                tno_result = (
                    calculate_tno_result(
                        tno_frame,
                        strength_class=selected_tno or "",
                        distance_m=target_distance_m,
                        equivalent_reactive_energy_mj=gas_cloud.equivalent_reactive_energy_mj,
                    )
                    if scenario.include_tno_comparison and selected_tno
                    else None
                )
                tnt_result = (
                    calculate_tnt_screening(
                        distance_m=target_distance_m,
                        equivalent_reactive_energy_mj=gas_cloud.equivalent_reactive_energy_mj,
                        parameters=method_selection.tnt_parameters,
                    )
                    if scenario.include_tnt_screening
                    else None
                )
                primary_result = _primary_method_result(
                    scenario.primary_method,
                    bst_result=bst_result,
                    tno_result=tno_result,
                    tnt_result=tnt_result,
                )
                comparison_pressure_delta_percent = None
                if tno_result is not None and bst_result["side_on_overpressure_kpa"] > 0:
                    comparison_pressure_delta_percent = (
                        (tno_result["side_on_overpressure_kpa"] - bst_result["side_on_overpressure_kpa"])
                        / bst_result["side_on_overpressure_kpa"]
                    ) * 100.0
                    if abs(comparison_pressure_delta_percent) > method_selection.bst_vs_tno_warning_threshold_percent:
                        all_warnings.append(
                            f"Scenario '{scenario.scenario_name}' target '{target.target_name}' has BST vs TNO pressure difference "
                            f"of {comparison_pressure_delta_percent:.1f}%, outside the configured warning threshold."
                        )
                        warning_flags.append("BST vs TNO comparison threshold exceeded")

                if bst_result.get("extrapolated"):
                    warning_message = (
                        f"Scenario '{scenario.scenario_name}' target '{target.target_name}' uses extrapolated BST curve data "
                        f"at scaled distance {bst_result['scaled_distance']:.4f}; valid range is "
                        f"{bst_result['valid_scaled_distance_min']:.4f} to {bst_result['valid_scaled_distance_max']:.4f}."
                    )
                    all_warnings.append(warning_message)
                    warning_flags.append("BST extrapolated")
                if tno_result is not None and tno_result.get("extrapolated"):
                    warning_message = (
                        f"Scenario '{scenario.scenario_name}' target '{target.target_name}' uses extrapolated TNO curve data "
                        f"at scaled distance {tno_result['scaled_distance']:.4f}; valid range is "
                        f"{tno_result['valid_scaled_distance_min']:.4f} to {tno_result['valid_scaled_distance_max']:.4f}."
                    )
                    all_warnings.append(warning_message)
                    warning_flags.append("TNO extrapolated")

                calibrated_result = apply_calibration(
                    primary_result["side_on_overpressure_kpa"],
                    primary_result.get("impulse_kpa_ms"),
                    factor_payload,
                )
                side_on_uncertainty = apply_uncertainty(
                    calibrated_result["pressure_kpa"],
                    calibrated_result.get("impulse_kpa_ms"),
                    uncertainty_factors,
                )
                within_numeric_range = scenario_inside_calibration_range(
                    matched_cases,
                    cloud_volume_m3=gas_cloud.equivalent_reactive_cloud_volume_m3,
                    target_distance_m=target_distance_m,
                ) if matched_cases else False
                if calibration_applied_flag and calibration_selection.applicability not in {"exact categorical match", "close categorical match"}:
                    warning_flags.append(f"Calibration {calibration_selection.applicability}")
                if calibration_applied_flag and not within_numeric_range:
                    all_warnings.append(
                        f"Scenario '{scenario.scenario_name}' target '{target.target_name}' is outside the numeric calibration range."
                    )
                    warning_flags.append("Calibration outside numeric range")
                if calibration_applied_flag and quality_rating in {"D", "E"}:
                    warning_flags.append(f"Calibration quality {quality_rating}")
                if calibration_applied_flag and calibration_demo_only:
                    warning_flags.append("Demonstration-only calibration data")
                if not calibration_applied_flag and calibration_enabled_for_scenario:
                    warning_flags.append("Calibration requested but not applied")
                if not calibration_enabled_for_scenario:
                    warning_flags.append("Uncalibrated result")

                reflected_pressure_kpa = (
                    apply_reflection_factor(calibrated_result["pressure_kpa"], method_selection.reflected_pressure_factor)
                    if target.reflected_pressure_required
                    else None
                )
                governing_pressure_kpa = reflected_pressure_kpa or calibrated_result["pressure_kpa"]
                if reflected_pressure_kpa is not None:
                    warning_flags.append("Reflected pressure governs target load")
                    all_warnings.append(
                        f"Scenario '{scenario.scenario_name}' target '{target.target_name}' uses reflected pressure derived from a simplified reflected-pressure factor."
                    )
                governing_pressure_low_kpa = (
                    reflected_pressure_kpa * uncertainty_factors["lower_uncertainty_factor"]
                    if reflected_pressure_kpa is not None
                    else side_on_uncertainty["pressure_low_kpa"]
                )
                governing_pressure_high_kpa = (
                    reflected_pressure_kpa * uncertainty_factors["upper_uncertainty_factor"]
                    if reflected_pressure_kpa is not None
                    else side_on_uncertainty["pressure_high_kpa"]
                )
                if governing_pressure_kpa > primary_max_pressure:
                    primary_max_pressure = governing_pressure_kpa
                    governing_target_name = target.target_name
                target_impulse_kpa_ms = calibrated_result.get("impulse_kpa_ms") or 0.0
                if target_impulse_kpa_ms > primary_max_impulse:
                    primary_max_impulse = target_impulse_kpa_ms
                    maximum_impulse_target_name = target.target_name

                target_row = {
                    "scenario_name": scenario.scenario_name,
                    "target_name": target.target_name,
                    "target_type": target.target_type,
                    "distance_m": round(target_distance_m, 3),
                    "orientation": target.orientation,
                    "primary_method": "BST",
                    "severity_category": selected_bst,
                    "severity_selection_reason": scenario.bst_selection_reason or BST_SUGGESTION_TEXT,
                    "suggested_severity_category": suggested_severity,
                    "tno_strength_class": selected_tno,
                    "bst_scaled_distance": round(bst_result["scaled_distance"], 6),
                    "bst_side_on_pressure_kpa": round(bst_result["side_on_overpressure_kpa"], 3),
                    "bst_impulse_kpa_ms": round(bst_result.get("impulse_kpa_ms") or 0.0, 3) if bst_result.get("impulse_kpa_ms") is not None else None,
                    "bst_valid_scaled_distance_min": round(bst_result["valid_scaled_distance_min"], 6),
                    "bst_valid_scaled_distance_max": round(bst_result["valid_scaled_distance_max"], 6),
                    "tno_side_on_pressure_kpa": round(tno_result["side_on_overpressure_kpa"], 3) if tno_result else None,
                    "tno_impulse_kpa_ms": round(tno_result.get("impulse_kpa_ms") or 0.0, 3) if tno_result and tno_result.get("impulse_kpa_ms") is not None else None,
                    "tno_scaled_distance": round(tno_result["scaled_distance"], 6) if tno_result else None,
                    "tno_valid_scaled_distance_min": round(tno_result["valid_scaled_distance_min"], 6) if tno_result else None,
                    "tno_valid_scaled_distance_max": round(tno_result["valid_scaled_distance_max"], 6) if tno_result else None,
                    "tnt_side_on_pressure_kpa": round(tnt_result["side_on_overpressure_kpa"], 3) if tnt_result else None,
                    "tnt_screening_only": bool(tnt_result),
                    "base_side_on_pressure_kpa": round(primary_result["side_on_overpressure_kpa"], 3),
                    "base_side_on_impulse_kpa_ms": round(primary_result.get("impulse_kpa_ms") or 0.0, 3)
                    if primary_result.get("impulse_kpa_ms") is not None
                    else None,
                    "primary_uncalibrated_pressure_kpa": round(primary_result["side_on_overpressure_kpa"], 3),
                    "primary_uncalibrated_impulse_kpa_ms": round(primary_result.get("impulse_kpa_ms") or 0.0, 3)
                    if primary_result.get("impulse_kpa_ms") is not None
                    else None,
                    "calibrated_side_on_pressure_kpa": round(calibrated_result["pressure_kpa"], 3),
                    "calibrated_side_on_impulse_kpa_ms": round(calibrated_result.get("impulse_kpa_ms") or 0.0, 3)
                    if calibrated_result.get("impulse_kpa_ms") is not None
                    else None,
                    "calibrated_pressure_kpa": round(calibrated_result["pressure_kpa"], 3),
                    "calibrated_impulse_kpa_ms": round(calibrated_result.get("impulse_kpa_ms") or 0.0, 3)
                    if calibrated_result.get("impulse_kpa_ms") is not None
                    else None,
                    "reflected_pressure_kpa": round(reflected_pressure_kpa, 3) if reflected_pressure_kpa is not None else None,
                    "governing_pressure_kpa": round(governing_pressure_kpa, 3),
                    "governing_impulse_kpa_ms": round(calibrated_result.get("impulse_kpa_ms") or 0.0, 3)
                    if calibrated_result.get("impulse_kpa_ms") is not None
                    else None,
                    "side_on_pressure_low_kpa": round(side_on_uncertainty["pressure_low_kpa"] or 0.0, 3),
                    "side_on_pressure_high_kpa": round(side_on_uncertainty["pressure_high_kpa"] or 0.0, 3),
                    "governing_pressure_low_kpa": round(governing_pressure_low_kpa or 0.0, 3),
                    "governing_pressure_high_kpa": round(governing_pressure_high_kpa or 0.0, 3),
                    "pressure_low_kpa": round(governing_pressure_low_kpa or 0.0, 3),
                    "pressure_high_kpa": round(governing_pressure_high_kpa or 0.0, 3),
                    "impulse_low_kpa_ms": round(side_on_uncertainty["impulse_low_kpa_ms"] or 0.0, 3)
                    if side_on_uncertainty.get("impulse_low_kpa_ms") is not None
                    else None,
                    "impulse_high_kpa_ms": round(side_on_uncertainty["impulse_high_kpa_ms"] or 0.0, 3)
                    if side_on_uncertainty.get("impulse_high_kpa_ms") is not None
                    else None,
                    "pressure_band": _band_label_kpa(governing_pressure_kpa),
                    "calibration_applied": calibration_applied_flag,
                    "calibration_status": calibration_status,
                    "calibration_quality_rating": quality_rating if calibration_applied_flag else None,
                    "calibration_match_level": calibration_selection.applicability if calibration_enabled_for_scenario else "not applied",
                    "calibration_applicability": calibration_selection.applicability if calibration_enabled_for_scenario else "not applied",
                    "calibration_within_numeric_range": within_numeric_range if calibration_applied_flag else None,
                    "calibration_inside_range": within_numeric_range if calibration_applied_flag else None,
                    "calibration_applicability_note": "Numeric range only checks cloud volume and target distance. Categorical applicability still depends on module type, gas type, congestion, and confinement.",
                    "calibration_pressure_factor": round(calibrated_result["pressure_factor"], 9),
                    "calibration_impulse_factor": round(calibrated_result["impulse_factor"], 9),
                    "calibration_dataset_source_name": calibration_dataset_source_name,
                    "matched_case_source_names": matched_case_source_names,
                    "calibration_source": matched_case_source_names,
                    "calibration_case_count": len(matched_cases),
                    "calibration_demonstration_only": calibration_demo_only if calibration_applied_flag else False,
                    "comparison_pressure_delta_percent": round(comparison_pressure_delta_percent, 2)
                    if comparison_pressure_delta_percent is not None
                    else None,
                    "bst_extrapolated": bool(bst_result.get("extrapolated")),
                    "tno_extrapolated": bool(tno_result.get("extrapolated")) if tno_result else False,
                    "tnt_extrapolated": False,
                    "warning_flags": _dedupe_strings(warning_flags),
                    "governing_result_pressure_kpa": round(governing_pressure_kpa, 3),
                    "governing_pressure_basis": "reflected pressure" if reflected_pressure_kpa is not None else "calibrated side-on pressure",
                    "uncertainty_range_basis": (
                        "Reflected pressure derived by applying the same deterministic uncertainty factors used for calibrated side-on pressure."
                        if reflected_pressure_kpa is not None
                        else "Calibrated side-on pressure multiplied by deterministic lower and upper uncertainty factors."
                    ),
                }
                target_rows.append(target_row)
                scenario_target_rows.append(target_row)
                method_comparison_rows.append(
                    {
                        "scenario_name": scenario.scenario_name,
                        "target_name": target.target_name,
                        "bst_pressure_kpa": target_row["bst_side_on_pressure_kpa"],
                        "tno_pressure_kpa": target_row["tno_side_on_pressure_kpa"],
                        "tnt_pressure_kpa": target_row["tnt_side_on_pressure_kpa"],
                        "pressure_delta_percent": target_row["comparison_pressure_delta_percent"],
                        "threshold_percent": method_selection.bst_vs_tno_warning_threshold_percent,
                    }
                )
                calculation_log.append(
                    {
                        "step": f"{scenario.scenario_name} -> {target.target_name}",
                        "calculation": "Primary governing pressure",
                        "value": round(governing_pressure_kpa, 3),
                        "unit": "kPa",
                        "note": f"Primary method BST; {calibration_status}",
                    }
                )

            scenario_calibration_statuses.append(calibration_status)
            annual_frequency = scenario_annual_frequency(
                scenario.release_frequency_per_year,
                scenario.ignition_probability,
                scenario.wind_direction_probability,
                scenario.scenario_probability_factor,
            )
            governing_target_row = (
                max(
                    scenario_target_rows,
                    key=lambda row: safe_float(row["governing_pressure_kpa"]),
                )
                if scenario_target_rows
                else {}
            )
            if governing_target_row and (
                governing_target_row.get("bst_extrapolated")
                or governing_target_row.get("tno_extrapolated")
                or governing_target_row.get("tnt_extrapolated")
            ):
                governing_warning = (
                    f"Scenario '{scenario.scenario_name}' governing target '{governing_target_row.get('target_name')}' "
                    "uses extrapolated curve data. Treat the governing result as preliminary and review the input distance "
                    "and available curve range carefully."
                )
                all_warnings.append(governing_warning)
                governing_target_row["warning_flags"] = _dedupe_strings(
                    list(governing_target_row.get("warning_flags", [])) + ["Governing result extrapolated"]
                )
            scenario_summary_row = {
                "scenario_name": scenario.scenario_name,
                "gas_cloud_name": scenario.gas_cloud_name,
                "module_type": model.module_geometry.module_type,
                "primary_method": "BST",
                "bst_severity_category": selected_bst,
                "suggested_bst_severity_category": suggested_severity,
                "bst_selection_reason": scenario.bst_selection_reason or BST_SUGGESTION_TEXT,
                "tno_strength_class": selected_tno,
                "max_pressure_kpa": round(primary_max_pressure, 3),
                "max_impulse_kpa_ms": round(primary_max_impulse, 3),
                "governing_target": governing_target_name,
                "maximum_pressure_target": governing_target_name,
                "maximum_impulse_target": maximum_impulse_target_name,
                "annual_frequency_per_year": annual_frequency,
                "calibration_enabled": calibration_enabled_for_scenario,
                "calibration_applied": calibration_applied_flag,
                "calibration_status": calibration_status,
                "calibration_match_level": calibration_selection.applicability,
                "calibration_applicability": calibration_selection.applicability if calibration_enabled_for_scenario else "not applied",
                "notes": scenario.notes,
                "sensitivity_basis_target": governing_target_row.get("target_name"),
                "governing_pressure_low_kpa": governing_target_row.get("governing_pressure_low_kpa"),
                "governing_pressure_high_kpa": governing_target_row.get("governing_pressure_high_kpa"),
                "governing_warning_flags": governing_target_row.get("warning_flags", []),
            }
            scenario_rows.append(scenario_summary_row)
            scenario_ranking_rows.append(
                {
                    "label": scenario.scenario_name,
                    "pressure_kpa": scenario_summary_row["max_pressure_kpa"],
                    "impulse_kpa_ms": scenario_summary_row["max_impulse_kpa_ms"],
                }
            )

            cloud_volume_base = gas_cloud.equivalent_reactive_cloud_volume_m3
            distance_base = safe_float(governing_target_row.get("distance_m"), 1.0)
            sensitivity_basis_target = str(governing_target_row.get("target_name") or "Not available")
            for factor in model.sensitivity.cloud_volume_factors:
                varied_energy_mj = gas_cloud.combustion_energy_mj_m3 * cloud_volume_base * factor
                varied_bst = calculate_bst_result(
                    bst_frame,
                    severity_class=selected_bst,
                    distance_m=distance_base,
                    equivalent_reactive_energy_mj=varied_energy_mj,
                )
                sensitivity_rows.append(
                    {
                        "scenario_name": scenario.scenario_name,
                        "parameter": "Cloud volume factor",
                        "case_label": f"{factor:.2f}x cloud volume",
                        "pressure_kpa": round(varied_bst["side_on_overpressure_kpa"], 3),
                        "sensitivity_basis_target": sensitivity_basis_target,
                        "impulse_kpa_ms": round(varied_bst.get("impulse_kpa_ms") or 0.0, 3)
                        if varied_bst.get("impulse_kpa_ms") is not None
                        else None,
                    }
                )
            for factor in model.sensitivity.target_distance_factors:
                varied_distance = max(distance_base * factor, 0.1)
                varied_bst = calculate_bst_result(
                    bst_frame,
                    severity_class=selected_bst,
                    distance_m=varied_distance,
                    equivalent_reactive_energy_mj=gas_cloud.equivalent_reactive_energy_mj,
                )
                sensitivity_rows.append(
                    {
                        "scenario_name": scenario.scenario_name,
                        "parameter": "Target distance factor",
                        "case_label": f"{factor:.2f}x distance",
                        "pressure_kpa": round(varied_bst["side_on_overpressure_kpa"], 3),
                        "sensitivity_basis_target": sensitivity_basis_target,
                        "impulse_kpa_ms": round(varied_bst.get("impulse_kpa_ms") or 0.0, 3)
                        if varied_bst.get("impulse_kpa_ms") is not None
                        else None,
                    }
                )
            for factor in model.sensitivity.calibration_factor_multipliers:
                base_pressure = safe_float(governing_target_row.get("governing_pressure_kpa"), 0.0)
                sensitivity_rows.append(
                    {
                        "scenario_name": scenario.scenario_name,
                        "parameter": "Calibration multiplier",
                        "case_label": f"{factor:.2f}x calibration",
                        "pressure_kpa": round(base_pressure * factor, 3),
                        "sensitivity_basis_target": sensitivity_basis_target,
                        "impulse_kpa_ms": round(primary_max_impulse * factor, 3),
                    }
                )

        scenario_rows.sort(key=lambda row: safe_float(row["max_pressure_kpa"]), reverse=True)
        target_rows.sort(key=lambda row: safe_float(row["governing_result_pressure_kpa"]), reverse=True)
        method_comparison_rows.sort(key=lambda row: (row["scenario_name"], row["target_name"]))
        sensitivity_rows.sort(key=lambda row: (row["scenario_name"], row["parameter"], row["case_label"]))

        calibration_stats = calibration_statistics(calibration_cases)
        if model.probabilistic.enabled:
            probabilistic_pressure_curve = build_exceedance_curve(
                [safe_float(row["max_pressure_kpa"]) for row in scenario_rows],
                [safe_float(row["annual_frequency_per_year"]) for row in scenario_rows],
            )
            probabilistic_impulse_curve = build_exceedance_curve(
                [safe_float(row["max_impulse_kpa_ms"]) for row in scenario_rows],
                [safe_float(row["annual_frequency_per_year"]) for row in scenario_rows],
            )
            dal_pressure = select_design_accidental_load(
                probabilistic_pressure_curve,
                model.probabilistic.target_exceedance_frequency_per_year,
            )
            dal_impulse = select_design_accidental_load(
                probabilistic_impulse_curve,
                model.probabilistic.target_exceedance_frequency_per_year,
            )
            probabilistic_status = "placeholder"
            dal_placeholder = True
            dal_design_approved = False
            dal_basis_note = (
                "Placeholder/non-design DAL selected from stored exceedance points using the configured exceedance convention. "
                "Not approved for final design accidental load selection."
            )
        else:
            probabilistic_pressure_curve = []
            probabilistic_impulse_curve = []
            dal_pressure = None
            dal_impulse = None
            probabilistic_status = "disabled"
            dal_placeholder = False
            dal_design_approved = False
            dal_basis_note = "Probabilistic mode disabled. No exceedance curves or design accidental loads were calculated."

        max_pressure_row = max(
            target_rows,
            key=lambda row: safe_float(row.get("governing_result_pressure_kpa")),
            default={},
        )
        max_impulse_row = max(
            target_rows,
            key=lambda row: safe_float(row.get("governing_impulse_kpa_ms")),
            default={},
        )
        max_pressure = safe_float(max_pressure_row.get("governing_result_pressure_kpa"), 0.0)
        max_impulse = safe_float(max_impulse_row.get("governing_impulse_kpa_ms"), 0.0)

        unique_calibration_statuses = _dedupe_strings(scenario_calibration_statuses)
        if not unique_calibration_statuses:
            calibration_status = "No scenario calibration status recorded."
        elif len(unique_calibration_statuses) == 1:
            calibration_status = unique_calibration_statuses[0]
        else:
            calibration_status = "Mixed scenario calibration states."

        all_warnings = list(dict.fromkeys(warning for warning in all_warnings if warning))
        active_warning_count = len(all_warnings)
        risk_row = 2 if max_pressure >= 150 else 1 if max_pressure >= 50 else 0
        risk_col = 2 if active_warning_count >= 6 else 1 if active_warning_count >= 3 else 0

        summary_lines = [
            "C-SEMEM preliminary vapour-cloud explosion screening completed.",
            f"Primary method: {method_selection.primary_method}",
            f"Governing scenario: {scenario_rows[0]['scenario_name'] if scenario_rows else 'Not available'}",
            f"Governing target: {max_pressure_row.get('target_name', 'Not available')}",
            f"Calibration status: {calibration_status}",
            "Interpolation basis: linear-linear interpolation in scaled distance versus user-supplied pressure / impulse / duration points.",
            "Extrapolation beyond the loaded curve range remains preliminary and is warned explicitly in the result.",
        ]
        limitations = [MANDATORY_LIMITATION_TEXT]
        recommendations = {
            "next_step": "Use this module for preliminary engineering screening and escalate to specialist CFD or fire and explosion assessment where required.",
            "calibration_status": calibration_status,
            "user_action": "Review and explicitly confirm or override the BST severity category for each scenario.",
        }

        inputs_used = {
            "project_setup": model.project_setup.model_dump(),
            "module_geometry": model.module_geometry.model_dump(),
            "congested_regions": [row.model_dump() for row in model.congested_regions],
            "gas_clouds": [row.model_dump() for row in model.gas_clouds],
            "targets": [row.model_dump() for row in model.targets],
            "method_selection": model.method_selection.model_dump(),
            "calibration": model.calibration.model_dump(),
            "uncertainty": model.uncertainty.model_dump(),
            "scenarios": [row.model_dump() for row in model.scenarios],
            "sensitivity": model.sensitivity.model_dump(),
            "probabilistic": model.probabilistic.model_dump(),
        }
        datasets_used = {
            "use_demo_datasets": datasets.use_demo_datasets,
            "bst_curves": {"source_name": bst_source_name, "row_count": len(bst_frame.index)},
            "tno_curves": {"source_name": tno_source_name, "row_count": len(tno_frame.index)},
            "calibration_cases": {
                "source_name": calibration_dataset_source_name,
                "row_count": len(calibration_frame.index),
                "matched_case_source_names": sorted(
                    {
                        str(row.get("matched_case_source_names"))
                        for row in target_rows
                        if row.get("matched_case_source_names")
                    }
                ),
            },
            "fuel_library": {"source_name": fuel_source_name, "row_count": len(fuel_frame.index)},
            "module_templates": {"source_name": module_source_name, "row_count": len(module_frame.index)},
        }
        summary_cards = [
            {"label": "Maximum Pressure", "value": round(max_pressure, 3), "unit": "kPa"},
            {"label": "Maximum Impulse", "value": round(max_impulse, 3), "unit": "kPa·ms"},
            {"label": "Maximum Pressure Target", "value": max_pressure_row.get("target_name", "Not available"), "unit": None},
            {"label": "Maximum Pressure Scenario", "value": max_pressure_row.get("scenario_name", "Not available"), "unit": None},
            {"label": "Maximum Impulse Target", "value": max_impulse_row.get("target_name", "Not available"), "unit": None},
            {"label": "Maximum Impulse Scenario", "value": max_impulse_row.get("scenario_name", "Not available"), "unit": None},
            {"label": "Primary Method", "value": method_selection.primary_method, "unit": None},
            {"label": "Calibration Status", "value": calibration_status, "unit": None},
            {"label": "Warnings", "value": active_warning_count, "unit": None},
        ]

        applied_calibration_factors = [
            {
                "scenario_name": row.get("scenario_name"),
                "target_name": row.get("target_name"),
                "calibration_applied": row.get("calibration_applied"),
                "calibration_status": row.get("calibration_status"),
                "calibration_applicability": row.get("calibration_applicability"),
                "calibration_pressure_factor": row.get("calibration_pressure_factor"),
                "calibration_impulse_factor": row.get("calibration_impulse_factor"),
                "calibration_dataset_source_name": row.get("calibration_dataset_source_name"),
                "matched_case_source_names": row.get("matched_case_source_names"),
            }
            for row in target_rows
        ]

        pressure_distance_chart = self._build_pressure_distance_chart(target_rows)
        scenario_ranking_chart = {
            "title": "Scenario ranking by governing pressure",
            "series": [
                {"label": row["scenario_name"], "value": safe_float(row["max_pressure_kpa"])} for row in scenario_rows
            ],
        }
        sensitivity_chart = self._build_sensitivity_chart(sensitivity_rows)

        module_result = {
            "title": self.title,
            "summary_cards": summary_cards,
            "summary_lines": summary_lines,
            "warnings": all_warnings,
            "limitations": limitations,
            "inputs_used": inputs_used,
            "datasets_used": datasets_used,
            "scenario_results": scenario_rows,
            "target_results": target_rows,
            "method_comparison": method_comparison_rows,
            "calibration_summary": {
                "status": calibration_status,
                "statistics": calibration_stats,
                "factor_overrides": {
                    key: safe_float(value, 1.0)
                    for key, value in model.calibration.factor_overrides.items()
                    if key in DEFAULT_FACTOR_KEYS
                },
                "applied_factors": applied_calibration_factors,
                "scenario_statuses": scenario_calibration_statuses,
            },
            "uncertainty_summary": uncertainty_factors,
            "sensitivity": {
                "rows": sensitivity_rows,
                "tornado_chart": sensitivity_chart["series"],
            },
            "probabilistic": {
                "enabled": model.probabilistic.enabled,
                "probabilistic_status": probabilistic_status,
                "dal_placeholder": dal_placeholder,
                "dal_design_approved": dal_design_approved,
                "dal_basis_note": dal_basis_note,
                "target_exceedance_frequency_per_year": model.probabilistic.target_exceedance_frequency_per_year,
                "pressure_exceedance_curve": probabilistic_pressure_curve,
                "impulse_exceedance_curve": probabilistic_impulse_curve,
                "design_accidental_load_pressure_kpa": dal_pressure,
                "design_accidental_load_impulse_kpa_ms": dal_impulse,
                "exceedance_curve_convention": "Each curve point stores the annual exceedance frequency for loads greater than or equal to the listed value.",
                "design_accidental_load_note": "The selected design accidental load is the most conservative stored load whose exceedance frequency is at or below the requested target frequency. If no stored point meets that frequency, the highest stored load is retained and flagged as a placeholder.",
            },
            "assumptions_log": assumptions_log,
            "method_lines": [
                "BST is the primary semi-empirical vapour-cloud explosion method in C-SEMEM.",
                "TNO Multi-Energy is retained as a secondary comparison / check method and never governs the primary C-SEMEM result.",
                "TNT equivalent is retained for rough screening only and is never presented as a detailed offshore module explosion method.",
                "Interpolation uses linear-linear interpolation in scaled distance and user-supplied pressure / impulse / duration values.",
                "Extrapolated BST or TNO values are outside the validated curve range and must be treated with caution.",
            ],
            "equations": [
                "P_calibrated = P_base × C_module × C_congestion × C_confinement × C_cloud × C_target",
                "I_calibrated = I_base × K_module × K_congestion × K_confinement × K_cloud × K_target",
                "P_low = P_calibrated × lower_uncertainty_factor",
                "P_high = P_calibrated × upper_uncertainty_factor",
            ],
            "calculation_log": calculation_log,
            "export_data": {
                "csv_available": True,
                "json_available": True,
                "dataset_sources": datasets_used,
            },
            "charts": {
                "pressure_vs_distance": pressure_distance_chart,
                "scenario_ranking": scenario_ranking_chart,
                "sensitivity": sensitivity_chart,
            },
        }

        return {
            "warning": self.warning,
            "metrics": {
                "maximum_pressure_kpa": round(max_pressure, 3),
                "maximum_impulse_kpa_ms": round(max_impulse, 3),
                "governing_target": max_pressure_row.get("target_name", "Not available"),
                "governing_scenario": max_pressure_row.get("scenario_name", "Not available"),
                "maximum_pressure_scenario": max_pressure_row.get("scenario_name", "Not available"),
                "maximum_pressure_target": max_pressure_row.get("target_name", "Not available"),
                "maximum_impulse_scenario": max_impulse_row.get("scenario_name", "Not available"),
                "maximum_impulse_target": max_impulse_row.get("target_name", "Not available"),
                "primary_method": method_selection.primary_method,
                "calibration_status": calibration_status,
                "warning_count": active_warning_count,
            },
            "recommendations": recommendations,
            "chart": {
                "title": "C-SEMEM scenario ranking",
                "series": scenario_ranking_chart["series"],
                "pressure_vs_distance": pressure_distance_chart,
                "threshold_bars": [
                    {"label": row["scenario_name"], "value": safe_float(row["max_pressure_kpa"])} for row in scenario_rows
                ],
                "sensitivity": sensitivity_chart["series"],
            },
            "risk_matrix": {
                "title": "Preliminary escalation review matrix",
                "rows": ["Low consequence", "Moderate consequence", "High consequence"],
                "columns": ["Low warning load", "Moderate warning load", "High warning load"],
                "selected": {"row": risk_row, "column": risk_col},
            },
            "log": [entry["step"] + ": " + entry["note"] for entry in calculation_log],
            "module_version": self.version,
            "calculation_timestamp": now_iso(),
            "run_by": actor_name,
            "visualisation": {
                "summary_cards": summary_cards,
                "pressure_vs_distance": pressure_distance_chart,
                "scenario_ranking": scenario_ranking_chart,
                "sensitivity": sensitivity_chart,
            },
            "module_result": module_result,
        }

    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        module_result = result.get("module_result") if isinstance(result, dict) else {}
        if not isinstance(module_result, dict):
            return {}
        metrics = result.get("metrics", {}) if isinstance(result, dict) else {}
        summary_cards = module_result.get("summary_cards", [])
        return {
            "project_setup": _as_dict(module_result.get("inputs_used", {})).get("project_setup", {}),
            "module_geometry": _as_dict(module_result.get("inputs_used", {})).get("module_geometry", {}),
            "congested_regions": _as_dict(module_result.get("inputs_used", {})).get("congested_regions", []),
            "gas_clouds": _as_dict(module_result.get("inputs_used", {})).get("gas_clouds", []),
            "targets": _as_dict(module_result.get("inputs_used", {})).get("targets", []),
            "method_selection": _as_dict(module_result.get("inputs_used", {})).get("method_selection", {}),
            "scenario_results": module_result.get("scenario_results", []),
            "target_results": module_result.get("target_results", []),
            "method_comparison": module_result.get("method_comparison", []),
            "calibration_summary": module_result.get("calibration_summary", {}),
            "uncertainty_summary": module_result.get("uncertainty_summary", {}),
            "sensitivity": module_result.get("sensitivity", {}),
            "probabilistic": module_result.get("probabilistic", {}),
            "assumptions_log": module_result.get("assumptions_log", []),
            "warnings": module_result.get("warnings", []),
            "limitations": module_result.get("limitations", []),
            "equations": module_result.get("equations", []),
            "method_lines": module_result.get("method_lines", []),
            "datasets_used": module_result.get("datasets_used", {}),
            "summary_cards": summary_cards,
            "summary_lines": module_result.get("summary_lines", []),
            "charts": module_result.get("charts", {}),
            "export_data": module_result.get("export_data", {}),
            "calculation_log": module_result.get("calculation_log", []),
            "metrics": metrics,
            "module_version": result.get("module_version"),
            "calculation_timestamp": result.get("calculation_timestamp"),
            "run_by": result.get("run_by"),
            "warning": result.get("warning"),
            "json_snapshot": module_result,
        }

    def _build_pressure_distance_chart(self, target_rows: list[dict[str, Any]]) -> dict[str, Any]:
        grouped: dict[str, list[dict[str, Any]]] = {}
        for row in target_rows:
            grouped.setdefault(str(row["scenario_name"]), []).append(row)
        series = []
        for scenario_name, rows in grouped.items():
            ordered = sorted(rows, key=lambda item: safe_float(item["distance_m"]))
            series.append(
                {
                    "label": scenario_name,
                    "x_values": [safe_float(item["distance_m"]) for item in ordered],
                    "y_values": [safe_float(item["governing_result_pressure_kpa"]) for item in ordered],
                }
            )
        return {
            "title": "Pressure vs target distance",
            "x_label": "Distance from explosion centre (m)",
            "y_label": "Governing pressure (kPa)",
            "series": series,
        }

    def _build_sensitivity_chart(self, sensitivity_rows: list[dict[str, Any]]) -> dict[str, Any]:
        grouped: dict[str, list[dict[str, Any]]] = {}
        for row in sensitivity_rows:
            key = f"{row['scenario_name']} - {row['parameter']}"
            grouped.setdefault(key, []).append(row)
        series = []
        for key, rows in grouped.items():
            ordered = rows
            series.append(
                {
                    "label": key,
                    "x_values": list(range(1, len(ordered) + 1)),
                    "x_labels": [str(item["case_label"]) for item in ordered],
                    "y_values": [safe_float(item["pressure_kpa"]) for item in ordered],
                }
            )
        return {
            "title": "Sensitivity ranking",
            "series": series,
        }


def _as_dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}
