from __future__ import annotations

import csv
import json
import math
import re
from collections import defaultdict
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

import pandas as pd
from pydantic import BaseModel, Field, ValidationError, model_validator

from .base import CalculationModule

MODULE_VERSION = "v1.0.1"
DATA_DIR = Path(__file__).resolve().parent / "leak_frequency_data"
REFERENCE_LIBRARY_PATH = DATA_DIR / "reference_library.json"
DEFAULT_DATASET_PATH = DATA_DIR / "default_frequency_dataset.csv"

LEAK_FREQUENCY_DATASET_OPTIONS = {
    "frequency_dataset": "Curated leak-frequency dataset",
}

MODULE_WARNING = (
    "This module is a deterministic parts-count leak-frequency tool for preliminary engineering use. "
    "It is intended for auditable screening and traceable frequency aggregation, not as a substitute for "
    "a full site-specific QRA, validated incident-database programme, or jurisdiction-specific final assessment."
)

DEFAULT_BASIS_KEY = "IOGP-434-01-2006-2015-demo"
DEFAULT_REFERENCE_CODES = [
    "REF-IOGP-434-01",
    "REF-PLOFAM-2",
    "REF-HSE-FRED",
    "REF-DNV-PIPELINES-2025",
]
NORMALIZED_HOLE_CLASSES = [
    {"key": "1-3", "label": "1–3 mm", "d_low_mm": 1.0, "d_high_mm": 3.0},
    {"key": "3-10", "label": "3–10 mm", "d_low_mm": 3.0, "d_high_mm": 10.0},
    {"key": "10-50", "label": "10–50 mm", "d_low_mm": 10.0, "d_high_mm": 50.0},
    {"key": "50-150", "label": "50–150 mm", "d_low_mm": 50.0, "d_high_mm": 150.0},
    {"key": "gt150", "label": ">150 mm / full bore", "d_low_mm": 150.0, "d_high_mm": None},
]
CANONICAL_EQUIPMENT_TYPES = {
    "steel_process_pipes": {
        "label": "Steel process pipes",
        "measurement": "length",
        "default_unit": "m/year",
        "size_basis": "nominal_diameter_mm",
    },
    "flanged_joints": {
        "label": "Flanged joints",
        "measurement": "count",
        "default_unit": "item/year",
        "size_basis": "connection_diameter_mm",
    },
    "manual_valves": {
        "label": "Manual valves",
        "measurement": "count",
        "default_unit": "item/year",
        "size_basis": "nominal_diameter_mm",
    },
    "actuated_valves": {
        "label": "Actuated valves",
        "measurement": "count",
        "default_unit": "item/year",
        "size_basis": "nominal_diameter_mm",
    },
    "instrument_connections": {
        "label": "Instrument connections",
        "measurement": "count",
        "default_unit": "item/year",
        "size_basis": "connection_diameter_mm",
    },
    "process_pressure_vessels": {
        "label": "Process pressure vessels",
        "measurement": "count",
        "default_unit": "item/year",
        "size_basis": "largest_connection_mm",
    },
    "centrifugal_pumps": {
        "label": "Centrifugal pumps",
        "measurement": "count",
        "default_unit": "item/year",
        "size_basis": "largest_connection_mm",
    },
}
EQUIPMENT_ALIASES = {
    "separator": "process_pressure_vessels",
    "scrubber": "process_pressure_vessels",
    "knock-out drum": "process_pressure_vessels",
    "column": "process_pressure_vessels",
    "vessel": "process_pressure_vessels",
    "esd valve": "actuated_valves",
    "manual valve": "manual_valves",
    "actuated valve": "actuated_valves",
    "flange": "flanged_joints",
    "flanged joint": "flanged_joints",
    "pipe": "steel_process_pipes",
    "process pipe": "steel_process_pipes",
    "instrument connection": "instrument_connections",
    "pump": "centrifugal_pumps",
}
UNSUPPORTED_ALIAS_HINTS = {
    "pipeline esdv": "Pipeline ESDVs are not calculation-approved as generic actuated valves in this version. Map them explicitly only when a dedicated approved category is available.",
    "fin-fan cooler": "Fin-fan / air-cooled heat exchangers are referenced in source material but are not calculation-approved in the current curated starter dataset.",
}
SOURCE_SELECTION_RULES = [
    {
        "keywords": ["offshore riser", "offshore risers", "riser"],
        "recommended": ["REF-DNV-PIPELINES-2025", "REF-IOGP-434-04", "REF-PARLOC-2012"],
        "note": "Use a pipeline/riser source rather than process-pipework frequencies for offshore risers.",
    },
    {
        "keywords": ["pipeline", "cross-country pipeline", "gas transmission pipeline", "oil pipeline"],
        "recommended": [
            "REF-DNV-PIPELINES-2025",
            "REF-IOGP-434-04",
            "REF-EGIG-12",
            "REF-CONCAWE-8-25",
            "REF-RIVM-BEVB-2022-0169",
        ],
        "note": "Use pipeline-specific sources outside process-unit boundaries.",
    },
    {
        "keywords": ["storage tank", "storage vessel", "refrigerated tank", "pressurised storage"],
        "recommended": ["REF-IOGP-434-03", "REF-HSE-FRED", "REF-PGS3", "REF-FLANDERS-HANDBOEK-2025"],
        "note": "Storage tanks and storage vessels should generally use storage-specific frequencies, not process-vessel process-stream values.",
    },
    {
        "keywords": ["blowout", "well release", "well", "workover", "wireline"],
        "recommended": ["REF-IOGP-434-02", "REF-BLOWOUT-LOWC"],
        "note": "Well-control and blowout frequencies should not be taken from process-equipment release datasets.",
    },
    {
        "keywords": ["offshore topsides", "process equipment", "manual valve", "actuated valve"],
        "recommended": ["REF-IOGP-434-01", "REF-PLOFAM-2"],
        "note": "IOGP 434-01 is the default process-equipment basis. PLOFAM(2) is an alternative offshore equipment-count model and should be selected explicitly.",
    },
]
METHOD_LINES = [
    "Leak frequency is calculated from P&ID parts counts multiplied by source-specific exposure-based frequency records.",
    "This MVP implementation defaults to curated IOGP 434-01 process-equipment data and supports curated CSV import for alternative structured datasets.",
    f"Calculation-approved equipment categories in this version are limited to: {', '.join(details['label'] for details in CANONICAL_EQUIPMENT_TYPES.values())}.",
    "Representative hole size is reported separately from the frequency calculation so later consequence models can use a transparent hole-size basis.",
    "Where the starter dataset lacks full IOGP 434-01 exceedance-function coefficients for size scaling, the module uses explicit linear interpolation between curated size anchors and marks the result as a demonstration approximation.",
    "Adjustment factors and scenario branch probabilities are applied explicitly and never overwrite the base source frequencies.",
]
LIMITATIONS = [
    "This module is a preliminary deterministic frequency aggregation tool and does not replace a full jurisdiction-specific QRA workflow.",
    "The bundled starter dataset is demonstration data only and covers a limited subset of IOGP 434-01 process-equipment categories.",
    "Curated size interpolation in the bundled starter dataset is a transparent demonstration approximation and is not a full coefficient-based IOGP 434-01 exceedance implementation.",
    "Uploaded PDFs and workbooks are stored for traceability, but this MVP relies on curated structured frequency imports rather than automated table extraction.",
    "Source selection guidance is explicit and auditable, but it remains the reviewer’s responsibility to confirm applicability for service, geography, and boundary definitions.",
]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def exposure_unit_label(value: str | None) -> str:
    normalized = (value or "").strip().lower()
    mapping = {
        "item_year": "per item-year",
        "valve_year": "per valve-year",
        "vessel_year": "per vessel-year",
        "pump_year": "per pump-year",
        "tank_year": "per tank-year",
        "well_year": "per well-year",
        "metre_year": "per metre-year",
        "meter_year": "per metre-year",
        "m/year": "per metre-year",
        "km_year": "per kilometre-year",
        "operation": "per operation",
        "demand": "per demand",
    }
    return mapping.get(normalized, normalized.replace("_", "-") if normalized else "")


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


def csv_escape(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (dict, list)):
        text = json.dumps(value, ensure_ascii=False)
    else:
        text = str(value)
    if any(token in text for token in [",", "\"", "\n"]):
        return '"' + text.replace('"', '""') + '"'
    return text


def titleize_key(value: str) -> str:
    return value.replace("_", " ").strip().title()


@lru_cache(maxsize=1)
def load_reference_library() -> list[dict[str, Any]]:
    return json.loads(REFERENCE_LIBRARY_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_default_dataset_rows() -> list[dict[str, Any]]:
    frame = pd.read_csv(DEFAULT_DATASET_PATH)
    rows: list[dict[str, Any]] = []
    for record in frame.to_dict(orient="records"):
        rows.append({key: value if not (isinstance(value, float) and math.isnan(value)) else None for key, value in record.items()})
    return rows


def _default_reference_codes() -> list[str]:
    return list(DEFAULT_REFERENCE_CODES)


def default_payload_dict() -> dict[str, Any]:
    return {
        "project_setup": {
            "project_id": "LF-DEMO-001",
            "facility_type": "offshore topsides",
            "region": "North Sea",
            "jurisdiction": "Generic / industry benchmark",
            "default_frequency_basis": DEFAULT_BASIS_KEY,
            "prepared_by": "Portal User",
            "checked_by": "",
            "approved_by": "",
            "description": "Demonstration leak-frequency parts-count calculation.",
        },
        "systems": [
            {
                "system_name": "Separator Train A",
                "pid_number": "P-101",
                "pid_revision": "A",
                "fluid": "Hydrocarbon gas condensate",
                "phase": "two-phase",
                "operating_pressure_barg": 35.0,
                "operating_temperature_c": 60.0,
                "inventory_kg": 6500.0,
                "isolation_philosophy": "ESD isolation with manual follow-up.",
                "segment_kind": "process_unit",
                "selected_basis": DEFAULT_BASIS_KEY,
                "basis_reason": "Default IOGP 434-01 process-equipment basis for offshore topsides equipment.",
            }
        ],
        "part_count_rows": [
            {
                "system_name": "Separator Train A",
                "pid_reference": "P-101",
                "tag_number": "FV-1001",
                "user_equipment_label": "6 inch manual valve",
                "canonical_equipment_type": "manual_valves",
                "count": 8,
                "length_m": None,
                "length_km": None,
                "nominal_diameter_mm": 152.4,
                "internal_diameter_mm": None,
                "connection_diameter_mm": 152.4,
                "largest_connection_mm": 152.4,
                "wall_thickness_mm": None,
                "material": "Carbon steel",
                "service": "Hydrocarbon",
                "operating_phase": "gas",
                "source_basis": DEFAULT_BASIS_KEY,
                "notes": "Manual isolation valves counted from P&ID.",
                "disabled": False,
            },
            {
                "system_name": "Separator Train A",
                "pid_reference": "P-101",
                "tag_number": "FL-1001",
                "user_equipment_label": "6 inch flanged joints",
                "canonical_equipment_type": "flanged_joints",
                "count": 24,
                "length_m": None,
                "length_km": None,
                "nominal_diameter_mm": 152.4,
                "internal_diameter_mm": None,
                "connection_diameter_mm": 152.4,
                "largest_connection_mm": 152.4,
                "wall_thickness_mm": None,
                "material": "Carbon steel",
                "service": "Hydrocarbon",
                "operating_phase": "gas",
                "source_basis": DEFAULT_BASIS_KEY,
                "notes": "Flanged joints counted separately from valves.",
                "disabled": False,
            },
            {
                "system_name": "Separator Train A",
                "pid_reference": "P-101",
                "tag_number": "LN-1001",
                "user_equipment_label": "6 inch process pipe",
                "canonical_equipment_type": "steel_process_pipes",
                "count": 1,
                "length_m": 55.0,
                "length_km": None,
                "nominal_diameter_mm": 152.4,
                "internal_diameter_mm": 152.4,
                "connection_diameter_mm": 152.4,
                "largest_connection_mm": 152.4,
                "wall_thickness_mm": 12.7,
                "material": "Carbon steel",
                "service": "Hydrocarbon",
                "operating_phase": "gas",
                "source_basis": DEFAULT_BASIS_KEY,
                "notes": "Process pipe length within the selected P&ID boundary.",
                "disabled": False,
            },
            {
                "system_name": "Separator Train A",
                "pid_reference": "P-101",
                "tag_number": "V-1001",
                "user_equipment_label": "Separator vessel",
                "canonical_equipment_type": "process_pressure_vessels",
                "count": 1,
                "length_m": None,
                "length_km": None,
                "nominal_diameter_mm": 300.0,
                "internal_diameter_mm": None,
                "connection_diameter_mm": 200.0,
                "largest_connection_mm": 200.0,
                "wall_thickness_mm": None,
                "material": "Carbon steel",
                "service": "Hydrocarbon",
                "operating_phase": "two-phase",
                "source_basis": DEFAULT_BASIS_KEY,
                "notes": "Main separator vessel, excluding external pipework and first flanges.",
                "disabled": False,
            },
        ],
        "adjustment_factors": [
            {
                "name": "site_scaling",
                "value": 1.0,
                "justification": "No site-specific scaling applied for the demonstration case.",
                "applies_to_system": "",
                "applies_to_equipment_type": "",
                "applies_to_basis": "",
            }
        ],
        "scenario_factors": [
            {
                "scenario_name": "Immediate ignition",
                "applies_to_system": "Separator Train A",
                "applies_to_hole_size_class": "10-50",
                "branch_probability": 0.05,
                "notes": "Illustrative event-tree branch for QRA coupling.",
            }
        ],
        "run_settings": {
            "representative_hole_method": "geometric_mean",
            "user_defined_rep_hole_mm": None,
            "include_event_tree": False,
        },
        "datasets": {
            "use_demo_dataset": True,
            "frequency_dataset": None,
        },
        "selected_references": _default_reference_codes(),
        "notes_and_assumptions": [
            "Instrument connections are treated as packaged items and should not be double-counted as separate small-bore valves or flanges.",
            "The bundled starter dataset is demonstration-only and should be replaced or supplemented by curated project-specific data for real studies.",
        ],
    }


class ProjectSetup(BaseModel):
    project_id: str = "LF-DEMO-001"
    facility_type: str = "offshore topsides"
    region: str = "North Sea"
    jurisdiction: str = "Generic / industry benchmark"
    default_frequency_basis: str = DEFAULT_BASIS_KEY
    prepared_by: str = ""
    checked_by: str = ""
    approved_by: str = ""
    description: str = ""


class SystemDefinition(BaseModel):
    system_name: str
    pid_number: str = ""
    pid_revision: str = ""
    fluid: str = ""
    phase: str = ""
    operating_pressure_barg: float | None = None
    operating_temperature_c: float | None = None
    inventory_kg: float | None = None
    isolation_philosophy: str = ""
    segment_kind: str = "process_unit"
    selected_basis: str = DEFAULT_BASIS_KEY
    basis_reason: str = ""


class PartCountRow(BaseModel):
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
    def validate_positive_counts(self) -> "PartCountRow":
        if not self.disabled and self.count <= 0:
            raise ValueError("count must be greater than zero unless the row is disabled.")
        return self


class AdjustmentFactor(BaseModel):
    name: str
    value: float = 1.0
    justification: str = ""
    applies_to_system: str = ""
    applies_to_equipment_type: str = ""
    applies_to_basis: str = ""

    @model_validator(mode="after")
    def validate_factor(self) -> "AdjustmentFactor":
        if self.value <= 0:
            raise ValueError("Adjustment factors must be positive.")
        return self


class ScenarioFactor(BaseModel):
    scenario_name: str
    applies_to_system: str = ""
    applies_to_hole_size_class: str = ""
    branch_probability: float = 1.0
    notes: str = ""

    @model_validator(mode="after")
    def validate_probability(self) -> "ScenarioFactor":
        if not 0 <= self.branch_probability <= 1:
            raise ValueError("Scenario branch probability must be between 0 and 1.")
        return self


class RunSettings(BaseModel):
    representative_hole_method: str = "geometric_mean"
    user_defined_rep_hole_mm: float | None = None
    include_event_tree: bool = False

    @model_validator(mode="after")
    def validate_user_defined(self) -> "RunSettings":
        if self.representative_hole_method == "user_defined":
            if self.user_defined_rep_hole_mm is None or self.user_defined_rep_hole_mm <= 0:
                raise ValueError("user_defined_rep_hole_mm must be provided when representative_hole_method is user_defined.")
        return self


class DatasetConfiguration(BaseModel):
    use_demo_dataset: bool = True
    frequency_dataset: dict[str, Any] | None = None


class LeakFrequencyPayload(BaseModel):
    project_setup: ProjectSetup = Field(default_factory=ProjectSetup)
    systems: list[SystemDefinition] = Field(default_factory=list)
    part_count_rows: list[PartCountRow] = Field(default_factory=list)
    adjustment_factors: list[AdjustmentFactor] = Field(default_factory=list)
    scenario_factors: list[ScenarioFactor] = Field(default_factory=list)
    run_settings: RunSettings = Field(default_factory=RunSettings)
    datasets: DatasetConfiguration = Field(default_factory=DatasetConfiguration)
    selected_references: list[str] = Field(default_factory=_default_reference_codes)
    notes_and_assumptions: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_payload(self) -> "LeakFrequencyPayload":
        if not self.systems:
            raise ValueError("At least one system definition is required.")
        if not self.part_count_rows:
            raise ValueError("At least one part-count row is required.")
        system_names = {system.system_name for system in self.systems}
        for row in self.part_count_rows:
            if row.system_name not in system_names:
                raise ValueError(f"Part-count row '{row.user_equipment_label}' references an unknown system '{row.system_name}'.")
            if row.canonical_equipment_type not in CANONICAL_EQUIPMENT_TYPES:
                raise ValueError(f"Unsupported canonical equipment type '{row.canonical_equipment_type}'.")
        return self


def frequency_dataset_template_columns() -> list[str]:
    return [
        "record_id",
        "dataset_key",
        "dataset_name",
        "source_document_ref",
        "source_title",
        "selection_mode",
        "canonical_equipment_type",
        "equipment_label",
        "exposure_unit",
        "size_anchor_mm",
        "size_low_mm",
        "size_high_mm",
        "hole_size_class",
        "d_low_mm",
        "d_high_mm",
        "frequency_value",
        "source_page",
        "source_table",
        "reference_period",
        "applicability_notes",
        "is_recommended",
    ]


def parse_leak_frequency_dataset_file(dataset_kind: str, path: Path) -> dict[str, Any]:
    if dataset_kind != "frequency_dataset":
        raise ValueError("Unsupported leak-frequency dataset kind.")
    if path.suffix.lower() == ".csv":
        frame = pd.read_csv(path)
    elif path.suffix.lower() in {".xlsx", ".xls"}:
        frame = pd.read_excel(path)
    else:
        raise ValueError("Only CSV and XLSX leak-frequency datasets are supported in this MVP.")
    required = {
        "dataset_key",
        "dataset_name",
        "source_document_ref",
        "selection_mode",
        "canonical_equipment_type",
        "exposure_unit",
        "hole_size_class",
        "d_low_mm",
        "frequency_value",
    }
    missing = sorted(required - set(frame.columns))
    if missing:
        raise ValueError(f"Curated dataset is missing required column(s): {', '.join(missing)}.")
    rows: list[dict[str, Any]] = []
    warnings: list[str] = []
    for index, record in enumerate(frame.to_dict(orient="records"), start=2):
        row = {key: value if not (isinstance(value, float) and math.isnan(value)) else None for key, value in record.items()}
        mode = str(row.get("selection_mode") or "").strip()
        if mode not in {"interpolate_by_diameter", "band_select"}:
            raise ValueError(f"Row {index}: selection_mode must be 'interpolate_by_diameter' or 'band_select'.")
        if str(row.get("canonical_equipment_type") or "").strip() not in CANONICAL_EQUIPMENT_TYPES:
            raise ValueError(f"Row {index}: canonical_equipment_type is not supported.")
        d_low = safe_float(row.get("d_low_mm"))
        if d_low is None or d_low <= 0:
            raise ValueError(f"Row {index}: d_low_mm must be a positive number.")
        freq = safe_float(row.get("frequency_value"))
        if freq is None or freq < 0:
            raise ValueError(f"Row {index}: frequency_value must be zero or positive.")
        if mode == "interpolate_by_diameter":
            size_anchor = safe_float(row.get("size_anchor_mm"))
            if size_anchor is None or size_anchor <= 0:
                raise ValueError(f"Row {index}: size_anchor_mm must be positive for interpolate_by_diameter rows.")
        else:
            size_low = safe_float(row.get("size_low_mm"))
            size_high = safe_float(row.get("size_high_mm"))
            if size_low is None or size_high is None or size_high <= size_low:
                raise ValueError(f"Row {index}: size_low_mm and size_high_mm must define a positive band for band_select rows.")
        rows.append(row)
    warnings.append("Imported frequency rows remain case-scoped and must be reviewed for source applicability before issue.")
    return {
        "file_name": path.name,
        "source_type": "curated_frequency_dataset",
        "row_count": len(rows),
        "imported_at": now_iso(),
        "warnings": warnings,
        "columns": list(frame.columns),
        "rows": rows,
    }


def reference_by_code(ref_code: str) -> dict[str, Any] | None:
    for reference in load_reference_library():
        if reference.get("ref_code") == ref_code:
            return reference
    return None


def reference_metadata(ref_code: str | None) -> dict[str, Any]:
    reference = reference_by_code(str(ref_code or "")) or {}
    return {
        "source_title": reference.get("title"),
        "source_version_label": reference.get("version_label"),
        "source_publication_date": reference.get("publication_date"),
        "source_filename": reference.get("local_file_name"),
    }


def display_basis_options(payload: LeakFrequencyPayload) -> list[str]:
    options = {DEFAULT_BASIS_KEY}
    dataset = payload.datasets.frequency_dataset
    if payload.datasets.use_demo_dataset:
        for row in load_default_dataset_rows():
            options.add(str(row.get("dataset_key")))
    if isinstance(dataset, dict):
        for row in dataset.get("rows", []):
            if isinstance(row, dict) and row.get("dataset_key"):
                options.add(str(row["dataset_key"]))
    return sorted(options)


def resolve_row_basis(payload: LeakFrequencyPayload, system: SystemDefinition, row: PartCountRow) -> str:
    basis = (row.source_basis or "").strip() or (system.selected_basis or "").strip() or payload.project_setup.default_frequency_basis
    return basis


def size_for_row(row: PartCountRow) -> float | None:
    equipment_type = row.canonical_equipment_type
    size_basis = CANONICAL_EQUIPMENT_TYPES.get(equipment_type, {}).get("size_basis")
    if size_basis == "nominal_diameter_mm":
        return row.nominal_diameter_mm or row.internal_diameter_mm or row.connection_diameter_mm or row.largest_connection_mm
    if size_basis == "connection_diameter_mm":
        return row.connection_diameter_mm or row.nominal_diameter_mm or row.largest_connection_mm
    if size_basis == "largest_connection_mm":
        return row.largest_connection_mm or row.connection_diameter_mm or row.nominal_diameter_mm
    return row.nominal_diameter_mm or row.connection_diameter_mm or row.largest_connection_mm or row.internal_diameter_mm


def exposure_quantity(row: PartCountRow, exposure_unit: str) -> tuple[float, str]:
    normalized = exposure_unit.strip().lower()
    if normalized in {"metre_year", "meter_year", "m/year"}:
        if row.length_m is None or row.length_m <= 0:
            raise ValueError(f"Row '{row.user_equipment_label}' requires a positive length_m for metre-year exposure.")
        return float(row.length_m), "metre-year"
    if normalized in {"kilometre_year", "kilometer_year", "km/year"}:
        if row.length_km is not None and row.length_km > 0:
            return float(row.length_km), "kilometre-year"
        if row.length_m is not None and row.length_m > 0:
            return float(row.length_m) / 1000.0, "kilometre-year"
        raise ValueError(f"Row '{row.user_equipment_label}' requires a positive length_km or length_m for kilometre-year exposure.")
    if normalized in {"item_year", "valve_year", "vessel_year", "pump_year", "tank_year", "well_year", "operation", "demand"}:
        if row.count <= 0:
            raise ValueError(f"Row '{row.user_equipment_label}' requires a positive count for {normalized} exposure.")
        return float(row.count), normalized.replace("_", "-")
    raise ValueError(f"Unsupported exposure unit '{exposure_unit}'.")


def representative_hole_mm(method: str, d_low: float, d_high: float | None, d_cap: float, user_defined: float | None) -> float:
    if method == "upper_bound":
        return d_cap if d_high is None else min(d_high, d_cap)
    if method == "arithmetic_mean":
        return (d_low + (d_cap if d_high is None else min(d_high, d_cap))) / 2.0
    if method == "area_equivalent":
        upper = d_cap if d_high is None else min(d_high, d_cap)
        return math.sqrt((d_low**2 + upper**2) / 2.0)
    if method == "user_defined":
        return float(user_defined or d_low)
    upper = d_cap if d_high is None else min(d_high, d_cap)
    return math.sqrt(max(d_low * upper, 0.0))


def load_dataset_rows(payload: LeakFrequencyPayload) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    if payload.datasets.use_demo_dataset:
        rows.extend(load_default_dataset_rows())
    imported = payload.datasets.frequency_dataset
    if isinstance(imported, dict):
        for row in imported.get("rows", []):
            if isinstance(row, dict):
                rows.append(row)
    return rows


def lookup_records_for_row(dataset_rows: list[dict[str, Any]], basis: str, equipment_type: str, hole_class: str) -> list[dict[str, Any]]:
    matched = []
    for record in dataset_rows:
        if str(record.get("dataset_key") or "") != basis:
            continue
        if str(record.get("canonical_equipment_type") or "") != equipment_type:
            continue
        if str(record.get("hole_size_class") or "") != hole_class:
            continue
        matched.append(record)
    return matched


def select_frequency_record(records: list[dict[str, Any]], actual_size_mm: float | None) -> tuple[dict[str, Any] | None, dict[str, Any]]:
    trace: dict[str, Any] = {
        "selection_basis": "not_resolved",
        "interpolation": None,
        "extrapolated": False,
        "warnings": [],
    }
    if not records:
        return None, trace
    mode = str(records[0].get("selection_mode") or "")
    if mode == "band_select":
        if actual_size_mm is None:
            trace["selection_basis"] = "band_select_without_size"
            return records[0], trace
        band_rows: list[tuple[float, float, dict[str, Any]]] = []
        for record in records:
            size_low = safe_float(record.get("size_low_mm"))
            size_high = safe_float(record.get("size_high_mm"))
            if size_low is None or size_high is None:
                continue
            band_rows.append((size_low, size_high, record))
        for size_low, size_high, record in band_rows:
            if size_low <= actual_size_mm <= size_high:
                trace["selection_basis"] = "direct_band"
                return record, trace
        ordered = sorted(band_rows, key=lambda item: item[0])
        if not ordered:
            return records[0], trace
        trace["selection_basis"] = "band_extrapolation"
        trace["extrapolated"] = True
        trace["warnings"].append("Size is outside the curated band range; nearest band record used.")
        return (ordered[0][2] if actual_size_mm < ordered[0][0] else ordered[-1][2]), trace
    anchor_rows: list[tuple[float, dict[str, Any]]] = []
    for record in records:
        anchor = safe_float(record.get("size_anchor_mm"))
        if anchor is None:
            continue
        anchor_rows.append((anchor, record))
    anchor_rows.sort(key=lambda item: item[0])
    if not anchor_rows:
        return records[0], trace
    if actual_size_mm is None:
        trace["selection_basis"] = "first_anchor_without_size"
        return anchor_rows[0][1], trace
    for anchor, record in anchor_rows:
        if abs(anchor - actual_size_mm) < 1e-9:
            trace["selection_basis"] = "direct_anchor"
            return record, trace
    if actual_size_mm <= anchor_rows[0][0]:
        trace["selection_basis"] = "anchor_extrapolation_low"
        trace["extrapolated"] = True
        trace["warnings"].append("Diameter is below the lowest curated size anchor; lowest anchor record used.")
        return anchor_rows[0][1], trace
    if actual_size_mm >= anchor_rows[-1][0]:
        trace["selection_basis"] = "anchor_extrapolation_high"
        trace["extrapolated"] = True
        trace["warnings"].append("Diameter is above the highest curated size anchor; highest anchor record used.")
        return anchor_rows[-1][1], trace
    for index in range(1, len(anchor_rows)):
        lower_anchor, lower_record = anchor_rows[index - 1]
        upper_anchor, upper_record = anchor_rows[index]
        if lower_anchor <= actual_size_mm <= upper_anchor:
            lower_freq = safe_float(lower_record.get("frequency_value")) or 0.0
            upper_freq = safe_float(upper_record.get("frequency_value")) or 0.0
            ratio = (actual_size_mm - lower_anchor) / max(upper_anchor - lower_anchor, 1e-9)
            interpolated_freq = lower_freq + ratio * (upper_freq - lower_freq)
            interpolated = dict(lower_record)
            interpolated["frequency_value"] = interpolated_freq
            interpolated["source_page"] = f"{lower_record.get('source_page')} / {upper_record.get('source_page')}"
            interpolated["source_table"] = f"{lower_record.get('source_table')} (interpolated)"
            trace["selection_basis"] = "linear_interpolation"
            trace["interpolation"] = {
                "lower_anchor_mm": lower_anchor,
                "upper_anchor_mm": upper_anchor,
                "ratio": ratio,
                "lower_frequency": lower_freq,
                "upper_frequency": upper_freq,
            }
            trace["warnings"].append(
                "Linear interpolation between curated size anchors is being used as a demonstration approximation and does not represent a full coefficient-based IOGP 434-01 exceedance-function size calculation."
            )
            return interpolated, trace
    return anchor_rows[-1][1], trace


def source_applicability_warnings(project_setup: ProjectSetup, system: SystemDefinition, row: PartCountRow, basis: str) -> list[str]:
    warnings: list[str] = []
    facility = project_setup.facility_type.lower()
    segment = system.segment_kind.lower()
    if "pipeline" in segment or "riser" in segment:
        if "434-01" in basis.lower() or basis == DEFAULT_BASIS_KEY:
            warnings.append(
                f"System '{system.system_name}' is marked as '{system.segment_kind}' but uses a process-equipment basis. "
                "Use a pipeline/riser source unless you have a documented exception."
            )
    if segment == "process_unit" and any(token in basis.lower() for token in ["dnv", "egig", "concawe", "bevb", "434-04"]):
        warnings.append(
            f"System '{system.system_name}' is marked as process-unit pipework but uses a pipeline/riser basis. Confirm that the boundary is outside process-unit pipework."
        )
    if "hse" in basis.lower():
        warnings.append("HSE FRED was prepared for land-use-planning style studies and may require extra justification for offshore or full safety-report use.")
    if facility == "offshore topsides" and basis == DEFAULT_BASIS_KEY:
        return warnings
    if facility not in {"offshore topsides", "onshore chemical", "onshore petrochemical", "onshore oil and gas"} and basis == DEFAULT_BASIS_KEY:
        warnings.append(
            f"The default 434-01 process-equipment basis is being used for facility type '{project_setup.facility_type}'. Confirm that the source population is still representative."
        )
    if row.canonical_equipment_type == "steel_process_pipes" and segment not in {"process_unit", "topsides", "inter-unit"}:
        warnings.append("Steel process pipework frequency is being used outside a normal process-unit/topsides boundary. Check source applicability.")
    return warnings


def applicable_adjustment_factors(row: PartCountRow, system: SystemDefinition, basis: str, factors: list[AdjustmentFactor]) -> tuple[float, list[dict[str, Any]]]:
    total = 1.0
    applied: list[dict[str, Any]] = []
    for factor in factors:
        if factor.applies_to_system and factor.applies_to_system != system.system_name:
            continue
        if factor.applies_to_equipment_type and factor.applies_to_equipment_type != row.canonical_equipment_type:
            continue
        if factor.applies_to_basis and factor.applies_to_basis != basis:
            continue
        total *= factor.value
        applied.append(
            {
                "name": factor.name,
                "value": factor.value,
                "justification": factor.justification,
            }
        )
    return total, applied


def calculate_basis_totals(payload: LeakFrequencyPayload) -> dict[str, Any]:
    dataset_rows = load_dataset_rows(payload)
    systems_by_name = {system.system_name: system for system in payload.systems}
    warnings: list[str] = []
    row_results: list[dict[str, Any]] = []
    trace_rows: list[dict[str, Any]] = []
    hole_totals: dict[str, float] = defaultdict(float)
    type_totals: dict[str, float] = defaultdict(float)
    system_totals: dict[str, float] = defaultdict(float)
    source_totals: dict[str, float] = defaultdict(float)
    basis_totals: dict[str, float] = defaultdict(float)

    used_bases: set[str] = set()
    for row_index, row in enumerate(payload.part_count_rows, start=1):
        if row.disabled:
            continue
        system = systems_by_name[row.system_name]
        basis = resolve_row_basis(payload, system, row)
        used_bases.add(basis)
        warnings.extend(source_applicability_warnings(payload.project_setup, system, row, basis))
        actual_size_mm = size_for_row(row)
        for hole_class in NORMALIZED_HOLE_CLASSES:
            matched_records = lookup_records_for_row(dataset_rows, basis, row.canonical_equipment_type, hole_class["key"])
            if not matched_records:
                raise ValueError(
                    f"No frequency record is available for row '{row.user_equipment_label}', basis '{basis}', and hole class '{hole_class['label']}'."
                )
            selected_record, selection_trace = select_frequency_record(matched_records, actual_size_mm)
            if selected_record is None:
                raise ValueError(
                    f"Could not resolve a frequency record for row '{row.user_equipment_label}', basis '{basis}', and hole class '{hole_class['label']}'."
                )
            exposure_value, exposure_unit = exposure_quantity(row, str(selected_record.get("exposure_unit") or "item_year"))
            d_low = float(hole_class["d_low_mm"])
            d_high = hole_class["d_high_mm"]
            d_cap = actual_size_mm or d_low
            if d_cap <= d_low:
                base_frequency = 0.0
                representative = d_cap
                zero_reason = "Equipment diameter is smaller than or equal to the hole-class lower bound, so this bin contributes zero frequency."
            else:
                frequency_value = safe_float(selected_record.get("frequency_value")) or 0.0
                base_frequency = exposure_value * frequency_value
                representative = representative_hole_mm(
                    payload.run_settings.representative_hole_method,
                    d_low=d_low,
                    d_high=d_high,
                    d_cap=d_cap,
                    user_defined=payload.run_settings.user_defined_rep_hole_mm,
                )
                zero_reason = None
            adjustment_total, applied_factors = applicable_adjustment_factors(row, system, basis, payload.adjustment_factors)
            adjusted_frequency = base_frequency * adjustment_total
            source_metadata = reference_metadata(selected_record.get("source_document_ref"))
            source_frequency_value = safe_float(selected_record.get("frequency_value")) or 0.0
            source_frequency_unit = exposure_unit_label(str(selected_record.get("exposure_unit") or exposure_unit))
            result_row = {
                "row_index": row_index,
                "system_name": row.system_name,
                "pid_reference": row.pid_reference,
                "tag_number": row.tag_number,
                "equipment_label": row.user_equipment_label,
                "canonical_equipment_type": row.canonical_equipment_type,
                "equipment_type_label": CANONICAL_EQUIPMENT_TYPES[row.canonical_equipment_type]["label"],
                "hole_size_class": hole_class["key"],
                "hole_size_label": hole_class["label"],
                "representative_hole_mm": representative,
                "exposure_quantity": exposure_value,
                "exposure_unit": exposure_unit,
                "base_frequency_per_year": base_frequency,
                "adjustment_factor_total": adjustment_total,
                "adjusted_frequency_per_year": adjusted_frequency,
                "selected_basis": basis,
                "source_document_ref": selected_record.get("source_document_ref"),
                "source_title": source_metadata.get("source_title"),
                "source_version_label": source_metadata.get("source_version_label"),
                "source_publication_date": source_metadata.get("source_publication_date"),
                "source_filename": source_metadata.get("source_filename"),
                "source_page": selected_record.get("source_page"),
                "source_table": selected_record.get("source_table"),
                "record_id": selected_record.get("record_id"),
                "source_frequency_value": source_frequency_value,
                "source_frequency_unit": source_frequency_unit,
                "selection_mode": selected_record.get("selection_mode"),
                "size_resolution": selection_trace["selection_basis"],
                "selection_trace": selection_trace.get("interpolation"),
                "extrapolated": bool(selection_trace.get("extrapolated")),
                "warnings": selection_trace.get("warnings", []) + ([zero_reason] if zero_reason else []),
                "applied_adjustment_factors": applied_factors,
                "calculation_formula": "annual_frequency = exposure_quantity × source_frequency × adjustment_factor_total",
            }
            row_results.append(result_row)
            trace_rows.append(
                {
                    "input": {
                        "equipment_label": row.user_equipment_label,
                        "taxonomy": row.canonical_equipment_type,
                        "count": row.count,
                        "diameter_mm": actual_size_mm,
                        "basis": basis,
                    },
                    "source": {
                        "document": selected_record.get("source_document_ref"),
                        "title": source_metadata.get("source_title"),
                        "version_label": source_metadata.get("source_version_label"),
                        "publication_date": source_metadata.get("source_publication_date"),
                        "page": selected_record.get("source_page"),
                        "table": selected_record.get("source_table"),
                        "record_id": selected_record.get("record_id"),
                        "source_frequency_value": source_frequency_value,
                        "source_frequency_unit": source_frequency_unit,
                    },
                    "calculation": {
                        "exposure_quantity": exposure_value,
                        "exposure_unit": exposure_unit,
                        "hole_size_class": hole_class["label"],
                        "base_frequency": base_frequency,
                        "adjustment_factors": applied_factors,
                        "adjusted_frequency": adjusted_frequency,
                        "representative_hole_mm": representative,
                        "formula": "annual_frequency = exposure_quantity × source_frequency × adjustment_factor_total",
                    },
                    "warnings": result_row["warnings"],
                }
            )
            hole_totals[hole_class["label"]] += adjusted_frequency
            type_totals[CANONICAL_EQUIPMENT_TYPES[row.canonical_equipment_type]["label"]] += adjusted_frequency
            system_totals[row.system_name] += adjusted_frequency
            source_totals[str(selected_record.get("source_document_ref") or basis)] += adjusted_frequency
            basis_totals[basis] += adjusted_frequency
            warnings.extend(result_row["warnings"])
    if len(used_bases) > 1:
        warnings.append("Multiple frequency bases are mixed in this calculation run. Document the reason for mixing sources before issue.")

    scenario_results: list[dict[str, Any]] = []
    if payload.run_settings.include_event_tree:
        for factor in payload.scenario_factors:
            matching = [
                row
                for row in row_results
                if (not factor.applies_to_system or row["system_name"] == factor.applies_to_system)
                and (not factor.applies_to_hole_size_class or row["hole_size_class"] == factor.applies_to_hole_size_class)
            ]
            leak_frequency = sum(float(row["adjusted_frequency_per_year"]) for row in matching)
            scenario_results.append(
                {
                    "scenario_name": factor.scenario_name,
                    "applies_to_system": factor.applies_to_system,
                    "applies_to_hole_size_class": factor.applies_to_hole_size_class,
                    "leak_frequency_per_year": leak_frequency,
                    "branch_probability": factor.branch_probability,
                    "scenario_frequency_per_year": leak_frequency * factor.branch_probability,
                    "notes": factor.notes,
                }
            )
    return {
        "row_results": row_results,
        "trace_rows": trace_rows,
        "hole_totals": hole_totals,
        "type_totals": type_totals,
        "system_totals": system_totals,
        "source_totals": source_totals,
        "basis_totals": basis_totals,
        "scenario_results": scenario_results,
        "warnings": list(dict.fromkeys(str(item) for item in warnings if item)),
    }


def top_contributors(row_results: list[dict[str, Any]], limit: int = 10) -> list[dict[str, Any]]:
    ranked = sorted(row_results, key=lambda row: float(row.get("adjusted_frequency_per_year") or 0.0), reverse=True)
    return ranked[:limit]


def source_breakdown_rows(total_map: dict[str, float], label_key: str) -> list[dict[str, Any]]:
    return [
        {label_key: key, "frequency_per_year": value}
        for key, value in sorted(total_map.items(), key=lambda item: item[1], reverse=True)
    ]


def build_question_answer(payload: LeakFrequencyPayload, question: str) -> dict[str, Any]:
    lowered = question.strip().lower()
    references = load_reference_library()
    dataset_rows = load_dataset_rows(payload)
    if not lowered:
        return {"answer": "Ask a question about a source, basis, or equipment frequency.", "citations": [], "sourceType": "instruction"}

    size_match = re.search(r"(\d+(?:\.\d+)?)\s*(inch|inches|in|mm)\b", lowered)
    size_mm = None
    if size_match:
        magnitude = float(size_match.group(1))
        if "mm" in size_match.group(2):
            size_mm = magnitude
        else:
            size_mm = magnitude * 25.4

    for alias, message in UNSUPPORTED_ALIAS_HINTS.items():
        if alias in lowered:
            return {
                "answer": message,
                "citations": [],
                "sourceType": "unsupported_equipment_guidance",
            }

    matched_equipment = None
    for alias, canonical in EQUIPMENT_ALIASES.items():
        if alias in lowered:
            matched_equipment = canonical
            break
    if matched_equipment is None:
        for canonical, details in CANONICAL_EQUIPMENT_TYPES.items():
            if details["label"].lower() in lowered:
                matched_equipment = canonical
                break

    if matched_equipment and size_mm is not None:
        basis = payload.project_setup.default_frequency_basis or DEFAULT_BASIS_KEY
        answer_rows = []
        for hole_class in NORMALIZED_HOLE_CLASSES:
            matched_records = lookup_records_for_row(dataset_rows, basis, matched_equipment, hole_class["key"])
            if not matched_records:
                continue
            selected_record, trace = select_frequency_record(matched_records, size_mm)
            if not selected_record:
                continue
            frequency_value = safe_float(selected_record.get("frequency_value")) or 0.0
            answer_rows.append(
                {
                    "hole_size_class": hole_class["label"],
                    "frequency_per_exposure": frequency_value,
                    "source_document_ref": selected_record.get("source_document_ref"),
                    "source_page": selected_record.get("source_page"),
                    "source_table": selected_record.get("source_table"),
                    "selection": trace["selection_basis"],
                }
            )
        if answer_rows:
            total_frequency = sum(row["frequency_per_exposure"] for row in answer_rows)
            ref_code = answer_rows[0]["source_document_ref"]
            ref = reference_by_code(str(ref_code)) or {}
            exposure_unit = "per metre-year" if matched_equipment == "steel_process_pipes" else "per item-year"
            answer = (
                f"Recommended {CANONICAL_EQUIPMENT_TYPES[matched_equipment]['label'].lower()} frequency at approximately "
                f"{size_mm:.1f} mm is {total_frequency:.3E} {exposure_unit} using {basis}. "
                f"Hole-size breakdown: "
                + "; ".join(f"{row['hole_size_class']} = {row['frequency_per_exposure']:.3E}" for row in answer_rows)
                + "."
            )
            return {
                "answer": answer,
                "citations": [
                    {
                        "ref_code": ref_code,
                        "title": ref.get("title"),
                        "page": row["source_page"],
                        "table": row["source_table"],
                        "basis": basis,
                    }
                    for row in answer_rows
                ],
                "sourceType": "structured_frequency_data",
                "structuredRows": answer_rows,
                "applicabilityNotes": ref.get("applicability_notes"),
            }

    if "which source" in lowered or "recommended source" in lowered or "should i use" in lowered:
        for rule in SOURCE_SELECTION_RULES:
            if any(keyword in lowered for keyword in rule["keywords"]):
                citations = []
                for ref_code in rule["recommended"]:
                    ref = reference_by_code(ref_code)
                    citations.append(
                        {
                            "ref_code": ref_code,
                            "title": ref.get("title") if ref else ref_code,
                            "page": None,
                            "table": None,
                            "basis": "selection guidance",
                        }
                    )
                return {
                    "answer": f"{rule['note']} Recommended sources: {', '.join(rule['recommended'])}.",
                    "citations": citations,
                    "sourceType": "structured_reference_guidance",
                }

    if "difference between" in lowered and "434-01" in lowered and "plofam" in lowered:
        return {
            "answer": (
                "IOGP 434-01 is the default generic process-equipment release-frequency basis for process equipment, "
                "while PLOFAM(2) is a separate offshore equipment-count model with its own significance logic. "
                "They should not be mixed silently in the same calculation basis."
            ),
            "citations": [
                {"ref_code": "REF-IOGP-434-01", "title": reference_by_code("REF-IOGP-434-01")["title"], "page": 8, "table": None, "basis": "application guidance"},
                {"ref_code": "REF-PLOFAM-2", "title": reference_by_code("REF-PLOFAM-2")["title"], "page": None, "table": None, "basis": "model scope"},
            ],
            "sourceType": "structured_reference_guidance",
        }

    if "list all leak frequencies for pumps" in lowered:
        basis = payload.project_setup.default_frequency_basis or DEFAULT_BASIS_KEY
        rows = [row for row in dataset_rows if row.get("dataset_key") == basis and row.get("canonical_equipment_type") == "centrifugal_pumps"]
        citations = []
        grouped: dict[str, list[str]] = defaultdict(list)
        for row in rows:
            grouped[str(row.get("hole_size_class"))].append(
                f"{row.get('size_low_mm') or row.get('size_anchor_mm')}-{row.get('size_high_mm') or row.get('size_anchor_mm')} mm: {safe_float(row.get('frequency_value')):.3E}"
            )
            citations.append(
                {
                    "ref_code": row.get("source_document_ref"),
                    "title": row.get("source_title"),
                    "page": row.get("source_page"),
                    "table": row.get("source_table"),
                    "basis": basis,
                }
            )
        answer = "Pump frequency records in the current basis: " + "; ".join(
            f"{hole_class}: {', '.join(entries)}" for hole_class, entries in grouped.items()
        )
        return {"answer": answer, "citations": citations, "sourceType": "structured_frequency_data"}

    if "ignition probabilities" in lowered:
        refs = [reference_by_code(code) for code in ["REF-HSE-FRED", "REF-PGS3", "REF-FLANDERS-HANDBOEK-2025"]]
        return {
            "answer": "The current reference register flags ignition-probability context in HSE FRED, PGS 3, and the Flanders Handboek. Review those sources directly before using ignition values in a scenario tree.",
            "citations": [
                {"ref_code": ref["ref_code"], "title": ref["title"], "page": None, "table": None, "basis": "reference register"}
                for ref in refs
                if ref
            ],
            "sourceType": "structured_reference_guidance",
        }

    return {
        "answer": "No structured answer could be resolved from the current curated frequency rows or source-selection guidance. Refine the question with an equipment type, size, or source reference.",
        "citations": [],
        "sourceType": "not_found",
    }


def answer_leak_frequency_question_payload(payload: dict[str, Any], question: str) -> dict[str, Any]:
    model = LeakFrequencyPayload.model_validate(payload)
    return build_question_answer(model, question)


class LeakFrequencyPartsCountModule(CalculationModule):
    key = "leak-frequency-parts-count"
    version = MODULE_VERSION
    title = "Leak Frequency from P&ID Parts Count"
    warning = MODULE_WARNING

    def input_schema(self) -> list[dict[str, Any]]:
        defaults = default_payload_dict()
        return [
            {"name": "project_setup", "label": "Project setup", "type": "json", "required": True, "default": defaults["project_setup"]},
            {"name": "systems", "label": "Systems", "type": "json", "required": True, "default": defaults["systems"]},
            {"name": "part_count_rows", "label": "Part count rows", "type": "json", "required": True, "default": defaults["part_count_rows"]},
            {"name": "adjustment_factors", "label": "Adjustment factors", "type": "json", "required": True, "default": defaults["adjustment_factors"]},
            {"name": "scenario_factors", "label": "Scenario factors", "type": "json", "required": True, "default": defaults["scenario_factors"]},
            {"name": "run_settings", "label": "Run settings", "type": "json", "required": True, "default": defaults["run_settings"]},
            {"name": "datasets", "label": "Datasets", "type": "json", "required": True, "default": defaults["datasets"]},
            {"name": "selected_references", "label": "Selected references", "type": "json", "required": True, "default": defaults["selected_references"]},
            {"name": "notes_and_assumptions", "label": "Notes and assumptions", "type": "json", "required": True, "default": defaults["notes_and_assumptions"]},
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            model = LeakFrequencyPayload.model_validate(payload)
        except ValidationError as exc:
            messages = []
            for error in exc.errors():
                location = ".".join(str(part) for part in error.get("loc", []))
                messages.append(f"{location}: {error.get('msg')}")
            raise ValueError("; ".join(messages)) from exc
        available_bases = display_basis_options(model)
        for system in model.systems:
            if system.selected_basis not in available_bases:
                raise ValueError(f"System '{system.system_name}' uses basis '{system.selected_basis}' which is not available in the current dataset library.")
        for row in model.part_count_rows:
            basis = resolve_row_basis(model, next(system for system in model.systems if system.system_name == row.system_name), row)
            if basis not in available_bases:
                raise ValueError(f"Part-count row '{row.user_equipment_label}' uses basis '{basis}' which is not available in the current dataset library.")
        return model.model_dump(mode="python")

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        validated = LeakFrequencyPayload.model_validate(self.validate(payload))
        totals = calculate_basis_totals(validated)
        row_results = totals["row_results"]
        warnings = list(dict.fromkeys([self.warning, *LIMITATIONS, *totals["warnings"]]))
        total_frequency = sum(float(row["adjusted_frequency_per_year"]) for row in row_results)
        hole_totals = source_breakdown_rows(totals["hole_totals"], "hole_size_class")
        type_totals = source_breakdown_rows(totals["type_totals"], "equipment_type")
        system_totals = source_breakdown_rows(totals["system_totals"], "system_name")
        source_totals = source_breakdown_rows(totals["source_totals"], "source_document_ref")
        basis_totals = source_breakdown_rows(totals["basis_totals"], "basis")
        top_rows = top_contributors(row_results, limit=10)
        scenario_results = totals["scenario_results"]
        top_equipment = type_totals[0]["equipment_type"] if type_totals else "Not available"
        top_hole = hole_totals[0]["hole_size_class"] if hole_totals else "Not available"
        summary_cards = [
            {"label": "Total leak frequency", "value": total_frequency, "unit": "per year"},
            {"label": "Selected default basis", "value": validated.project_setup.default_frequency_basis, "unit": ""},
            {"label": "Top contributor", "value": top_equipment, "unit": ""},
            {"label": "Top hole-size bin", "value": top_hole, "unit": ""},
            {"label": "Scenario rows", "value": len(scenario_results), "unit": ""},
            {"label": "Warnings", "value": len(warnings), "unit": ""},
        ]
        module_result = {
            "project_setup": validated.project_setup.model_dump(),
            "systems": [system.model_dump() for system in validated.systems],
            "part_count_rows": [row.model_dump() for row in validated.part_count_rows],
            "adjustment_factors": [factor.model_dump() for factor in validated.adjustment_factors],
            "scenario_factors": [factor.model_dump() for factor in validated.scenario_factors],
            "run_settings": validated.run_settings.model_dump(),
            "selected_references": list(validated.selected_references),
            "notes_and_assumptions": list(validated.notes_and_assumptions),
            "datasets": validated.datasets.model_dump(),
            "references": [reference for reference in load_reference_library() if reference["ref_code"] in set(validated.selected_references)],
            "dataset_basis_options": display_basis_options(validated),
            "row_results": row_results,
            "hole_totals": hole_totals,
            "equipment_type_totals": type_totals,
            "system_totals": system_totals,
            "source_totals": source_totals,
            "basis_totals": basis_totals,
            "top_contributors": top_rows,
            "scenario_results": scenario_results,
            "trace_rows": totals["trace_rows"],
            "warnings": warnings,
            "method_lines": METHOD_LINES,
            "limitations": LIMITATIONS,
            "summary_cards": summary_cards,
            "dataset_summary": {
                "use_demo_dataset": validated.datasets.use_demo_dataset,
                "demo_dataset_name": "IOGP 434-01 recommended 2006-2015 demonstration set" if validated.datasets.use_demo_dataset else None,
                "imported_frequency_dataset": {
                    "file_name": validated.datasets.frequency_dataset.get("file_name") if validated.datasets.frequency_dataset else None,
                    "row_count": validated.datasets.frequency_dataset.get("row_count") if validated.datasets.frequency_dataset else None,
                },
            },
        }
        chart = {
            "title": "Leak Frequency by Hole-Size Bin",
            "series": [
                {"label": row["hole_size_class"], "value": row["frequency_per_year"]}
                for row in hole_totals
            ],
        }
        metrics = {
            "total_leak_frequency_per_year": total_frequency,
            "top_equipment_type": top_equipment,
            "top_hole_size_class": top_hole,
            "part_count_row_count": len(validated.part_count_rows),
            "system_count": len(validated.systems),
            "scenario_count": len(scenario_results),
            "warning_count": len(warnings),
        }
        recommendations = {
            "primary_source_basis": validated.project_setup.default_frequency_basis,
            "top_contributors": [
                {
                    "equipment_label": row["equipment_label"],
                    "hole_size_class": row["hole_size_class"],
                    "frequency_per_year": row["adjusted_frequency_per_year"],
                }
                for row in top_rows[:5]
            ],
        }
        log_lines = [
            f"Validated {len(validated.part_count_rows)} part-count rows across {len(validated.systems)} systems.",
            f"Calculated total leak frequency = {total_frequency:.6E} per year.",
            f"Representative hole method = {validated.run_settings.representative_hole_method}.",
            f"Scenario frequency rows calculated = {len(scenario_results)}." if validated.run_settings.include_event_tree else "Scenario frequency calculation disabled.",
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
            "summary_cards": module_result.get("summary_cards", []),
            "project_setup": module_result.get("project_setup", {}),
            "systems": module_result.get("systems", []),
            "part_count_rows": module_result.get("part_count_rows", []),
            "adjustment_factors": module_result.get("adjustment_factors", []),
            "dataset_summary": module_result.get("dataset_summary", {}),
            "hole_totals": module_result.get("hole_totals", []),
            "equipment_type_totals": module_result.get("equipment_type_totals", []),
            "system_totals": module_result.get("system_totals", []),
            "source_totals": module_result.get("source_totals", []),
            "basis_totals": module_result.get("basis_totals", []),
            "scenario_results": module_result.get("scenario_results", []),
            "top_contributors": module_result.get("top_contributors", []),
            "row_results": module_result.get("row_results", []),
            "trace_rows": module_result.get("trace_rows", []),
            "references": module_result.get("references", []),
            "warnings": module_result.get("warnings", []),
            "method_lines": module_result.get("method_lines", []),
            "limitations": module_result.get("limitations", []),
            "chart": result.get("chart", {}),
        }
