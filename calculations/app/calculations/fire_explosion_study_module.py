from __future__ import annotations

import json
import math
from collections import Counter
from copy import deepcopy
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from pydantic import BaseModel, Field, ValidationError, model_validator

from .base import CalculationModule
from .consequence.scenario_service import (
    evaluate_dispersion_outcome,
    evaluate_explosion_outcome,
    evaluate_jet_fire_outcome,
    evaluate_pool_fire_outcome,
)
from .consequence.screening_kernels import estimate_source_term

MODULE_VERSION = "v0.1.0"
DATA_DIR = Path(__file__).resolve().parent / "fire_explosion_study_data"
STUDY_BASIS_PATH = DATA_DIR / "fea_study_basis.json"
HAZARD_LIBRARY_PATH = DATA_DIR / "fea_hazard_library.json"
ACTION_STATUSES_PATH = DATA_DIR / "fea_action_statuses.json"
METHODOLOGY_NOTES_PATH = DATA_DIR / "methodology_notes.md"
SAMPLE_PAYLOAD_PATH = DATA_DIR / "sample_payload.json"

MODULE_WARNING = (
    "This Fire and Explosion Study module is a deterministic, preliminary engineering workflow that uses the "
    "website's existing release-flow, gas-dispersion, jet-fire, and engineering explosion-screening methods to "
    "assemble a traceable study from reviewed scenarios. It is not validated CFD, not a final regulator-approved "
    "FEA package, and not a substitute for specialist engineering review."
)

METHOD_LINES = [
    "Milestone 1 assembles the fire and explosion study basis, uploaded-source references, facility context, representative materials, and editable scenario rows inside the portal workflow.",
    "Draft scenario generation is source-assisted and reviewable. The saved reviewed scenario register is the authoritative output in this release, not the raw drafted suggestions.",
    "Representative source terms reuse the portal's shared release-flow methods where pressure, temperature, inventory, and hole size data are available; otherwise the module uses the saved manual mass-rate basis from the reviewed scenario row.",
    "Gas-cloud consequence screening reuses the portal gas-dispersion screening module, jet-fire consequence screening reuses the portal jet-fire module, and module-explosion screening reuses the portal's existing preliminary engineering explosion-screening logic.",
    "Scenario outputs remain deterministic and traceable. They are consequence-study screening outputs and are not annualized risk results.",
    "This release does not perform validated CFD, full transient blowdown modelling, full semi-empirical detailed explosion modelling by default, impairment timing, structural response analysis, or final risk acceptability determinations.",
]

LIMITATIONS = [
    "This module is suitable for preliminary engineering fire and explosion study support only.",
    "Draft scenario generation from uploaded documents is an accelerator for study assembly and must be reviewed by a competent engineer.",
    "Explosion screening in this release uses the portal's engineering screening path unless a future detailed C-SEMEM orchestration path is explicitly implemented.",
    "Representative source terms may be based on reviewed manual rates or simplified pressure-hole estimates and therefore require engineering confirmation before final issue.",
    "The module does not replace final Fire and Explosion Assessment deliverables that rely on validated CFD, detailed explosion modelling, specialist escalation review, and multidisciplinary approval.",
]

VALID_REVIEW_STATUSES = {"draft", "accepted", "edited", "manual", "rejected"}
VALID_PROVENANCE_MODES = {"source_draft", "manual", "edited"}
VALID_REPORT_INTENTS = {"draft", "checked", "final", "issued"}
VALID_CONSEQUENCE_MODES = {"dispersion", "jet_fire", "explosion", "pool_fire"}
VALID_RELEASE_RATE_MODES = {"calculated", "manual"}
VALID_ACTION_STATUSES = {"open", "in_progress", "closed", "deferred"}
VALID_SOURCE_TYPES = {"docx", "pdf", "manual_note", "other"}
DEFAULT_SELECTED_REFERENCES = [
    "T-004-26-02-Book-Fire and Explosion study Rev C",
    "EIE-26-02 Koruha Deep FPSO Basis of Design Rev A",
    "Forward Flare Appendix Rev B",
    "Fire and Explosion Study using portal screening methods",
]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def safe_str(value: Any) -> str:
    return str(value or "").strip()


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


def as_list_of_strings(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [safe_str(item) for item in value if safe_str(item)]


def safe_float(value: Any, default: float | None = None) -> float | None:
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(parsed):
        return default
    return parsed


@lru_cache(maxsize=1)
def load_study_basis_definition() -> list[dict[str, Any]]:
    return json.loads(STUDY_BASIS_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_hazard_library() -> list[dict[str, Any]]:
    return json.loads(HAZARD_LIBRARY_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_action_statuses() -> list[str]:
    return json.loads(ACTION_STATUSES_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_methodology_notes() -> str:
    return METHODOLOGY_NOTES_PATH.read_text(encoding="utf-8")


@lru_cache(maxsize=1)
def load_sample_payload() -> dict[str, Any]:
    return json.loads(SAMPLE_PAYLOAD_PATH.read_text(encoding="utf-8"))


def _study_basis_defaults() -> dict[str, Any]:
    defaults: dict[str, Any] = {"analysis_basis_notes": []}
    for definition in load_study_basis_definition():
        defaults[definition["field_id"]] = deepcopy(definition.get("default"))
    return defaults


def default_payload_dict() -> dict[str, Any]:
    payload = deepcopy(load_sample_payload())
    payload["study_basis"] = {**_study_basis_defaults(), **payload.get("study_basis", {})}
    if not payload.get("selected_references"):
        payload["selected_references"] = list(DEFAULT_SELECTED_REFERENCES)
    return payload


class ProjectSetup(BaseModel):
    project_id: str
    study_title: str = ""
    facility_name: str
    facility_type: str
    lifecycle_stage: str
    prepared_by: str = ""
    checked_by: str = ""
    approved_by: str = ""
    report_intent: str = "draft"
    study_status: str = "draft"


class StudyBasis(BaseModel):
    study_objective: str
    study_scope: str
    release_basis_mode: str
    include_dispersion: str
    include_jet_fire: str
    include_explosion_screening: str
    authoritative_output_mode: str
    draft_generation_mode: str
    detailed_explosion_mode: str
    impairment_note: str
    analysis_basis_notes: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_authority(self) -> "StudyBasis":
        if safe_str(self.authoritative_output_mode) != "reviewed_scenarios_are_authoritative":
            raise ValueError("authoritative_output_mode must remain 'reviewed_scenarios_are_authoritative' in v0.1.0.")
        return self


class UploadedSourceRef(BaseModel):
    source_ref_id: str
    source_name: str
    source_role: str = "other"
    source_type: str = "other"
    section_ref: str = ""
    evidence_snippet: str = ""
    selected_for_drafting: bool = True
    upload_id: int | None = None


class FacilityArea(BaseModel):
    area_id: str
    name: str
    area_type: str
    deck: str = ""
    source_x_m: float = 0.0
    source_y_m: float = 0.0
    notes: str = ""


class OperatingMode(BaseModel):
    mode_id: str
    name: str
    description: str = ""


class HazardousMaterial(BaseModel):
    material_id: str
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


class FireExplosionScenario(BaseModel):
    scenario_id: str
    area_id: str = ""
    operating_mode_id: str = ""
    hazard_theme: str
    scenario_title: str
    scenario_statement: str
    representative_material_id: str
    release_kind: str = "gas"
    release_rate_mode: str = "calculated"
    nominal_hole_mm: float = 25.0
    operating_pressure_barg: float = 10.0
    operating_temperature_c: float = 25.0
    inventory_kg: float = 1000.0
    release_duration_s: float = 300.0
    release_height_m: float = 3.0
    manual_mass_rate_kg_s: float | None = None
    weather_case_name: str = "Stability D / 3.5 m/s"
    stability_class: str = "D"
    wind_speed_m_s: float = 3.5
    wind_direction_probability: float = 1.0
    consequence_modes: list[str] = Field(default_factory=list)
    target_concentration_ppm: float | None = None
    jet_fire_threshold_kw_m2: float = 12.5
    explosion_overpressure_threshold_kpa: float = 7.0
    explosion_damage_radius_factor: float = 0.45
    pool_fire_threshold_kw_m2: float = 12.5
    # "" means not configured -- must be "bunded" or "unconfined"
    # (consequence.screening_kernels.CONFINEMENT_MODES) before pool-fire
    # screening can run for this scenario, even with "pool_fire" listed in
    # consequence_modes (docs/consequence/POOL_FORMATION_MODEL_SCOPE.md,
    # Decision 2 -- no sensible default exists).
    pool_fire_confinement_mode: str = ""
    pool_fire_bund_area_m2: float | None = None
    pool_fire_bund_wall_height_m: float | None = None
    pool_fire_unconfined_depth_m: float | None = None
    existing_barriers: list[str] = Field(default_factory=list)
    recommendations: list[str] = Field(default_factory=list)
    required_follow_up_studies: list[str] = Field(default_factory=list)
    data_gaps: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    source_reference_ids: list[str] = Field(default_factory=list)
    source_evidence_summary: str = ""
    provenance_mode: str = "source_draft"
    draft_confidence: float | None = None
    review_status: str = "draft"

    @model_validator(mode="after")
    def validate_lists(self) -> "FireExplosionScenario":
        for consequence_mode in self.consequence_modes:
            if consequence_mode not in VALID_CONSEQUENCE_MODES:
                raise ValueError(f"Unsupported consequence mode '{consequence_mode}'.")
        if self.release_rate_mode not in VALID_RELEASE_RATE_MODES:
            raise ValueError(f"Unsupported release_rate_mode '{self.release_rate_mode}'.")
        return self


class ActionRow(BaseModel):
    action_id: str
    scenario_id: str = ""
    description: str
    owner: str = ""
    discipline: str = ""
    due_date: str = ""
    status: str = "open"
    source_reference_ids: list[str] = Field(default_factory=list)


class FireExplosionPayload(BaseModel):
    project_setup: ProjectSetup
    study_basis: StudyBasis
    uploaded_source_refs: list[UploadedSourceRef] = Field(default_factory=list)
    facility_areas: list[FacilityArea] = Field(default_factory=list)
    operating_modes: list[OperatingMode] = Field(default_factory=list)
    hazardous_materials: list[HazardousMaterial] = Field(default_factory=list)
    fire_explosion_scenarios: list[FireExplosionScenario] = Field(default_factory=list)
    action_register: list[ActionRow] = Field(default_factory=list)
    assumptions_and_limitations: list[str] = Field(default_factory=list)
    selected_references: list[str] = Field(default_factory=list)
    execution_uploads: list[dict[str, Any]] = Field(default_factory=list)


def _normalize_payload(payload: dict[str, Any]) -> dict[str, Any]:
    defaults = default_payload_dict()
    incoming = payload or {}
    normalized = deepcopy(defaults)
    normalized.update({key: value for key, value in incoming.items() if key != "_execution_uploads"})
    normalized["study_basis"] = {
        **_study_basis_defaults(),
        **(incoming.get("study_basis") if isinstance(incoming.get("study_basis"), dict) else normalized.get("study_basis", {})),
    }
    normalized["selected_references"] = as_list_of_strings(incoming.get("selected_references")) or list(DEFAULT_SELECTED_REFERENCES)
    normalized["execution_uploads"] = incoming.get("_execution_uploads") if isinstance(incoming.get("_execution_uploads"), list) else []
    return normalized


def _infer_source_role(name: str) -> str:
    lowered = name.lower()
    if "fire and explosion" in lowered or "fea" in lowered:
        return "methodology"
    if "basis of design" in lowered or "bod" in lowered:
        return "basis_of_design"
    if "appendix" in lowered or "flare" in lowered or "layout" in lowered:
        return "layout_appendix"
    if "hazid" in lowered:
        return "hazid_output"
    return "other"


def _infer_source_type(name: str) -> str:
    lowered = name.lower()
    if lowered.endswith(".docx"):
        return "docx"
    if lowered.endswith(".pdf"):
        return "pdf"
    return "other"


def _extract_text_from_upload(path_str: str) -> str:
    path = Path(path_str)
    if not path.exists():
        return ""
    suffix = path.suffix.lower()
    try:
        if suffix == ".docx":
            from docx import Document

            document = Document(path)
            return "\n".join(paragraph.text.strip() for paragraph in document.paragraphs if paragraph.text.strip())
        if suffix == ".pdf":
            from pypdf import PdfReader

            reader = PdfReader(str(path))
            parts: list[str] = []
            for page in reader.pages[:12]:
                parts.append((page.extract_text() or "").strip())
            return "\n".join(part for part in parts if part)
        return path.read_text(encoding="utf-8")
    except Exception:
        return ""


def _extract_source_refs_from_execution_uploads(execution_uploads: list[dict[str, Any]]) -> list[dict[str, Any]]:
    refs: list[dict[str, Any]] = []
    for index, upload in enumerate(execution_uploads, start=1):
        original_name = safe_str(upload.get("original_name"))
        if not original_name:
            continue
        text = _extract_text_from_upload(safe_str(upload.get("storage_path")))
        paragraphs = [line.strip() for line in text.splitlines() if line.strip()]
        evidence_lines = []
        for paragraph in paragraphs:
            lowered = paragraph.lower()
            if any(
                keyword in lowered
                for keyword in (
                    "fire",
                    "explosion",
                    "hydrocarbon",
                    "gas",
                    "compression",
                    "flare",
                    "offloading",
                    "turret",
                    "riser",
                    "temporary refuge",
                    "accommodation",
                    "blast",
                )
            ):
                evidence_lines.append(paragraph[:500])
            if len(evidence_lines) >= 5:
                break
        refs.append(
            {
                "source_ref_id": f"UPLOAD-{upload.get('upload_id') or index}",
                "source_name": original_name,
                "source_role": _infer_source_role(original_name),
                "source_type": _infer_source_type(original_name),
                "section_ref": "Uploaded case source",
                "evidence_snippet": " | ".join(evidence_lines[:3])[:1400],
                "selected_for_drafting": True,
                "upload_id": upload.get("upload_id"),
            }
        )
    return refs


def _combined_sources(payload: FireExplosionPayload) -> list[UploadedSourceRef]:
    if payload.uploaded_source_refs:
        return list(payload.uploaded_source_refs)
    extracted = _extract_source_refs_from_execution_uploads(payload.execution_uploads)
    return [UploadedSourceRef.model_validate(row) for row in extracted]


def _match_area(area_list: list[FacilityArea], text: str, preferences: list[str]) -> FacilityArea | None:
    lowered = text.lower()
    for area in area_list:
        if area.area_id.lower() in lowered or area.name.lower() in lowered:
            return area
    for preferred in preferences:
        for area in area_list:
            if area.area_type.lower() == preferred.lower():
                return area
    return area_list[0] if area_list else None


def _match_mode(mode_list: list[OperatingMode], text: str, preference_names: list[str]) -> OperatingMode | None:
    lowered = text.lower()
    for mode in mode_list:
        if mode.mode_id.lower() in lowered or mode.name.lower() in lowered:
            return mode
    for preferred in preference_names:
        for mode in mode_list:
            if preferred.lower() in mode.name.lower() or preferred.lower() in mode.mode_id.lower():
                return mode
    return mode_list[0] if mode_list else None


def _match_material(materials: list[HazardousMaterial], text: str, phase_preference: str) -> HazardousMaterial | None:
    lowered = text.lower()
    for material in materials:
        if material.material_id.lower() in lowered or material.name.lower() in lowered or material.representative_substance.lower() in lowered:
            return material
    for material in materials:
        if phase_preference and phase_preference.lower() in material.phase.lower():
            return material
    return materials[0] if materials else None


def _row_from_hazard_match(
    payload: FireExplosionPayload,
    hazard: dict[str, Any],
    source: UploadedSourceRef,
    *,
    scenario_index: int,
) -> dict[str, Any]:
    combined_text = f"{source.source_name}\n{source.section_ref}\n{source.evidence_snippet}"
    area = _match_area(payload.facility_areas, combined_text, as_list_of_strings(hazard.get("area_type_preferences")))
    mode = _match_mode(payload.operating_modes, combined_text, as_list_of_strings(hazard.get("mode_preferences")))
    material = _match_material(payload.hazardous_materials, combined_text, safe_str(hazard.get("material_phase_preference")))
    return {
        "scenario_id": f"FEA-{scenario_index:03d}",
        "area_id": area.area_id if area else "",
        "operating_mode_id": mode.mode_id if mode else "",
        "hazard_theme": safe_str(hazard.get("hazard_theme")),
        "scenario_title": safe_str(hazard.get("scenario_title")),
        "scenario_statement": safe_str(hazard.get("scenario_statement_template")).format(
            area_name=area.name if area else "the selected area",
            material_name=material.name if material else "the representative material",
        ),
        "representative_material_id": material.material_id if material else "",
        "release_kind": safe_str(hazard.get("release_kind")) or (material.phase if material else "gas"),
        "release_rate_mode": safe_str(hazard.get("release_rate_mode")) or "calculated",
        "nominal_hole_mm": safe_float(hazard.get("nominal_hole_mm"), 25.0) or 25.0,
        "operating_pressure_barg": safe_float(hazard.get("operating_pressure_barg"), 15.0) or 15.0,
        "operating_temperature_c": safe_float(hazard.get("operating_temperature_c"), 25.0) or 25.0,
        "inventory_kg": safe_float(hazard.get("inventory_kg"), 1000.0) or 1000.0,
        "release_duration_s": safe_float(hazard.get("release_duration_s"), 300.0) or 300.0,
        "release_height_m": safe_float(hazard.get("release_height_m"), 3.0) or 3.0,
        "manual_mass_rate_kg_s": safe_float(hazard.get("manual_mass_rate_kg_s")),
        "weather_case_name": safe_str(hazard.get("weather_case_name")) or "Stability D / 3.5 m/s",
        "stability_class": safe_str(hazard.get("stability_class")) or "D",
        "wind_speed_m_s": safe_float(hazard.get("wind_speed_m_s"), 3.5) or 3.5,
        "wind_direction_probability": safe_float(hazard.get("wind_direction_probability"), 1.0) or 1.0,
        "consequence_modes": as_list_of_strings(hazard.get("consequence_modes")),
        "target_concentration_ppm": safe_float(hazard.get("target_concentration_ppm")),
        "jet_fire_threshold_kw_m2": safe_float(hazard.get("jet_fire_threshold_kw_m2"), 12.5) or 12.5,
        "explosion_overpressure_threshold_kpa": safe_float(hazard.get("explosion_overpressure_threshold_kpa"), 7.0) or 7.0,
        "explosion_damage_radius_factor": safe_float(hazard.get("explosion_damage_radius_factor"), 0.45) or 0.45,
        "existing_barriers": as_list_of_strings(hazard.get("existing_barriers")),
        "recommendations": as_list_of_strings(hazard.get("recommendations")),
        "required_follow_up_studies": as_list_of_strings(hazard.get("required_follow_up_studies")),
        "data_gaps": [],
        "assumptions": ["Drafted from uploaded/base data and requires engineering review before final issue."],
        "source_reference_ids": [source.source_ref_id],
        "source_evidence_summary": safe_str(source.evidence_snippet)[:700],
        "provenance_mode": "source_draft",
        "draft_confidence": 0.70,
        "review_status": "draft",
    }


def _generate_draft_scenarios(payload: FireExplosionPayload) -> list[dict[str, Any]]:
    if safe_str(payload.study_basis.draft_generation_mode) == "manual_only":
        return []
    source_refs = [source for source in _combined_sources(payload) if source.selected_for_drafting]
    hazard_library = load_hazard_library()
    drafts: list[dict[str, Any]] = []
    seen_titles: set[str] = set()
    for hazard in hazard_library:
        keywords = [keyword.lower() for keyword in as_list_of_strings(hazard.get("keywords"))]
        baseline_default = as_bool(hazard.get("baseline_default"), default=False)
        best_source = None
        best_score = 0
        for source in source_refs:
            text = f"{source.source_name}\n{source.section_ref}\n{source.evidence_snippet}".lower()
            score = sum(1 for keyword in keywords if keyword and keyword in text)
            if score > best_score:
                best_source = source
                best_score = score
        if best_score > 0 or baseline_default:
            source = best_source or (source_refs[0] if source_refs else UploadedSourceRef(source_ref_id="MANUAL-1", source_name="Manual basis", source_role="other", source_type="manual_note", section_ref="Manual basis", evidence_snippet="", selected_for_drafting=True))
            title = safe_str(hazard.get("scenario_title"))
            if title in seen_titles:
                continue
            seen_titles.add(title)
            drafts.append(_row_from_hazard_match(payload, hazard, source, scenario_index=len(drafts) + 1))
    return drafts


def _build_source_lookup(source_refs: list[UploadedSourceRef]) -> dict[str, UploadedSourceRef]:
    return {source.source_ref_id: source for source in source_refs}


def _material_lookup(payload: FireExplosionPayload) -> dict[str, HazardousMaterial]:
    return {material.material_id: material for material in payload.hazardous_materials}


def _area_lookup(payload: FireExplosionPayload) -> dict[str, FacilityArea]:
    return {area.area_id: area for area in payload.facility_areas}


def _mode_lookup(payload: FireExplosionPayload) -> dict[str, OperatingMode]:
    return {mode.mode_id: mode for mode in payload.operating_modes}


def _action_register_from_rows(rows: list[FireExplosionScenario], provided: list[ActionRow]) -> list[dict[str, Any]]:
    actions: list[dict[str, Any]] = [action.model_dump() for action in provided]
    existing_ids = {safe_str(action.get("action_id")) for action in actions if safe_str(action.get("action_id"))}
    for row in rows:
        if row.review_status == "rejected":
            continue
        for recommendation_index, recommendation in enumerate(row.recommendations, start=1):
            action_id = f"{row.scenario_id}-ACT-{recommendation_index}"
            if action_id in existing_ids:
                continue
            actions.append(
                {
                    "action_id": action_id,
                    "scenario_id": row.scenario_id,
                    "description": recommendation,
                    "owner": "Process Safety Lead",
                    "discipline": "Process Safety",
                    "due_date": "",
                    "status": "open",
                    "source_reference_ids": list(row.source_reference_ids),
                }
            )
            existing_ids.add(action_id)
    return actions


def _validate_source_refs(source_refs: list[UploadedSourceRef]) -> tuple[list[dict[str, Any]], list[str], list[str]]:
    findings: list[dict[str, Any]] = []
    warnings: list[str] = []
    errors: list[str] = []
    for source in source_refs:
        if source.source_type not in VALID_SOURCE_TYPES:
            message = f"Source reference {source.source_ref_id} uses unsupported source_type '{source.source_type}'."
            findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "SOURCE_TYPE", "message": message})
            warnings.append(message)
    if not source_refs:
        message = "No uploaded or registered source references are available for source-assisted drafting or report traceability."
        findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "NO_SOURCE_REFS", "message": message})
        warnings.append(message)
    return findings, warnings, errors


def _build_validation_findings(
    payload: FireExplosionPayload,
    rows: list[FireExplosionScenario],
    source_refs: list[UploadedSourceRef],
) -> tuple[list[dict[str, Any]], list[str], list[str]]:
    findings: list[dict[str, Any]] = []
    warnings: list[str] = []
    errors: list[str] = []

    source_findings, source_warnings, source_errors = _validate_source_refs(source_refs)
    findings.extend(source_findings)
    warnings.extend(source_warnings)
    errors.extend(source_errors)

    if payload.project_setup.report_intent not in VALID_REPORT_INTENTS:
        message = f"Unsupported report_intent '{payload.project_setup.report_intent}'."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "REPORT_INTENT", "message": message})
        errors.append(message)

    if not safe_str(payload.study_basis.study_objective):
        message = "study_basis.study_objective is required."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "STUDY_OBJECTIVE", "message": message})
        errors.append(message)
    if not safe_str(payload.study_basis.study_scope):
        message = "study_basis.study_scope is required."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "STUDY_SCOPE", "message": message})
        errors.append(message)

    if not payload.facility_areas:
        message = "At least one facility area is required."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "NO_AREAS", "message": message})
        errors.append(message)
    if not payload.operating_modes:
        message = "At least one operating mode is required."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "NO_MODES", "message": message})
        errors.append(message)
    if not payload.hazardous_materials:
        message = "At least one representative material is required."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "NO_MATERIALS", "message": message})
        errors.append(message)

    area_ids = {area.area_id for area in payload.facility_areas}
    mode_ids = {mode.mode_id for mode in payload.operating_modes}
    material_ids = {material.material_id for material in payload.hazardous_materials}
    source_ids = {source.source_ref_id for source in source_refs}
    action_statuses = set(load_action_statuses()) | VALID_ACTION_STATUSES

    if not rows:
        message = "No fire and explosion scenarios are available; add reviewed scenarios or enable source-assisted draft generation."
        findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "NO_SCENARIOS", "message": message})
        warnings.append(message)

    draft_count = 0
    retained_count = 0
    for row in rows:
        if row.review_status not in VALID_REVIEW_STATUSES:
            message = f"Scenario {row.scenario_id} uses unsupported review_status '{row.review_status}'."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_REVIEW_STATUS", "message": message})
            errors.append(message)
        if row.provenance_mode not in VALID_PROVENANCE_MODES:
            message = f"Scenario {row.scenario_id} uses unsupported provenance_mode '{row.provenance_mode}'."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_PROVENANCE", "message": message})
            errors.append(message)
        if row.area_id not in area_ids:
            message = f"Scenario {row.scenario_id} references unknown area_id '{row.area_id}'."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_AREA", "message": message})
            errors.append(message)
        if row.operating_mode_id not in mode_ids:
            message = f"Scenario {row.scenario_id} references unknown operating_mode_id '{row.operating_mode_id}'."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_MODE", "message": message})
            errors.append(message)
        if row.representative_material_id not in material_ids:
            message = f"Scenario {row.scenario_id} references unknown representative_material_id '{row.representative_material_id}'."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_MATERIAL", "message": message})
            errors.append(message)
        if not safe_str(row.scenario_title):
            message = f"Scenario {row.scenario_id} requires a scenario_title."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_TITLE", "message": message})
            errors.append(message)
        if not safe_str(row.scenario_statement):
            message = f"Scenario {row.scenario_id} requires a scenario_statement."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_STATEMENT", "message": message})
            errors.append(message)
        if not row.consequence_modes:
            message = f"Scenario {row.scenario_id} requires at least one consequence mode."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_CONSEQUENCE_MODES", "message": message})
            errors.append(message)
        if row.release_rate_mode == "manual" and (row.manual_mass_rate_kg_s is None or row.manual_mass_rate_kg_s <= 0):
            message = f"Scenario {row.scenario_id} is manual-rate based but does not include a positive manual_mass_rate_kg_s."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_MANUAL_RATE", "message": message})
            errors.append(message)
        if row.release_rate_mode == "calculated" and row.nominal_hole_mm <= 0:
            message = f"Scenario {row.scenario_id} requires a positive nominal_hole_mm for calculated release basis."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_HOLE_SIZE", "message": message})
            errors.append(message)
        unknown_sources = [source_id for source_id in row.source_reference_ids if source_id not in source_ids]
        if unknown_sources:
            message = f"Scenario {row.scenario_id} references unknown source ids: {', '.join(unknown_sources)}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_SOURCE_REF", "message": message})
            errors.append(message)
        if row.review_status == "draft":
            draft_count += 1
        if row.review_status != "rejected":
            retained_count += 1
        if row.review_status != "rejected" and not row.required_follow_up_studies:
            message = f"Scenario {row.scenario_id} does not yet include required follow-up study tags."
            findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "SCENARIO_FOLLOW_UP", "message": message})
            warnings.append(message)

    if retained_count == 0:
        message = "All scenarios are rejected or missing; no reviewed fire and explosion study register remains."
        findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "NO_REVIEWED_SCENARIOS", "message": message})
        warnings.append(message)
    if draft_count:
        message = f"{draft_count} scenario(s) remain in draft review status."
        findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "DRAFT_SCENARIOS", "message": message})
        warnings.append(message)

    for action in payload.action_register:
        if action.status not in action_statuses:
            message = f"Action {action.action_id} uses unsupported status '{action.status}'."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ACTION_STATUS", "message": message})
            errors.append(message)

    return findings, warnings, errors


def _overall_status(findings: list[dict[str, Any]]) -> str:
    if any(row["severity"] == "error" for row in findings):
        return "DATA_GAP"
    if any(row["severity"] == "warning" for row in findings):
        return "IMPROVEMENT_REQUIRED"
    return "PASS"


def _project_readiness_status(overall_status: str, rows: list[FireExplosionScenario]) -> str:
    if overall_status == "DATA_GAP":
        return "MILESTONE_1_DATA_GAP"
    if overall_status == "IMPROVEMENT_REQUIRED":
        if any(row.review_status == "draft" for row in rows):
            return "MILESTONE_1_PASS_WITH_DRAFT_SCENARIOS"
        return "MILESTONE_1_PASS_WITH_WARNINGS"
    if any(row.review_status == "draft" for row in rows):
        return "MILESTONE_1_PASS_WITH_DRAFT_SCENARIOS"
    return "MILESTONE_1_PASS_REVIEWED_STUDY"


def _weather_case_from_scenario(scenario: FireExplosionScenario) -> Any:
    return SimpleNamespace(
        name=scenario.weather_case_name,
        stability_class=scenario.stability_class,
        wind_speed_m_s=scenario.wind_speed_m_s,
        notes="Scenario-selected weather case",
    )


def _source_term_from_scenario(scenario: FireExplosionScenario, material: HazardousMaterial) -> dict[str, Any]:
    if scenario.release_rate_mode == "manual" and scenario.manual_mass_rate_kg_s:
        released_mass_kg = min(scenario.inventory_kg, scenario.manual_mass_rate_kg_s * scenario.release_duration_s) if scenario.inventory_kg > 0 else scenario.manual_mass_rate_kg_s * scenario.release_duration_s
        return {
            "hole_mm": scenario.nominal_hole_mm,
            "hole_m": max(scenario.nominal_hole_mm / 1000.0, 0.001),
            "release_height_m": scenario.release_height_m,
            "operating_pressure_barg": scenario.operating_pressure_barg,
            "operating_temperature_c": scenario.operating_temperature_c,
            "mass_rate_kg_s": scenario.manual_mass_rate_kg_s,
            "released_mass_kg": released_mass_kg,
            "inventory_kg": scenario.inventory_kg,
            "release_duration_s": scenario.release_duration_s,
            "regime": material.phase,
        }
    return estimate_source_term(
        hole_mm=scenario.nominal_hole_mm,
        material=material,
        pressure_barg=scenario.operating_pressure_barg,
        temperature_c=scenario.operating_temperature_c,
        release_height_m=scenario.release_height_m,
        inventory_kg=scenario.inventory_kg,
        release_duration_s=scenario.release_duration_s,
    )


def _consequence_results_for_scenario(scenario: FireExplosionScenario, material: HazardousMaterial) -> dict[str, Any]:
    source_term = _source_term_from_scenario(scenario, material)
    weather = _weather_case_from_scenario(scenario)
    results: dict[str, Any] = {
        "scenario_id": scenario.scenario_id,
        "scenario_title": scenario.scenario_title,
        "source_term": source_term,
        "dispersion_result": None,
        "jet_fire_result": None,
        "explosion_result": None,
        "pool_fire_result": None,
        "dominant_mode": "not_run",
        "dominant_radius_m": 0.0,
        "warnings": [],
    }
    target_ppm = scenario.target_concentration_ppm or material.flammable_endpoint_ppm or 25000.0
    if "dispersion" in scenario.consequence_modes:
        outcome = evaluate_dispersion_outcome(material, source_term, weather, target_ppm)
        if outcome.status == "FAILED":
            results["warnings"].append(f"Gas dispersion screening failed: {outcome.reason}")
        else:
            dispersion = outcome.result
            results["dispersion_result"] = {
                "target_concentration_ppm": target_ppm,
                "distance_m": dispersion["distance_m"],
                "max_centerline_concentration_ppm": dispersion["max_centerline_concentration_ppm"],
                "cloud_width_m": dispersion["cloud_width_m"],
                "cloud_height_m": dispersion["cloud_height_m"],
            }
    if "jet_fire" in scenario.consequence_modes:
        outcome = evaluate_jet_fire_outcome(material, source_term, scenario.jet_fire_threshold_kw_m2)
        if outcome.status == "FAILED":
            results["warnings"].append(f"Jet fire screening failed: {outcome.reason}")
        else:
            jet_fire = outcome.result
            results["jet_fire_result"] = {
                "threshold_kw_m2": scenario.jet_fire_threshold_kw_m2,
                "radius_m": jet_fire["radius_m"],
                "max_selected_radiation_kw_m2": jet_fire["max_selected_radiation_kw_m2"],
            }
    if "explosion" in scenario.consequence_modes:
        dispersion_seed = results["dispersion_result"] or {"distance_m": 0.0}
        outcome = evaluate_explosion_outcome(
            material,
            source_term,
            {"distance_m": dispersion_seed.get("distance_m", 0.0)},
            scenario.explosion_overpressure_threshold_kpa,
            scenario.explosion_damage_radius_factor,
        )
        if outcome.status == "FAILED":
            results["warnings"].append(f"Explosion screening failed: {outcome.reason}")
        else:
            explosion = outcome.result
            results["explosion_result"] = {
                "radius_m": explosion["radius_m"],
                "threshold_kpa": scenario.explosion_overpressure_threshold_kpa,
                "peak_overpressure_kpa": explosion["peak_overpressure_kpa"],
                "screening_basis": explosion.get("screening_basis"),
            }
    if "pool_fire" in scenario.consequence_modes:
        outcome = evaluate_pool_fire_outcome(
            material, source_term, scenario.pool_fire_threshold_kw_m2,
            confinement_mode=scenario.pool_fire_confinement_mode,
            bund_area_m2=scenario.pool_fire_bund_area_m2,
            bund_wall_height_m=scenario.pool_fire_bund_wall_height_m,
            unconfined_depth_m=scenario.pool_fire_unconfined_depth_m,
        )
        if outcome.status == "NOT_APPLICABLE":
            results["warnings"].append(f"Pool fire screening requested but {outcome.reason}")
        elif outcome.status == "FAILED":
            results["warnings"].append(f"Pool fire screening failed: {outcome.reason}")
        else:
            pool_fire = outcome.result
            if pool_fire["bund_overflow"]:
                results["warnings"].append("Pool fire screening: the bunded release exceeds the stated bund wall height (possible overflow).")
            results["pool_fire_result"] = {
                "threshold_kw_m2": scenario.pool_fire_threshold_kw_m2,
                "radius_m": pool_fire["radius_m"],
                "pool_area_m2": pool_fire["pool_area_m2"],
                "confinement_mode": pool_fire["confinement_mode"],
                "max_selected_radiation_kw_m2": pool_fire["max_selected_radiation_kw_m2"],
            }

    dominant_pairs = [
        ("dispersion", safe_float((results["dispersion_result"] or {}).get("distance_m"), 0.0) or 0.0),
        ("jet_fire", safe_float((results["jet_fire_result"] or {}).get("radius_m"), 0.0) or 0.0),
        ("explosion", safe_float((results["explosion_result"] or {}).get("radius_m"), 0.0) or 0.0),
        ("pool_fire", safe_float((results["pool_fire_result"] or {}).get("radius_m"), 0.0) or 0.0),
    ]
    dominant_mode, dominant_radius = max(dominant_pairs, key=lambda item: item[1])
    results["dominant_mode"] = dominant_mode if dominant_radius > 0 else "not_run"
    results["dominant_radius_m"] = dominant_radius
    if source_term["mass_rate_kg_s"] <= 0:
        results["warnings"].append("Representative source term returned zero mass flow.")
    return results


def _scenario_summary_row(
    scenario: FireExplosionScenario,
    material: HazardousMaterial,
    area_lookup: dict[str, FacilityArea],
    mode_lookup: dict[str, OperatingMode],
    consequence_result: dict[str, Any],
) -> dict[str, Any]:
    area = area_lookup.get(scenario.area_id)
    mode = mode_lookup.get(scenario.operating_mode_id)
    source_term = consequence_result["source_term"]
    dispersion_result = consequence_result["dispersion_result"] or {}
    jet_fire_result = consequence_result["jet_fire_result"] or {}
    explosion_result = consequence_result["explosion_result"] or {}
    pool_fire_result = consequence_result["pool_fire_result"] or {}
    return {
        "scenario_id": scenario.scenario_id,
        "scenario_title": scenario.scenario_title,
        "area_id": scenario.area_id,
        "area_name": area.name if area else "",
        "operating_mode_id": scenario.operating_mode_id,
        "operating_mode_name": mode.name if mode else "",
        "hazard_theme": scenario.hazard_theme,
        "representative_material_id": scenario.representative_material_id,
        "material_name": material.name,
        "review_status": scenario.review_status,
        "provenance_mode": scenario.provenance_mode,
        "release_rate_mode": scenario.release_rate_mode,
        "mass_rate_kg_s": source_term["mass_rate_kg_s"],
        "released_mass_kg": source_term["released_mass_kg"],
        "release_height_m": source_term["release_height_m"],
        "dispersion_distance_m": dispersion_result.get("distance_m"),
        "jet_fire_radius_m": jet_fire_result.get("radius_m"),
        "explosion_radius_m": explosion_result.get("radius_m"),
        "peak_overpressure_kpa": explosion_result.get("peak_overpressure_kpa"),
        "pool_fire_radius_m": pool_fire_result.get("radius_m"),
        "dominant_mode": consequence_result["dominant_mode"],
        "dominant_radius_m": consequence_result["dominant_radius_m"],
        "required_follow_up_studies": list(scenario.required_follow_up_studies),
        "recommendations": list(scenario.recommendations),
        "source_reference_ids": list(scenario.source_reference_ids),
        "source_evidence_summary": scenario.source_evidence_summary,
        "warnings": list(consequence_result.get("warnings", [])),
    }


def _scenario_result_rows(
    payload: FireExplosionPayload,
    rows: list[FireExplosionScenario],
    source_lookup: dict[str, UploadedSourceRef],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], list[str]]:
    material_lookup = _material_lookup(payload)
    area_lookup = _area_lookup(payload)
    mode_lookup = _mode_lookup(payload)
    scenario_summaries: list[dict[str, Any]] = []
    dispersion_rows: list[dict[str, Any]] = []
    jet_fire_rows: list[dict[str, Any]] = []
    explosion_rows: list[dict[str, Any]] = []
    pool_fire_rows: list[dict[str, Any]] = []
    warnings: list[str] = []

    for row in rows:
        if row.review_status == "rejected":
            continue
        material = material_lookup[row.representative_material_id]
        consequence_result = _consequence_results_for_scenario(row, material)
        scenario_summaries.append(_scenario_summary_row(row, material, area_lookup, mode_lookup, consequence_result))

        if consequence_result["dispersion_result"]:
            dispersion_rows.append(
                {
                    "scenario_id": row.scenario_id,
                    "scenario_title": row.scenario_title,
                    "material_name": material.name,
                    "target_concentration_ppm": consequence_result["dispersion_result"]["target_concentration_ppm"],
                    "distance_m": consequence_result["dispersion_result"]["distance_m"],
                    "max_centerline_concentration_ppm": consequence_result["dispersion_result"]["max_centerline_concentration_ppm"],
                    "cloud_width_m": consequence_result["dispersion_result"]["cloud_width_m"],
                    "cloud_height_m": consequence_result["dispersion_result"]["cloud_height_m"],
                    "weather_case_name": row.weather_case_name,
                    "stability_class": row.stability_class,
                    "wind_speed_m_s": row.wind_speed_m_s,
                    "source_reference_ids": row.source_reference_ids,
                }
            )
        if consequence_result["jet_fire_result"]:
            jet_fire_rows.append(
                {
                    "scenario_id": row.scenario_id,
                    "scenario_title": row.scenario_title,
                    "material_name": material.name,
                    "threshold_kw_m2": consequence_result["jet_fire_result"]["threshold_kw_m2"],
                    "radius_m": consequence_result["jet_fire_result"]["radius_m"],
                    "max_selected_radiation_kw_m2": consequence_result["jet_fire_result"]["max_selected_radiation_kw_m2"],
                    "source_reference_ids": row.source_reference_ids,
                }
            )
        if consequence_result["explosion_result"]:
            explosion_rows.append(
                {
                    "scenario_id": row.scenario_id,
                    "scenario_title": row.scenario_title,
                    "material_name": material.name,
                    "threshold_kpa": consequence_result["explosion_result"]["threshold_kpa"],
                    "radius_m": consequence_result["explosion_result"]["radius_m"],
                    "peak_overpressure_kpa": consequence_result["explosion_result"]["peak_overpressure_kpa"],
                    "source_reference_ids": row.source_reference_ids,
                }
            )
        if consequence_result["pool_fire_result"]:
            pool_fire_rows.append(
                {
                    "scenario_id": row.scenario_id,
                    "scenario_title": row.scenario_title,
                    "material_name": material.name,
                    "threshold_kw_m2": consequence_result["pool_fire_result"]["threshold_kw_m2"],
                    "radius_m": consequence_result["pool_fire_result"]["radius_m"],
                    "pool_area_m2": consequence_result["pool_fire_result"]["pool_area_m2"],
                    "confinement_mode": consequence_result["pool_fire_result"]["confinement_mode"],
                    "max_selected_radiation_kw_m2": consequence_result["pool_fire_result"]["max_selected_radiation_kw_m2"],
                    "source_reference_ids": row.source_reference_ids,
                }
            )
        warnings.extend(consequence_result.get("warnings", []))

    return scenario_summaries, dispersion_rows, jet_fire_rows, explosion_rows, pool_fire_rows, list(dict.fromkeys(warnings))


def _required_follow_up_rows(rows: list[FireExplosionScenario]) -> list[dict[str, Any]]:
    mapping: dict[str, dict[str, Any]] = {}
    for row in rows:
        if row.review_status == "rejected":
            continue
        for study in row.required_follow_up_studies:
            bucket = mapping.setdefault(
                study,
                {
                    "study": study,
                    "required_by_scenarios": 0,
                    "scenario_ids": [],
                    "hazard_themes": [],
                },
            )
            bucket["required_by_scenarios"] += 1
            bucket["scenario_ids"].append(row.scenario_id)
            if row.hazard_theme not in bucket["hazard_themes"]:
                bucket["hazard_themes"].append(row.hazard_theme)
    return sorted(mapping.values(), key=lambda item: item["study"])


def _row_status_counts(rows: list[FireExplosionScenario]) -> dict[str, int]:
    counter = Counter(row.review_status for row in rows)
    return dict(sorted(counter.items()))


def _audit_trail(
    payload: FireExplosionPayload,
    source_refs: list[UploadedSourceRef],
    drafted_rows: list[FireExplosionScenario],
    reviewed_summaries: list[dict[str, Any]],
    actions: list[dict[str, Any]],
    required_follow_up_rows: list[dict[str, Any]],
    findings: list[dict[str, Any]],
    *,
    actor_name: str,
    readiness_status: str,
    internal_status: str,
) -> dict[str, Any]:
    return {
        "module_version": MODULE_VERSION,
        "timestamp": now_iso(),
        "actor_name": actor_name,
        "deterministic_authoritative": True,
        "authoritative_output_mode": payload.study_basis.authoritative_output_mode,
        "draft_generation_mode": payload.study_basis.draft_generation_mode,
        "selected_references": payload.selected_references,
        "source_refs_used": [source.model_dump() for source in source_refs],
        "scenario_ids": [row.scenario_id for row in drafted_rows],
        "reviewed_scenario_ids": [row.get("scenario_id") for row in reviewed_summaries],
        "action_ids": [row.get("action_id") for row in actions],
        "required_follow_up_studies": required_follow_up_rows,
        "row_status_counts": _row_status_counts(drafted_rows),
        "validation_findings": findings,
        "readiness_status": readiness_status,
        "internal_status": internal_status,
        "study_basis": payload.study_basis.model_dump(),
    }


class FireExplosionStudyModule(CalculationModule):
    key = "consequence-modelling"
    version = MODULE_VERSION
    title = "Fire and Explosion Study"
    warning = MODULE_WARNING

    def input_schema(self) -> list[dict[str, Any]]:
        defaults = default_payload_dict()
        return [
            {"name": "project_setup", "label": "Project setup", "type": "json", "required": True, "default": defaults["project_setup"]},
            {"name": "study_basis", "label": "Study basis", "type": "json", "required": True, "default": defaults["study_basis"]},
            {"name": "uploaded_source_refs", "label": "Uploaded source references", "type": "json", "required": True, "default": defaults["uploaded_source_refs"]},
            {"name": "facility_areas", "label": "Facility areas", "type": "json", "required": True, "default": defaults["facility_areas"]},
            {"name": "operating_modes", "label": "Operating modes", "type": "json", "required": True, "default": defaults["operating_modes"]},
            {"name": "hazardous_materials", "label": "Hazardous materials", "type": "json", "required": True, "default": defaults["hazardous_materials"]},
            {"name": "fire_explosion_scenarios", "label": "Fire and explosion scenarios", "type": "json", "required": True, "default": defaults["fire_explosion_scenarios"]},
            {"name": "action_register", "label": "Action register", "type": "json", "required": True, "default": defaults["action_register"]},
            {"name": "assumptions_and_limitations", "label": "Assumptions and limitations", "type": "json", "required": True, "default": defaults["assumptions_and_limitations"]},
            {"name": "selected_references", "label": "Selected references", "type": "json", "required": True, "default": defaults["selected_references"]},
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            model = FireExplosionPayload.model_validate(_normalize_payload(payload))
        except ValidationError as exc:
            messages = []
            for error in exc.errors():
                location = ".".join(str(part) for part in error.get("loc", []))
                messages.append(f"{location}: {error.get('msg')}")
            raise ValueError("; ".join(messages)) from exc
        source_refs = _combined_sources(model)
        row_models = [FireExplosionScenario.model_validate(row) for row in _generate_draft_scenarios(model)] if not model.fire_explosion_scenarios else list(model.fire_explosion_scenarios)
        findings, _, errors = _build_validation_findings(model, row_models, source_refs)
        if errors:
            raise ValueError("; ".join(row["message"] for row in findings if row["severity"] == "error"))
        return model.model_dump(mode="python")

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        validated = FireExplosionPayload.model_validate(_normalize_payload(payload))
        source_refs = _combined_sources(validated)
        used_generated_scenarios = False
        if validated.fire_explosion_scenarios:
            row_models = list(validated.fire_explosion_scenarios)
        else:
            row_models = [FireExplosionScenario.model_validate(row) for row in _generate_draft_scenarios(validated)]
            used_generated_scenarios = bool(row_models)

        findings, warnings, errors = _build_validation_findings(validated, row_models, source_refs)
        internal_status = _overall_status(findings)
        readiness_status = _project_readiness_status(internal_status, row_models)
        source_lookup = _build_source_lookup(source_refs)
        scenario_summaries, dispersion_rows, jet_fire_rows, explosion_rows, pool_fire_rows, calc_warnings = _scenario_result_rows(validated, row_models, source_lookup)
        action_register = _action_register_from_rows(row_models, validated.action_register)
        required_follow_up_rows = _required_follow_up_rows(row_models)

        highest_dispersion = max((safe_float(row.get("distance_m"), 0.0) or 0.0 for row in dispersion_rows), default=0.0)
        highest_jet_fire = max((safe_float(row.get("radius_m"), 0.0) or 0.0 for row in jet_fire_rows), default=0.0)
        highest_explosion = max((safe_float(row.get("radius_m"), 0.0) or 0.0 for row in explosion_rows), default=0.0)
        highest_pool_fire = max((safe_float(row.get("radius_m"), 0.0) or 0.0 for row in pool_fire_rows), default=0.0)
        dominant_counter = Counter(row.get("dominant_mode") for row in scenario_summaries if safe_str(row.get("dominant_mode")))
        top_scenario = max(scenario_summaries, key=lambda row: safe_float(row.get("dominant_radius_m"), 0.0) or 0.0) if scenario_summaries else None

        module_result = {
            "project_setup": validated.project_setup.model_dump(),
            "study_basis": validated.study_basis.model_dump(),
            "uploaded_source_refs": [source.model_dump() for source in source_refs],
            "facility_areas": [area.model_dump() for area in validated.facility_areas],
            "operating_modes": [mode.model_dump() for mode in validated.operating_modes],
            "hazardous_materials": [material.model_dump() for material in validated.hazardous_materials],
            "drafted_scenarios": [row.model_dump() for row in row_models],
            "reviewed_scenario_summaries": scenario_summaries,
            "dispersion_rows": dispersion_rows,
            "jet_fire_rows": jet_fire_rows,
            "explosion_rows": explosion_rows,
            "pool_fire_rows": pool_fire_rows,
            "action_register": action_register,
            "validation_findings": findings,
            "required_follow_up_rows": required_follow_up_rows,
            "assumptions_and_limitations": validated.assumptions_and_limitations,
            "selected_references": validated.selected_references,
            "review_approval": {
                "workflow_required": ["Draft", "Checked", "Approved", "Issued"],
                "final_report_allowed_states": ["Approved", "Issued"],
                "deterministic_authoritative": True,
                "draft_source_generation_status": "draft_assist_only",
                "required_signoff_fields_for_final_issue": ["checked_by", "approved_by"],
                "draft_scenarios_allowed_in_draft_reports": True,
                "final_issue_requires_no_draft_scenarios": True,
            },
            "warnings": list(
                dict.fromkeys(
                    [
                        *warnings,
                        *calc_warnings,
                        "Fire and explosion study outputs in this release are deterministic screening and report-assembly outputs only.",
                        "Reviewed scenarios remain authoritative; drafted scenarios require engineering review before final issue.",
                        "Detailed CFD, detailed explosion response, impairment timing, and final risk acceptance remain outside this release.",
                    ]
                )
            ),
            "method_lines": METHOD_LINES,
            "limitations": LIMITATIONS,
            "methodology_notes": load_methodology_notes(),
        }
        module_result["audit_trail"] = _audit_trail(
            validated,
            source_refs,
            row_models,
            scenario_summaries,
            action_register,
            required_follow_up_rows,
            findings,
            actor_name=actor_name,
            readiness_status=readiness_status,
            internal_status=internal_status,
        )
        summary_cards = [
            {"label": "Study readiness", "value": readiness_status, "unit": None},
            {"label": "Source references", "value": len(source_refs), "unit": None},
            {"label": "Drafted scenarios", "value": len(row_models), "unit": None},
            {"label": "Reviewed scenarios", "value": len(scenario_summaries), "unit": None},
            {"label": "Max dispersion distance", "value": highest_dispersion, "unit": "m"},
            {"label": "Max jet fire radius", "value": highest_jet_fire, "unit": "m"},
            {"label": "Max explosion radius", "value": highest_explosion, "unit": "m"},
            {"label": "Max pool fire radius", "value": highest_pool_fire, "unit": "m"},
            {"label": "Required follow-up studies", "value": len(required_follow_up_rows), "unit": None},
        ]
        metrics = {
            "configuration_readiness_status": readiness_status,
            "internal_gate_status": internal_status,
            "source_reference_count": len(source_refs),
            "drafted_scenario_count": len(row_models),
            "reviewed_scenario_count": len(scenario_summaries),
            "dispersion_result_count": len(dispersion_rows),
            "jet_fire_result_count": len(jet_fire_rows),
            "explosion_result_count": len(explosion_rows),
            "pool_fire_result_count": len(pool_fire_rows),
            "max_dispersion_distance_m": highest_dispersion,
            "max_jet_fire_radius_m": highest_jet_fire,
            "max_explosion_radius_m": highest_explosion,
            "max_pool_fire_radius_m": highest_pool_fire,
            "required_follow_up_count": len(required_follow_up_rows),
            "draft_generation_used": used_generated_scenarios,
            "deterministic_authoritative": True,
        }
        recommendations = {
            "next_step": "Review drafted scenarios, confirm representative source terms, and progress required follow-up studies before final issue.",
            "draft_scenarios_remaining": sum(1 for row in row_models if row.review_status == "draft"),
            "top_scenario": top_scenario,
            "dominant_effect_counts": dict(dominant_counter),
        }
        chart = {
            "title": "Dominant Effect Distribution",
            "series": [{"label": key, "value": value} for key, value in sorted(dominant_counter.items())],
        }
        log_lines = [
            f"Validated study basis with {len(source_refs)} source reference(s).",
            f"Prepared {len(row_models)} fire/explosion scenario row(s) and {len(action_register)} action row(s).",
            f"Ran dispersion screening for {len(dispersion_rows)} scenario(s), jet-fire screening for {len(jet_fire_rows)} scenario(s), explosion screening for {len(explosion_rows)} scenario(s), and pool-fire screening for {len(pool_fire_rows)} scenario(s).",
            "This release uses the portal's existing release-flow, gas-dispersion, jet-fire, and engineering explosion-screening methods for deterministic study assembly.",
        ]
        result_payload = {
            "warning": self.warning,
            "module_version": self.version,
            "calculation_timestamp": now_iso(),
            "run_by": actor_name,
            "metrics": metrics,
            "recommendations": recommendations,
            "chart": chart,
            "risk_matrix": None,
            "log": log_lines,
            "module_result": {**module_result, "summary_cards": summary_cards},
        }
        if used_generated_scenarios:
            result_payload["persist_input_patch"] = {
                "uploaded_source_refs": [source.model_dump() for source in source_refs],
                "fire_explosion_scenarios": [row.model_dump() for row in row_models],
                "action_register": action_register,
            }
        return result_payload

    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        module_result = result.get("module_result", {}) if isinstance(result.get("module_result"), dict) else {}
        return {
            "module_version": result.get("module_version"),
            "calculation_timestamp": result.get("calculation_timestamp"),
            "run_by": result.get("run_by"),
            "warning": result.get("warning"),
            "project_setup": module_result.get("project_setup", {}),
            "study_basis": module_result.get("study_basis", {}),
            "uploaded_source_refs": module_result.get("uploaded_source_refs", []),
            "facility_areas": module_result.get("facility_areas", []),
            "operating_modes": module_result.get("operating_modes", []),
            "hazardous_materials": module_result.get("hazardous_materials", []),
            "drafted_scenarios": module_result.get("drafted_scenarios", []),
            "reviewed_scenario_summaries": module_result.get("reviewed_scenario_summaries", []),
            "dispersion_rows": module_result.get("dispersion_rows", []),
            "jet_fire_rows": module_result.get("jet_fire_rows", []),
            "explosion_rows": module_result.get("explosion_rows", []),
            "pool_fire_rows": module_result.get("pool_fire_rows", []),
            "action_register": module_result.get("action_register", []),
            "validation_findings": module_result.get("validation_findings", []),
            "required_follow_up_rows": module_result.get("required_follow_up_rows", []),
            "assumptions_and_limitations": module_result.get("assumptions_and_limitations", []),
            "selected_references": module_result.get("selected_references", []),
            "review_approval": module_result.get("review_approval", {}),
            "warnings": module_result.get("warnings", []),
            "method_lines": module_result.get("method_lines", []),
            "limitations": module_result.get("limitations", []),
            "methodology_notes": module_result.get("methodology_notes", ""),
            "audit_trail": module_result.get("audit_trail", {}),
            "summary_cards": module_result.get("summary_cards", []),
            "chart": result.get("chart", {}),
        }
