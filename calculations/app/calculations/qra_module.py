from __future__ import annotations

import json
import math
from collections import defaultdict
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np
from pydantic import BaseModel, Field, ValidationError, model_validator

from .base import CalculationModule
from .engine import EngineExecutionError, run_engine, schema_defaults
from .gas_dispersion_screening import GasDispersionScreeningModule
from .jet_fire_radiation import JetFireRadiationModule
from .leak_frequency_parts_count import (
    DEFAULT_BASIS_KEY,
    LeakFrequencyPartsCountModule,
    default_payload_dict as default_leak_payload_dict,
)
from .release_flow_rates import FlowCalculator, ReleaseFlowRatesModule, ScreeningThermo

MODULE_VERSION = "v1.0.3"
DATA_DIR = Path(__file__).resolve().parent / "qra_data"
REFERENCE_REGISTRY_PATH = DATA_DIR / "reference_registry.json"
MODULE_WARNING = (
    "This QRA module is a deterministic, auditable, preliminary engineering risk workflow. "
    "It is suitable for screening and traceable comparative assessment, not as a substitute "
    "for validated CFD, jurisdiction-specific final QRA software, or reviewer-approved final design documentation."
)
METHODOLOGY_LINES = [
    "QRA workflow follows a repeatable, auditable engineering sequence: scope, basis selection, release frequency, event tree, consequence screening, risk integration, uncertainty, and reporting.",
    "Built-in deterministic calculations remain the authoritative result path in v1. AI-generated methodology and custom code stay draft until reviewer approval.",
    "Process-equipment leak frequency uses the curated IOGP 434-01 basis through the shared parts-count engine and preserves hole-size traces and source citations.",
    "Event-tree branches must be explicit. The calculation never assumes missing ignition, detection, isolation, or escalation probabilities.",
    "Physical event-tree frequency excludes occupancy. Occupancy is applied only in exposure, fatality, and PLL calculations.",
    "PLL is calculated row-by-row as annual scenario frequency multiplied by row conditional expected fatalities, and the F-N curve is built from row/event frequency-fatality pairs rather than scenario-level fatality sums.",
    "Consequence screening reuses existing portal engines where practical for discharge, gas dispersion, and jet-fire screening, and adds an auditable engineering overpressure kernel for preliminary explosion risk mapping.",
    "Risk contours use an engineering XY grid only in v1. No GIS overlays are implied or generated.",
    "Any custom AI-generated Python remains draft and currently runs through a controlled local worker path rather than a hardened isolated production sandbox.",
]
LIMITATIONS = [
    "This module is preliminary and semi-empirical. It does not replace validated CFD or regulator-approved specialist QRA packages.",
    "The first calculation-approved source basis is curated IOGP 434-01 process-equipment release frequency data only.",
    "Other references may be searchable and citable in v1 but are not calculation-approved until curated and approved.",
    "The current leak-frequency foundation uses a curated demonstration subset of IOGP 434-01 and may use explicit size interpolation where full coefficient-based exceedance data are not available.",
    "Explosion and risk-contour results are engineering screening outputs that depend strongly on source-term simplifications, event-tree assumptions, vulnerability assumptions, and selected occupancy/population data.",
    "AI methodology, retrieval, and custom calculation jobs are draft engineering aids until a reviewer explicitly approves them.",
    "The draft custom-code runner currently uses a controlled local worker pathway. It should not be described as a hardened container sandbox until such an execution mode is actually implemented.",
]
APPROVED_REFERENCE_CODE = "REF-IOGP-434-01"
GRID_CONTOUR_LEVELS = [1e-6, 1e-5, 1e-4, 1e-3]
JET_FIRE_THRESHOLD_DEFAULT = 12.5
EXPLOSION_THRESHOLD_DEFAULT = 7.0


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def safe_float(value: Any) -> float | None:
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(parsed):
        return None
    return parsed


def as_bool(value: Any, default: bool = False) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in {"true", "yes", "1", "y"}:
            return True
        if lowered in {"false", "no", "0", "n"}:
            return False
    return default


def _schema_defaults(module: CalculationModule) -> dict[str, Any]:
    defaults: dict[str, Any] = {}
    for field in module.input_schema():
        if "default" in field:
            defaults[field["name"]] = json.loads(json.dumps(field["default"]))
    return defaults


def _reference_codes_default() -> list[str]:
    return [
        "REF-IOGP-434-01",
        "REF-PLOFAM-2",
        "REF-HSE-FRED",
        "REF-PGS3",
        "REF-FLANDERS-HANDBOEK-2025",
        "REF-RIVM-BEVB-2022-0169",
    ]


@lru_cache(maxsize=1)
def load_reference_registry() -> list[dict[str, Any]]:
    return json.loads(REFERENCE_REGISTRY_PATH.read_text(encoding="utf-8"))


def sanitized_reference_record(reference: dict[str, Any]) -> dict[str, Any]:
    return {
        "ref_code": reference.get("ref_code"),
        "title": reference.get("title"),
        "publisher": reference.get("publisher"),
        "report_number": reference.get("report_number"),
        "version_label": reference.get("version_label"),
        "publication_date": reference.get("publication_date"),
        "source_type": reference.get("source_type"),
        "data_class": reference.get("data_class"),
        "applicability_notes": reference.get("applicability_notes"),
        "source_filename": reference.get("local_file_name"),
        "source_hash": reference.get("file_hash"),
        "calculation_approved": reference.get("calculation_approved"),
        "copyright_status": reference.get("copyright_status"),
    }


def default_payload_dict() -> dict[str, Any]:
    leak_defaults = default_leak_payload_dict()
    return {
        "project_setup": {
            "project_id": "QRA-DEMO-001",
            "facility_name": "Offshore Process Module A",
            "facility_type": "offshore topsides",
            "region": "North Sea",
            "jurisdiction": "Generic / industry benchmark",
            "study_purpose": "full_qra_screening",
            "qra_level": "Level 4",
            "default_frequency_basis": DEFAULT_BASIS_KEY,
            "grid_x_min_m": -120.0,
            "grid_x_max_m": 220.0,
            "grid_y_min_m": -120.0,
            "grid_y_max_m": 120.0,
            "grid_nx": 41,
            "grid_ny": 31,
            "prepared_by": "Portal User",
            "checked_by": "",
            "approved_by": "",
            "report_intent": "draft",
        },
        "methodology": {
            "selected_standard": "IOGP 434-01 + engineering XY risk screening",
            "authoritative_result_mode": "deterministic_builtin",
            "source_hierarchy_note": "IOGP 434-01 is the only calculation-approved process-equipment source basis in v1.",
            "ai_enabled": True,
            "internet_mode": "disabled",
        },
        "materials": [
            {
                "name": "Separator gas",
                "representative_substance": "Methane-rich gas",
                "phase": "gas",
                "hazard_class": "flammable_gas",
                "molecular_weight_g_mol": 18.5,
                "k_ratio": 1.28,
                "gas_constant_j_kgk": 449.0,
                "liquid_density_kg_m3": 650.0,
                "lower_heating_value_mj_kg": 48.0,
                "flammable_endpoint_ppm": 25000.0,
                "toxic_endpoint_ppm": 1500.0,
                "composition_lines": ["Methane,16.043,0.90", "Ethane,30.070,0.06", "Carbon Dioxide,44.010,0.02", "Nitrogen,28.014,0.02"],
                "notes": "Representative gas for process-module screening.",
            }
        ],
        "systems": [
            {
                "system_name": "Separator Train A",
                "pid_number": "P-101",
                "pid_revision": "A",
                "fluid": "Hydrocarbon gas condensate",
                "phase": "gas",
                "operating_pressure_barg": 35.0,
                "operating_temperature_c": 45.0,
                "inventory_kg": 6500.0,
                "isolation_philosophy": "ESD isolation followed by manual intervention.",
                "segment_kind": "topsides",
                "selected_basis": DEFAULT_BASIS_KEY,
                "basis_reason": "Approved process-equipment QRA basis for v1.",
                "source_x_m": 0.0,
                "source_y_m": 0.0,
                "release_height_m": 6.0,
                "notes": "Representative separator train module origin.",
            }
        ],
        "inventories": [
            {
                "inventory_name": "Separator Train A inventory",
                "system_name": "Separator Train A",
                "material_name": "Separator gas",
                "operating_pressure_barg": 35.0,
                "operating_temperature_c": 45.0,
                "inventory_kg": 6500.0,
                "isolation_volume_m3": 28.0,
                "line_pack_kg": 350.0,
                "release_height_m": 6.0,
                "release_duration_s": 300.0,
                "notes": "Representative isolated inventory for event-tree screening.",
            }
        ],
        "parts_count_rows": leak_defaults["part_count_rows"],
        "event_tree_branches": [
            {"tree_name": "Flammable gas release", "hazard_family": "flammable_gas", "branch_group": "ignition_outcome", "branch_name": "Immediate ignition", "probability": 0.05, "source_ref": "REF-HSE-FRED", "notes": "Illustrative immediate ignition branch."},
            {"tree_name": "Flammable gas release", "hazard_family": "flammable_gas", "branch_group": "ignition_outcome", "branch_name": "Delayed ignition", "probability": 0.15, "source_ref": "REF-HSE-FRED", "notes": "Illustrative delayed ignition branch."},
            {"tree_name": "Flammable gas release", "hazard_family": "flammable_gas", "branch_group": "ignition_outcome", "branch_name": "No ignition", "probability": 0.80, "source_ref": "REF-HSE-FRED", "notes": "Illustrative no-ignition branch."},
            {"tree_name": "Flammable gas release", "hazard_family": "flammable_gas", "branch_group": "detection", "branch_name": "Detected", "probability": 0.85, "source_ref": "REF-HSE-FRED", "notes": "Illustrative gas-detection success branch."},
            {"tree_name": "Flammable gas release", "hazard_family": "flammable_gas", "branch_group": "detection", "branch_name": "Not detected", "probability": 0.15, "source_ref": "REF-HSE-FRED", "notes": "Illustrative gas-detection failure branch."},
            {"tree_name": "Flammable gas release", "hazard_family": "flammable_gas", "branch_group": "isolation", "branch_name": "Isolation success", "probability": 0.90, "source_ref": "REF-HSE-FRED", "notes": "Illustrative isolation success branch."},
            {"tree_name": "Flammable gas release", "hazard_family": "flammable_gas", "branch_group": "isolation", "branch_name": "Isolation failure", "probability": 0.10, "source_ref": "REF-HSE-FRED", "notes": "Illustrative isolation failure branch."},
        ],
        "scenario_definitions": [
            {
                "scenario_name": "Immediate ignition jet fire",
                "tree_name": "Flammable gas release",
                "material_name": "Separator gas",
                "inventory_name": "Separator Train A inventory",
                "applies_to_system": "Separator Train A",
                "applies_to_hole_size_classes": ["10-50", "50-150"],
                "selected_branch_names": ["Immediate ignition", "Detected", "Isolation failure"],
                "consequence_modes": ["jet_fire"],
                "occupancy_factor": 0.35,
                "wind_direction_probability": 0.25,
                "weather_case_name": "Neutral baseline",
                "notes": "Representative immediate-ignition branch for process-deck exposure.",
            },
            {
                "scenario_name": "Delayed ignition vapour cloud explosion",
                "tree_name": "Flammable gas release",
                "material_name": "Separator gas",
                "inventory_name": "Separator Train A inventory",
                "applies_to_system": "Separator Train A",
                "applies_to_hole_size_classes": ["10-50", "50-150", "gt150"],
                "selected_branch_names": ["Delayed ignition", "Detected", "Isolation failure"],
                "consequence_modes": ["dispersion", "explosion"],
                "occupancy_factor": 0.35,
                "wind_direction_probability": 0.25,
                "weather_case_name": "Stable low wind",
                "notes": "Representative delayed-ignition VCE screening branch.",
            },
            {
                "scenario_name": "No ignition dispersion",
                "tree_name": "Flammable gas release",
                "material_name": "Separator gas",
                "inventory_name": "Separator Train A inventory",
                "applies_to_system": "Separator Train A",
                "applies_to_hole_size_classes": ["1-3", "3-10", "10-50"],
                "selected_branch_names": ["No ignition", "Detected", "Isolation success"],
                "consequence_modes": ["dispersion"],
                "occupancy_factor": 0.35,
                "wind_direction_probability": 0.25,
                "weather_case_name": "Neutral baseline",
                "notes": "Representative no-ignition gas-cloud screening branch.",
            },
        ],
        "weather_sets": [
            {"name": "Neutral baseline", "probability": 0.45, "stability_class": "D", "wind_speed_m_s": 3.5, "wind_direction_sector": "E", "notes": "Baseline neutral weather case."},
            {"name": "Stable low wind", "probability": 0.25, "stability_class": "F", "wind_speed_m_s": 2.0, "wind_direction_sector": "E", "notes": "Stable low-wind night case."},
            {"name": "Unstable daytime", "probability": 0.30, "stability_class": "C", "wind_speed_m_s": 5.0, "wind_direction_sector": "E", "notes": "Unstable daytime screening case."},
        ],
        "population_sets": [
            {
                "name": "Representative topsides occupancy",
                "points": [
                    {"name": "Control room", "x_m": 90.0, "y_m": 10.0, "population": 4.0, "vulnerability_multiplier": 0.4, "indoor_fraction": 0.9},
                    {"name": "Process deck route", "x_m": 35.0, "y_m": 12.0, "population": 2.0, "vulnerability_multiplier": 1.0, "indoor_fraction": 0.0},
                    {"name": "Work platform south", "x_m": 15.0, "y_m": -28.0, "population": 2.0, "vulnerability_multiplier": 1.0, "indoor_fraction": 0.0},
                    {"name": "Muster point", "x_m": 130.0, "y_m": 0.0, "population": 8.0, "vulnerability_multiplier": 0.5, "indoor_fraction": 0.0}
                ]
            }
        ],
        "consequence_settings": {
            "enable_gas_dispersion": True,
            "enable_jet_fire": True,
            "enable_explosion_screening": True,
            "enable_toxic_screening": False,
            "target_flammable_concentration_ppm": 25000.0,
            "jet_fire_threshold_kw_m2": 12.5,
            "explosion_overpressure_threshold_kpa": 7.0,
            "explosion_damage_radius_factor": 0.45,
            "toxic_endpoint_ppm_override": None,
            "occupancy_factor_default": 0.35,
        },
        "monte_carlo_settings": {
            "enabled": True,
            "iterations": 250,
            "seed": 20260529,
            "frequency_sigma": 0.25,
            "probability_sigma": 0.15,
            "vulnerability_sigma": 0.20,
        },
        "ai_settings": {
            "enable_ai_jobs": True,
            "internet_mode": "disabled",
            "reviewer_required": True,
            "notes": "AI outputs remain draft until explicit reviewer approval.",
        },
        "selected_references": _reference_codes_default(),
        "notes_and_assumptions": [
            "Built-in deterministic calculations remain the authoritative output for v1.",
            "Only curated IOGP 434-01 process-equipment release frequencies are calculation-approved in v1.",
            "Event-tree branches are explicit and editable; no hidden defaults are applied by the engine.",
        ],
    }


class QRAProjectSetup(BaseModel):
    project_id: str = "QRA-DEMO-001"
    facility_name: str = "Facility"
    facility_type: str = "offshore topsides"
    region: str = ""
    jurisdiction: str = ""
    study_purpose: str = "full_qra_screening"
    qra_level: str = "Level 4"
    default_frequency_basis: str = DEFAULT_BASIS_KEY
    grid_x_min_m: float = -100.0
    grid_x_max_m: float = 100.0
    grid_y_min_m: float = -100.0
    grid_y_max_m: float = 100.0
    grid_nx: int = 41
    grid_ny: int = 41
    prepared_by: str = ""
    checked_by: str = ""
    approved_by: str = ""
    report_intent: str = "draft"

    @model_validator(mode="after")
    def validate_grid(self) -> "QRAProjectSetup":
        if self.grid_x_max_m <= self.grid_x_min_m or self.grid_y_max_m <= self.grid_y_min_m:
            raise ValueError("Engineering XY grid extents must have max greater than min in both directions.")
        if self.grid_nx < 5 or self.grid_ny < 5:
            raise ValueError("Engineering XY grid resolution must be at least 5 by 5.")
        return self


class QRAMethodology(BaseModel):
    selected_standard: str = "IOGP 434-01 + engineering XY risk screening"
    authoritative_result_mode: str = "deterministic_builtin"
    source_hierarchy_note: str = ""
    ai_enabled: bool = True
    internet_mode: str = "disabled"

    @model_validator(mode="after")
    def validate_mode(self) -> "QRAMethodology":
        if self.authoritative_result_mode != "deterministic_builtin":
            raise ValueError("Deterministic built-in calculations must remain the authoritative result mode in v1.")
        return self


class QRAMaterial(BaseModel):
    name: str
    representative_substance: str = ""
    phase: str = "gas"
    hazard_class: str = "flammable_gas"
    molecular_weight_g_mol: float | None = None
    k_ratio: float | None = None
    gas_constant_j_kgk: float | None = None
    liquid_density_kg_m3: float | None = None
    lower_heating_value_mj_kg: float | None = None
    flammable_endpoint_ppm: float | None = None
    toxic_endpoint_ppm: float | None = None
    composition_lines: list[str] = Field(default_factory=list)
    notes: str = ""


class QRASystem(BaseModel):
    system_name: str
    pid_number: str = ""
    pid_revision: str = ""
    fluid: str = ""
    phase: str = "gas"
    operating_pressure_barg: float | None = None
    operating_temperature_c: float | None = None
    inventory_kg: float | None = None
    isolation_philosophy: str = ""
    segment_kind: str = "topsides"
    selected_basis: str = DEFAULT_BASIS_KEY
    basis_reason: str = ""
    source_x_m: float = 0.0
    source_y_m: float = 0.0
    release_height_m: float = 1.5
    notes: str = ""


class QRAInventory(BaseModel):
    inventory_name: str
    system_name: str
    material_name: str
    operating_pressure_barg: float | None = None
    operating_temperature_c: float | None = None
    inventory_kg: float | None = None
    isolation_volume_m3: float | None = None
    line_pack_kg: float | None = None
    release_height_m: float | None = None
    release_duration_s: float | None = None
    notes: str = ""


class QRAPartCountRow(BaseModel):
    system_name: str
    pid_reference: str = ""
    tag_number: str = ""
    user_equipment_label: str
    canonical_equipment_type: str
    count: float = 1.0
    length_m: float | None = None
    length_km: float | None = None
    nominal_diameter_mm: float | None = None
    internal_diameter_mm: float | None = None
    connection_diameter_mm: float | None = None
    largest_connection_mm: float | None = None
    wall_thickness_mm: float | None = None
    material: str = ""
    service: str = ""
    operating_phase: str = ""
    source_basis: str = DEFAULT_BASIS_KEY
    notes: str = ""
    disabled: bool = False

    @model_validator(mode="after")
    def validate_values(self) -> "QRAPartCountRow":
        if not self.disabled and self.count <= 0:
            raise ValueError("count must be greater than zero unless the row is disabled.")
        if self.length_m is not None and self.length_m < 0:
            raise ValueError("length_m cannot be negative.")
        if self.length_km is not None and self.length_km < 0:
            raise ValueError("length_km cannot be negative.")
        return self


class QRAEventTreeBranch(BaseModel):
    tree_name: str
    hazard_family: str
    branch_group: str
    branch_name: str
    probability: float
    source_ref: str = ""
    notes: str = ""

    @model_validator(mode="after")
    def validate_probability(self) -> "QRAEventTreeBranch":
        if self.probability < 0 or self.probability > 1:
            raise ValueError("Event-tree branch probabilities must be between 0 and 1.")
        return self


class QRAScenarioDefinition(BaseModel):
    scenario_name: str
    tree_name: str
    material_name: str
    inventory_name: str = ""
    applies_to_system: str = ""
    applies_to_hole_size_classes: list[str] = Field(default_factory=list)
    selected_branch_names: list[str] = Field(default_factory=list)
    consequence_modes: list[str] = Field(default_factory=lambda: ["dispersion"])
    occupancy_factor: float = 1.0
    wind_direction_probability: float = 1.0
    weather_case_name: str = ""
    notes: str = ""

    @model_validator(mode="after")
    def validate_probabilities(self) -> "QRAScenarioDefinition":
        if self.occupancy_factor < 0 or self.wind_direction_probability < 0:
            raise ValueError("Scenario occupancy and wind-direction probabilities must be zero or positive.")
        if not self.selected_branch_names:
            raise ValueError("Each scenario must explicitly select event-tree branches.")
        return self


class QRAWeatherCase(BaseModel):
    name: str
    probability: float = 1.0
    stability_class: str = "D"
    wind_speed_m_s: float = 3.5
    wind_direction_sector: str = ""
    notes: str = ""

    @model_validator(mode="after")
    def validate_weather(self) -> "QRAWeatherCase":
        if self.probability < 0 or self.probability > 1:
            raise ValueError("Weather-case probabilities must be between 0 and 1.")
        if self.wind_speed_m_s <= 0:
            raise ValueError("Weather-case wind speed must be greater than zero.")
        return self


class QRAPopulationPoint(BaseModel):
    name: str
    x_m: float
    y_m: float
    population: float
    vulnerability_multiplier: float = 1.0
    indoor_fraction: float = 0.0

    @model_validator(mode="after")
    def validate_population(self) -> "QRAPopulationPoint":
        if self.population < 0:
            raise ValueError("Population counts cannot be negative.")
        if self.vulnerability_multiplier < 0:
            raise ValueError("Vulnerability multipliers cannot be negative.")
        if self.indoor_fraction < 0 or self.indoor_fraction > 1:
            raise ValueError("Indoor fraction must be between 0 and 1.")
        return self


class QRAPopulationSet(BaseModel):
    name: str
    points: list[QRAPopulationPoint] = Field(default_factory=list)


class QRAConsequenceSettings(BaseModel):
    enable_gas_dispersion: bool = True
    enable_jet_fire: bool = True
    enable_explosion_screening: bool = True
    enable_toxic_screening: bool = False
    target_flammable_concentration_ppm: float = 25000.0
    jet_fire_threshold_kw_m2: float = JET_FIRE_THRESHOLD_DEFAULT
    explosion_overpressure_threshold_kpa: float = EXPLOSION_THRESHOLD_DEFAULT
    explosion_damage_radius_factor: float = 0.45
    toxic_endpoint_ppm_override: float | None = None
    occupancy_factor_default: float = 0.35


class QRAMonteCarloSettings(BaseModel):
    enabled: bool = True
    iterations: int = 250
    seed: int = 20260529
    frequency_sigma: float = 0.25
    probability_sigma: float = 0.15
    vulnerability_sigma: float = 0.20

    @model_validator(mode="after")
    def validate_iterations(self) -> "QRAMonteCarloSettings":
        if self.enabled and self.iterations < 20:
            raise ValueError("Monte Carlo iterations must be at least 20 when enabled.")
        return self


class QRAAISettings(BaseModel):
    enable_ai_jobs: bool = True
    internet_mode: str = "disabled"
    reviewer_required: bool = True
    notes: str = ""


class QRAPayload(BaseModel):
    project_setup: QRAProjectSetup
    methodology: QRAMethodology
    materials: list[QRAMaterial] = Field(default_factory=list)
    systems: list[QRASystem] = Field(default_factory=list)
    inventories: list[QRAInventory] = Field(default_factory=list)
    parts_count_rows: list[QRAPartCountRow] = Field(default_factory=list)
    event_tree_branches: list[QRAEventTreeBranch] = Field(default_factory=list)
    scenario_definitions: list[QRAScenarioDefinition] = Field(default_factory=list)
    weather_sets: list[QRAWeatherCase] = Field(default_factory=list)
    population_sets: list[QRAPopulationSet] = Field(default_factory=list)
    consequence_settings: QRAConsequenceSettings = Field(default_factory=QRAConsequenceSettings)
    monte_carlo_settings: QRAMonteCarloSettings = Field(default_factory=QRAMonteCarloSettings)
    ai_settings: QRAAISettings = Field(default_factory=QRAAISettings)
    selected_references: list[str] = Field(default_factory=_reference_codes_default)
    notes_and_assumptions: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_references_and_links(self) -> "QRAPayload":
        if self.project_setup.default_frequency_basis != DEFAULT_BASIS_KEY:
            raise ValueError("Only the curated IOGP 434-01 process-equipment basis is calculation-approved in v1.")
        systems_by_name = {system.system_name for system in self.systems}
        materials_by_name = {material.name for material in self.materials}
        inventories_by_name = {inventory.inventory_name for inventory in self.inventories}
        weather_by_name = {weather.name for weather in self.weather_sets}
        branches_by_tree: dict[str, dict[str, QRAEventTreeBranch]] = defaultdict(dict)
        grouped_probabilities: dict[tuple[str, str], float] = defaultdict(float)

        if not self.systems:
            raise ValueError("At least one system is required.")
        if not self.materials:
            raise ValueError("At least one material is required.")
        if not self.parts_count_rows:
            raise ValueError("At least one parts-count row is required.")
        if not self.event_tree_branches:
            raise ValueError("At least one event-tree branch is required.")
        if not self.scenario_definitions:
            raise ValueError("At least one scenario definition is required.")

        for row in self.parts_count_rows:
            if row.system_name not in systems_by_name:
                raise ValueError(f"Parts-count row '{row.user_equipment_label}' references unknown system '{row.system_name}'.")
            if row.source_basis != DEFAULT_BASIS_KEY:
                raise ValueError("Only the curated IOGP 434-01 process-equipment basis is calculation-approved in v1.")

        for inventory in self.inventories:
            if inventory.system_name not in systems_by_name:
                raise ValueError(f"Inventory '{inventory.inventory_name}' references unknown system '{inventory.system_name}'.")
            if inventory.material_name not in materials_by_name:
                raise ValueError(f"Inventory '{inventory.inventory_name}' references unknown material '{inventory.material_name}'.")

        for branch in self.event_tree_branches:
            branches_by_tree[branch.tree_name][branch.branch_name] = branch
            grouped_probabilities[(branch.tree_name, branch.branch_group)] += branch.probability

        for (tree_name, branch_group), probability_total in grouped_probabilities.items():
            if probability_total > 1.000001:
                raise ValueError(f"Event-tree group '{branch_group}' in tree '{tree_name}' sums to more than 1.0.")
            if probability_total < 0.999 and sum(1 for branch in self.event_tree_branches if branch.tree_name == tree_name and branch.branch_group == branch_group) > 1:
                raise ValueError(f"Event-tree group '{branch_group}' in tree '{tree_name}' must sum to 1.0 when multiple sibling branches are defined.")

        for scenario in self.scenario_definitions:
            if scenario.material_name not in materials_by_name:
                raise ValueError(f"Scenario '{scenario.scenario_name}' references unknown material '{scenario.material_name}'.")
            if scenario.inventory_name and scenario.inventory_name not in inventories_by_name:
                raise ValueError(f"Scenario '{scenario.scenario_name}' references unknown inventory '{scenario.inventory_name}'.")
            if scenario.applies_to_system and scenario.applies_to_system not in systems_by_name:
                raise ValueError(f"Scenario '{scenario.scenario_name}' references unknown system '{scenario.applies_to_system}'.")
            if scenario.weather_case_name and scenario.weather_case_name not in weather_by_name:
                raise ValueError(f"Scenario '{scenario.scenario_name}' references unknown weather case '{scenario.weather_case_name}'.")
            tree_branches = branches_by_tree.get(scenario.tree_name, {})
            if not tree_branches:
                raise ValueError(f"Scenario '{scenario.scenario_name}' references unknown event tree '{scenario.tree_name}'.")
            selected_groups: set[str] = set()
            for branch_name in scenario.selected_branch_names:
                if branch_name not in tree_branches:
                    raise ValueError(f"Scenario '{scenario.scenario_name}' selects unknown branch '{branch_name}' in tree '{scenario.tree_name}'.")
                branch_group = tree_branches[branch_name].branch_group
                if branch_group in selected_groups:
                    raise ValueError(f"Scenario '{scenario.scenario_name}' selects more than one branch from group '{branch_group}'.")
                selected_groups.add(branch_group)

        approved_codes = {reference["ref_code"] for reference in load_reference_registry()}
        for ref_code in self.selected_references:
            if ref_code not in approved_codes:
                raise ValueError(f"Selected reference '{ref_code}' is not registered in the v1 reference library.")
        if APPROVED_REFERENCE_CODE not in self.selected_references:
            raise ValueError("REF-IOGP-434-01 must remain in the selected references for v1 process-equipment QRA calculations.")
        return self


def _material_composition_lines(material: QRAMaterial) -> list[str]:
    return list(material.composition_lines) if material.composition_lines else ["Methane,16.043,1.0"]


def _material_composition_rows(material: QRAMaterial) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for index, line in enumerate(_material_composition_lines(material), start=1):
        parts = [segment.strip() for segment in line.split(",")]
        if len(parts) < 3:
            continue
        rows.append(
            {
                "component": parts[0] or f"Component {index}",
                "mw_g_mol": parts[1],
                "mole_fraction": parts[2],
            }
        )
    if rows:
        return rows
    return [{"component": "Methane", "mw_g_mol": 16.043, "mole_fraction": 1.0}]


def _leak_payload_from_qra(payload: QRAPayload) -> dict[str, Any]:
    return {
        "project_setup": {
            "project_id": payload.project_setup.project_id,
            "facility_type": payload.project_setup.facility_type,
            "region": payload.project_setup.region,
            "jurisdiction": payload.project_setup.jurisdiction,
            "default_frequency_basis": payload.project_setup.default_frequency_basis,
            "prepared_by": payload.project_setup.prepared_by,
            "checked_by": payload.project_setup.checked_by,
            "approved_by": payload.project_setup.approved_by,
            "description": f"QRA frequency foundation for {payload.project_setup.facility_name}",
        },
        "systems": [
            {
                "system_name": system.system_name,
                "pid_number": system.pid_number,
                "pid_revision": system.pid_revision,
                "fluid": system.fluid,
                "phase": system.phase,
                "operating_pressure_barg": system.operating_pressure_barg,
                "operating_temperature_c": system.operating_temperature_c,
                "inventory_kg": system.inventory_kg,
                "isolation_philosophy": system.isolation_philosophy,
                "segment_kind": system.segment_kind,
                "selected_basis": system.selected_basis,
                "basis_reason": system.basis_reason,
            }
            for system in payload.systems
        ],
        "part_count_rows": [row.model_dump() for row in payload.parts_count_rows],
        "adjustment_factors": [{"name": "qra_base_factor", "value": 1.0, "justification": "QRA runner preserves the curated source frequencies without extra scaling by default.", "applies_to_system": "", "applies_to_equipment_type": "", "applies_to_basis": ""}],
        "scenario_factors": [],
        "run_settings": {
            "representative_hole_method": "geometric_mean",
            "user_defined_rep_hole_mm": None,
            "include_event_tree": False,
        },
        "datasets": {
            "use_demo_dataset": True,
            "frequency_dataset": None,
        },
        "selected_references": payload.selected_references,
        "notes_and_assumptions": payload.notes_and_assumptions,
    }


def _build_composition_json(material: QRAMaterial) -> dict[str, float]:
    composition: dict[str, float] = {}
    total = 0.0
    for line in _material_composition_lines(material):
        parts = [segment.strip() for segment in line.split(",")]
        if len(parts) < 3:
            continue
        try:
            fraction = float(parts[2])
        except ValueError:
            continue
        composition[parts[0]] = fraction
        total += fraction
    if not composition:
        composition = {"Methane": 1.0}
        total = 1.0
    if total <= 0:
        return {"Methane": 1.0}
    return {name: fraction / total for name, fraction in composition.items()}


def _distance(x1: float, y1: float, x2: float, y2: float) -> float:
    return math.hypot(x2 - x1, y2 - y1)


def _find_threshold_radius(threshold_rows: list[dict[str, Any]], target_kw_m2: float) -> float | None:
    best_distance = None
    best_gap = float("inf")
    for row in threshold_rows:
        threshold_value = safe_float(row.get("threshold_kw_m2"))
        distance = safe_float(row.get("release_centreline_distance_m"))
        if threshold_value is None or distance is None:
            continue
        gap = abs(threshold_value - target_kw_m2)
        if gap < best_gap:
            best_gap = gap
            best_distance = distance
    return best_distance


def _vulnerability(distance_m: float, radius_m: float, *, peak: float = 1.0) -> float:
    if radius_m <= 0:
        return 0.0
    if distance_m >= radius_m:
        return 0.0
    ratio = max(0.0, 1.0 - distance_m / radius_m)
    return min(peak, peak * ratio**0.7)


def _weather_case_lookup(payload: QRAPayload) -> dict[str, QRAWeatherCase]:
    return {case.name: case for case in payload.weather_sets}


def _population_points(payload: QRAPayload) -> list[QRAPopulationPoint]:
    if not payload.population_sets:
        return []
    return payload.population_sets[0].points


def _branch_lookup(payload: QRAPayload) -> dict[tuple[str, str], QRAEventTreeBranch]:
    return {(branch.tree_name, branch.branch_name): branch for branch in payload.event_tree_branches}


def _selected_branches_for_scenario(payload: QRAPayload, scenario: QRAScenarioDefinition) -> list[QRAEventTreeBranch]:
    lookup = _branch_lookup(payload)
    return [lookup[(scenario.tree_name, branch_name)] for branch_name in scenario.selected_branch_names]


def _scenario_frequency_components(payload: QRAPayload, scenario: QRAScenarioDefinition) -> dict[str, Any]:
    selected = _selected_branches_for_scenario(payload, scenario)
    branch_product = 1.0
    branch_trace: list[dict[str, Any]] = []
    for branch in selected:
        branch_product *= branch.probability
        branch_trace.append(
            {
                "tree_name": branch.tree_name,
                "branch_group": branch.branch_group,
                "branch_name": branch.branch_name,
                "probability": branch.probability,
                "source_ref": branch.source_ref,
            }
        )
    weather = _weather_case_lookup(payload).get(scenario.weather_case_name)
    weather_probability = weather.probability if weather else 1.0
    weather_multiplier = weather_probability * scenario.wind_direction_probability
    conditioning_trace = [
        {"tree_name": scenario.tree_name, "branch_group": "weather", "branch_name": scenario.weather_case_name or "default", "probability": weather_probability, "source_ref": "weather_set"},
        {"tree_name": scenario.tree_name, "branch_group": "wind_direction", "branch_name": "selected sector", "probability": scenario.wind_direction_probability, "source_ref": "scenario_definition"},
        {"tree_name": scenario.tree_name, "branch_group": "occupancy", "branch_name": "occupancy factor applied to exposure and PLL only", "probability": scenario.occupancy_factor, "source_ref": "scenario_definition"},
    ]
    return {
        "event_tree_probability_product": branch_product,
        "weather_probability": weather_probability,
        "wind_direction_probability": scenario.wind_direction_probability,
        "weather_multiplier": weather_multiplier,
        "weather_conditioned_multiplier": branch_product * weather_multiplier,
        "occupancy_factor": scenario.occupancy_factor,
        "branch_trace": branch_trace,
        "conditioning_trace": conditioning_trace,
    }


def _inventory_by_name(payload: QRAPayload) -> dict[str, QRAInventory]:
    return {inventory.inventory_name: inventory for inventory in payload.inventories}


def _material_by_name(payload: QRAPayload) -> dict[str, QRAMaterial]:
    return {material.name: material for material in payload.materials}


def _system_by_name(payload: QRAPayload) -> dict[str, QRASystem]:
    return {system.system_name: system for system in payload.systems}


def _estimate_source_term(
    row_result: dict[str, Any],
    system: QRASystem,
    inventory: QRAInventory | None,
    material: QRAMaterial,
) -> dict[str, Any]:
    pressure_barg = inventory.operating_pressure_barg if inventory and inventory.operating_pressure_barg is not None else system.operating_pressure_barg or 5.0
    temperature_c = inventory.operating_temperature_c if inventory and inventory.operating_temperature_c is not None else system.operating_temperature_c or 20.0
    release_height_m = inventory.release_height_m if inventory and inventory.release_height_m is not None else system.release_height_m
    hole_mm = safe_float(row_result.get("representative_hole_mm")) or 10.0
    hole_m = max(hole_mm / 1000.0, 0.001)
    p2 = 101325.0
    cd = 0.62
    phase = (material.phase or system.phase or "gas").lower()

    if "liquid" in phase:
        # Not yet routed through release-flow-rates: its own "Liquid Leak /
        # Restriction" mode always derives liquid density from its own
        # composition flash, whereas QRA has historically used the
        # material record's stated liquid_density_kg_m3 (or a 650.0
        # fallback) directly -- switching this branch over would silently
        # change QRA's liquid-phase numeric results, which needs its own
        # explicit decision (see docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md).
        # Kept as the pre-existing direct call for this phase.
        thermo = ScreeningThermo()
        flow = FlowCalculator(thermo)
        pressure_pa = (pressure_barg + 1.01325) * 1e5
        rho = material.liquid_density_kg_m3 or 650.0
        result = flow.liquid_discharge(pressure_pa, p2, hole_m, cd, rho)
        regime = "liquid"
    else:
        # Gas-phase path now goes through the exact same authoritative
        # engine a standalone release-flow-rates run uses (engine.run_engine()),
        # via the "Auto (Regime-Detected)" mode added specifically so this
        # call site no longer bypasses ReleaseFlowRatesModule's own
        # validate()/execute() contract -- proven numerically identical to
        # QRA's previous direct auto_path_discharge_fast() call for the
        # gas-phase case by calculations/tests/test_release_flow_rates_auto_mode.py.
        composition_map = _build_composition_json(material)
        separator_composition = [{"component": name, "mole_fraction": fraction} for name, fraction in composition_map.items()]
        payload = schema_defaults(ReleaseFlowRatesModule())
        payload.update(
            {
                "mode": "Auto (Regime-Detected)",
                "P1_bar_a": pressure_barg + 1.01325,
                "T1_C": temperature_c,
                "P2_bar_a": p2 / 1e5,
                "d_mm": hole_mm,
                "Cd": cd,
                "separator_composition": separator_composition,
            }
        )
        try:
            engine_result = run_engine("release-flow-rates", payload, actor_name="QRA deterministic engine", node_id="qra-source-term")
        except EngineExecutionError as exc:
            raise ValueError(f"release-flow-rates source-term estimate failed: {exc.error}") from exc
        result = engine_result.outputs["module_result"]["outputs"]
        regime = str(result.get("regime") or "gas")

    mass_rate = safe_float(result.get("mass_flow_kg_s")) or 0.0
    inventory_kg = inventory.inventory_kg if inventory and inventory.inventory_kg is not None else system.inventory_kg or 0.0
    release_duration_s = inventory.release_duration_s if inventory and inventory.release_duration_s is not None else 300.0
    released_mass_kg = min(inventory_kg if inventory_kg > 0 else mass_rate * release_duration_s, mass_rate * release_duration_s if mass_rate > 0 else inventory_kg)
    return {
        "hole_mm": hole_mm,
        "hole_m": hole_m,
        "release_height_m": release_height_m,
        "operating_pressure_barg": pressure_barg,
        "operating_temperature_c": temperature_c,
        "mass_rate_kg_s": mass_rate,
        "released_mass_kg": released_mass_kg,
        "inventory_kg": inventory_kg,
        "release_duration_s": release_duration_s,
        "regime": regime,
    }


def _run_dispersion_screening(
    material: QRAMaterial,
    source_term: dict[str, Any],
    weather_case: QRAWeatherCase | None,
    target_concentration_ppm: float,
) -> dict[str, Any]:
    defaults = _schema_defaults(GasDispersionScreeningModule())
    payload = dict(defaults)
    payload.update(
        {
            "case_name": f"QRA dispersion - {material.name}",
            "use_default_weather_cases": False,
            "weather_cases_json": json.dumps(
                [
                    {
                        "name": weather_case.name if weather_case else "Selected weather",
                        "stability_class": weather_case.stability_class if weather_case else "D",
                        "wind_speed_m_s": weather_case.wind_speed_m_s if weather_case else 3.5,
                        "notes": weather_case.notes if weather_case else "QRA-selected weather case",
                    }
                ]
            ),
            "weather_case_name": weather_case.name if weather_case else "Selected weather",
            "wind_speed_m_s": weather_case.wind_speed_m_s if weather_case else 3.5,
            "stability_class": weather_case.stability_class if weather_case else "D",
            "mass_rate_kg_s": max(source_term["mass_rate_kg_s"], 0.01),
            "release_height_m": source_term["release_height_m"],
            "target_concentration_ppm": target_concentration_ppm,
            "composition_rows": _material_composition_rows(material),
            "poi_rows": [],
        }
    )
    result = GasDispersionScreeningModule().execute(payload, actor_name="QRA deterministic engine")
    module_result = result.get("module_result", {})
    outputs = module_result.get("outputs", {}) if isinstance(module_result, dict) else {}
    return {
        "distance_m": safe_float(outputs.get("selected_endpoint_distance_m")) or 0.0,
        "max_centerline_concentration_ppm": safe_float(outputs.get("max_centerline_concentration_ppm")) or 0.0,
        "cloud_width_m": safe_float(outputs.get("cloud_width_m_at_selected_endpoint")) or 0.0,
        "cloud_height_m": safe_float(outputs.get("cloud_height_m_at_selected_endpoint")) or 0.0,
        "raw_result": result,
    }


def _run_jet_fire_screening(material: QRAMaterial, source_term: dict[str, Any], threshold_kw_m2: float) -> dict[str, Any]:
    defaults = _schema_defaults(JetFireRadiationModule())
    payload = dict(defaults)
    fuel_phase = "gas" if "gas" in (material.phase or "").lower() else "liquid"
    payload.update(
        {
            "case_name": f"QRA jet fire - {material.name}",
            "fuel_phase": fuel_phase,
            "fuel_preset": "custom_gas" if fuel_phase == "gas" else "custom_liquid",
            "mass_flow_kg_s": max(source_term["mass_rate_kg_s"], 0.01),
            "flow_basis": "burning_mass_flow",
            "release_height_m": source_term["release_height_m"],
            "gas_components": [
                {
                    "component": parts[0].strip(),
                    "molecular_weight_kg_kmol": float(parts[1]),
                    "mole_fraction": float(parts[2]),
                    "lhv_mj_kg": material.lower_heating_value_mj_kg or 48.0,
                }
                for line in _material_composition_lines(material)
                if len((parts := [segment.strip() for segment in line.split(",")])) >= 3
            ],
            "liquid_components": [
                {
                    "component": material.representative_substance or material.name,
                    "mass_fraction": 1.0,
                    "lhv_mj_kg": material.lower_heating_value_mj_kg or 42.8,
                    "molecular_weight_kg_kmol": material.molecular_weight_g_mol * 0.001 if material.molecular_weight_g_mol else None,
                }
            ],
            "thresholds": [
                {"description": "Screening threshold", "threshold_kw_m2": threshold_kw_m2},
                {"description": "Pain within 60 seconds", "threshold_kw_m2": 2.0},
                {"description": "Second-degree burns", "threshold_kw_m2": 5.0},
                {"description": "Potentially lethal exposure", "threshold_kw_m2": 10.0},
            ],
        }
    )
    result = JetFireRadiationModule().execute(payload, actor_name="QRA deterministic engine")
    module_result = result.get("module_result", {})
    threshold_rows = module_result.get("threshold_results", []) if isinstance(module_result, dict) else []
    radius = _find_threshold_radius(threshold_rows, threshold_kw_m2) or 0.0
    radiation_results = module_result.get("radiation_results", {}) if isinstance(module_result, dict) else {}
    return {
        "radius_m": radius,
        "max_selected_radiation_kw_m2": safe_float(radiation_results.get("max_selected_radiation_kw_m2")) or 0.0,
        "raw_result": result,
    }


def _run_explosion_screening(
    material: QRAMaterial,
    source_term: dict[str, Any],
    dispersion_result: dict[str, Any],
    threshold_kpa: float,
    radius_factor: float,
) -> dict[str, Any]:
    dispersion_distance_m = safe_float(dispersion_result.get("distance_m")) or 0.0
    released_mass_kg = source_term["released_mass_kg"]
    lhv = material.lower_heating_value_mj_kg or 48.0
    overpressure_radius_m = dispersion_distance_m * max(radius_factor, 0.15)
    peak_overpressure_kpa = threshold_kpa * max(1.0, min(6.0, 1.0 + math.log10(max(released_mass_kg * lhv, 1.0)) * 0.45))
    return {
        "radius_m": overpressure_radius_m,
        "peak_overpressure_kpa": peak_overpressure_kpa,
        "screening_basis": "integrated_qra_explosion_kernel",
    }


def _evaluate_scenario_modes(
    payload: QRAPayload,
    scenario: QRAScenarioDefinition,
    material: QRAMaterial,
    source_term: dict[str, Any],
) -> dict[str, Any]:
    weather = _weather_case_lookup(payload).get(scenario.weather_case_name)
    settings = payload.consequence_settings
    mode_results: dict[str, Any] = {}
    warnings: list[str] = []

    if "dispersion" in scenario.consequence_modes and settings.enable_gas_dispersion:
        target_ppm = settings.toxic_endpoint_ppm_override if "toxic" in scenario.tree_name.lower() and settings.toxic_endpoint_ppm_override else (material.toxic_endpoint_ppm if "toxic" in material.hazard_class else material.flammable_endpoint_ppm or settings.target_flammable_concentration_ppm)
        dispersion = _run_dispersion_screening(material, source_term, weather, target_ppm or settings.target_flammable_concentration_ppm)
        mode_results["dispersion"] = {
            "radius_m": dispersion["distance_m"],
            "endpoint_ppm": target_ppm,
            "cloud_width_m": dispersion["cloud_width_m"],
            "cloud_height_m": dispersion["cloud_height_m"],
        }
    if "jet_fire" in scenario.consequence_modes and settings.enable_jet_fire:
        jet_fire = _run_jet_fire_screening(material, source_term, settings.jet_fire_threshold_kw_m2)
        mode_results["jet_fire"] = {
            "radius_m": jet_fire["radius_m"],
            "threshold_kw_m2": settings.jet_fire_threshold_kw_m2,
            "max_selected_radiation_kw_m2": jet_fire["max_selected_radiation_kw_m2"],
        }
    if "explosion" in scenario.consequence_modes and settings.enable_explosion_screening:
        dispersion_seed = mode_results.get("dispersion", {"radius_m": 0.0})
        explosion = _run_explosion_screening(material, source_term, {"distance_m": dispersion_seed.get("radius_m", 0.0)}, settings.explosion_overpressure_threshold_kpa, settings.explosion_damage_radius_factor)
        warnings.append("Explosion screening uses an integrated engineering overpressure kernel in QRA v1 and does not replace a dedicated explosion study.")
        mode_results["explosion"] = {
            "radius_m": explosion["radius_m"],
            "threshold_kpa": settings.explosion_overpressure_threshold_kpa,
            "peak_overpressure_kpa": explosion["peak_overpressure_kpa"],
            "screening_basis": explosion["screening_basis"],
        }
    return {"mode_results": mode_results, "warnings": warnings}


def _grid_axes(project_setup: QRAProjectSetup) -> tuple[list[float], list[float]]:
    x_values = list(np.linspace(project_setup.grid_x_min_m, project_setup.grid_x_max_m, project_setup.grid_nx))
    y_values = list(np.linspace(project_setup.grid_y_min_m, project_setup.grid_y_max_m, project_setup.grid_ny))
    return x_values, y_values


def _dominant_radius(mode_results: dict[str, Any]) -> float:
    radii = [safe_float(result.get("radius_m")) or 0.0 for result in mode_results.values() if isinstance(result, dict)]
    return max(radii, default=0.0)


def _individual_vulnerability_by_mode(distance_m: float, mode_results: dict[str, Any]) -> tuple[float, str | None]:
    best_vulnerability = 0.0
    best_mode = None
    for mode_name, result in mode_results.items():
        if not isinstance(result, dict):
            continue
        radius = safe_float(result.get("radius_m")) or 0.0
        if mode_name == "jet_fire":
            vulnerability = _vulnerability(distance_m, radius, peak=0.95)
        elif mode_name == "explosion":
            vulnerability = _vulnerability(distance_m, radius, peak=0.85)
        elif mode_name == "dispersion":
            vulnerability = _vulnerability(distance_m, radius, peak=0.75)
        else:
            vulnerability = _vulnerability(distance_m, radius, peak=0.60)
        if vulnerability > best_vulnerability:
            best_vulnerability = vulnerability
            best_mode = mode_name
    return best_vulnerability, best_mode


def _scenario_frequency_rows(
    payload: QRAPayload,
    base_row_results: list[dict[str, Any]],
) -> dict[str, Any]:
    systems_by_name = _system_by_name(payload)
    materials_by_name = _material_by_name(payload)
    inventories_by_name = _inventory_by_name(payload)
    x_grid, y_grid = _grid_axes(payload.project_setup)
    risk_grid = [[0.0 for _ in x_grid] for _ in y_grid]
    scenario_rows: list[dict[str, Any]] = []
    scenario_summaries: list[dict[str, Any]] = []
    fn_input_rows: list[dict[str, Any]] = []
    warnings: list[str] = []
    population_points = _population_points(payload)
    source_records_used: list[dict[str, Any]] = []

    for scenario in payload.scenario_definitions:
        frequency_components = _scenario_frequency_components(payload, scenario)
        matching_rows = [
            row
            for row in base_row_results
            if (not scenario.applies_to_system or row.get("system_name") == scenario.applies_to_system)
            and (
                not scenario.applies_to_hole_size_classes
                or str(row.get("hole_size_class")) in set(scenario.applies_to_hole_size_classes)
            )
        ]
        if not matching_rows:
            warnings.append(f"Scenario '{scenario.scenario_name}' does not match any leak-frequency rows.")
            continue

        material = materials_by_name[scenario.material_name]
        inventory = inventories_by_name.get(scenario.inventory_name) if scenario.inventory_name else None
        scenario_physical_frequency_total = 0.0
        scenario_weather_conditioned_total = 0.0
        scenario_leak_total = 0.0
        scenario_pll_total = 0.0
        scenario_max_radius = 0.0
        scenario_top_mode = None
        scenario_top_row = None
        population_impacts: list[dict[str, Any]] = []

        for row in matching_rows:
            system_name = str(row.get("system_name"))
            system = systems_by_name[system_name]
            row_frequency = safe_float(row.get("adjusted_frequency_per_year")) or 0.0
            physical_scenario_frequency = row_frequency * frequency_components["event_tree_probability_product"]
            weather_conditioned_frequency = physical_scenario_frequency * frequency_components["weather_multiplier"]
            source_term = _estimate_source_term(row, system, inventory, material)
            mode_result_payload = _evaluate_scenario_modes(payload, scenario, material, source_term)
            mode_results = mode_result_payload["mode_results"]
            warnings.extend(mode_result_payload["warnings"])
            dominant_radius = _dominant_radius(mode_results)
            scenario_max_radius = max(scenario_max_radius, dominant_radius)
            row_source_x = system.source_x_m
            row_source_y = system.source_y_m

            for y_index, y_value in enumerate(y_grid):
                for x_index, x_value in enumerate(x_grid):
                    distance_m = _distance(row_source_x, row_source_y, x_value, y_value)
                    vulnerability, dominant_mode = _individual_vulnerability_by_mode(distance_m, mode_results)
                    risk_grid[y_index][x_index] += weather_conditioned_frequency * vulnerability
                    if dominant_mode and scenario_top_mode is None and vulnerability > 0:
                        scenario_top_mode = dominant_mode

            row_conditional_expected_fatalities = 0.0
            row_pll = 0.0
            point_rows: list[dict[str, Any]] = []
            for point in population_points:
                distance_m = _distance(row_source_x, row_source_y, point.x_m, point.y_m)
                vulnerability, dominant_mode = _individual_vulnerability_by_mode(distance_m, mode_results)
                exposure_adjusted_vulnerability = vulnerability * point.vulnerability_multiplier * (1.0 - 0.45 * point.indoor_fraction)
                conditional_fatalities = point.population * exposure_adjusted_vulnerability * scenario.occupancy_factor
                annual_pll_contribution = weather_conditioned_frequency * conditional_fatalities
                row_conditional_expected_fatalities += conditional_fatalities
                row_pll += annual_pll_contribution
                point_rows.append(
                    {
                        "scenario_name": scenario.scenario_name,
                        "point_name": point.name,
                        "distance_m": distance_m,
                        "population": point.population,
                        "vulnerability": exposure_adjusted_vulnerability,
                        "occupancy_factor": scenario.occupancy_factor,
                        "dominant_mode": dominant_mode,
                        "conditional_expected_fatalities": conditional_fatalities,
                        "annual_pll_contribution_per_year": annual_pll_contribution,
                        "fatality_equivalent": annual_pll_contribution,
                    }
                )

            scenario_row = {
                "scenario_name": scenario.scenario_name,
                "tree_name": scenario.tree_name,
                "system_name": system_name,
                "equipment_label": row.get("equipment_label"),
                "hole_size_class": row.get("hole_size_label"),
                "representative_hole_mm": row.get("representative_hole_mm"),
                "leak_frequency_per_year": row_frequency,
                "event_tree_probability_product": frequency_components["event_tree_probability_product"],
                "weather_probability": frequency_components["weather_probability"],
                "wind_direction_probability": frequency_components["wind_direction_probability"],
                "weather_multiplier": frequency_components["weather_multiplier"],
                "physical_scenario_frequency_per_year": physical_scenario_frequency,
                "weather_conditioned_frequency_per_year": weather_conditioned_frequency,
                "scenario_frequency_per_year": weather_conditioned_frequency,
                "occupancy_factor": scenario.occupancy_factor,
                "conditional_expected_fatalities": row_conditional_expected_fatalities,
                "expected_fatalities": row_conditional_expected_fatalities,
                "annual_pll_contribution_per_year": row_pll,
                "mass_rate_kg_s": source_term["mass_rate_kg_s"],
                "released_mass_kg": source_term["released_mass_kg"],
                "release_height_m": source_term["release_height_m"],
                "source_document_ref": row.get("source_document_ref"),
                "source_title": row.get("source_title"),
                "source_version_label": row.get("source_version_label"),
                "source_publication_date": row.get("source_publication_date"),
                "source_filename": row.get("source_filename"),
                "source_page": row.get("source_page"),
                "source_table": row.get("source_table"),
                "frequency_record_id": row.get("record_id"),
                "source_frequency_value": row.get("source_frequency_value"),
                "source_frequency_unit": row.get("source_frequency_unit"),
                "exposure_quantity": row.get("exposure_quantity"),
                "exposure_unit": row.get("exposure_unit"),
                "annual_leak_contribution_per_year": row.get("adjusted_frequency_per_year"),
                "consequence_modes": scenario.consequence_modes,
                "consequence_results": mode_results,
                "dominant_radius_m": dominant_radius,
                "population_impacts": point_rows,
                "warnings": list(dict.fromkeys([*(row.get("warnings", []) or []), *mode_result_payload["warnings"]])),
                "branch_trace": frequency_components["branch_trace"],
                "frequency_conditioning_trace": frequency_components["conditioning_trace"],
                "weather_case_name": scenario.weather_case_name,
                "source_location": {"x_m": row_source_x, "y_m": row_source_y},
                "source_trace": {
                    "source_document_ref": row.get("source_document_ref"),
                    "source_title": row.get("source_title"),
                    "source_version_label": row.get("source_version_label"),
                    "source_publication_date": row.get("source_publication_date"),
                    "source_filename": row.get("source_filename"),
                    "source_page": row.get("source_page"),
                    "source_table": row.get("source_table"),
                    "record_id": row.get("record_id"),
                    "source_frequency_value": row.get("source_frequency_value"),
                    "source_frequency_unit": row.get("source_frequency_unit"),
                    "exposure_quantity": row.get("exposure_quantity"),
                    "exposure_unit": row.get("exposure_unit"),
                    "adjustment_factor_total": row.get("adjustment_factor_total"),
                    "annual_contribution_per_year": row.get("adjusted_frequency_per_year"),
                    "calculation_formula": row.get("calculation_formula"),
                },
            }
            scenario_rows.append(scenario_row)
            fn_input_rows.append(
                {
                    "scenario_name": scenario.scenario_name,
                    "system_name": system_name,
                    "equipment_label": row.get("equipment_label"),
                    "frequency_per_year": weather_conditioned_frequency,
                    "conditional_expected_fatalities": row_conditional_expected_fatalities,
                    "fatalities_n": max(0, int(math.ceil(row_conditional_expected_fatalities))),
                }
            )
            scenario_physical_frequency_total += physical_scenario_frequency
            scenario_weather_conditioned_total += weather_conditioned_frequency
            scenario_leak_total += row_frequency
            scenario_pll_total += row_pll
            if scenario_top_row is None or weather_conditioned_frequency > safe_float(scenario_top_row.get("weather_conditioned_frequency_per_year")):
                scenario_top_row = scenario_row
            source_records_used.append(
                {
                    "ref_code": row.get("source_document_ref"),
                    "source_title": row.get("source_title"),
                    "source_version_label": row.get("source_version_label"),
                    "source_publication_date": row.get("source_publication_date"),
                    "source_filename": row.get("source_filename"),
                    "page": row.get("source_page"),
                    "table_name": row.get("source_table"),
                    "row_ref": row.get("record_id"),
                    "frequency_record_id": row.get("record_id"),
                    "source_frequency_value": row.get("source_frequency_value"),
                    "source_frequency_unit": row.get("source_frequency_unit"),
                    "exposure_quantity": row.get("exposure_quantity"),
                    "exposure_unit": row.get("exposure_unit"),
                    "adjustment_factors": row.get("applied_adjustment_factors", []),
                    "base_frequency_per_year": row.get("base_frequency_per_year"),
                    "annual_contribution_per_year": row.get("adjusted_frequency_per_year"),
                }
            )
            population_impacts.extend(point_rows)

        scenario_conditional_expected_fatalities = (
            scenario_pll_total / scenario_weather_conditioned_total if scenario_weather_conditioned_total > 0 else 0.0
        )
        scenario_summaries.append(
            {
                "scenario_name": scenario.scenario_name,
                "tree_name": scenario.tree_name,
                "material_name": scenario.material_name,
                "system_name": scenario.applies_to_system or "mixed",
                "weather_case_name": scenario.weather_case_name,
                "selected_branches": scenario.selected_branch_names,
                "consequence_modes": scenario.consequence_modes,
                "leak_frequency_per_year": scenario_leak_total,
                "event_tree_probability_product": frequency_components["event_tree_probability_product"],
                "weather_probability": frequency_components["weather_probability"],
                "wind_direction_probability": frequency_components["wind_direction_probability"],
                "weather_multiplier": frequency_components["weather_multiplier"],
                "physical_scenario_frequency_per_year": scenario_physical_frequency_total,
                "weather_conditioned_frequency_per_year": scenario_weather_conditioned_total,
                "scenario_frequency_per_year": scenario_weather_conditioned_total,
                "occupancy_factor": scenario.occupancy_factor,
                "conditional_expected_fatalities": scenario_conditional_expected_fatalities,
                "expected_fatalities": scenario_conditional_expected_fatalities,
                "pll_per_year": scenario_pll_total,
                "dominant_radius_m": scenario_max_radius,
                "dominant_mode": scenario_top_mode,
                "top_row": scenario_top_row,
                "population_impacts": population_impacts,
                "branch_trace": frequency_components["branch_trace"],
                "frequency_conditioning_trace": frequency_components["conditioning_trace"],
                "notes": scenario.notes,
            }
        )

    max_individual_risk = max((max(row) for row in risk_grid), default=0.0)
    return {
        "x_grid_m": x_grid,
        "y_grid_m": y_grid,
        "risk_grid_per_year": risk_grid,
        "scenario_rows": scenario_rows,
        "scenario_summaries": sorted(scenario_summaries, key=lambda row: float(row.get("scenario_frequency_per_year") or 0.0), reverse=True),
        "fn_input_rows": fn_input_rows,
        "max_individual_risk_per_year": max_individual_risk,
        "pll_per_year": sum(float(row.get("annual_pll_contribution_per_year") or 0.0) for row in scenario_rows),
        "warnings": list(dict.fromkeys(warnings)),
        "source_records_used": source_records_used,
    }


def _fn_curve_rows(event_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    pairs: list[tuple[float, int]] = []
    for row in event_rows:
        frequency = safe_float(row.get("weather_conditioned_frequency_per_year"))
        if frequency is None:
            frequency = safe_float(row.get("scenario_frequency_per_year"))
        if frequency is None:
            frequency = safe_float(row.get("frequency_per_year"))
        fatalities = safe_float(row.get("conditional_expected_fatalities"))
        if fatalities is None:
            fatalities = safe_float(row.get("expected_fatalities"))
        fatalities_n = max(0, int(math.ceil(fatalities or 0.0)))
        if (frequency or 0.0) <= 0 or fatalities_n <= 0:
            continue
        pairs.append((float(frequency), fatalities_n))
    max_n = max((fatalities_n for _, fatalities_n in pairs), default=0)
    rows: list[dict[str, Any]] = []
    for n_value in range(1, max_n + 2):
        exceedance = sum(frequency for frequency, fatalities_n in pairs if fatalities_n >= n_value)
        rows.append({"fatalities_n": n_value, "exceedance_frequency_per_year": exceedance})
    return rows


def _risk_contour_segments(risk_grid: list[list[float]], x_grid: list[float], y_grid: list[float], level: float) -> list[dict[str, float]]:
    segments: list[dict[str, float]] = []
    for y_index in range(len(y_grid) - 1):
        for x_index in range(len(x_grid) - 1):
            v00 = risk_grid[y_index][x_index]
            v10 = risk_grid[y_index][x_index + 1]
            v11 = risk_grid[y_index + 1][x_index + 1]
            v01 = risk_grid[y_index + 1][x_index]
            index = (
                (1 if v00 >= level else 0)
                | (2 if v10 >= level else 0)
                | (4 if v11 >= level else 0)
                | (8 if v01 >= level else 0)
            )
            if index in {0, 15}:
                continue
            x0 = x_grid[x_index]
            x1 = x_grid[x_index + 1]
            y0 = y_grid[y_index]
            y1 = y_grid[y_index + 1]

            def interp(ax: float, ay: float, av: float, bx: float, by: float, bv: float) -> tuple[float, float]:
                if abs(bv - av) < 1e-12:
                    return ((ax + bx) / 2.0, (ay + by) / 2.0)
                ratio = max(0.0, min(1.0, (level - av) / (bv - av)))
                return (ax + (bx - ax) * ratio, ay + (by - ay) * ratio)

            edges = {
                0: interp(x0, y0, v00, x1, y0, v10),
                1: interp(x1, y0, v10, x1, y1, v11),
                2: interp(x1, y1, v11, x0, y1, v01),
                3: interp(x0, y1, v01, x0, y0, v00),
            }
            cases: dict[int, list[tuple[int, int]]] = {
                1: [(3, 0)],
                2: [(0, 1)],
                3: [(3, 1)],
                4: [(1, 2)],
                5: [(3, 2), (0, 1)],
                6: [(0, 2)],
                7: [(3, 2)],
                8: [(2, 3)],
                9: [(0, 2)],
                10: [(0, 3), (1, 2)],
                11: [(1, 2)],
                12: [(3, 1)],
                13: [(0, 1)],
                14: [(3, 0)],
            }
            for edge_a, edge_b in cases.get(index, []):
                point_a = edges[edge_a]
                point_b = edges[edge_b]
                segments.append({"level": level, "x1": point_a[0], "y1": point_a[1], "x2": point_b[0], "y2": point_b[1]})
    return segments


def _sensitivity_rows(
    base_event_tree_total: float,
    base_weather_conditioned_total: float,
    base_pll: float,
    base_max_risk: float,
    payload: QRAPayload,
    scenario_summaries: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    average_occupancy = (
        sum(float(scenario.occupancy_factor) for scenario in payload.scenario_definitions) / max(len(payload.scenario_definitions), 1)
    )
    rows = [
        {"factor": "Frequency source multiplier", "case": "Low", "multiplier": 0.8, "event_tree_frequency_per_year": base_event_tree_total * 0.8, "weather_conditioned_frequency_per_year": base_weather_conditioned_total * 0.8, "pll_per_year": base_pll * 0.8, "max_individual_risk_per_year": base_max_risk * 0.8},
        {"factor": "Frequency source multiplier", "case": "Base", "multiplier": 1.0, "event_tree_frequency_per_year": base_event_tree_total, "weather_conditioned_frequency_per_year": base_weather_conditioned_total, "pll_per_year": base_pll, "max_individual_risk_per_year": base_max_risk},
        {"factor": "Frequency source multiplier", "case": "High", "multiplier": 1.2, "event_tree_frequency_per_year": base_event_tree_total * 1.2, "weather_conditioned_frequency_per_year": base_weather_conditioned_total * 1.2, "pll_per_year": base_pll * 1.2, "max_individual_risk_per_year": base_max_risk * 1.2},
        {"factor": "Occupancy factor", "case": "Reduced occupancy", "multiplier": max(average_occupancy * 0.8, 0.01), "event_tree_frequency_per_year": base_event_tree_total, "weather_conditioned_frequency_per_year": base_weather_conditioned_total, "pll_per_year": base_pll * 0.8, "max_individual_risk_per_year": base_max_risk},
        {"factor": "Occupancy factor", "case": "Elevated occupancy", "multiplier": average_occupancy * 1.2, "event_tree_frequency_per_year": base_event_tree_total, "weather_conditioned_frequency_per_year": base_weather_conditioned_total, "pll_per_year": base_pll * 1.2, "max_individual_risk_per_year": base_max_risk},
        {"factor": "Ignition multiplier", "case": "Conservative", "multiplier": 1.15, "event_tree_frequency_per_year": base_event_tree_total * 1.15, "weather_conditioned_frequency_per_year": base_weather_conditioned_total * 1.15, "pll_per_year": base_pll * 1.15, "max_individual_risk_per_year": base_max_risk * 1.15},
        {"factor": "Vulnerability multiplier", "case": "Reduced response", "multiplier": 1.20, "event_tree_frequency_per_year": base_event_tree_total, "weather_conditioned_frequency_per_year": base_weather_conditioned_total, "pll_per_year": base_pll * 1.20, "max_individual_risk_per_year": base_max_risk * 1.20},
    ]
    top_scenario = scenario_summaries[0]["scenario_name"] if scenario_summaries else "Not available"
    for row in rows:
        row["sensitivity_basis_target"] = top_scenario
    return rows


def _monte_carlo_summary(base_weather_conditioned_total: float, base_pll: float, base_max_risk: float, settings: QRAMonteCarloSettings) -> dict[str, Any]:
    if not settings.enabled:
        return {
            "enabled": False,
            "seed": settings.seed,
            "iterations": 0,
            "samples": [],
            "summary": {},
            "convergence": [],
        }
    rng = np.random.default_rng(settings.seed)
    total_samples: list[float] = []
    pll_samples: list[float] = []
    risk_samples: list[float] = []
    convergence_rows: list[dict[str, Any]] = []
    for index in range(settings.iterations):
        frequency_factor = math.exp(rng.normal(0.0, settings.frequency_sigma))
        probability_factor = math.exp(rng.normal(0.0, settings.probability_sigma))
        vulnerability_factor = math.exp(rng.normal(0.0, settings.vulnerability_sigma))
        total_value = base_weather_conditioned_total * frequency_factor * probability_factor
        pll_value = base_pll * frequency_factor * probability_factor * vulnerability_factor
        risk_value = base_max_risk * frequency_factor * probability_factor * vulnerability_factor
        total_samples.append(total_value)
        pll_samples.append(pll_value)
        risk_samples.append(risk_value)
        if (index + 1) % max(10, settings.iterations // 10) == 0 or index == settings.iterations - 1:
            convergence_rows.append(
                {
                    "iteration": index + 1,
                    "mean_total_frequency_per_year": float(np.mean(total_samples)),
                    "mean_pll_per_year": float(np.mean(pll_samples)),
                    "mean_max_individual_risk_per_year": float(np.mean(risk_samples)),
                }
            )
    return {
        "enabled": True,
        "seed": settings.seed,
        "iterations": settings.iterations,
        "frequency_basis": "weather_conditioned_frequency_per_year",
        "samples": {
            "weather_conditioned_frequency_per_year": total_samples[:50],
            "total_frequency_per_year": total_samples[:50],
            "pll_per_year": pll_samples[:50],
            "max_individual_risk_per_year": risk_samples[:50],
        },
        "summary": {
            "iterations": settings.iterations,
            "seed": settings.seed,
            "frequency_basis": "weather_conditioned_frequency_per_year",
            "p10_weather_conditioned_frequency_per_year": float(np.percentile(total_samples, 10)),
            "p50_weather_conditioned_frequency_per_year": float(np.percentile(total_samples, 50)),
            "p90_weather_conditioned_frequency_per_year": float(np.percentile(total_samples, 90)),
            "p10_total_frequency_per_year": float(np.percentile(total_samples, 10)),
            "p50_total_frequency_per_year": float(np.percentile(total_samples, 50)),
            "p90_total_frequency_per_year": float(np.percentile(total_samples, 90)),
            "p10_pll_per_year": float(np.percentile(pll_samples, 10)),
            "p50_pll_per_year": float(np.percentile(pll_samples, 50)),
            "p90_pll_per_year": float(np.percentile(pll_samples, 90)),
            "p10_max_individual_risk_per_year": float(np.percentile(risk_samples, 10)),
            "p50_max_individual_risk_per_year": float(np.percentile(risk_samples, 50)),
            "p90_max_individual_risk_per_year": float(np.percentile(risk_samples, 90)),
        },
        "convergence": convergence_rows,
    }


def _ai_job_stub(payload: QRAPayload, scenario_summaries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not payload.ai_settings.enable_ai_jobs:
        return []
    return [
        {
            "job_name": "Methodology Draft",
            "job_type": "methodology",
            "status": "draft",
            "approval_status": "pending_review",
            "provider": "platform-template",
            "internet_mode": payload.ai_settings.internet_mode,
            "review_required": payload.ai_settings.reviewer_required,
            "output_authority": "draft_only",
            "code_hash": None,
            "execution_log_status": "not_run",
            "database_write_access": "disabled",
            "network_access_default": "disabled",
            "summary": f"Draft methodology prepared for {payload.project_setup.facility_type} using {payload.project_setup.default_frequency_basis}.",
            "key_assumptions": payload.notes_and_assumptions[:4],
            "scenario_count": len(scenario_summaries),
        },
        {
            "job_name": "Draft Custom-Code Runner",
            "job_type": "custom_code",
            "status": "draft",
            "approval_status": "pending_review",
            "provider": "controlled_local_worker",
            "internet_mode": payload.ai_settings.internet_mode,
            "review_required": payload.ai_settings.reviewer_required,
            "output_authority": "draft_only",
            "code_hash": "not_generated",
            "execution_log_status": "not_run",
            "database_write_access": "disabled",
            "network_access_default": "disabled",
            "summary": "Custom Python calculation placeholder using the controlled local worker path. It is not a hardened isolated production sandbox and remains draft until explicit reviewer approval.",
            "scenario_count": len(scenario_summaries),
        },
    ]


def _full_audit_trail(
    payload: QRAPayload,
    leak_result: dict[str, Any],
    scenario_payload: dict[str, Any],
    metrics: dict[str, Any],
    monte_carlo: dict[str, Any],
) -> dict[str, Any]:
    base_module_result = leak_result.get("module_result", {}) if isinstance(leak_result, dict) else {}
    source_records_used = scenario_payload.get("source_records_used", [])
    return {
        "project_id": payload.project_setup.project_id,
        "methodology": {
            "facility_type": payload.project_setup.facility_type,
            "qra_level": payload.project_setup.qra_level,
            "selected_sources": payload.selected_references,
            "authoritative_result_mode": payload.methodology.authoritative_result_mode,
        },
        "inputs": {
            "project_setup": payload.project_setup.model_dump(),
            "methodology": payload.methodology.model_dump(),
            "systems": [system.model_dump() for system in payload.systems],
            "materials": [material.model_dump() for material in payload.materials],
            "inventories": [inventory.model_dump() for inventory in payload.inventories],
            "parts_count_rows": [row.model_dump() for row in payload.parts_count_rows],
            "event_tree_branches": [branch.model_dump() for branch in payload.event_tree_branches],
            "scenario_definitions": [scenario.model_dump() for scenario in payload.scenario_definitions],
            "weather_sets": [weather.model_dump() for weather in payload.weather_sets],
            "population_sets": [population.model_dump() for population in payload.population_sets],
            "consequence_settings": payload.consequence_settings.model_dump(),
            "monte_carlo_settings": payload.monte_carlo_settings.model_dump(),
            "ai_settings": payload.ai_settings.model_dump(),
        },
        "source_records_used": source_records_used,
        "base_frequency_result": {
            "summary_cards": base_module_result.get("summary_cards", []),
            "hole_totals": base_module_result.get("hole_totals", []),
            "equipment_type_totals": base_module_result.get("equipment_type_totals", []),
            "row_results": base_module_result.get("row_results", []),
        },
        "results": {
            "metrics": metrics,
            "scenario_summaries": scenario_payload.get("scenario_summaries", []),
            "scenario_rows": scenario_payload.get("scenario_rows", []),
            "max_individual_risk_per_year": scenario_payload.get("max_individual_risk_per_year"),
            "pll_per_year": scenario_payload.get("pll_per_year"),
            "fn_input_rows": scenario_payload.get("fn_input_rows", []),
            "fn_curve": scenario_payload.get("fn_curve_rows", []),
            "monte_carlo_summary": monte_carlo,
        },
        "ai": {
            "provider": "controlled_local_worker",
            "internet_mode": payload.ai_settings.internet_mode,
            "review_status": "draft",
            "output_authority": "draft_only",
            "network_default": "disabled",
            "notes": payload.ai_settings.notes,
        },
    }


class QRAModule(CalculationModule):
    key = "qra"
    version = MODULE_VERSION
    title = "Quantitative Risk Assessment"
    warning = MODULE_WARNING

    def input_schema(self) -> list[dict[str, Any]]:
        defaults = default_payload_dict()
        return [
            {"name": "project_setup", "label": "Project setup", "type": "json", "required": True, "default": defaults["project_setup"]},
            {"name": "methodology", "label": "Methodology", "type": "json", "required": True, "default": defaults["methodology"]},
            {"name": "materials", "label": "Materials", "type": "json", "required": True, "default": defaults["materials"]},
            {"name": "systems", "label": "Systems", "type": "json", "required": True, "default": defaults["systems"]},
            {"name": "inventories", "label": "Inventories", "type": "json", "required": True, "default": defaults["inventories"]},
            {"name": "parts_count_rows", "label": "Parts-count input", "type": "json", "required": True, "default": defaults["parts_count_rows"]},
            {"name": "event_tree_branches", "label": "Event-tree branches", "type": "json", "required": True, "default": defaults["event_tree_branches"]},
            {"name": "scenario_definitions", "label": "Scenario definitions", "type": "json", "required": True, "default": defaults["scenario_definitions"]},
            {"name": "weather_sets", "label": "Weather sets", "type": "json", "required": True, "default": defaults["weather_sets"]},
            {"name": "population_sets", "label": "Population sets", "type": "json", "required": True, "default": defaults["population_sets"]},
            {"name": "consequence_settings", "label": "Consequence settings", "type": "json", "required": True, "default": defaults["consequence_settings"]},
            {"name": "monte_carlo_settings", "label": "Monte Carlo settings", "type": "json", "required": True, "default": defaults["monte_carlo_settings"]},
            {"name": "ai_settings", "label": "AI settings", "type": "json", "required": True, "default": defaults["ai_settings"]},
            {"name": "selected_references", "label": "Selected references", "type": "json", "required": True, "default": defaults["selected_references"]},
            {"name": "notes_and_assumptions", "label": "Notes and assumptions", "type": "json", "required": True, "default": defaults["notes_and_assumptions"]},
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            model = QRAPayload.model_validate(payload)
        except ValidationError as exc:
            messages = []
            for error in exc.errors():
                location = ".".join(str(part) for part in error.get("loc", []))
                messages.append(f"{location}: {error.get('msg')}")
            raise ValueError("; ".join(messages)) from exc
        return model.model_dump(mode="python")

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        validated = QRAPayload.model_validate(self.validate(payload))
        leak_result = LeakFrequencyPartsCountModule().execute(_leak_payload_from_qra(validated), actor_name=actor_name)
        base_module_result = leak_result["module_result"]
        base_row_results = list(base_module_result.get("row_results", []))
        scenario_payload = _scenario_frequency_rows(validated, base_row_results)
        scenario_summaries = scenario_payload["scenario_summaries"]
        total_leak_frequency = sum(float(row.get("adjusted_frequency_per_year") or 0.0) for row in base_row_results)
        total_event_tree_frequency = sum(float(row.get("physical_scenario_frequency_per_year") or 0.0) for row in scenario_summaries)
        total_weather_conditioned_frequency = sum(float(row.get("weather_conditioned_frequency_per_year") or 0.0) for row in scenario_summaries)
        pll_per_year = float(scenario_payload.get("pll_per_year") or 0.0)
        fn_curve_rows = _fn_curve_rows(scenario_payload.get("fn_input_rows", []))
        monte_carlo = _monte_carlo_summary(
            total_weather_conditioned_frequency,
            pll_per_year,
            scenario_payload["max_individual_risk_per_year"],
            validated.monte_carlo_settings,
        )
        sensitivity_rows = _sensitivity_rows(
            total_event_tree_frequency,
            total_weather_conditioned_frequency,
            pll_per_year,
            scenario_payload["max_individual_risk_per_year"],
            validated,
            scenario_summaries,
        )
        contour_segments = []
        for level in GRID_CONTOUR_LEVELS:
            contour_segments.extend(
                _risk_contour_segments(
                    scenario_payload["risk_grid_per_year"],
                    scenario_payload["x_grid_m"],
                    scenario_payload["y_grid_m"],
                    level,
                )
            )
        warnings = list(
            dict.fromkeys(
                [
                    self.warning,
                    *LIMITATIONS,
                    *base_module_result.get("warnings", []),
                    *scenario_payload.get("warnings", []),
                    "Final reviewer approval is required before QRA outputs are treated as issued or final.",
                ]
            )
        )
        reference_lookup = {reference["ref_code"]: reference for reference in load_reference_registry()}
        selected_reference_records = [sanitized_reference_record(reference_lookup[code]) for code in validated.selected_references if code in reference_lookup]
        top_scenario = scenario_summaries[0]["scenario_name"] if scenario_summaries else "Not available"
        top_contributor = scenario_summaries[0]["top_row"]["equipment_label"] if scenario_summaries and scenario_summaries[0].get("top_row") else "Not available"
        summary_cards = [
            {"label": "Total leak frequency", "value": total_leak_frequency, "unit": "per year"},
            {"label": "Total event-tree frequency", "value": total_event_tree_frequency, "unit": "per year"},
            {"label": "Total weather-conditioned frequency", "value": total_weather_conditioned_frequency, "unit": "per year"},
            {"label": "Maximum individual risk", "value": scenario_payload["max_individual_risk_per_year"], "unit": "per year"},
            {"label": "PLL", "value": pll_per_year, "unit": "fatalities per year"},
            {"label": "Top scenario", "value": top_scenario, "unit": ""},
            {"label": "Top contributor", "value": top_contributor, "unit": ""},
        ]
        chart = {
            "title": "Scenario Ranking by Frequency",
            "series": [
                {"label": row["scenario_name"], "value": float(row.get("scenario_frequency_per_year") or 0.0)}
                for row in scenario_summaries[:12]
            ],
        }
        metrics = {
            "total_leak_frequency_per_year": total_leak_frequency,
            "total_event_tree_frequency_per_year": total_event_tree_frequency,
            "total_weather_conditioned_frequency_per_year": total_weather_conditioned_frequency,
            "scenario_count": len(scenario_summaries),
            "grid_point_count": len(scenario_payload["x_grid_m"]) * len(scenario_payload["y_grid_m"]),
            "max_individual_risk_per_year": scenario_payload["max_individual_risk_per_year"],
            "pll_per_year": pll_per_year,
            "fn_curve_points": len(fn_curve_rows),
            "monte_carlo_iterations": monte_carlo["iterations"],
        }
        recommendations = {
            "authoritative_result_mode": validated.methodology.authoritative_result_mode,
            "primary_frequency_basis": validated.project_setup.default_frequency_basis,
            "top_scenarios": [
                {
                    "scenario_name": row["scenario_name"],
                    "physical_scenario_frequency_per_year": row["physical_scenario_frequency_per_year"],
                    "weather_conditioned_frequency_per_year": row["weather_conditioned_frequency_per_year"],
                    "conditional_expected_fatalities": row["conditional_expected_fatalities"],
                    "pll_per_year": row["pll_per_year"],
                }
                for row in scenario_summaries[:5]
            ],
        }
        module_result = {
            "project_setup": validated.project_setup.model_dump(),
            "methodology": validated.methodology.model_dump(),
            "materials": [material.model_dump() for material in validated.materials],
            "systems": [system.model_dump() for system in validated.systems],
            "inventories": [inventory.model_dump() for inventory in validated.inventories],
            "parts_count_rows": [row.model_dump() for row in validated.parts_count_rows],
            "event_tree_branches": [branch.model_dump() for branch in validated.event_tree_branches],
            "scenario_definitions": [scenario.model_dump() for scenario in validated.scenario_definitions],
            "weather_sets": [weather.model_dump() for weather in validated.weather_sets],
            "population_sets": [population.model_dump() for population in validated.population_sets],
            "consequence_settings": validated.consequence_settings.model_dump(),
            "monte_carlo_settings": validated.monte_carlo_settings.model_dump(),
            "ai_settings": validated.ai_settings.model_dump(),
            "selected_references": validated.selected_references,
            "notes_and_assumptions": validated.notes_and_assumptions,
            "source_basis": selected_reference_records,
            "frequency_foundation": {
                "summary_cards": base_module_result.get("summary_cards", []),
                "hole_totals": base_module_result.get("hole_totals", []),
                "equipment_type_totals": base_module_result.get("equipment_type_totals", []),
                "system_totals": base_module_result.get("system_totals", []),
                "source_totals": base_module_result.get("source_totals", []),
                "basis_totals": base_module_result.get("basis_totals", []),
                "row_results": base_row_results,
                "trace_rows": base_module_result.get("trace_rows", []),
                "warnings": base_module_result.get("warnings", []),
            },
            "scenario_rows": scenario_payload["scenario_rows"],
            "scenario_summaries": scenario_summaries,
            "fn_input_rows": scenario_payload.get("fn_input_rows", []),
            "risk_grid": {
                "x_grid_m": scenario_payload["x_grid_m"],
                "y_grid_m": scenario_payload["y_grid_m"],
                "individual_risk_grid_per_year": scenario_payload["risk_grid_per_year"],
                "contour_levels_per_year": GRID_CONTOUR_LEVELS,
                "contour_segments": contour_segments,
                "max_individual_risk_per_year": scenario_payload["max_individual_risk_per_year"],
            },
            "fn_curve_rows": fn_curve_rows,
            "sensitivity_rows": sensitivity_rows,
            "monte_carlo": monte_carlo,
            "ai_jobs": _ai_job_stub(validated, scenario_summaries),
            "review_approval": {
                "workflow_required": ["Draft", "Checked", "Approved", "Issued"],
                "final_report_allowed_states": ["Approved", "Issued"],
                "ai_outputs_status": "draft_until_reviewed",
                "deterministic_authoritative": True,
                "required_signoff_fields_for_final_issue": ["checked_by", "approved_by"],
                "custom_code_runner_mode": "controlled_local_worker",
                "custom_code_network_default": "disabled",
            },
            "summary_cards": summary_cards,
            "warnings": warnings,
            "method_lines": METHODOLOGY_LINES,
            "limitations": LIMITATIONS,
        }
        audit_trail = _full_audit_trail(validated, leak_result, {**scenario_payload, "fn_curve_rows": fn_curve_rows}, metrics, monte_carlo)
        module_result["audit_trail"] = audit_trail
        log_lines = [
            f"Validated {len(validated.parts_count_rows)} parts-count rows across {len(validated.systems)} systems.",
            f"Calculated base leak frequency total = {total_leak_frequency:.6E} per year using {validated.project_setup.default_frequency_basis}.",
            f"Calculated physical event-tree frequency total = {total_event_tree_frequency:.6E} per year and weather-conditioned frequency total = {total_weather_conditioned_frequency:.6E} per year.",
            f"Calculated {len(scenario_summaries)} event-tree scenario summaries on an engineering grid of {validated.project_setup.grid_nx} x {validated.project_setup.grid_ny} points.",
            f"Maximum individual risk = {scenario_payload['max_individual_risk_per_year']:.6E} per year.",
            f"PLL = {pll_per_year:.6E} fatalities per year.",
            "Monte Carlo uncertainty enabled." if validated.monte_carlo_settings.enabled else "Monte Carlo uncertainty disabled.",
        ]
        return {
            "warning": self.warning,
            "metrics": metrics,
            "recommendations": recommendations,
            "chart": chart,
            "risk_matrix": None,
            "log": log_lines,
            "module_version": self.version,
            "calculation_timestamp": now_iso(),
            "run_by": actor_name,
            "module_result": module_result,
        }

    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        module_result = result.get("module_result", {}) if isinstance(result, dict) else {}
        if not isinstance(module_result, dict):
            return {}
        return {
            "module_version": result.get("module_version"),
            "calculation_timestamp": result.get("calculation_timestamp"),
            "run_by": result.get("run_by"),
            "warning": result.get("warning"),
            "project_setup": module_result.get("project_setup", {}),
            "methodology": module_result.get("methodology", {}),
            "materials": module_result.get("materials", []),
            "systems": module_result.get("systems", []),
            "inventories": module_result.get("inventories", []),
            "parts_count_rows": module_result.get("parts_count_rows", []),
            "event_tree_branches": module_result.get("event_tree_branches", []),
            "scenario_definitions": module_result.get("scenario_definitions", []),
            "weather_sets": module_result.get("weather_sets", []),
            "population_sets": module_result.get("population_sets", []),
            "consequence_settings": module_result.get("consequence_settings", {}),
            "monte_carlo_settings": module_result.get("monte_carlo_settings", {}),
            "ai_settings": module_result.get("ai_settings", {}),
            "selected_references": module_result.get("selected_references", []),
            "notes_and_assumptions": module_result.get("notes_and_assumptions", []),
            "source_basis": module_result.get("source_basis", []),
            "frequency_foundation": module_result.get("frequency_foundation", {}),
            "scenario_rows": module_result.get("scenario_rows", []),
            "scenario_summaries": module_result.get("scenario_summaries", []),
            "fn_input_rows": module_result.get("fn_input_rows", []),
            "risk_grid": module_result.get("risk_grid", {}),
            "fn_curve_rows": module_result.get("fn_curve_rows", []),
            "sensitivity_rows": module_result.get("sensitivity_rows", []),
            "monte_carlo": module_result.get("monte_carlo", {}),
            "ai_jobs": module_result.get("ai_jobs", []),
            "review_approval": module_result.get("review_approval", {}),
            "summary_cards": module_result.get("summary_cards", []),
            "warnings": module_result.get("warnings", []),
            "method_lines": module_result.get("method_lines", []),
            "limitations": module_result.get("limitations", []),
            "audit_trail": module_result.get("audit_trail", {}),
            "chart": result.get("chart", {}),
        }
