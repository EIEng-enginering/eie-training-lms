from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from copy import deepcopy
from typing import Any

from .oil_spill_probability_grid import build_probability_grid
from .oil_spill_metocean import (
    MetoceanDataError,
    build_matched_member_plan,
    normalize_matched_metocean_records,
)
from .oil_spill_wind_data import WindDataError, normalize_wind_records
from .oil_spill_wind_rose import build_wind_rose
from .oil_spill_wind_sampling import build_member_plan


PROBABILITY_SUBMODULE_KEY = "matched-metocean-probability-analysis"
PROBABILITY_SCHEMA_VERSION = "matched-metocean-probability-schema-v1"
PROBABILITY_SCIENTIFIC_CONTRACT_VERSION = "matched-metocean-scientific-contract-v0.4.0"
PROBABILITY_DEVELOPMENT_STATUS = "in_development_not_finalised"
PROBABILITY_STATUS_TEXT = (
    "Matched metocean and wind-rose probability analysis is in development and not finalised. "
    "It conditions on the defined spill occurring, preserves matched wind/current records when supplied, "
    "and does not change the deterministic Rev A risk score."
)

DEFAULT_PROBABILITY_CONFIG: dict[str, Any] = {
    "enabled": False,
    "analysis_name": "Wind-rose conditional probability analysis",
    "wind_dataset": {
        "source": "user_inline_local_records",
        "records": [],
        "calm_threshold_m_s": 0.5,
    },
    "matched_metocean_dataset": {
        "source": "user_inline_local_matched_records",
        "records": [],
        "calm_threshold_m_s": 0.5,
        "current_composition_flags": {
            "contains_tidal_current": False,
            "contains_stokes_drift": False,
            "contains_wind_induced_surface_drift": False,
        },
    },
    "wind_rose": {
        "direction_sector_count": 16,
        "speed_bin_edges_m_s": [0.5, 2.0, 4.0, 6.0, 8.0, 10.0],
    },
    "sampling": {
        "method": "exact_weighted_records",
        "target_members": 8,
        "random_seed": 12345,
        "max_members": 50,
    },
    "grid": {
        "cell_size_m": 1000.0,
        "max_cells": 4000,
        "intersection_area_threshold_m2": 0.0,
        "coarsening_requires_approval": True,
    },
    "outputs": {
        "include_member_summaries": True,
        "include_probability_grid": True,
    },
}


def canonical_hash(value: Any) -> str:
    return "sha256:" + hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")).hexdigest()


def merge_probability_config(raw_config: Any) -> dict[str, Any]:
    if raw_config in (None, "", False):
        return {"enabled": False}
    if isinstance(raw_config, str):
        try:
            raw_config = json.loads(raw_config)
        except json.JSONDecodeError as exc:
            raise ValueError("probability_analysis must be valid JSON when supplied as text.") from exc
    if not isinstance(raw_config, dict):
        raise ValueError("probability_analysis must be an object.")
    merged = _deep_merge(DEFAULT_PROBABILITY_CONFIG, raw_config)
    merged["enabled"] = _as_bool(merged.get("enabled", False), "probability_analysis.enabled")
    if not merged["enabled"]:
        return {"enabled": False}
    dataset = merged.get("wind_dataset")
    if not isinstance(dataset, dict):
        raise ValueError("probability_analysis.wind_dataset must be an object.")
    matched_dataset = _matched_dataset_config(merged)
    if matched_dataset is not None:
        merged["matched_metocean_dataset"] = matched_dataset
    if "wind_records" in merged and not dataset.get("records"):
        dataset["records"] = merged["wind_records"]
    if not dataset.get("records") and not (matched_dataset and matched_dataset.get("records")):
        raise ValueError("probability_analysis.wind_dataset.records or matched_metocean_dataset.records is required when probability analysis is enabled.")
    merged["wind_dataset"] = dataset
    sampling = merged.get("sampling")
    if not isinstance(sampling, dict):
        raise ValueError("probability_analysis.sampling must be an object.")
    sampling["target_members"] = _as_int(sampling.get("target_members", 8), "probability_analysis.sampling.target_members", minimum=1)
    sampling["max_members"] = _as_int(sampling.get("max_members", 50), "probability_analysis.sampling.max_members", minimum=1)
    sampling["random_seed"] = _as_int(sampling.get("random_seed", 12345), "probability_analysis.sampling.random_seed")
    sampling["method"] = str(sampling.get("method") or "exact_weighted_records")
    merged["sampling"] = sampling
    wind_rose = merged.get("wind_rose")
    if not isinstance(wind_rose, dict):
        raise ValueError("probability_analysis.wind_rose must be an object.")
    wind_rose["direction_sector_count"] = _as_int(wind_rose.get("direction_sector_count", 16), "probability_analysis.wind_rose.direction_sector_count", minimum=1)
    wind_rose["speed_bin_edges_m_s"] = [float(edge) for edge in wind_rose.get("speed_bin_edges_m_s", DEFAULT_PROBABILITY_CONFIG["wind_rose"]["speed_bin_edges_m_s"])]
    merged["wind_rose"] = wind_rose
    grid = merged.get("grid")
    if not isinstance(grid, dict):
        raise ValueError("probability_analysis.grid must be an object.")
    grid["cell_size_m"] = _as_float(grid.get("cell_size_m", 1000.0), "probability_analysis.grid.cell_size_m", minimum=1.0)
    grid["max_cells"] = _as_int(grid.get("max_cells", 4000), "probability_analysis.grid.max_cells", minimum=100)
    grid["intersection_area_threshold_m2"] = _as_float(grid.get("intersection_area_threshold_m2", 0.0), "probability_analysis.grid.intersection_area_threshold_m2", minimum=0.0)
    grid["coarsening_requires_approval"] = _as_bool(grid.get("coarsening_requires_approval", True), "probability_analysis.grid.coarsening_requires_approval")
    merged["grid"] = grid
    return merged


def run_wind_rose_probability_analysis(*, module: Any, base_validated: dict[str, Any], actor_name: str) -> dict[str, Any]:
    config = merge_probability_config(base_validated.get("probability_analysis"))
    if not config.get("enabled"):
        return {"enabled": False}

    matched_dataset_config = _matched_dataset_config(config)
    matched_mode = bool(matched_dataset_config and matched_dataset_config.get("records"))
    if matched_mode:
        assert matched_dataset_config is not None
        calm_threshold = float(matched_dataset_config.get("calm_threshold_m_s", config["wind_dataset"].get("calm_threshold_m_s", 0.5)))
        _reject_metocean_double_counting(base_validated, matched_dataset_config)
        try:
            matched_records, metocean_quality = normalize_matched_metocean_records(matched_dataset_config.get("records"), calm_threshold_m_s=calm_threshold)
            records, data_quality = normalize_wind_records(_wind_rows_from_matched_records(matched_records), calm_threshold_m_s=calm_threshold)
        except (MetoceanDataError, WindDataError) as exc:
            raise ValueError(f"Matched metocean probability dataset is invalid: {exc}") from exc
        member_plan = build_matched_member_plan(
            matched_records,
            target_members=int(config["sampling"]["target_members"]),
            random_seed=int(config["sampling"]["random_seed"]),
            max_members=int(config["sampling"]["max_members"]),
            method=str(config["sampling"].get("method") or "exact_matched_records"),
        )
    else:
        dataset_config = config["wind_dataset"]
        calm_threshold = float(dataset_config.get("calm_threshold_m_s", 0.5))
        try:
            records, data_quality = normalize_wind_records(dataset_config.get("records"), calm_threshold_m_s=calm_threshold)
        except WindDataError as exc:
            raise ValueError(f"Wind probability dataset is invalid: {exc}") from exc
        metocean_quality = {
            "mode": "wind_only_fixed_current",
            "current_pairing": "fixed_current_from_base_case",
            "dataset_hash": None,
        }
        member_plan = build_member_plan(
            records,
            target_members=int(config["sampling"]["target_members"]),
            random_seed=int(config["sampling"]["random_seed"]),
            max_members=int(config["sampling"]["max_members"]),
            method=str(config["sampling"].get("method") or "exact_weighted_records"),
        )

    wind_rose = build_wind_rose(
        records,
        direction_sector_count=int(config["wind_rose"]["direction_sector_count"]),
        speed_bin_edges_m_s=list(config["wind_rose"]["speed_bin_edges_m_s"]),
        calm_threshold_m_s=calm_threshold,
    )
    deterministic_identity = {
        "scientific_contract_version": PROBABILITY_SCIENTIFIC_CONTRACT_VERSION,
        "canonical_fixed_inputs_hash": _canonical_fixed_inputs_hash(base_validated),
        "core_source_identity": _probability_core_source_identity(),
        "uncertainty_scope": "matched_wind_current" if matched_mode else "wind_only_fixed_current",
    }
    member_tracks: list[dict[str, Any]] = []
    member_summaries: list[dict[str, Any]] = []
    shoreline_contact_probability = 0.0
    physical_shoreline_contact_probability = 0.0
    receptor_probability_by_id: dict[str, dict[str, Any]] = {}
    scalar_values: dict[str, list[tuple[float, float]]] = {"final_surface_mass_kg": [], "stranded_mass_kg": []}

    for member in member_plan["members"]:
        member_validated = deepcopy(base_validated)
        member_validated["probability_analysis"] = {"enabled": False}
        member_validated["wind_speed_m_s"] = float(member["wind_speed_m_s"])
        member_validated["wind_direction_deg"] = 0.0 if member.get("wind_direction_from_deg") is None else float(member["wind_direction_from_deg"])
        member_validated["wind_direction_convention"] = "meteorological_from"
        if matched_mode:
            member_validated["surface_current_speed_m_s"] = float(member["surface_current_speed_m_s"])
            member_validated["surface_current_direction_deg"] = float(member["surface_current_direction_deg"])
            member_validated["current_direction_convention"] = "oceanographic_to"
            if member.get("current_composition") == "residual_plus_record_tide":
                member_validated["tidal_current_enabled"] = False
        member_validated["random_seed"] = int(base_validated.get("random_seed") or 0)
        member_result = module._execute_deterministic_validated(member_validated, actor_name=actor_name)
        metrics = member_result.get("metrics", {})
        module_result = member_result.get("module_result", {})
        weight = float(member["weight"])
        if metrics.get("possible_shoreline_contact") or metrics.get("shoreline_contact"):
            shoreline_contact_probability += weight
        if metrics.get("physical_shoreline_contact"):
            physical_shoreline_contact_probability += weight
        for receptor in module_result.get("receptor_results", []) if isinstance(module_result.get("receptor_results"), list) else []:
            if not isinstance(receptor, dict):
                continue
            receptor_id = str(receptor.get("feature_id") or receptor.get("name") or "receptor")
            receptor_row = receptor_probability_by_id.setdefault(
                receptor_id,
                {
                    "receptor_id": receptor_id,
                    "name": receptor.get("name"),
                    "physical_contact_probability": 0.0,
                    "possible_contact_probability": 0.0,
                    "buffer_entry_probability": 0.0,
                    "contact_probability": 0.0,
                    "hit_count": 0,
                },
            )
            if receptor.get("geometric_contact_flag") or receptor.get("contact_flag"):
                receptor_row["physical_contact_probability"] += weight
                receptor_row["contact_probability"] += weight
                receptor_row["hit_count"] += 1
            if receptor.get("possible_contact_flag") or receptor.get("contact_flag") or receptor.get("geometric_contact_flag"):
                receptor_row["possible_contact_probability"] += weight
            if receptor.get("within_buffer_flag"):
                receptor_row["buffer_entry_probability"] += weight
        for scalar_name in scalar_values:
            scalar_values[scalar_name].append((float(metrics.get(scalar_name) or 0.0), weight))
        member_tracks.append(
            {
                "member_id": member["member_id"],
                "weight": weight,
                "time_series": module_result.get("time_series", []),
                "footprint_steps": module_result.get("probability_geometry_steps", []),
            }
        )
        member_summaries.append(
            {
                "member_id": member["member_id"],
                "weight": weight,
                "wind_speed_m_s": member["wind_speed_m_s"],
                "wind_direction_from_deg": member["wind_direction_from_deg"],
                "is_calm": member.get("is_calm"),
                "observed_wind_speed_m_s": member.get("observed_wind_speed_m_s"),
                "observed_wind_direction_from_deg": member.get("observed_wind_direction_from_deg"),
                "source_timestamp": member["source_timestamp"],
                "source_record_index": member.get("source_record_index"),
                "source_record_id": member.get("source_record_id"),
                "surface_current_speed_m_s": member.get("surface_current_speed_m_s", base_validated.get("surface_current_speed_m_s")),
                "surface_current_direction_deg": member.get("surface_current_direction_deg", base_validated.get("surface_current_direction_deg")),
                "current_composition": member.get("current_composition", "fixed_current_from_base_case"),
                "residual_current_u_m_s": member.get("residual_current_u_m_s"),
                "residual_current_v_m_s": member.get("residual_current_v_m_s"),
                "tide_u_m_s": member.get("tide_u_m_s"),
                "tide_v_m_s": member.get("tide_v_m_s"),
                "forcing_hash": member.get("forcing_hash"),
                "final_surface_mass_kg": metrics.get("final_surface_mass_kg"),
                "stranded_mass_kg": metrics.get("stranded_mass_kg"),
                "possible_shoreline_contact": bool(metrics.get("possible_shoreline_contact") or metrics.get("shoreline_contact")),
                "physical_shoreline_contact": bool(metrics.get("physical_shoreline_contact")),
                "risk_category": metrics.get("risk_category"),
            }
        )

    probability_grid = build_probability_grid(
        member_tracks,
        cell_size_m=float(config["grid"]["cell_size_m"]),
        max_cells=int(config["grid"]["max_cells"]),
        intersection_area_threshold_m2=float(config["grid"].get("intersection_area_threshold_m2", 0.0)),
        allow_coarsening=not bool(config["grid"].get("coarsening_requires_approval", True)),
        projection_metadata=module_result.get("projection", {}),
    )
    scalar_distributions = {
        name: {
            "p05": _weighted_quantile(values, 0.05),
            "p50": _weighted_quantile(values, 0.5),
            "p95": _weighted_quantile(values, 0.95),
        }
        for name, values in scalar_values.items()
    }
    receptor_rows = []
    for receptor_id, row in sorted(receptor_probability_by_id.items()):
        receptor_rows.append(
            {
                **row,
                "physical_contact_probability": _bounded_probability(row["physical_contact_probability"]),
                "possible_contact_probability": _bounded_probability(row["possible_contact_probability"]),
                "buffer_entry_probability": _bounded_probability(row["buffer_entry_probability"]),
                "contact_probability": _bounded_probability(row["contact_probability"]),
            }
        )
    result = {
        "enabled": True,
        "submodule_key": PROBABILITY_SUBMODULE_KEY,
        "schema_version": PROBABILITY_SCHEMA_VERSION,
        "scientific_contract_version": PROBABILITY_SCIENTIFIC_CONTRACT_VERSION,
        "development_status": PROBABILITY_DEVELOPMENT_STATUS,
        "status_text": PROBABILITY_STATUS_TEXT,
        "analysis_name": str(config.get("analysis_name") or DEFAULT_PROBABILITY_CONFIG["analysis_name"]),
        "interpretation": (
            "Conditional climatological result: probabilities are conditional on the defined spill occurring and on the supplied local matched metocean dataset."
            if matched_mode
            else "Conditional climatological result: probabilities are conditional on the defined spill occurring and on the supplied local wind dataset; current is fixed from the base case."
        ),
        "uncertainty_scope": "matched_wind_current" if matched_mode else "wind_only_fixed_current",
        "config": config,
        "deterministic_identity": deterministic_identity,
        "wind_dataset": data_quality,
        "metocean_dataset": metocean_quality,
        "wind_rose": wind_rose,
        "ensemble": {
            "sampling_method": member_plan["sampling_method"],
            "requested_members": member_plan["requested_members"],
            "completed_members": member_plan["completed_members"],
            "total_weight": member_plan["total_weight"],
            "member_plan_hash": member_plan["member_plan_hash"],
            "convergence_status": "not_formally_assessed_development_run",
            "effective_sample_size": _effective_sample_size([float(member["weight"]) for member in member_plan["members"]]),
            "current_treatment": "matched_current_per_member" if matched_mode else "fixed_current_from_base_case",
            "wind_current_pairing": member_plan.get("wind_current_pairing", "wind_only"),
        },
        "member_plan": member_plan,
        "member_summaries": member_summaries if bool(config.get("outputs", {}).get("include_member_summaries", True)) else [],
        "probability_grid": probability_grid if bool(config.get("outputs", {}).get("include_probability_grid", True)) else {},
        "shoreline_probability": {
            "physical_contact_probability": round(min(max(physical_shoreline_contact_probability, 0.0), 1.0), 12),
            "possible_contact_probability": round(min(max(shoreline_contact_probability, 0.0), 1.0), 12),
        },
        "receptor_probability": receptor_rows,
        "scalar_distributions": scalar_distributions,
        "limitations": [
            "Probability results are conditional on the spill occurring and on the supplied local wind dataset.",
            "Matched-record mode changes wind and current together from the same supplied UTC record; wind-only mode keeps current fixed from the base case.",
            "This development implementation samples constant records per member; it does not yet build time-varying storm or matched historical sequences.",
            "Physical slick and possible-contact envelope probabilities are reported separately.",
            "The deterministic Rev A risk score is not replaced by this probability analysis.",
        ],
    }
    result["component_hashes"] = {
            "probability_config": canonical_hash(config),
            "deterministic_identity": canonical_hash(deterministic_identity),
            "wind_dataset": data_quality["dataset_hash"],
        "metocean_dataset": metocean_quality.get("dataset_hash"),
        "wind_rose": wind_rose["wind_rose_hash"],
        "member_plan": member_plan["member_plan_hash"],
        "probability_grid": probability_grid.get("grid_hash"),
        "member_summaries": canonical_hash(member_summaries),
    }
    result["probability_result_hash"] = canonical_hash({key: value for key, value in result.items() if key != "probability_result_hash"})
    return result


def _canonical_fixed_inputs_hash(base_validated: dict[str, Any]) -> str:
    fixed_inputs = deepcopy(base_validated)
    fixed_inputs["probability_analysis"] = {"enabled": False}
    return canonical_hash(fixed_inputs)


def _probability_core_source_identity() -> dict[str, str]:
    files = [
        Path(__file__),
        Path(__file__).with_name("oil_spill_dispersion.py"),
        Path(__file__).with_name("oil_spill_risk_config.json"),
        Path(__file__).with_name("oil_spill_probability_contract.json"),
        Path(__file__).with_name("oil_spill_wind_data.py"),
        Path(__file__).with_name("oil_spill_wind_rose.py"),
        Path(__file__).with_name("oil_spill_wind_sampling.py"),
        Path(__file__).with_name("oil_spill_metocean.py"),
        Path(__file__).with_name("oil_spill_metocean_contract.json"),
        Path(__file__).with_name("oil_spill_probability_grid.py"),
    ]
    identity: dict[str, str] = {}
    for file_path in files:
        try:
            identity[file_path.name] = hashlib.sha256(file_path.read_bytes()).hexdigest()
        except OSError:
            identity[file_path.name] = "unavailable"
    return identity


def _effective_sample_size(weights: list[float]) -> float:
    total = sum(weights)
    square_sum = sum(weight * weight for weight in weights)
    if total <= 0.0 or square_sum <= 0.0:
        return 0.0
    return round((total * total) / square_sum, 6)


def _bounded_probability(value: Any) -> float:
    parsed = float(value or 0.0)
    if parsed < -1.0e-12 or parsed > 1.0 + 1.0e-12:
        raise ValueError("Probability aggregation produced a value outside [0, 1].")
    return round(min(max(parsed, 0.0), 1.0), 12)


def _deep_merge(default: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    merged = deepcopy(default)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], value)
        else:
            merged[key] = deepcopy(value)
    return merged


def _as_bool(value: Any, name: str) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in {"true", "1", "yes", "on"}:
            return True
        if lowered in {"false", "0", "no", "off", ""}:
            return False
    raise ValueError(f"{name} must be true or false.")


def _as_int(value: Any, name: str, *, minimum: int | None = None) -> int:
    try:
        parsed_float = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} must be an integer.") from exc
    if not math.isfinite(parsed_float) or abs(parsed_float - round(parsed_float)) > 1.0e-9:
        raise ValueError(f"{name} must be an integer.")
    parsed = int(round(parsed_float))
    if minimum is not None and parsed < minimum:
        raise ValueError(f"{name} must be >= {minimum}.")
    return parsed


def _as_float(value: Any, name: str, *, minimum: float | None = None) -> float:
    try:
        parsed = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} must be numeric.") from exc
    if not math.isfinite(parsed):
        raise ValueError(f"{name} must be finite.")
    if minimum is not None and parsed < minimum:
        raise ValueError(f"{name} must be >= {minimum}.")
    return parsed


def _weighted_quantile(values: list[tuple[float, float]], quantile: float) -> float | None:
    if not values:
        return None
    clean = sorted((float(value), max(0.0, float(weight))) for value, weight in values)
    total = sum(weight for _, weight in clean)
    if total <= 0.0:
        return None
    threshold = total * quantile
    cumulative = 0.0
    for value, weight in clean:
        cumulative += weight
        if cumulative >= threshold:
            return round(value, 6)
    return round(clean[-1][0], 6)


def _matched_dataset_config(config: dict[str, Any]) -> dict[str, Any] | None:
    for key in ("matched_metocean_dataset", "metocean_dataset", "matched_records"):
        value = config.get(key)
        if isinstance(value, dict):
            return value
        if isinstance(value, list):
            return {"records": value}
    return None


def _wind_rows_from_matched_records(records: list[Any]) -> list[dict[str, Any]]:
    rows = []
    for record in records:
        rows.append(
            {
                "timestamp": record.timestamp,
                "speed_m_s": record.observed_wind_speed_m_s,
                "direction_from_deg": record.observed_wind_direction_from_deg,
                "weight": record.weight,
            }
        )
    return rows


def _reject_metocean_double_counting(base_validated: dict[str, Any], dataset_config: dict[str, Any]) -> None:
    flags = dataset_config.get("current_composition_flags") if isinstance(dataset_config.get("current_composition_flags"), dict) else {}
    contains_tidal_current = bool(flags.get("contains_tidal_current"))
    contains_stokes_drift = bool(flags.get("contains_stokes_drift"))
    contains_wind_induced_surface_drift = bool(flags.get("contains_wind_induced_surface_drift"))
    records = dataset_config.get("records") if isinstance(dataset_config.get("records"), list) else []
    record_supplies_tide = any(isinstance(row, dict) and any(row.get(key) not in (None, "", 0, 0.0) for key in ("tide_u_m_s", "tide_v_m_s", "tide_height_m")) for row in records)
    if contains_tidal_current and (record_supplies_tide or bool(base_validated.get("tidal_current_enabled"))):
        raise ValueError("Matched metocean dataset already contains tidal current; do not add a separate tide component.")
    if contains_stokes_drift and bool(dataset_config.get("stokes_drift_enabled")):
        raise ValueError("Matched metocean dataset already contains Stokes drift; do not add a separate Stokes component.")
    if contains_wind_induced_surface_drift and float(base_validated.get("wind_drift_factor") or 0.0) > 0.0:
        raise ValueError("Matched metocean current already contains wind-induced surface drift; do not also apply oil wind drift.")
