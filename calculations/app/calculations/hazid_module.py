from __future__ import annotations

import json
from collections import Counter, defaultdict
from copy import deepcopy
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

from .base import CalculationModule

MODULE_VERSION = "v0.1.0"
DATA_DIR = Path(__file__).resolve().parent / "hazid_data"
STUDY_BASIS_PATH = DATA_DIR / "hazid_questionnaire_or_study_basis.json"
HAZARD_LIBRARY_PATH = DATA_DIR / "hazid_hazard_library.json"
RISK_MATRIX_PATH = DATA_DIR / "hazid_risk_matrix_default.json"
ACTION_STATUSES_PATH = DATA_DIR / "hazid_action_statuses.json"
METHODOLOGY_NOTES_PATH = DATA_DIR / "methodology_notes.md"
SAMPLE_PAYLOAD_PATH = DATA_DIR / "sample_payload.json"

MODULE_WARNING = (
    "This HAZID module is a preliminary engineering Milestone 1 workflow for structured hazard-identification drafting, "
    "review, workshop preparation, and traceable reporting. It is not a HAZOP tool, not a quantitative risk model, "
    "and not a final engineering adequacy decision engine."
)

METHOD_LINES = [
    "Milestone 1 assembles a governed HAZID study basis, uploaded-source references, facility context, and editable register rows inside the portal workflow.",
    "Draft generation uses structured source-assisted heuristics from uploaded base documents and governed hazard templates; drafted rows remain draft until reviewed by the engineering team.",
    "The saved reviewed register inside the case is the authoritative output for this release, not the raw draft suggestions.",
    "Qualitative risk ranking is workshop-level HAZID ranking only. It is not a QRA result and must not be treated as quantified risk.",
    "The module preserves barriers, actions, assumptions, data gaps, downstream-study tags, and source traceability so the hazard story can flow into later safety studies.",
    "This release does not execute HAZOP node/deviation logic, consequence modelling, frequency modelling, quantitative risk aggregation, or final engineering adequacy decisions.",
]

LIMITATIONS = [
    "Milestone 1 is HAZID-only. It does not perform HAZOP deviation analysis.",
    "Draft row generation is an accelerator for workshop preparation and must be reviewed by a multidisciplinary team before final issue.",
    "This module supports demonstration and preliminary workshop preparation only. It does not replace specialist quantitative risk, fire and explosion, or final safety-case studies.",
    "Quantitative frequency, consequence, impairment, survivability, evacuation, and ALARP calculations remain outside this release.",
]

VALID_REPORT_INTENTS = {"draft", "checked", "final", "issued"}
VALID_REVIEW_STATUSES = {"draft", "accepted", "edited", "manual", "rejected", "merged", "split"}
VALID_PROVENANCE_MODES = {"ai_draft", "manual", "edited", "merged", "split"}
VALID_RECEPTORS = {"people", "asset", "environment", "reputation_business"}
APPROVED_SOURCE_TYPES = {"docx", "pdf", "manual_note", "other"}
DEFAULT_SELECTED_REFERENCES = [
    "HAZID-TRAINING-GUIDE-REV-D",
    "CCPS-HAZARD-EVALUATION",
    "ISO-17776",
    "NOPSEMA-SAFETY-CASE",
]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def safe_str(value: Any) -> str:
    return str(value or "").strip()


def as_list_of_strings(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [safe_str(item) for item in value if safe_str(item)]


def as_bool(value: Any, default: bool = False) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in {"true", "yes", "1"}:
            return True
        if lowered in {"false", "no", "0"}:
            return False
    return default


@lru_cache(maxsize=1)
def load_study_basis_definition() -> list[dict[str, Any]]:
    return json.loads(STUDY_BASIS_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_hazard_library() -> list[dict[str, Any]]:
    return json.loads(HAZARD_LIBRARY_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_risk_matrix_default() -> dict[str, Any]:
    return json.loads(RISK_MATRIX_PATH.read_text(encoding="utf-8"))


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
    defaults: dict[str, Any] = {"base_data_gap_notes": []}
    for definition in load_study_basis_definition():
        defaults[definition["field_id"]] = deepcopy(definition.get("default"))
    return defaults


def _library_default_categories() -> list[str]:
    return [row["hazard_category_id"] for row in load_hazard_library()]


def _risk_level_lookup(matrix: dict[str, Any], key: str) -> dict[str, dict[str, Any]]:
    return {row["id"]: row for row in matrix.get(key, []) if isinstance(row, dict) and safe_str(row.get("id"))}


def default_payload_dict() -> dict[str, Any]:
    payload = deepcopy(load_sample_payload())
    payload["study_basis"] = {**_study_basis_defaults(), **payload.get("study_basis", {})}
    if not payload.get("risk_matrix"):
        payload["risk_matrix"] = load_risk_matrix_default()
    if not payload.get("hazard_categories"):
        payload["hazard_categories"] = _library_default_categories()
    if not payload.get("selected_references"):
        payload["selected_references"] = list(DEFAULT_SELECTED_REFERENCES)
    return payload


class ProjectSetup(BaseModel):
    project_id: str
    study_title: str = ""
    facility_name: str
    facility_type: str
    jurisdiction: str
    lifecycle_stage: str
    prepared_by: str = ""
    checked_by: str = ""
    approved_by: str = ""
    report_intent: str = "draft"
    workshop_reference: str = ""


class StudyBasis(BaseModel):
    study_objective: str
    study_scope: str
    study_stage: str
    facility_truth_status: str
    include_simops: str
    include_marine_offloading: str
    include_escape_evacuation_interfaces: str
    include_external_hazards: str
    risk_matrix_basis: str
    draft_generation_mode: str
    authoritative_output_mode: str
    workshop_ready_basis: str
    base_data_gap_notes: list[str] = Field(default_factory=list)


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
    module_or_deck: str = ""
    notes: str = ""


class OperatingMode(BaseModel):
    mode_id: str
    name: str
    description: str = ""


class ActivitySIMOPS(BaseModel):
    activity_id: str
    name: str
    category: str = ""
    description: str = ""
    active: bool = True


class HazardSourceLink(BaseModel):
    source_ref_id: str
    source_name: str = ""
    section_ref: str = ""
    evidence_snippet: str = ""


class HazidRow(BaseModel):
    row_id: str
    area_id: str = ""
    operating_mode_id: str = ""
    activity_id: str = ""
    hazard_category: str
    hazard: str
    initiating_event: str = ""
    scenario_statement: str
    causes: list[str] = Field(default_factory=list)
    consequences: list[str] = Field(default_factory=list)
    affected_receptors: list[str] = Field(default_factory=list)
    existing_preventive_barriers: list[str] = Field(default_factory=list)
    existing_mitigative_barriers: list[str] = Field(default_factory=list)
    likelihood_level: str = ""
    consequence_level: str = ""
    qualitative_risk_ranking: str = ""
    recommendation: str = ""
    action_owner: str = ""
    action_discipline: str = ""
    action_due_date: str = ""
    action_status: str = "open"
    data_gaps: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    required_follow_up_studies: list[str] = Field(default_factory=list)
    source_reference_ids: list[str] = Field(default_factory=list)
    source_evidence_summary: str = ""
    provenance_mode: str = "ai_draft"
    ai_confidence: float | None = None
    review_status: str = "draft"
    parent_row_ids: list[str] = Field(default_factory=list)
    merge_group_id: str | None = None


class ActionRow(BaseModel):
    action_id: str
    hazid_row_id: str = ""
    description: str
    owner: str = ""
    discipline: str = ""
    due_date: str = ""
    status: str = "open"
    source_reference_ids: list[str] = Field(default_factory=list)


class HAZIDPayload(BaseModel):
    project_setup: ProjectSetup
    study_basis: StudyBasis
    uploaded_source_refs: list[UploadedSourceRef] = Field(default_factory=list)
    facility_areas: list[FacilityArea] = Field(default_factory=list)
    operating_modes: list[OperatingMode] = Field(default_factory=list)
    activities_or_simops: list[ActivitySIMOPS] = Field(default_factory=list)
    hazard_categories: list[str] = Field(default_factory=list)
    hazid_rows: list[HazidRow] = Field(default_factory=list)
    risk_matrix: dict[str, Any] = Field(default_factory=dict)
    action_register: list[ActionRow] = Field(default_factory=list)
    assumptions_and_limitations: list[str] = Field(default_factory=list)
    selected_references: list[str] = Field(default_factory=list)
    execution_uploads: list[dict[str, Any]] = Field(default_factory=list)


def _normalize_payload(payload: dict[str, Any]) -> dict[str, Any]:
    defaults = default_payload_dict()
    incoming = payload or {}
    normalized = deepcopy(defaults)
    normalized.update({key: value for key, value in incoming.items() if key != "_execution_uploads"})
    normalized["study_basis"] = {**_study_basis_defaults(), **(incoming.get("study_basis") if isinstance(incoming.get("study_basis"), dict) else normalized.get("study_basis", {}))}
    normalized["risk_matrix"] = incoming.get("risk_matrix") if isinstance(incoming.get("risk_matrix"), dict) and incoming.get("risk_matrix") else load_risk_matrix_default()
    normalized["hazard_categories"] = as_list_of_strings(incoming.get("hazard_categories")) or _library_default_categories()
    normalized["selected_references"] = as_list_of_strings(incoming.get("selected_references")) or list(DEFAULT_SELECTED_REFERENCES)
    normalized["execution_uploads"] = incoming.get("_execution_uploads") if isinstance(incoming.get("_execution_uploads"), list) else []
    return normalized


def _infer_source_role(name: str) -> str:
    lowered = name.lower()
    if "hazard identification" in lowered or "hazid" in lowered:
        return "methodology"
    if "basis of design" in lowered or "bod" in lowered:
        return "basis_of_design"
    if "appendix" in lowered or "flare" in lowered or "map" in lowered:
        return "layout_appendix"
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
            for page in reader.pages[:10]:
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
            if any(keyword in lowered for keyword in ("hazard", "fire", "explosion", "toxic", "offloading", "riser", "escape", "evacuation", "muster", "temporary refuge", "simops", "flare", "dropped object")):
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
                "evidence_snippet": " | ".join(evidence_lines[:3])[:1200],
                "selected_for_drafting": True,
                "upload_id": upload.get("upload_id"),
            }
        )
    return refs


def _combined_sources(payload: HAZIDPayload) -> list[UploadedSourceRef]:
    if payload.uploaded_source_refs:
        return list(payload.uploaded_source_refs)
    extracted = _extract_source_refs_from_execution_uploads(payload.execution_uploads)
    return [UploadedSourceRef.model_validate(row) for row in extracted]


def _risk_ranking(matrix: dict[str, Any], likelihood_id: str, consequence_id: str) -> str:
    likelihood_lookup = _risk_level_lookup(matrix, "likelihood_levels")
    consequence_lookup = _risk_level_lookup(matrix, "consequence_levels")
    likelihood = likelihood_lookup.get(likelihood_id)
    consequence = consequence_lookup.get(consequence_id)
    if not likelihood or not consequence:
        return "Unranked"
    for rule in matrix.get("ranking_rules", []):
        if not isinstance(rule, dict):
            continue
        if rule.get("likelihood_rank") == likelihood.get("rank") and rule.get("consequence_rank") == consequence.get("rank"):
            return safe_str(rule.get("ranking")) or "Unranked"
    return "Unranked"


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


def _match_operating_mode(payload: HAZIDPayload, text: str) -> OperatingMode | None:
    lowered = text.lower()
    for mode in payload.operating_modes:
        if mode.mode_id.lower() in lowered or mode.name.lower() in lowered:
            return mode
    if "offloading" in lowered or "tanker" in lowered:
        return next((mode for mode in payload.operating_modes if "offload" in mode.mode_id.lower() or "offload" in mode.name.lower()), None)
    if "simops" in lowered or "temporary" in lowered or "maintenance" in lowered:
        return next((mode for mode in payload.operating_modes if "simops" in mode.mode_id.lower() or "simops" in mode.name.lower()), None)
    return payload.operating_modes[0] if payload.operating_modes else None


def _match_activity(payload: HAZIDPayload, text: str) -> ActivitySIMOPS | None:
    lowered = text.lower()
    for activity in payload.activities_or_simops:
        if activity.name.lower() in lowered or activity.category.lower() in lowered:
            return activity
    if "offloading" in lowered:
        return next((activity for activity in payload.activities_or_simops if "offload" in activity.name.lower()), None)
    if "temporary" in lowered or "maintenance" in lowered or "simops" in lowered:
        return next((activity for activity in payload.activities_or_simops if "simops" in activity.category.lower() or "maintenance" in activity.name.lower()), None)
    return None


def _row_from_hazard_match(
    payload: HAZIDPayload,
    hazard: dict[str, Any],
    source: UploadedSourceRef,
    *,
    row_index: int,
) -> dict[str, Any]:
    combined_text = f"{source.source_name}\n{source.section_ref}\n{source.evidence_snippet}"
    area = _match_area(payload.facility_areas, combined_text, as_list_of_strings(hazard.get("area_type_preferences")))
    mode = _match_operating_mode(payload, combined_text)
    activity = _match_activity(payload, combined_text)
    area_label = area.name if area else "Unassigned area"
    mode_label = mode.name if mode else "General operations"
    initiating_event = safe_str(hazard.get("label"))
    scenario_statement = f"{initiating_event} affecting {area_label} during {mode_label}."
    likelihood_level = safe_str(hazard.get("default_likelihood_level")) or "possible"
    consequence_level = safe_str(hazard.get("default_consequence_level")) or "major"
    ranking = _risk_ranking(payload.risk_matrix, likelihood_level, consequence_level)
    return {
        "row_id": f"HAZ-{row_index:03d}",
        "area_id": area.area_id if area else "",
        "operating_mode_id": mode.mode_id if mode else "",
        "activity_id": activity.activity_id if activity else "",
        "hazard_category": safe_str(hazard.get("hazard_category_id")),
        "hazard": safe_str(hazard.get("label")),
        "initiating_event": initiating_event,
        "scenario_statement": scenario_statement,
        "causes": as_list_of_strings(hazard.get("default_causes")),
        "consequences": as_list_of_strings(hazard.get("default_consequences")),
        "affected_receptors": as_list_of_strings(hazard.get("default_receptors")),
        "existing_preventive_barriers": as_list_of_strings(hazard.get("default_preventive_barriers")),
        "existing_mitigative_barriers": as_list_of_strings(hazard.get("default_mitigative_barriers")),
        "likelihood_level": likelihood_level,
        "consequence_level": consequence_level,
        "qualitative_risk_ranking": ranking,
        "recommendation": safe_str(hazard.get("default_recommendation")),
        "action_owner": "Process Safety Lead",
        "action_discipline": "Process Safety",
        "action_due_date": "",
        "action_status": "workshop_action",
        "data_gaps": [],
        "assumptions": ["Drafted from uploaded/base data and requires workshop review."],
        "required_follow_up_studies": as_list_of_strings(hazard.get("default_required_studies")),
        "source_reference_ids": [source.source_ref_id],
        "source_evidence_summary": safe_str(source.evidence_snippet)[:500],
        "provenance_mode": "ai_draft",
        "ai_confidence": 0.72,
        "review_status": "draft",
        "parent_row_ids": [],
        "merge_group_id": None,
    }


def _generate_draft_rows(payload: HAZIDPayload) -> list[dict[str, Any]]:
    if payload.study_basis.draft_generation_mode == "manual_only":
        return []
    sources = [source for source in _combined_sources(payload) if source.selected_for_drafting]
    if not sources:
        return []
    selected_categories = set(payload.hazard_categories)
    hazard_library = [hazard for hazard in load_hazard_library() if hazard.get("hazard_category_id") in selected_categories]
    rows: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str]] = set()
    for hazard in hazard_library:
        trigger_keywords = [safe_str(keyword).lower() for keyword in hazard.get("trigger_keywords", []) if safe_str(keyword)]
        for source in sources:
            combined_text = f"{source.source_name}\n{source.section_ref}\n{source.evidence_snippet}".lower()
            if not any(keyword in combined_text for keyword in trigger_keywords):
                continue
            area = _match_area(payload.facility_areas, combined_text, as_list_of_strings(hazard.get("area_type_preferences")))
            area_id = area.area_id if area else ""
            dedupe_key = (safe_str(hazard.get("hazard_category_id")), source.source_ref_id, area_id)
            if dedupe_key in seen:
                continue
            seen.add(dedupe_key)
            rows.append(_row_from_hazard_match(payload, hazard, source, row_index=len(rows) + 1))
    return rows


def _enrich_row_sources(row: HazidRow, source_lookup: dict[str, UploadedSourceRef]) -> list[dict[str, Any]]:
    links = []
    for source_ref_id in row.source_reference_ids:
        source = source_lookup.get(source_ref_id)
        if source:
            links.append(
                {
                    "source_ref_id": source.source_ref_id,
                    "source_name": source.source_name,
                    "source_role": source.source_role,
                    "section_ref": source.section_ref,
                    "evidence_snippet": source.evidence_snippet,
                }
            )
        else:
            links.append({"source_ref_id": source_ref_id, "source_name": "", "source_role": "", "section_ref": "", "evidence_snippet": ""})
    return links


def _derived_action_register(rows: list[HazidRow], manual_actions: list[ActionRow]) -> list[dict[str, Any]]:
    derived: list[dict[str, Any]] = []
    for row in rows:
        if row.review_status == "rejected" or not safe_str(row.recommendation):
            continue
        derived.append(
            {
                "action_id": f"ACT-{row.row_id}",
                "hazid_row_id": row.row_id,
                "description": row.recommendation,
                "owner": row.action_owner,
                "discipline": row.action_discipline,
                "due_date": row.action_due_date,
                "status": row.action_status,
                "source_reference_ids": row.source_reference_ids,
            }
        )
    existing_ids = {row["action_id"] for row in derived}
    for action in manual_actions:
        if action.action_id in existing_ids:
            continue
        derived.append(action.model_dump())
    return derived


def _required_follow_up_rows(rows: list[HazidRow]) -> list[dict[str, Any]]:
    counts: dict[str, dict[str, Any]] = {}
    for row in rows:
        if row.review_status == "rejected":
            continue
        for study in row.required_follow_up_studies:
            entry = counts.setdefault(
                study,
                {
                    "study": study,
                    "required_by_rows": 0,
                    "row_ids": [],
                    "hazard_categories": [],
                },
            )
            entry["required_by_rows"] += 1
            entry["row_ids"].append(row.row_id)
            if row.hazard_category not in entry["hazard_categories"]:
                entry["hazard_categories"].append(row.hazard_category)
    return sorted(counts.values(), key=lambda item: item["study"])


def _status_counts(rows: list[HazidRow]) -> dict[str, int]:
    counts = Counter(row.review_status for row in rows if row.review_status)
    return {key: counts.get(key, 0) for key in sorted(VALID_REVIEW_STATUSES)}


def _build_validation_findings(payload: HAZIDPayload, effective_rows: list[HazidRow], source_refs: list[UploadedSourceRef]) -> tuple[list[dict[str, Any]], list[str], list[str]]:
    findings: list[dict[str, Any]] = []
    warnings: list[str] = []
    errors: list[str] = []

    if not safe_str(payload.project_setup.study_title):
        message = "Project setup requires a study title."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "STUDY_TITLE", "message": message})
        errors.append(message)
    if payload.project_setup.report_intent not in VALID_REPORT_INTENTS:
        message = "Project setup report intent must be draft, checked, final, or issued."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "REPORT_INTENT", "message": message})
        errors.append(message)

    study_basis_definition = {row["field_id"]: row for row in load_study_basis_definition()}
    study_basis_dict = payload.study_basis.model_dump()
    for field_id, definition in study_basis_definition.items():
        value = study_basis_dict.get(field_id)
        if definition.get("required") and (value is None or value == "" or value == []):
            message = f"Study basis field {field_id} is required."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "STUDY_BASIS_REQUIRED", "message": message})
            errors.append(message)
    if payload.study_basis.risk_matrix_basis == "project_specific" and not payload.risk_matrix:
        message = "Project-specific risk matrix basis is selected but no matrix override is provided."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "RISK_MATRIX_REQUIRED", "message": message})
        errors.append(message)
    if payload.study_basis.authoritative_output_mode != "saved_reviewed_register_only":
        message = "Only saved_reviewed_register_only is permitted as the authoritative output mode in Milestone 1."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "AUTHORITATIVE_MODE", "message": message})
        errors.append(message)

    if not payload.facility_areas:
        message = "At least one facility area is required."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "FACILITY_AREAS_REQUIRED", "message": message})
        errors.append(message)
    if not payload.operating_modes:
        message = "At least one operating mode is required."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "OPERATING_MODES_REQUIRED", "message": message})
        errors.append(message)
    if payload.study_basis.draft_generation_mode == "structured_source_assist" and not source_refs:
        message = "Structured source-assisted drafting requires uploaded/source references."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "SOURCE_REFERENCES_REQUIRED", "message": message})
        errors.append(message)

    source_ids = set()
    for source in source_refs:
        if source.source_ref_id in source_ids:
            message = f"Source reference {source.source_ref_id} is duplicated."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "DUPLICATE_SOURCE_REF", "message": message})
            errors.append(message)
        source_ids.add(source.source_ref_id)
        if source.source_type not in APPROVED_SOURCE_TYPES:
            message = f"Source {source.source_ref_id} uses unsupported source type {source.source_type}."
            findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "SOURCE_TYPE", "message": message})
            warnings.append(message)

    hazard_lookup = {row["hazard_category_id"]: row for row in load_hazard_library()}
    area_ids = {area.area_id for area in payload.facility_areas}
    mode_ids = {mode.mode_id for mode in payload.operating_modes}
    action_statuses = set(load_action_statuses())
    if not payload.hazard_categories:
        message = "At least one hazard category must be selected."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "HAZARD_CATEGORIES_REQUIRED", "message": message})
        errors.append(message)
    for category_id in payload.hazard_categories:
        if category_id not in hazard_lookup:
            message = f"Hazard category {category_id} is not part of the governed hazard library."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "HAZARD_CATEGORY", "message": message})
            errors.append(message)

    if not effective_rows:
        message = "No HAZID rows are available. Generate or add at least one row before issuing the register."
        findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "NO_HAZID_ROWS", "message": message})
        warnings.append(message)

    likelihood_lookup = _risk_level_lookup(payload.risk_matrix, "likelihood_levels")
    consequence_lookup = _risk_level_lookup(payload.risk_matrix, "consequence_levels")
    non_rejected_row_count = 0
    draft_row_count = 0
    for row in effective_rows:
        if not safe_str(row.row_id):
            message = "Every HAZID row requires a stable row_id."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_ID", "message": message})
            errors.append(message)
        if row.area_id and row.area_id not in area_ids:
            message = f"HAZID row {row.row_id} references unknown area {row.area_id}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_AREA", "message": message})
            errors.append(message)
        if row.operating_mode_id and row.operating_mode_id not in mode_ids:
            message = f"HAZID row {row.row_id} references unknown operating mode {row.operating_mode_id}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_MODE", "message": message})
            errors.append(message)
        if row.hazard_category not in hazard_lookup:
            message = f"HAZID row {row.row_id} uses unsupported hazard category {row.hazard_category}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_CATEGORY", "message": message})
            errors.append(message)
        if not safe_str(row.scenario_statement):
            message = f"HAZID row {row.row_id} requires a scenario statement."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_SCENARIO", "message": message})
            errors.append(message)
        invalid_receptors = [receptor for receptor in row.affected_receptors if receptor not in VALID_RECEPTORS]
        if invalid_receptors:
            message = f"HAZID row {row.row_id} includes unsupported receptors: {', '.join(invalid_receptors)}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_RECEPTORS", "message": message})
            errors.append(message)
        invalid_source_ids = [source_id for source_id in row.source_reference_ids if source_id not in source_ids]
        if invalid_source_ids:
            message = f"HAZID row {row.row_id} references unknown source ids: {', '.join(invalid_source_ids)}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_SOURCE_REFERENCE", "message": message})
            errors.append(message)
        if row.review_status not in VALID_REVIEW_STATUSES:
            message = f"HAZID row {row.row_id} uses unsupported review status {row.review_status}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_REVIEW_STATUS", "message": message})
            errors.append(message)
        if row.provenance_mode not in VALID_PROVENANCE_MODES:
            message = f"HAZID row {row.row_id} uses unsupported provenance mode {row.provenance_mode}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_PROVENANCE", "message": message})
            errors.append(message)
        if row.likelihood_level and row.likelihood_level not in likelihood_lookup:
            message = f"HAZID row {row.row_id} uses unsupported likelihood level {row.likelihood_level}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_LIKELIHOOD", "message": message})
            errors.append(message)
        if row.consequence_level and row.consequence_level not in consequence_lookup:
            message = f"HAZID row {row.row_id} uses unsupported consequence level {row.consequence_level}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_CONSEQUENCE", "message": message})
            errors.append(message)
        if row.action_status and row.action_status not in action_statuses:
            message = f"HAZID row {row.row_id} uses unsupported action status {row.action_status}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROW_ACTION_STATUS", "message": message})
            errors.append(message)
        if row.review_status != "rejected":
            non_rejected_row_count += 1
        if row.review_status == "draft":
            draft_row_count += 1

    if non_rejected_row_count == 0:
        message = "All HAZID rows are rejected or missing; no reviewed register content is available."
        findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "NO_REVIEWED_ROWS", "message": message})
        warnings.append(message)
    if draft_row_count:
        message = f"{draft_row_count} HAZID row(s) remain in draft review status."
        findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "DRAFT_ROWS_REMAIN", "message": message})
        warnings.append(message)

    return findings, warnings, errors


def _overall_status(findings: list[dict[str, Any]]) -> str:
    if any(row["severity"] == "error" for row in findings):
        return "DATA_GAP"
    if any(row["severity"] == "warning" for row in findings):
        return "IMPROVEMENT_REQUIRED"
    return "PASS"


def _project_readiness_status(overall_status: str, rows: list[HazidRow]) -> str:
    if overall_status == "DATA_GAP":
        return "MILESTONE_1_DATA_GAP"
    if overall_status == "IMPROVEMENT_REQUIRED":
        if any(row.review_status == "draft" for row in rows):
            return "MILESTONE_1_PASS_WITH_DRAFT_ROWS"
        return "MILESTONE_1_PASS_WITH_WARNINGS"
    if any(row.review_status == "draft" for row in rows):
        return "MILESTONE_1_PASS_WITH_DRAFT_ROWS"
    return "MILESTONE_1_PASS_REVIEWED_REGISTER"


def _build_reviewed_rows(rows: list[HazidRow], source_lookup: dict[str, UploadedSourceRef], matrix: dict[str, Any]) -> list[dict[str, Any]]:
    reviewed: list[dict[str, Any]] = []
    for row in rows:
        if row.review_status == "rejected":
            continue
        row_dict = row.model_dump()
        row_dict["qualitative_risk_ranking"] = _risk_ranking(matrix, row.likelihood_level, row.consequence_level)
        row_dict["source_references"] = _enrich_row_sources(row, source_lookup)
        reviewed.append(row_dict)
    return reviewed


def _audit_trail(
    payload: HAZIDPayload,
    findings: list[dict[str, Any]],
    generated_rows: list[dict[str, Any]],
    reviewed_rows: list[dict[str, Any]],
    action_register: list[dict[str, Any]],
    required_follow_up_rows: list[dict[str, Any]],
    *,
    actor_name: str,
    readiness_status: str,
    internal_status: str,
    source_refs: list[UploadedSourceRef],
) -> dict[str, Any]:
    return {
        "module_version": MODULE_VERSION,
        "timestamp": now_iso(),
        "actor_name": actor_name,
        "deterministic_authoritative": True,
        "ai_draft_generation_mode": payload.study_basis.draft_generation_mode,
        "authoritative_output_mode": payload.study_basis.authoritative_output_mode,
        "selected_references": payload.selected_references,
        "source_refs_used": [source.model_dump() for source in source_refs],
        "generated_row_ids": [row["row_id"] for row in generated_rows],
        "reviewed_row_ids": [row["row_id"] for row in reviewed_rows],
        "action_ids": [row["action_id"] for row in action_register],
        "required_follow_up_studies": required_follow_up_rows,
        "row_status_counts": _status_counts([HazidRow.model_validate(row) for row in reviewed_rows] if reviewed_rows else []),
        "validation_findings": findings,
        "readiness_status": readiness_status,
        "internal_status": internal_status,
        "study_basis": payload.study_basis.model_dump(),
    }


class HAZIDModule(CalculationModule):
    key = "hazid-hazop-support"
    version = MODULE_VERSION
    title = "HAZID Workshop Register"
    warning = MODULE_WARNING

    def input_schema(self) -> list[dict[str, Any]]:
        defaults = default_payload_dict()
        return [
            {"name": "project_setup", "label": "Project setup", "type": "json", "required": True, "default": defaults["project_setup"]},
            {"name": "study_basis", "label": "Study basis", "type": "json", "required": True, "default": defaults["study_basis"]},
            {"name": "uploaded_source_refs", "label": "Uploaded source references", "type": "json", "required": True, "default": defaults["uploaded_source_refs"]},
            {"name": "facility_areas", "label": "Facility areas", "type": "json", "required": True, "default": defaults["facility_areas"]},
            {"name": "operating_modes", "label": "Operating modes", "type": "json", "required": True, "default": defaults["operating_modes"]},
            {"name": "activities_or_simops", "label": "Activities / SIMOPS", "type": "json", "required": True, "default": defaults["activities_or_simops"]},
            {"name": "hazard_categories", "label": "Hazard categories", "type": "json", "required": True, "default": defaults["hazard_categories"]},
            {"name": "hazid_rows", "label": "HAZID rows", "type": "json", "required": True, "default": defaults["hazid_rows"]},
            {"name": "risk_matrix", "label": "Risk matrix", "type": "json", "required": True, "default": defaults["risk_matrix"]},
            {"name": "action_register", "label": "Action register", "type": "json", "required": True, "default": defaults["action_register"]},
            {"name": "assumptions_and_limitations", "label": "Assumptions and limitations", "type": "json", "required": True, "default": defaults["assumptions_and_limitations"]},
            {"name": "selected_references", "label": "Selected references", "type": "json", "required": True, "default": defaults["selected_references"]},
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            model = HAZIDPayload.model_validate(_normalize_payload(payload))
        except ValidationError as exc:
            messages = []
            for error in exc.errors():
                location = ".".join(str(part) for part in error.get("loc", []))
                messages.append(f"{location}: {error.get('msg')}")
            raise ValueError("; ".join(messages)) from exc
        source_refs = _combined_sources(model)
        generated_rows = [HazidRow.model_validate(row) for row in _generate_draft_rows(model)] if not model.hazid_rows else list(model.hazid_rows)
        findings, _, errors = _build_validation_findings(model, generated_rows, source_refs)
        if errors:
            raise ValueError("; ".join(row["message"] for row in findings if row["severity"] == "error"))
        return model.model_dump(mode="python")

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        validated = HAZIDPayload.model_validate(_normalize_payload(payload))
        source_refs = _combined_sources(validated)
        source_lookup = {source.source_ref_id: source for source in source_refs}
        used_generated_rows = False
        if validated.hazid_rows:
            row_models = list(validated.hazid_rows)
        else:
            row_models = [HazidRow.model_validate(row) for row in _generate_draft_rows(validated)]
            used_generated_rows = bool(row_models)
        findings, warnings, errors = _build_validation_findings(validated, row_models, source_refs)
        internal_status = _overall_status(findings)
        readiness_status = _project_readiness_status(internal_status, row_models)
        reviewed_rows = _build_reviewed_rows(row_models, source_lookup, validated.risk_matrix)
        action_register = _derived_action_register(row_models, validated.action_register)
        required_follow_up_rows = _required_follow_up_rows(row_models)

        risk_counts = Counter(row.get("qualitative_risk_ranking", "Unranked") for row in reviewed_rows)
        module_result = {
            "project_setup": validated.project_setup.model_dump(),
            "study_basis": validated.study_basis.model_dump(),
            "uploaded_source_refs": [source.model_dump() for source in source_refs],
            "facility_areas": [area.model_dump() for area in validated.facility_areas],
            "operating_modes": [mode.model_dump() for mode in validated.operating_modes],
            "activities_or_simops": [activity.model_dump() for activity in validated.activities_or_simops],
            "hazard_categories": list(validated.hazard_categories),
            "drafted_hazid_rows": [row.model_dump() for row in row_models],
            "reviewed_register_rows": reviewed_rows,
            "risk_matrix": validated.risk_matrix,
            "action_register": action_register,
            "validation_findings": findings,
            "required_follow_up_rows": required_follow_up_rows,
            "assumptions_and_limitations": validated.assumptions_and_limitations,
            "selected_references": validated.selected_references,
            "review_approval": {
                "workflow_required": ["Draft", "Checked", "Approved", "Issued"],
                "final_report_allowed_states": ["Approved", "Issued"],
                "deterministic_authoritative": True,
                "ai_draft_status": "draft_assist_only",
                "required_signoff_fields_for_final_issue": ["checked_by", "approved_by"],
                "draft_rows_allowed_in_draft_reports": True,
                "final_issue_requires_no_draft_rows": True,
            },
            "warnings": [
                *warnings,
                "Milestone 1 HAZID outputs are workshop-preparation and register-management outputs only.",
                "Structured source-assisted draft generation is an accelerator and does not replace multidisciplinary workshop review.",
                "This module does not execute HAZOP, quantitative risk, or final engineering adequacy decisions.",
            ],
            "method_lines": METHOD_LINES,
            "limitations": LIMITATIONS,
            "methodology_notes": load_methodology_notes(),
        }
        module_result["audit_trail"] = _audit_trail(
            validated,
            findings,
            [row.model_dump() for row in row_models],
            reviewed_rows,
            action_register,
            required_follow_up_rows,
            actor_name=actor_name,
            readiness_status=readiness_status,
            internal_status=internal_status,
            source_refs=source_refs,
        )
        summary_cards = [
            {"label": "Configuration readiness", "value": readiness_status, "unit": None},
            {"label": "Source references", "value": len(source_refs), "unit": None},
            {"label": "Draft rows", "value": len(row_models), "unit": None},
            {"label": "Reviewed register rows", "value": len(reviewed_rows), "unit": None},
            {"label": "Action rows", "value": len(action_register), "unit": None},
            {"label": "Required follow-up studies", "value": len(required_follow_up_rows), "unit": None},
        ]
        metrics = {
            "configuration_readiness_status": readiness_status,
            "internal_gate_status": internal_status,
            "source_reference_count": len(source_refs),
            "draft_row_count": len(row_models),
            "reviewed_row_count": len(reviewed_rows),
            "action_count": len(action_register),
            "required_follow_up_count": len(required_follow_up_rows),
            "draft_generation_used": used_generated_rows,
            "deterministic_authoritative": True,
        }
        recommendations = {
            "next_step": "Review drafted hazard rows, accept/edit/reject them, and resolve actions before final issue.",
            "draft_rows_remaining": sum(1 for row in row_models if row.review_status == "draft"),
            "highest_risk_rows": sorted(reviewed_rows, key=lambda row: str(row.get("qualitative_risk_ranking")), reverse=True)[:5],
        }
        log_lines = [
            f"Validated study basis with {len(source_refs)} source reference(s).",
            f"Prepared {len(row_models)} HAZID row(s) and {len(action_register)} action row(s).",
            f"Derived {len(required_follow_up_rows)} downstream follow-up study tag(s).",
            "Milestone 1 preserves edited and accepted register rows but does not execute HAZOP or quantitative risk calculations.",
        ]
        result_payload = {
            "warning": self.warning,
            "module_version": self.version,
            "calculation_timestamp": now_iso(),
            "run_by": actor_name,
            "metrics": metrics,
            "recommendations": recommendations,
            "chart": {
                "title": "HAZID qualitative ranking distribution",
                "series": [{"label": key, "value": value} for key, value in sorted(risk_counts.items())],
            },
            "risk_matrix": {
                "title": safe_str(validated.risk_matrix.get("name")) or "HAZID qualitative risk matrix",
                "rows": [row.get("label") for row in validated.risk_matrix.get("likelihood_levels", []) if isinstance(row, dict)],
                "columns": [row.get("label") for row in validated.risk_matrix.get("consequence_levels", []) if isinstance(row, dict)],
                "selected": {"row": 0, "column": 0},
            },
            "module_result": {**module_result, "summary_cards": summary_cards},
            "log": log_lines,
        }
        if used_generated_rows:
            result_payload["persist_input_patch"] = {
                "uploaded_source_refs": [source.model_dump() for source in source_refs],
                "hazid_rows": [row.model_dump() for row in row_models],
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
            "activities_or_simops": module_result.get("activities_or_simops", []),
            "hazard_categories": module_result.get("hazard_categories", []),
            "drafted_hazid_rows": module_result.get("drafted_hazid_rows", []),
            "reviewed_register_rows": module_result.get("reviewed_register_rows", []),
            "risk_matrix": module_result.get("risk_matrix", {}),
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
        }
