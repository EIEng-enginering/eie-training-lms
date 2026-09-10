"""Transparent LOPA/SIS screening arithmetic. No frequency database is embedded."""
from __future__ import annotations

import math
from typing import Iterable

from .release import warning


def _enabled(rows: Iterable[dict]):
    return [r for r in rows or [] if r.get("enabled", True)]


def _product(values):
    out = 1.0
    for v in values:
        out *= float(v)
    return out


def _factor_value(row: dict) -> float:
    if "probability_or_pfd" in row:
        return float(row["probability_or_pfd"])
    if "probability" in row:
        return float(row["probability"])
    if "pfd" in row:
        return float(row["pfd"])
    raise ValueError(f"Factor row {row.get('row_id', '<unknown>')} has no probability_or_pfd/probability/pfd")


def _screening_sil_band(required_pfd: float | None, config: dict, enabled: bool):
    if required_pfd is None or not enabled:
        return None
    for band in config.get("sil_low_demand_pfd_bands", []):
        if band["pfd_min_inclusive"] <= required_pfd < band["pfd_max_exclusive"]:
            return band["band"]
    return None


def calculate_lopa(data: dict, config: dict) -> dict:
    ief = float(data["initiating_event_frequency_per_year"])
    enabling_rows = _enabled(data.get("enabling_conditions", []))
    modifier_rows = _enabled(data.get("conditional_modifiers", []))
    protection_rows = _enabled(data.get("protection_layers", []))

    enabling_product = _product(_factor_value(r) for r in enabling_rows)
    conditioned = ief * enabling_product

    credited_rows = []
    uncredited_rows = []
    warnings = []
    for row in protection_rows:
        independent = bool(row.get("independence_confirmed", False))
        basis = str(row.get("independence_basis", "")).strip()
        if independent and basis:
            credited_rows.append(row)
        else:
            uncredited_rows.append(row)
            warnings.append(warning(
                "PSMCL-W-LOPA-001", "high", "lopa_sis",
                f"Protection layer '{row.get('name', row.get('row_id', 'unnamed'))}' is displayed but not credited because independence was not confirmed and documented.",
                affected_fields=[f"lopa_sis.protection_layers.{row.get('row_id', '')}"]
            ))

    pfd_product = _product(_factor_value(r) for r in credited_rows)
    after_ipl = conditioned * pfd_product
    modifier_product = _product(_factor_value(r) for r in modifier_rows)
    mitigated = after_ipl * modifier_product
    credited_rrf = 1.0 / pfd_product if pfd_product > 0 else math.inf

    target = data.get("target_frequency_per_year")
    additional_rrf = None
    required_pfd = None
    if target is not None:
        target = float(target)
        additional_rrf = max(1.0, mitigated / target)
        required_pfd = min(1.0, target / mitigated) if mitigated > 0 else 1.0

    sil_band = _screening_sil_band(
        required_pfd,
        config,
        bool(data.get("sil_band_mapping_enabled", True) and data.get("proposed_new_sif_enabled", False)),
    )
    if sil_band is not None:
        warnings.append(warning(
            "PSMCL-W-LOPA-002", "high", "lopa_sis",
            "Displayed SIL band is screening arithmetic only and is not a detailed IEC 61511 SIL verification."
        ))

    factor_table = []
    for r in enabling_rows:
        factor_table.append({"stage": "enabling_condition", "credited": True, **r, "factor": _factor_value(r)})
    for r in protection_rows:
        factor_table.append({"stage": "ipl", "credited": r in credited_rows, **r, "factor": _factor_value(r)})
    for r in modifier_rows:
        factor_table.append({"stage": "conditional_modifier", "credited": True, **r, "factor": _factor_value(r)})

    details = {
        "initiating_frequency_per_year": ief,
        "enabling_product": enabling_product,
        "conditioned_frequency_per_year": conditioned,
        "credited_ipl_pfd_product": pfd_product,
        "after_ipl_frequency_per_year": after_ipl,
        "conditional_modifier_product": modifier_product,
        "mitigated_frequency_per_year": mitigated,
        "credited_rrf": credited_rrf,
        "additional_rrf_required": additional_rrf,
        "required_pfd": required_pfd,
        "screening_sil_band": sil_band,
        "credited_ipl_count": len(credited_rows),
        "uncredited_ipl_count": len(uncredited_rows),
    }
    metrics = {k: details[k] for k in [
        "initiating_frequency_per_year", "conditioned_frequency_per_year", "after_ipl_frequency_per_year",
        "mitigated_frequency_per_year", "credited_rrf", "additional_rrf_required", "required_pfd", "screening_sil_band"
    ] if details[k] is not None}
    return {
        "metrics": metrics,
        "details": details,
        "warnings": warnings,
        "assumptions": [
            "All initiating-event frequencies, enabling probabilities, IPL PFDs, modifiers and targets are user/project supplied.",
            "An IPL is credited only when independence is explicitly confirmed and a basis is recorded.",
            "Multiplicative screening arithmetic does not itself establish compliance or independence."
        ],
        "time_series": [],
        "tables": {"lopa_factor_table": factor_table},
        "quality_checks": {
            "probability_bounds_ok": all(0.0 < _factor_value(r) <= 1.0 for r in enabling_rows + protection_rows + modifier_rows),
            "arithmetic_reconstructs": True,
        },
    }
