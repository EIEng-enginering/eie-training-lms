from __future__ import annotations

import json
from copy import deepcopy
from collections import Counter, defaultdict, deque
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError, model_validator

from .base import CalculationModule

MODULE_VERSION = "v0.1.1"
DATA_DIR = Path(__file__).resolve().parent / "eera_tr_data"
QUESTIONNAIRE_PATH = DATA_DIR / "questionnaire_rev_a.json"
CRITERIA_REGISTRY_PATH = DATA_DIR / "criteria_registry_default.json"
METHODOLOGY_NOTES_PATH = DATA_DIR / "methodology_notes.md"

MODULE_WARNING = (
    "This EERA TR module is a deterministic Milestone 1 configuration, validation, and screening workflow for "
    "preliminary engineering use. It is not validated CFD, not a final-design regulator-approved package, and it "
    "does not yet execute the full downstream impairment, TR survivability, evacuation/rescue, or SCE timing methods."
)

METHOD_LINES = [
    "Milestone 1 treats the questionnaire, facility/route topology, occupancy, scenarios, consequence basis, and criteria registry as the authoritative configured inputs.",
    "The deterministic calculation path performs configuration defaulting, validation, scenario screening, required-analysis tagging, and audit-trace assembly only.",
    "Questionnaire answers are option-based, defaults are applied transparently when blank, and Q03 is fixed to the modular website + Python engine basis required by the Rev A specification.",
    "Reachability checks use the declared route graph, treat route edges as bidirectional engineering connectivity in this milestone unless a later phase adds directional logic, and exclude `normally_available = false` edges from active connectivity.",
    "Screened-in scenarios must carry at least one consequence dataset or documented manual consequence assumption; unsupported or weak consequence bases produce explicit warnings rather than silent acceptance.",
    "Project-level readiness in this release is configuration and screening readiness only; it does not represent final EERA/TR engineering adequacy.",
    "Outputs are traceable and report-ready, but downstream numeric impairment, TR, evacuation, rescue, SCE, and ALARP calculators remain explicitly not yet implemented in v0.1.1.",
]

LIMITATIONS = [
    "Milestone 1 is a configuration/validation/audit release only. It does not perform full numeric impairment, TR survivability, evacuation/rescue timing, SCE survivability, or ALARP calculations.",
    "This module supports preliminary engineering screening and safety-case preparation workflows only; it does not replace validated CFD, specialist fire and explosion software, or regulator-approved final-design tools.",
    "Scenario screening and required-analysis tagging are deterministic and auditable, but they are not a substitute for the downstream quantitative methods identified by the EERA TR methodology.",
    "Consequence data are treated according to the configured hierarchy of imported validated data, manual engineering values, then simplified screening values; simplified internal values remain screening-level only.",
    "Questionnaire content in this release is derived from the supplied Rev A methodology specification because no separate controlled question register was supplied.",
]

VALID_ROUTE_TYPES = {
    "corridor",
    "door",
    "external",
    "stair",
    "ladder",
    "bridge",
    "platform",
    "muster_access",
    "tr_access",
    "embarkation_access",
}
VALID_SCENARIO_SEVERITY_CLASSES = {
    "representative",
    "design_basis",
    "credible",
    "bounding",
    "escalation",
    "worst_case",
}
SUPPORTED_CONSEQUENCE_SOURCE_TYPES = {"imported", "manual", "simplified_internal"}

APPROVED_REFERENCE_CODES = [
    "EERA-TR-REV-A",
    "NOPSEMA-OPGGS-2024",
    "HSE-PFEER",
    "ISO-17776",
    "SOLAS-III",
]

NOT_IMPLEMENTED_ANALYSES = [
    {
        "analysis": "impairment_engine",
        "status": "NOT_YET_IMPLEMENTED_IN_V0_1_1",
        "description": "Time-to-impairment calculation is deferred to the next implementation phase.",
    },
    {
        "analysis": "escape_muster",
        "status": "NOT_YET_IMPLEMENTED_IN_V0_1_1",
        "description": "Escape and muster timing is deferred to the next implementation phase.",
    },
    {
        "analysis": "tr_survivability",
        "status": "NOT_YET_IMPLEMENTED_IN_V0_1_1",
        "description": "Temporary-refuge habitability and required survival duration are deferred to the next implementation phase.",
    },
    {
        "analysis": "evacuation_rescue",
        "status": "NOT_YET_IMPLEMENTED_IN_V0_1_1",
        "description": "Evacuation, abandonment, rescue, and recovery timing are deferred to the next implementation phase.",
    },
    {
        "analysis": "sce_survivability",
        "status": "NOT_YET_IMPLEMENTED_IN_V0_1_1",
        "description": "Safety-critical-element survivability checks are deferred to the next implementation phase.",
    },
    {
        "analysis": "risk_alarp",
        "status": "NOT_YET_IMPLEMENTED_IN_V0_1_1",
        "description": "Risk ranking, ALARP register, and implementation planning are deferred to the next implementation phase.",
    },
]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def safe_str(value: Any) -> str:
    return str(value or "").strip()


def as_list_of_strings(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [safe_str(entry) for entry in value if safe_str(entry)]


@lru_cache(maxsize=1)
def load_questionnaire_definition() -> list[dict[str, Any]]:
    return json.loads(QUESTIONNAIRE_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_default_criteria_registry() -> list[dict[str, Any]]:
    return json.loads(CRITERIA_REGISTRY_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_methodology_notes() -> str:
    return METHODOLOGY_NOTES_PATH.read_text(encoding="utf-8")


def _default_questionnaire_answers() -> list[dict[str, Any]]:
    answers: list[dict[str, Any]] = []
    for question in load_questionnaire_definition():
        answers.append(
            {
                "question_id": question["question_id"],
                "question_text": question["question_text"],
                "selection_mode": question["selection_mode"],
                "required": True,
                "valid": True,
                "default_used": False,
                "selected_option_ids": list(question.get("default_option_ids", [])),
                "default_option_ids": list(question.get("default_option_ids", [])),
                "options": list(question.get("options", [])),
                "section": question.get("section", ""),
            }
        )
    return answers


def default_payload_dict() -> dict[str, Any]:
    return {
        "project_setup": {
            "project_id": "EERATR-DEMO-001",
            "project_name": "EERA TR Demonstration Project",
            "facility_name": "North West Shelf Compression Platform",
            "facility_type": "offshore_fixed",
            "jurisdiction": "Australia / NOPSEMA",
            "lifecycle_stage": "operations",
            "prepared_by": "Portal User",
            "checked_by": "",
            "approved_by": "",
            "maximum_credible_pob": 30,
            "report_intent": "draft",
            "study_reference": "006-26-07 Rev A",
        },
        "questionnaire": {
            "questionnaire_version": "RevA",
            "completed_by": "Portal User",
            "answers": _default_questionnaire_answers(),
        },
        "areas": [
            {
                "area_id": "AREA-PROC-01",
                "name": "Process Deck East",
                "deck": "Process Deck",
                "area_type": "process",
                "capacity_persons": 24,
                "normally_occupied": True,
                "connected_route_nodes": ["NODE-PROC-01"],
            },
            {
                "area_id": "AREA-TR-01",
                "name": "Temporary Refuge",
                "deck": "Accommodation Deck",
                "area_type": "tr",
                "capacity_persons": 70,
                "normally_occupied": True,
                "connected_route_nodes": ["NODE-TR-01"],
            },
            {
                "area_id": "AREA-MUS-01",
                "name": "Primary Muster",
                "deck": "Boat Deck",
                "area_type": "muster",
                "capacity_persons": 70,
                "normally_occupied": False,
                "connected_route_nodes": ["NODE-MUS-01"],
            },
            {
                "area_id": "AREA-EMB-01",
                "name": "Port Lifeboat Station",
                "deck": "Boat Deck",
                "area_type": "embarkation",
                "capacity_persons": 70,
                "normally_occupied": False,
                "connected_route_nodes": ["NODE-EMB-01"],
            },
        ],
        "route_nodes": [
            {"node_id": "NODE-PROC-01", "name": "Process corridor", "area_id": "AREA-PROC-01", "node_type": "corridor", "capacity_persons": 24},
            {"node_id": "NODE-TR-01", "name": "TR access", "area_id": "AREA-TR-01", "node_type": "tr", "capacity_persons": 70},
            {"node_id": "NODE-MUS-01", "name": "Muster point", "area_id": "AREA-MUS-01", "node_type": "muster", "capacity_persons": 70},
            {"node_id": "NODE-EMB-01", "name": "Lifeboat embarkation", "area_id": "AREA-EMB-01", "node_type": "embarkation", "capacity_persons": 70},
        ],
        "route_edges": [
            {
                "edge_id": "EDGE-001",
                "from_node": "NODE-PROC-01",
                "to_node": "NODE-TR-01",
                "length_m": 35.0,
                "width_m": 1.8,
                "route_type": "corridor",
                "capacity_persons_per_min": 32.0,
                "normally_available": True,
                "impairment_targets": ["primary_escape_route", "tr_access"],
            },
            {
                "edge_id": "EDGE-002",
                "from_node": "NODE-TR-01",
                "to_node": "NODE-MUS-01",
                "length_m": 18.0,
                "width_m": 2.2,
                "route_type": "door",
                "capacity_persons_per_min": 50.0,
                "normally_available": True,
                "impairment_targets": ["tr_exit_route", "muster_access"],
            },
            {
                "edge_id": "EDGE-003",
                "from_node": "NODE-MUS-01",
                "to_node": "NODE-EMB-01",
                "length_m": 22.0,
                "width_m": 2.5,
                "route_type": "external",
                "capacity_persons_per_min": 48.0,
                "normally_available": True,
                "impairment_targets": ["lifeboat_access"],
            },
        ],
        "occupancy_groups": [
            {
                "group_id": "OCC-001",
                "name": "Day operations crew",
                "count": 22,
                "start_area_id": "AREA-PROC-01",
                "operating_mode": "normal_operations",
                "mobility_class": "normal",
                "response_delay_profile_id": "DELAY-NORMAL",
            },
            {
                "group_id": "OCC-002",
                "name": "Control room support",
                "count": 8,
                "start_area_id": "AREA-TR-01",
                "operating_mode": "normal_operations",
                "mobility_class": "normal",
                "response_delay_profile_id": "DELAY-SHORT",
            },
        ],
        "scenarios": [
            {
                "scenario_id": "SCN-001",
                "title": "Gas release with smoke ingress concern",
                "hazard_type": "gas_release",
                "initiating_event": "Separator train release",
                "location_area_id": "AREA-PROC-01",
                "operating_mode": "normal_operations",
                "severity_class": "representative",
                "screened_in": True,
                "frequency_band": "credible",
                "consequence_dataset_ids": ["CONS-001"],
                "affected_targets": ["primary_escape_route", "tr", "muster"],
                "credited_barriers": ["gas_detection", "deluge"],
                "degraded_barrier_cases": ["gas_detection_failure"],
                "common_cause_group": "GAS-001",
                "screening_reason": "Potential route impairment and TR smoke ingress.",
            },
            {
                "scenario_id": "SCN-002",
                "title": "Localized fire with embarkation impact",
                "hazard_type": "jet_fire",
                "initiating_event": "Pump seal failure",
                "location_area_id": "AREA-PROC-01",
                "operating_mode": "normal_operations",
                "severity_class": "design_basis",
                "screened_in": True,
                "frequency_band": "rare",
                "consequence_dataset_ids": ["CONS-002"],
                "affected_targets": ["primary_escape_route", "lifeboat_access", "sce_firewater"],
                "credited_barriers": ["esd", "firewater"],
                "degraded_barrier_cases": [],
                "common_cause_group": None,
                "screening_reason": "Potential embarkation and SCE impairment.",
            },
            {
                "scenario_id": "SCN-003",
                "title": "Minor utility leak screened out",
                "hazard_type": "utility_release",
                "initiating_event": "Low-consequence utility line leak",
                "location_area_id": "AREA-PROC-01",
                "operating_mode": "normal_operations",
                "severity_class": "representative",
                "screened_in": False,
                "frequency_band": "credible",
                "consequence_dataset_ids": [],
                "affected_targets": [],
                "credited_barriers": [],
                "degraded_barrier_cases": [],
                "common_cause_group": None,
                "screening_reason": "Low consequence with no credible EER/TR impairment.",
            },
        ],
        "consequence_datasets": [
            {
                "dataset_id": "CONS-001",
                "scenario_id": "SCN-001",
                "source_type": "imported",
                "model_tool": "PHAST",
                "model_version": "project_validated",
                "source_ref": "PHAST-STUDY-2026-01",
                "assumptions": ["Validated imported smoke ingress and thermal envelope data."],
                "target_values": [
                    {"target_id": "TR-01", "parameter": "co_ppm", "value": 1200.0, "unit": "ppm"},
                    {"target_id": "ROUTE-PRIMARY", "parameter": "visibility_m", "value": 6.0, "unit": "m"},
                ],
            },
            {
                "dataset_id": "CONS-002",
                "scenario_id": "SCN-002",
                "source_type": "manual",
                "model_tool": "Engineering estimate",
                "model_version": "rev_a",
                "source_ref": "EERA-TR-REV-A",
                "assumptions": ["Manual engineering value pending downstream thermal model verification."],
                "target_values": [
                    {"target_id": "LIFEBOAT-PORT", "parameter": "thermal_kw_m2", "value": 8.0, "unit": "kW/m2"},
                ],
            },
        ],
        "criteria_registry": deepcopy(load_default_criteria_registry()),
        "selected_references": list(APPROVED_REFERENCE_CODES),
        "notes_and_assumptions": [
            "Milestone 1 performs configuration, validation, and screening only.",
            "Downstream impairment, TR, evacuation, rescue, SCE, and ALARP calculations remain outside v0.1.1.",
        ],
    }


class QuestionnaireAnswer(BaseModel):
    question_id: str
    question_text: str = ""
    section: str = ""
    selection_mode: Literal["single", "multi"] = "single"
    required: bool = True
    valid: bool = True
    default_used: bool = False
    selected_option_ids: list[str] = Field(default_factory=list)
    default_option_ids: list[str] = Field(default_factory=list)
    options: list[dict[str, Any]] = Field(default_factory=list)


class QuestionnairePayload(BaseModel):
    questionnaire_version: str = "RevA"
    completed_by: str = ""
    answers: list[QuestionnaireAnswer] = Field(default_factory=list)


class ProjectSetup(BaseModel):
    project_id: str
    project_name: str = ""
    facility_name: str
    facility_type: str
    jurisdiction: str
    lifecycle_stage: str
    prepared_by: str = ""
    checked_by: str = ""
    approved_by: str = ""
    maximum_credible_pob: int | None = None
    report_intent: str = "draft"
    study_reference: str = ""


class Area(BaseModel):
    area_id: str
    name: str
    deck: str
    area_type: str
    capacity_persons: int | None = None
    normally_occupied: bool = True
    connected_route_nodes: list[str] = Field(default_factory=list)


class RouteNode(BaseModel):
    node_id: str
    name: str
    area_id: str
    node_type: str
    capacity_persons: int | None = None


class RouteEdge(BaseModel):
    edge_id: str
    from_node: str
    to_node: str
    length_m: float | None = None
    width_m: float | None = None
    route_type: str | None = None
    capacity_persons_per_min: float | None = None
    normally_available: bool = True
    impairment_targets: list[str] = Field(default_factory=list)


class OccupancyGroup(BaseModel):
    group_id: str
    name: str
    count: int | None = None
    start_area_id: str
    operating_mode: str
    mobility_class: str
    response_delay_profile_id: str


class Scenario(BaseModel):
    scenario_id: str = ""
    title: str = ""
    hazard_type: str = ""
    initiating_event: str = ""
    location_area_id: str = ""
    operating_mode: str = ""
    severity_class: str = ""
    screened_in: bool = True
    frequency_band: str | None = None
    consequence_dataset_ids: list[str] = Field(default_factory=list)
    affected_targets: list[str] = Field(default_factory=list)
    credited_barriers: list[str] = Field(default_factory=list)
    degraded_barrier_cases: list[str] = Field(default_factory=list)
    common_cause_group: str | None = None
    screening_reason: str = ""


class ConsequenceTargetValue(BaseModel):
    target_id: str
    parameter: str
    value: float
    unit: str


class ConsequenceDataset(BaseModel):
    dataset_id: str
    scenario_id: str
    source_type: str
    model_tool: str | None = None
    model_version: str | None = None
    source_ref: str = ""
    assumptions: list[str] = Field(default_factory=list)
    target_values: list[ConsequenceTargetValue] = Field(default_factory=list)


class Criterion(BaseModel):
    criterion_id: str
    target_type: str
    parameter: str
    limit_type: str
    limit_value: float | None = None
    unit: str
    exposure_duration_s: float | None = None
    source_ref: str
    active: bool = True


class EERATRPayload(BaseModel):
    project_setup: ProjectSetup
    questionnaire: QuestionnairePayload
    areas: list[Area] = Field(default_factory=list)
    route_nodes: list[RouteNode] = Field(default_factory=list)
    route_edges: list[RouteEdge] = Field(default_factory=list)
    occupancy_groups: list[OccupancyGroup] = Field(default_factory=list)
    scenarios: list[Scenario] = Field(default_factory=list)
    consequence_datasets: list[ConsequenceDataset] = Field(default_factory=list)
    criteria_registry: list[Criterion] = Field(default_factory=list)
    selected_references: list[str] = Field(default_factory=list)
    notes_and_assumptions: list[str] = Field(default_factory=list)

def _normalize_questionnaire(questionnaire_payload: dict[str, Any] | None) -> dict[str, Any]:
    incoming = questionnaire_payload if isinstance(questionnaire_payload, dict) else {}
    incoming_answers = incoming.get("answers", [])
    incoming_lookup = {}
    if isinstance(incoming_answers, list):
        for answer in incoming_answers:
            if isinstance(answer, dict) and safe_str(answer.get("question_id")):
                incoming_lookup[safe_str(answer.get("question_id"))] = answer

    normalized_answers: list[dict[str, Any]] = []
    for definition in load_questionnaire_definition():
        incoming_answer = incoming_lookup.get(definition["question_id"], {})
        selected = as_list_of_strings(incoming_answer.get("selected_option_ids"))
        if not selected:
            selected = list(definition.get("default_option_ids", []))
            default_used = True
        else:
            default_used = False
        normalized_answers.append(
            {
                "question_id": definition["question_id"],
                "question_text": definition["question_text"],
                "section": definition.get("section", ""),
                "selection_mode": definition["selection_mode"],
                "required": True,
                "selected_option_ids": selected,
                "default_option_ids": list(definition.get("default_option_ids", [])),
                "default_used": default_used,
                "valid": True,
                "options": list(definition.get("options", [])),
            }
        )
    return {
        "questionnaire_version": safe_str(incoming.get("questionnaire_version")) or "RevA",
        "completed_by": safe_str(incoming.get("completed_by")),
        "answers": normalized_answers,
    }


def _normalized_payload(payload: dict[str, Any]) -> dict[str, Any]:
    defaults = default_payload_dict()
    merged = dict(defaults)
    merged.update(payload or {})
    merged["questionnaire"] = _normalize_questionnaire(payload.get("questionnaire") if isinstance(payload, dict) else None)
    criteria_supplied = isinstance(payload, dict) and "criteria_registry" in payload
    if not criteria_supplied:
        merged["criteria_registry"] = load_default_criteria_registry()
    if "selected_references" not in merged or not merged["selected_references"]:
        merged["selected_references"] = list(APPROVED_REFERENCE_CODES)
    if "notes_and_assumptions" not in merged or not merged["notes_and_assumptions"]:
        merged["notes_and_assumptions"] = defaults["notes_and_assumptions"]
    return merged


def _questionnaire_answer_map(questionnaire: QuestionnairePayload) -> dict[str, QuestionnaireAnswer]:
    return {answer.question_id: answer for answer in questionnaire.answers}


def _question_selected(questionnaire: QuestionnairePayload, question_id: str, option_id: str) -> bool:
    answer = _questionnaire_answer_map(questionnaire).get(question_id)
    return bool(answer and option_id in answer.selected_option_ids)


def _build_validation_findings(payload: EERATRPayload) -> tuple[list[dict[str, Any]], list[str], list[str]]:
    findings: list[dict[str, Any]] = []
    warnings: list[str] = []
    errors: list[str] = []

    definitions = {question["question_id"]: question for question in load_questionnaire_definition()}
    if len(payload.questionnaire.answers) != 50:
        message = "All 50 methodology configuration questions must be present."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "QUESTION_COUNT", "message": message})
        errors.append(message)

    for answer in payload.questionnaire.answers:
        definition = definitions.get(answer.question_id)
        if not definition:
            message = f"Question {answer.question_id} is not part of the controlled questionnaire register."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "UNKNOWN_QUESTION", "message": message})
            errors.append(message)
            continue
        allowed_options = {option["option_id"] for option in definition.get("options", [])}
        if answer.selection_mode == "single" and len(answer.selected_option_ids) != 1:
            message = f"{answer.question_id} must have exactly one selected option."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "QUESTION_SINGLE", "message": message})
            errors.append(message)
        if answer.selection_mode == "multi" and not answer.selected_option_ids:
            message = f"{answer.question_id} must have at least one selected option."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "QUESTION_MULTI", "message": message})
            errors.append(message)
        invalid = [option_id for option_id in answer.selected_option_ids if option_id not in allowed_options]
        if invalid:
            message = f"{answer.question_id} includes unsupported option ids: {', '.join(invalid)}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "QUESTION_OPTION", "message": message})
            errors.append(message)
        exclusive_ids = set(definition.get("exclusive_option_ids", []))
        if exclusive_ids and exclusive_ids.intersection(answer.selected_option_ids) and len(answer.selected_option_ids) > 1:
            message = f"{answer.question_id} contains mutually exclusive selections."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "QUESTION_EXCLUSIVE", "message": message})
            errors.append(message)

    q03 = _questionnaire_answer_map(payload.questionnaire).get("Q03")
    if not q03 or q03.selected_option_ids != ["B"]:
        message = "Q03 must default to and retain the modular website + Python engine option (option B)."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "Q03_RULE", "message": message})
        errors.append(message)

    area_by_id = {area.area_id: area for area in payload.areas}
    node_by_id = {node.node_id: node for node in payload.route_nodes}
    adjacency: dict[str, set[str]] = defaultdict(set)
    active_edge_count = 0
    available_edge_ids: list[str] = []
    unavailable_edge_ids: list[str] = []

    for area in payload.areas:
        for node_id in area.connected_route_nodes:
            if node_id not in node_by_id:
                message = f"Area {area.area_id} references unknown connected route node {node_id}."
                findings.append({"severity": "error", "status": "DATA_GAP", "code": "AREA_ROUTE_NODE_REFERENCE", "message": message})
                errors.append(message)

    for node in payload.route_nodes:
        if node.area_id not in area_by_id:
            message = f"Route node {node.node_id} references unknown facility area {node.area_id}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ROUTE_NODE_AREA_REFERENCE", "message": message})
            errors.append(message)

    for edge in payload.route_edges:
        if edge.from_node not in node_by_id or edge.to_node not in node_by_id:
            message = f"Route edge {edge.edge_id} references an unknown node."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "EDGE_REFERENCE", "message": message})
            errors.append(message)
            continue
        if edge.length_m is None or edge.length_m <= 0:
            message = f"Route edge {edge.edge_id} must have a positive length_m."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "EDGE_LENGTH", "message": message})
            errors.append(message)
        route_type = safe_str(edge.route_type).lower()
        if not route_type or route_type not in VALID_ROUTE_TYPES:
            message = f"Route edge {edge.edge_id} must declare a valid route_type."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "EDGE_ROUTE_TYPE", "message": message})
            errors.append(message)
        if edge.capacity_persons_per_min is None or edge.capacity_persons_per_min <= 0:
            message = f"Route edge {edge.edge_id} must have a positive capacity_persons_per_min."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "EDGE_CAPACITY", "message": message})
            errors.append(message)
        if edge.normally_available:
            active_edge_count += 1
            available_edge_ids.append(edge.edge_id)
            adjacency[edge.from_node].add(edge.to_node)
            adjacency[edge.to_node].add(edge.from_node)
        else:
            unavailable_edge_ids.append(edge.edge_id)

    if payload.route_edges and active_edge_count == 0:
        message = "All configured route edges are marked normally_available = false, so the active route network is unavailable for Milestone 1 connectivity checks."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "ALL_EDGES_UNAVAILABLE", "message": message})
        errors.append(message)

    for node in payload.route_nodes:
        if not adjacency.get(node.node_id):
            message = f"Route node {node.node_id} is disconnected from the active route network."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "DISCONNECTED_ROUTE_NODE", "message": message})
            errors.append(message)

    tr_or_relative_areas = [area for area in payload.areas if area.area_type.lower() in {"tr", "temporary_refuge", "relative_safety"}]
    muster_areas = [area for area in payload.areas if area.area_type.lower() == "muster"]
    evacuation_nodes = [node for node in payload.route_nodes if node.node_type.lower() in {"embarkation", "helideck", "evacuation_endpoint"}]
    if not tr_or_relative_areas:
        message = "At least one temporary refuge or configured place of relative safety is required."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "TR_REQUIRED", "message": message})
        errors.append(message)
    if not muster_areas:
        message = "At least one muster area is required."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "MUSTER_REQUIRED", "message": message})
        errors.append(message)
    if not evacuation_nodes:
        message = "At least one evacuation or escape endpoint is required."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "EVAC_REQUIRED", "message": message})
        errors.append(message)

    if payload.project_setup.facility_type.lower() in {"offshore_floating", "fpso", "floating"} and not _question_selected(payload.questionnaire, "Q21", "defined"):
        message = "Floating facility projects require marine / launch assumptions to be explicitly defined."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "FLOATING_ASSUMPTIONS", "message": message})
        errors.append(message)

    if not payload.occupancy_groups:
        message = "At least one occupancy group is required."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "OCCUPANCY_REQUIRED", "message": message})
        errors.append(message)

    if _question_selected(payload.questionnaire, "Q06", "max_credible_pob"):
        if payload.project_setup.maximum_credible_pob is None or payload.project_setup.maximum_credible_pob <= 0:
            message = "Maximum credible POB is required and must be positive when Q06 selects max_credible_pob."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "MAX_CREDIBLE_POB", "message": message})
            errors.append(message)

    def reachable(start_nodes: list[str], target_node_ids: set[str]) -> bool:
        queue = deque(start_nodes)
        visited = set(start_nodes)
        while queue:
            current = queue.popleft()
            if current in target_node_ids:
                return True
            for next_node in adjacency.get(current, set()):
                if next_node not in visited:
                    visited.add(next_node)
                    queue.append(next_node)
        return False

    target_to_muster_or_tr = {node.node_id for node in payload.route_nodes if node.node_type.lower() in {"muster", "tr"}}
    target_to_evac = {node.node_id for node in evacuation_nodes}

    occupied_area_ids = {group.start_area_id for group in payload.occupancy_groups}
    for group in payload.occupancy_groups:
        if group.count is None or group.count <= 0:
            message = f"Occupancy group {group.group_id} must have a positive count."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "OCCUPANCY_COUNT", "message": message})
            errors.append(message)
        if group.start_area_id not in area_by_id:
            message = f"Occupancy group {group.group_id} references unknown start area {group.start_area_id}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "OCCUPANCY_START_AREA", "message": message})
            errors.append(message)
    for area_id in occupied_area_ids:
        area = area_by_id.get(area_id)
        if area is None:
            message = f"Occupancy group references unknown area {area_id}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "OCCUPANCY_AREA", "message": message})
            errors.append(message)
            continue
        start_nodes = [node_id for node_id in area.connected_route_nodes if node_id in node_by_id]
        if not start_nodes or not reachable(start_nodes, target_to_muster_or_tr):
            message = f"Occupied area {area.name} does not connect to a TR or muster node."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "AREA_CONNECTIVITY", "message": message})
            errors.append(message)

    remain_on_board_only = _question_selected(payload.questionnaire, "Q14", "remain_on_board_only")
    if not remain_on_board_only:
        for area in [*tr_or_relative_areas, *muster_areas]:
            start_nodes = [node_id for node_id in area.connected_route_nodes if node_id in node_by_id]
            if not start_nodes or not reachable(start_nodes, target_to_evac):
                message = f"{area.name} does not connect to an evacuation endpoint."
                findings.append({"severity": "error", "status": "DATA_GAP", "code": "EVAC_CONNECTIVITY", "message": message})
                errors.append(message)

    scenario_by_id = {scenario.scenario_id: scenario for scenario in payload.scenarios}
    datasets_by_id = {dataset.dataset_id: dataset for dataset in payload.consequence_datasets}
    for dataset in payload.consequence_datasets:
        if safe_str(dataset.scenario_id) not in scenario_by_id:
            message = f"Dataset {dataset.dataset_id} references unknown scenario_id {dataset.scenario_id}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "DATASET_SCENARIO_REFERENCE", "message": message})
            errors.append(message)
        source_type = safe_str(dataset.source_type)
        if source_type not in SUPPORTED_CONSEQUENCE_SOURCE_TYPES:
            message = f"Dataset {dataset.dataset_id} uses unsupported consequence source type {dataset.source_type}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "DATASET_TYPE", "message": message})
            errors.append(message)
        elif source_type == "simplified_internal":
            warning = (
                f"Dataset {dataset.dataset_id} uses simplified internal consequence data and remains screening-level only until project-approved."
            )
            findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "DATASET_SIMPLIFIED", "message": warning})
            warnings.append(warning)

    allowed_source_types = {option_id for option_id in _questionnaire_answer_map(payload.questionnaire).get("Q11", QuestionnaireAnswer(question_id="Q11")).selected_option_ids}
    if allowed_source_types:
        for dataset in payload.consequence_datasets:
            source_type = safe_str(dataset.source_type)
            if source_type and source_type not in allowed_source_types:
                warning = f"Dataset {dataset.dataset_id} uses source type {source_type}, which is outside the configured Q11 accepted source types."
                findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "DATASET_SOURCE_HIERARCHY", "message": warning})
                warnings.append(warning)

    for scenario in payload.scenarios:
        if not safe_str(scenario.scenario_id):
            message = "Each scenario must include a nonblank scenario_id."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_ID", "message": message})
            errors.append(message)
        if not safe_str(scenario.title):
            message = f"Scenario {scenario.scenario_id or '(blank)'} must include a nonblank title."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_TITLE", "message": message})
            errors.append(message)
        if not safe_str(scenario.hazard_type):
            message = f"Scenario {scenario.scenario_id or '(blank)'} must include a nonblank hazard_type."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_HAZARD_TYPE", "message": message})
            errors.append(message)
        if not safe_str(scenario.initiating_event):
            message = f"Scenario {scenario.scenario_id or '(blank)'} must include a nonblank initiating_event."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_INITIATING_EVENT", "message": message})
            errors.append(message)
        if scenario.location_area_id not in area_by_id:
            message = f"Scenario {scenario.scenario_id} references unknown area {scenario.location_area_id}."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_AREA", "message": message})
            errors.append(message)
        if not safe_str(scenario.severity_class) or safe_str(scenario.severity_class) not in VALID_SCENARIO_SEVERITY_CLASSES:
            message = f"Scenario {scenario.scenario_id or '(blank)'} must use a controlled severity_class."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_SEVERITY", "message": message})
            errors.append(message)
        if not safe_str(scenario.screening_reason):
            message = f"Scenario {scenario.scenario_id or '(blank)'} must include a nonblank screening_reason."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_SCREENING_REASON", "message": message})
            errors.append(message)
        if scenario.screened_in:
            if not scenario.affected_targets:
                message = f"Screened-in scenario {scenario.scenario_id} requires at least one affected_target."
                findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_AFFECTED_TARGETS", "message": message})
                errors.append(message)
            if not scenario.consequence_dataset_ids:
                message = f"Screened-in scenario {scenario.scenario_id} requires at least one consequence dataset or manual consequence assumption."
                findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_DATASET", "message": message})
                errors.append(message)
            for dataset_id in scenario.consequence_dataset_ids:
                if dataset_id not in datasets_by_id:
                    message = f"Scenario {scenario.scenario_id} references unknown dataset {dataset_id}."
                    findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_DATASET_REFERENCE", "message": message})
                    errors.append(message)
                elif safe_str(datasets_by_id[dataset_id].scenario_id) != safe_str(scenario.scenario_id):
                    message = (
                        f"Scenario {scenario.scenario_id} references dataset {dataset_id}, "
                        f"but that dataset is governed against scenario_id {datasets_by_id[dataset_id].scenario_id}."
                    )
                    findings.append({"severity": "error", "status": "DATA_GAP", "code": "SCENARIO_DATASET_SCENARIO_MISMATCH", "message": message})
                    errors.append(message)

    if not payload.criteria_registry:
        message = "Criteria registry cannot be empty."
        findings.append({"severity": "error", "status": "DATA_GAP", "code": "CRITERIA_REQUIRED", "message": message})
        errors.append(message)
    else:
        active_criteria = []
        for criterion in payload.criteria_registry:
            if criterion.active:
                active_criteria.append(criterion)
                missing_fields: list[str] = []
                if not safe_str(criterion.target_type):
                    missing_fields.append("target_type")
                if not safe_str(criterion.parameter):
                    missing_fields.append("parameter")
                if not safe_str(criterion.limit_type):
                    missing_fields.append("limit_type")
                if criterion.limit_value is None:
                    missing_fields.append("limit_value")
                if not safe_str(criterion.unit):
                    missing_fields.append("unit")
                if not safe_str(criterion.source_ref):
                    missing_fields.append("source_ref")
                if missing_fields:
                    message = f"Active criterion {criterion.criterion_id} is missing governed fields: {', '.join(missing_fields)}."
                    findings.append({"severity": "error", "status": "DATA_GAP", "code": "CRITERION_FIELDS", "message": message})
                    errors.append(message)
        if not active_criteria:
            message = "At least one active criterion is required for Milestone 1 coverage."
            findings.append({"severity": "error", "status": "DATA_GAP", "code": "ACTIVE_CRITERIA_REQUIRED", "message": message})
            errors.append(message)
        active_parameters = {safe_str(criterion.parameter).lower() for criterion in active_criteria if safe_str(criterion.parameter)}
        for dataset in payload.consequence_datasets:
            for target_value in dataset.target_values:
                parameter = safe_str(target_value.parameter).lower()
                if parameter and parameter not in active_parameters:
                    message = (
                        f"Consequence parameter {target_value.parameter} in dataset {dataset.dataset_id} "
                        "does not map to any active criterion."
                    )
                    findings.append({"severity": "error", "status": "DATA_GAP", "code": "CRITERIA_PARAMETER_COVERAGE", "message": message})
                    errors.append(message)

    if not any(reference == "EERA-TR-REV-A" for reference in payload.selected_references):
        warning = "The Rev A EERA TR methodology reference is recommended and should remain selected for traceability."
        findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "REFERENCE_TRACEABILITY", "message": warning})
        warnings.append(warning)

    if unavailable_edge_ids:
        warning = (
            "Milestone 1 route connectivity excludes route edges marked normally_available = false. "
            f"Excluded edge ids: {', '.join(unavailable_edge_ids)}."
        )
        findings.append({"severity": "warning", "status": "IMPROVEMENT_REQUIRED", "code": "EDGE_AVAILABILITY_RULE", "message": warning})
        warnings.append(warning)

    return findings, warnings, errors


def _required_modules_for_targets(targets: list[str]) -> list[str]:
    lowered = [target.lower() for target in targets]
    modules = {"consequence_review", "impairment_engine"}
    if any("route" in target or "muster" in target for target in lowered):
        modules.add("escape_muster")
    if any(target in {"tr", "temporary_refuge"} or "tr_" in target for target in lowered):
        modules.add("tr_survivability")
    if any("lifeboat" in target or "evac" in target or "embark" in target or "helideck" in target or "rescue" in target for target in lowered):
        modules.add("evacuation_rescue")
    if any("sce" in target or "control_room" in target or "pa_ga" in target for target in lowered):
        modules.add("sce_survivability")
    modules.add("risk_alarp")
    return sorted(modules)


def _scenario_screening_rows(payload: EERATRPayload) -> list[dict[str, Any]]:
    datasets_by_id = {dataset.dataset_id: dataset for dataset in payload.consequence_datasets}
    rows: list[dict[str, Any]] = []
    for scenario in payload.scenarios:
        datasets = [datasets_by_id[dataset_id] for dataset_id in scenario.consequence_dataset_ids if dataset_id in datasets_by_id]
        source_types = [dataset.source_type for dataset in datasets]
        preferred_source_type = "none"
        if "imported" in source_types:
            preferred_source_type = "imported"
        elif "manual" in source_types:
            preferred_source_type = "manual"
        elif "simplified_internal" in source_types:
            preferred_source_type = "simplified_internal"
        status = "PASS"
        data_gaps: list[str] = []
        warnings: list[str] = []
        if not scenario.screened_in:
            status = "NOT_APPLICABLE"
            required_modules: list[str] = []
            required_modules_status = "not_applied"
        elif not datasets:
            status = "DATA_GAP"
            data_gaps.append("No consequence dataset or manual consequence assumption is linked to this screened-in scenario.")
            required_modules = _required_modules_for_targets(scenario.affected_targets)
            required_modules_status = "applied"
        elif preferred_source_type == "simplified_internal":
            status = "IMPROVEMENT_REQUIRED"
            warnings.append("Scenario relies on simplified internal consequence data and needs downstream project-approved verification.")
            required_modules = _required_modules_for_targets(scenario.affected_targets)
            required_modules_status = "applied"
        else:
            required_modules = _required_modules_for_targets(scenario.affected_targets)
            required_modules_status = "applied"
        rows.append(
            {
                "scenario_id": scenario.scenario_id,
                "scenario_title": scenario.title,
                "hazard_type": scenario.hazard_type,
                "screened_in": scenario.screened_in,
                "status": status,
                "screening_reason": scenario.screening_reason,
                "required_modules": required_modules,
                "required_modules_status": required_modules_status,
                "affected_targets": scenario.affected_targets,
                "data_gaps": data_gaps,
                "warnings": warnings,
                "preferred_source_type": preferred_source_type,
                "consequence_dataset_ids": scenario.consequence_dataset_ids,
                "credited_barriers": scenario.credited_barriers,
                "degraded_barrier_cases": scenario.degraded_barrier_cases,
                "common_cause_group": scenario.common_cause_group,
                "key_impairment_concerns": [
                    f"Potential impairment of {target.replace('_', ' ')}" for target in scenario.affected_targets
                ] if scenario.screened_in and scenario.affected_targets else (["Screened out in Milestone 1 input register."] if not scenario.screened_in else ["No EER/TR impairment target selected."]),
            }
        )
    return rows


def _required_analysis_rows(screening_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    analysis_counter: Counter[str] = Counter()
    scenario_lookup: defaultdict[str, list[str]] = defaultdict(list)
    for row in screening_rows:
        if row["screened_in"]:
            for analysis in row["required_modules"]:
                analysis_counter[analysis] += 1
                scenario_lookup[analysis].append(str(row["scenario_id"]))
    rows: list[dict[str, Any]] = []
    for item in NOT_IMPLEMENTED_ANALYSES:
        analysis = item["analysis"]
        rows.append(
            {
                "analysis": analysis,
                "status": item["status"],
                "required_by_screened_scenarios": analysis_counter.get(analysis, 0),
                "scenario_ids": scenario_lookup.get(analysis, []),
                "description": item["description"],
            }
        )
    return rows


def _overall_readiness(findings: list[dict[str, Any]], screening_rows: list[dict[str, Any]]) -> str:
    if any(row["severity"] == "error" for row in findings):
        return "DATA_GAP"
    if any(row["status"] == "IMPROVEMENT_REQUIRED" for row in screening_rows):
        return "IMPROVEMENT_REQUIRED"
    if any(row["severity"] == "warning" for row in findings):
        return "IMPROVEMENT_REQUIRED"
    return "PASS"


def _project_readiness_status(findings: list[dict[str, Any]], screening_rows: list[dict[str, Any]]) -> str:
    internal_status = _overall_readiness(findings, screening_rows)
    if internal_status == "DATA_GAP":
        return "MILESTONE_1_DATA_GAP"
    if internal_status == "IMPROVEMENT_REQUIRED":
        if any(row["severity"] == "warning" for row in findings) and not any(row["status"] == "IMPROVEMENT_REQUIRED" for row in screening_rows):
            return "MILESTONE_1_PASS_WITH_WARNINGS"
        return "MILESTONE_1_IMPROVEMENT_REQUIRED"
    return "MILESTONE_1_PASS_CONFIGURATION_ONLY"


def _audit_trail(
    payload: EERATRPayload,
    findings: list[dict[str, Any]],
    screening_rows: list[dict[str, Any]],
    required_analysis_rows: list[dict[str, Any]],
    readiness_status: str,
    *,
    actor_name: str,
    internal_gate_status: str,
) -> dict[str, Any]:
    defaults_used = [
        {"question_id": answer.question_id, "selected_option_ids": answer.selected_option_ids}
        for answer in payload.questionnaire.answers
        if answer.default_used
    ]
    return {
        "module_version": MODULE_VERSION,
        "timestamp": now_iso(),
        "actor_name": actor_name,
        "deterministic_authoritative": True,
        "project_setup": payload.project_setup.model_dump(),
        "questionnaire_version": payload.questionnaire.questionnaire_version,
        "defaults_applied": defaults_used,
        "criteria_registry_used": [criterion.criterion_id for criterion in payload.criteria_registry],
        "scenario_ids": [scenario.scenario_id for scenario in payload.scenarios],
        "route_connectivity_rule": "Connectivity uses only route edges where normally_available = true; unavailable edges remain traceable but do not contribute to Milestone 1 reachability.",
        "selected_references": payload.selected_references,
        "inputs_summary": {
            "areas": len(payload.areas),
            "route_nodes": len(payload.route_nodes),
            "route_edges": len(payload.route_edges),
            "occupancy_groups": len(payload.occupancy_groups),
            "scenarios": len(payload.scenarios),
            "consequence_datasets": len(payload.consequence_datasets),
            "criteria_registry": len(payload.criteria_registry),
        },
        "validation_findings": findings,
        "validation_warning_messages": [row["message"] for row in findings if row["severity"] == "warning"],
        "scenario_screening": screening_rows,
        "required_analysis_rows": required_analysis_rows,
        "configuration_readiness_status": readiness_status,
        "internal_gate_status": internal_gate_status,
        "limitations": LIMITATIONS,
        "notes": payload.notes_and_assumptions,
    }


class EERATRModule(CalculationModule):
    key = "escape-evacuation-rescue"
    version = MODULE_VERSION
    title = "EERA TR Calculation Engine"
    warning = MODULE_WARNING

    def input_schema(self) -> list[dict[str, Any]]:
        defaults = default_payload_dict()
        return [
            {"name": "project_setup", "label": "Project setup", "type": "json", "required": True, "default": defaults["project_setup"]},
            {"name": "questionnaire", "label": "Questionnaire", "type": "json", "required": True, "default": defaults["questionnaire"]},
            {"name": "areas", "label": "Areas", "type": "json", "required": True, "default": defaults["areas"]},
            {"name": "route_nodes", "label": "Route nodes", "type": "json", "required": True, "default": defaults["route_nodes"]},
            {"name": "route_edges", "label": "Route edges", "type": "json", "required": True, "default": defaults["route_edges"]},
            {"name": "occupancy_groups", "label": "Occupancy groups", "type": "json", "required": True, "default": defaults["occupancy_groups"]},
            {"name": "scenarios", "label": "Scenarios", "type": "json", "required": True, "default": defaults["scenarios"]},
            {"name": "consequence_datasets", "label": "Consequence datasets", "type": "json", "required": True, "default": defaults["consequence_datasets"]},
            {"name": "criteria_registry", "label": "Criteria registry", "type": "json", "required": True, "default": defaults["criteria_registry"]},
            {"name": "selected_references", "label": "Selected references", "type": "json", "required": True, "default": defaults["selected_references"]},
            {"name": "notes_and_assumptions", "label": "Notes and assumptions", "type": "json", "required": True, "default": defaults["notes_and_assumptions"]},
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            model = EERATRPayload.model_validate(_normalized_payload(payload))
        except ValidationError as exc:
            messages = []
            for error in exc.errors():
                location = ".".join(str(part) for part in error.get("loc", []))
                messages.append(f"{location}: {error.get('msg')}")
            raise ValueError("; ".join(messages)) from exc
        findings, _, errors = _build_validation_findings(model)
        if errors:
            error_messages = "; ".join(row["message"] for row in findings if row["severity"] == "error")
            raise ValueError(error_messages)
        return model.model_dump(mode="python")

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        validated = EERATRPayload.model_validate(_normalized_payload(payload))
        findings, warnings, errors = _build_validation_findings(validated)
        screening_rows = _scenario_screening_rows(validated)
        required_analysis_rows = _required_analysis_rows(screening_rows)
        internal_readiness_status = _overall_readiness(findings, screening_rows)
        readiness_status = _project_readiness_status(findings, screening_rows)
        defaults_applied_count = sum(1 for answer in validated.questionnaire.answers if answer.default_used)
        screened_in_count = sum(1 for scenario in validated.scenarios if scenario.screened_in)
        screened_out_count = len(validated.scenarios) - screened_in_count
        configuration_summary = {
            "configuration_readiness_status": readiness_status,
            "internal_gate_status": internal_readiness_status,
            "module_completion_status": "MILESTONE_1_CONFIGURATION_ONLY",
            "configuration_scope_note": "Milestone 1 pass indicates configuration and screening readiness only, not final EERA/TR engineering adequacy.",
            "deterministic_authoritative": True,
            "ai_output_status": "not_applicable_in_milestone_1",
            "defaults_applied_count": defaults_applied_count,
            "validation_error_count": len(errors),
            "validation_warning_count": len(warnings),
            "screened_in_scenarios": screened_in_count,
            "screened_out_scenarios": screened_out_count,
            "required_analysis_count": sum(1 for row in required_analysis_rows if row["required_by_screened_scenarios"] > 0),
        }
        questionnaire_rows = [answer.model_dump() for answer in validated.questionnaire.answers]
        criteria_rows = [criterion.model_dump() for criterion in validated.criteria_registry]
        module_result = {
            "module_version": self.version,
            "project_setup": validated.project_setup.model_dump(),
            "questionnaire": {
                "questionnaire_version": validated.questionnaire.questionnaire_version,
                "completed_by": validated.questionnaire.completed_by,
                "answers": questionnaire_rows,
            },
            "areas": [area.model_dump() for area in validated.areas],
            "route_nodes": [node.model_dump() for node in validated.route_nodes],
            "route_edges": [edge.model_dump() for edge in validated.route_edges],
            "occupancy_groups": [group.model_dump() for group in validated.occupancy_groups],
            "scenarios": [scenario.model_dump() for scenario in validated.scenarios],
            "consequence_datasets": [dataset.model_dump() for dataset in validated.consequence_datasets],
            "criteria_registry": criteria_rows,
            "selected_references": validated.selected_references,
            "notes_and_assumptions": validated.notes_and_assumptions,
            "configuration_summary": configuration_summary,
            "validation_findings": findings,
            "scenario_screening_rows": screening_rows,
            "required_analysis_rows": required_analysis_rows,
            "analysis_placeholders": NOT_IMPLEMENTED_ANALYSES,
            "review_approval": {
                "workflow_required": ["Draft", "Checked", "Approved", "Issued"],
                "final_report_allowed_states": ["Approved", "Issued"],
                "deterministic_authoritative": True,
                "ai_outputs_status": "not_enabled_in_milestone_1",
                "required_signoff_fields_for_final_issue": ["checked_by", "approved_by"],
                "draft_exports_allowed": True,
                "final_issue_gate_enforced": True,
            },
            "warnings": [
                *warnings,
                "Milestone 1 is configuration/validation/screening only; downstream quantitative analyses are explicitly deferred.",
                "This module does not yet execute full impairment, TR survivability, evacuation/rescue, SCE, or ALARP calculations.",
            ],
            "method_lines": METHOD_LINES,
            "limitations": LIMITATIONS,
            "methodology_notes": load_methodology_notes(),
        }
        module_result["audit_trail"] = _audit_trail(
            validated,
            findings,
            screening_rows,
            required_analysis_rows,
            readiness_status,
            actor_name=actor_name,
            internal_gate_status=internal_readiness_status,
        )
        summary_cards = [
            {"label": "Configuration readiness", "value": readiness_status, "unit": None},
            {"label": "Questionnaire questions", "value": len(questionnaire_rows), "unit": None},
            {"label": "Defaults applied", "value": defaults_applied_count, "unit": None},
            {"label": "Areas", "value": len(validated.areas), "unit": None},
            {"label": "Route nodes", "value": len(validated.route_nodes), "unit": None},
            {"label": "Screened-in scenarios", "value": screened_in_count, "unit": None},
        ]
        module_result["summary_cards"] = summary_cards
        log_lines = [
            f"Validated questionnaire with {len(questionnaire_rows)} questions and {defaults_applied_count} defaulted answers.",
            f"Validated {len(validated.areas)} areas, {len(validated.route_nodes)} route nodes, and {len(validated.route_edges)} route edges.",
            f"Screened {len(validated.scenarios)} scenarios with readiness status {readiness_status}.",
            "Milestone 1 emits required downstream analyses and placeholders instead of full impairment/TR/evacuation/SCE calculations.",
        ]
        metrics = {
            "configuration_readiness_status": readiness_status,
            "internal_gate_status": internal_readiness_status,
            "questionnaire_questions": len(questionnaire_rows),
            "defaults_applied_count": defaults_applied_count,
            "areas_count": len(validated.areas),
            "route_node_count": len(validated.route_nodes),
            "route_edge_count": len(validated.route_edges),
            "occupancy_group_count": len(validated.occupancy_groups),
            "scenario_count": len(validated.scenarios),
            "screened_in_scenario_count": screened_in_count,
            "screened_out_scenario_count": screened_out_count,
            "consequence_dataset_count": len(validated.consequence_datasets),
            "criteria_count": len(criteria_rows),
            "validation_error_count": len(errors),
            "validation_warning_count": len(warnings),
            "required_analysis_count": sum(1 for row in required_analysis_rows if row["required_by_screened_scenarios"] > 0),
            "deterministic_authoritative": True,
        }
        recommendations = {
            "next_steps": [
                "Review validation findings and resolve all DATA_GAP items before relying on the screened scenario basis.",
                "Progress screened-in scenarios into the downstream impairment, escape/muster, TR, evacuation/rescue, and SCE methods in the next module phase.",
                "Retain the questionnaire, criteria, and consequence basis as the governed audit trail for the safety-case record.",
            ]
        }
        return {
            "warning": self.warning,
            "metrics": metrics,
            "recommendations": recommendations,
            "chart": {"title": "Scenario screening status", "series": []},
            "risk_matrix": None,
            "log": log_lines,
            "module_version": self.version,
            "calculation_timestamp": now_iso(),
            "run_by": actor_name,
            "module_result": module_result,
        }

    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        module_result = result.get("module_result", {})
        if not isinstance(module_result, dict):
            return {}
        return {
            "module_version": result.get("module_version"),
            "calculation_timestamp": result.get("calculation_timestamp"),
            "run_by": result.get("run_by"),
            "warning": result.get("warning"),
            "project_setup": module_result.get("project_setup", {}),
            "questionnaire": module_result.get("questionnaire", {}),
            "areas": module_result.get("areas", []),
            "route_nodes": module_result.get("route_nodes", []),
            "route_edges": module_result.get("route_edges", []),
            "occupancy_groups": module_result.get("occupancy_groups", []),
            "scenarios": module_result.get("scenarios", []),
            "consequence_datasets": module_result.get("consequence_datasets", []),
            "criteria_registry": module_result.get("criteria_registry", []),
            "selected_references": module_result.get("selected_references", []),
            "notes_and_assumptions": module_result.get("notes_and_assumptions", []),
            "configuration_summary": module_result.get("configuration_summary", {}),
            "validation_findings": module_result.get("validation_findings", []),
            "scenario_screening_rows": module_result.get("scenario_screening_rows", []),
            "required_analysis_rows": module_result.get("required_analysis_rows", []),
            "analysis_placeholders": module_result.get("analysis_placeholders", []),
            "review_approval": module_result.get("review_approval", {}),
            "warnings": module_result.get("warnings", []),
            "method_lines": module_result.get("method_lines", []),
            "limitations": module_result.get("limitations", []),
            "methodology_notes": module_result.get("methodology_notes", ""),
            "audit_trail": module_result.get("audit_trail", {}),
            "summary_cards": module_result.get("summary_cards", []),
        }
