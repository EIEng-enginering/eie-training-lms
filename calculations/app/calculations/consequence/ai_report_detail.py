"""AI-report consequence detail extraction.

This module does not calculate consequence physics. It packages deterministic
results already produced by registered EIE calculation engines so a QRA run
retains enough information for a later AI-facing engineering dossier.

Design rules:
* never reconstruct a physical result from a headline radius when detailed
  deterministic output already exists;
* preserve the raw engine result as the ultimate traceability record;
* expose normalized report-oriented sections for the fields the current
  engines actually produce;
* preserve unknown/new consequence modes without inventing missing fields.
"""

from __future__ import annotations

from copy import deepcopy
from typing import Any

REPORT_DETAIL_SCHEMA_VERSION = "qra-ai-consequence-detail.v3"


def _record(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _copy(value: Any) -> Any:
    """Deep-copy JSON-like engine output so callers cannot mutate it."""
    return deepcopy(value)


def _present(record: dict[str, Any]) -> dict[str, Any]:
    """Drop only values that are truly absent; retain zero/False/empty lists."""
    return {key: value for key, value in record.items() if value is not None}


def _engine_envelope(raw: dict[str, Any]) -> dict[str, Any]:
    """Keep top-level engine metadata once, without duplicating module_result.

    Some legacy module envelopes mirror large structures (notably jet-fire
    ``visualisation``) at both the top level and inside ``module_result``.
    Drop byte-for-byte/equality duplicates here; all unique envelope fields
    remain available.
    """
    module = _record(raw.get("module_result"))
    output: dict[str, Any] = {}
    for key, value in raw.items():
        if key == "module_result":
            continue
        if key in module and module.get(key) == value:
            continue
        output[key] = _copy(value)
    return output


def _without_dense_flux_grids(value: Any) -> Any:
    """Retain jet-fire contour geometry while dropping duplicate dense grids.

    QRA reporting needs exact contour polylines, flame geometry and thresholds;
    it does not need to persist every underlying raster cell for every leak row.
    Standalone jet-fire runs remain unchanged and still expose their full grids.
    """
    if isinstance(value, dict):
        return {
            key: _without_dense_flux_grids(item)
            for key, item in value.items()
            if key != "flux_grid_kw_m2"
        }
    if isinstance(value, list):
        return [_without_dense_flux_grids(item) for item in value]
    return _copy(value)


def _compact_dispersion_spatial_data(value: Any) -> dict[str, Any]:
    """Keep the selected deterministic 2-D concentration grid once.

    ``weather_overlay_grids`` duplicates several complete grids inside each QRA
    leak row. The QRA row already identifies one weather case, so those overlay
    rasters are summarized by name while the selected-case grid, axes, contour
    levels, release point and extent are retained exactly for reporting.
    """
    spatial = _record(value)
    if not spatial:
        return {}
    compact = _copy(spatial)
    contour_grids = _record(compact.get("contour_grids"))
    overlays = _record(contour_grids.get("weather_overlay_grids"))
    if overlays:
        contour_grids["weather_overlay_case_names"] = list(overlays.keys())
        contour_grids.pop("weather_overlay_grids", None)
    compact["contour_grids"] = contour_grids
    return compact


def _supplemental_fields(record: dict[str, Any], represented: set[str]) -> dict[str, Any]:
    """Retain fields not already normalized into report sections.

    This preserves information without storing a second copy of large grids and
    contour structures that already live in dedicated normalized sections.
    """
    return _copy({key: value for key, value in record.items() if key not in represented})


def build_source_term_report_detail(source_term: dict[str, Any]) -> dict[str, Any]:
    """Return the complete already-computed source-term record for reporting.

    ``screening_kernels.estimate_source_term`` may also retain a
    ``source_model_detail`` record (Rev B installer addition). When present it
    contains the authoritative release-flow engine result for gas releases or
    the explicit direct liquid-discharge calculation basis for the legacy
    liquid branch. No values are recomputed here.
    """
    source_model_detail = _record(source_term.get("source_model_detail"))
    values = _copy({key: value for key, value in source_term.items() if key != "source_model_detail"})
    return {
        "schema_version": REPORT_DETAIL_SCHEMA_VERSION,
        "kind": "source_term",
        "deterministic": True,
        "method_identity": "consequence.screening_kernels.estimate_source_term",
        "values": values,
        "source_model_detail": _copy(source_model_detail),
        "reporting_note": (
            "These values were produced by the QRA source-term path. Treat them as stored "
            "deterministic results. If source_model_detail is present, use it for the underlying "
            "release-model methodology and intermediate outputs; never recreate the release calculation."
        ),
    }


def _jet_fire_detail(kernel_result: dict[str, Any]) -> dict[str, Any]:
    raw = _record(kernel_result.get("raw_result"))
    module = _record(raw.get("module_result"))
    visualisation = _record(module.get("visualisation", raw.get("visualisation", {})))
    return {
        "schema_version": REPORT_DETAIL_SCHEMA_VERSION,
        "kind": "jet_fire",
        "deterministic": True,
        "headline": {
            "radius_m": kernel_result.get("radius_m"),
            "max_selected_radiation_kw_m2": kernel_result.get("max_selected_radiation_kw_m2"),
        },
        "module_identity": {
            "module_key": "jet-fire-radiation",
            "module_version": raw.get("module_version"),
            "calculation_timestamp": raw.get("calculation_timestamp"),
            "run_by": raw.get("run_by"),
            "model_status": module.get("model_status"),
        },
        "inputs": _copy(module.get("input_summary_table", [])),
        "inputs_used": _copy(module.get("inputs_used", {})),
        "fuel_properties": _copy(module.get("fuel_properties_table", [])),
        "release_results": _copy(module.get("release_results", {})),
        "flame_results": _copy(module.get("flame_results", {})),
        "radiation_results": _copy(module.get("radiation_results", {})),
        "receptor_results": _copy(module.get("receptor_rows", [])),
        "threshold_results": _copy(module.get("threshold_results", [])),
        "calculation_log": _copy(module.get("calculation_log_rows", [])),
        "methodology": _copy(module.get("method_lines", [])),
        "applicability_notes": _copy(module.get("applicability_notes", [])),
        "interpretation": _copy(module.get("interpretation_lines", [])),
        "assumptions": _copy(module.get("assumptions", [])),
        "warnings": _copy(module.get("warning_items", [])),
        "warning_summary": _copy(module.get("warning_summary", [])),
        "references": _copy(module.get("references", [])),
        "series": _copy(module.get("series", {})),
        "visualisation": _without_dense_flux_grids(visualisation),
        "engine_envelope": _engine_envelope(raw),
        "supplemental_module_fields": _supplemental_fields(
            module,
            {
                "visualisation", "input_summary_table", "inputs_used", "fuel_properties_table",
                "release_results", "flame_results", "radiation_results", "receptor_rows",
                "threshold_results", "calculation_log_rows", "method_lines", "applicability_notes",
                "interpretation_lines", "assumptions", "warning_items", "warning_summary",
                "references", "series", "model_status",
            },
        ),
        "reporting_note": (
            "Use the stored flame geometry, plan/elevation flux grids, contour lines, threshold tables, "
            "receptor radiation and calculation log where present. Do not infer a flame length or "
            "radiation contour from the headline radius."
        ),
    }


def _dispersion_detail(kernel_result: dict[str, Any]) -> dict[str, Any]:
    raw = _record(kernel_result.get("raw_result"))
    module = _record(raw.get("module_result"))
    outputs = _record(module.get("outputs"))
    spatial_data = _record(module.get("spatial_data"))
    return {
        "schema_version": REPORT_DETAIL_SCHEMA_VERSION,
        "kind": "dispersion",
        "deterministic": True,
        "headline": {
            "distance_m": kernel_result.get("distance_m"),
            "max_centerline_concentration_ppm": kernel_result.get("max_centerline_concentration_ppm"),
            "cloud_width_m": kernel_result.get("cloud_width_m"),
            "cloud_height_m": kernel_result.get("cloud_height_m"),
        },
        "module_identity": {
            "module_key": "gas-dispersion-screening",
            "module_version": raw.get("module_version"),
            "calculation_timestamp": raw.get("calculation_timestamp"),
            "run_by": raw.get("run_by"),
        },
        "mode": module.get("mode"),
        "weather_case_name": module.get("weather_case_name"),
        "inputs": _copy(module.get("inputs_used", {})),
        "outputs": _copy(outputs),
        "threshold_results": _copy(module.get("threshold_results", [])),
        "poi_results": _copy(module.get("poi_results", [])),
        "profile_results": _copy(module.get("profile_results", [])),
        "series": _copy(module.get("series", {})),
        "plot_metadata": _copy(module.get("plot_metadata", {})),
        "spatial_data": _compact_dispersion_spatial_data(spatial_data),
        "summary_lines": _copy(module.get("summary_lines", [])),
        "methodology": _copy(module.get("method_lines", module.get("methodology_lines", []))),
        "applicability_notes": _copy(module.get("applicability_notes", [])),
        "interpretation": _copy(module.get("interpretation_lines", [])),
        "warnings": _copy(module.get("warnings", [])),
        "engine_envelope": _engine_envelope(raw),
        "supplemental_module_fields": _supplemental_fields(
            module,
            {
                "mode", "weather_case_name", "inputs_used", "outputs", "threshold_results",
                "poi_results", "profile_results", "series", "plot_metadata", "spatial_data",
                "summary_lines", "method_lines", "methodology_lines", "applicability_notes",
                "interpretation_lines", "warnings",
            },
        ),
        "reporting_note": (
            "This is the deterministic dispersion result actually used by QRA. When spatial_data.available "
            "is true, use the stored x/y grids and concentration grid for technical contour maps. When only "
            "threshold distances are available, label figures as screening envelopes and do not draw a CFD plume."
        ),
    }


def _pool_fire_detail(kernel_result: dict[str, Any]) -> dict[str, Any]:
    raw = _record(kernel_result.get("raw_result"))
    plot = _record(raw.get("plot"))
    plot_pool = _record(plot.get("pool"))
    plot_flame = _record(plot.get("flame"))

    # The pool-fire module exposes most engineering quantities at the top
    # level, not inside nested ``pool``/``flame`` records. Normalize those
    # fields here while still preserving the untouched raw engine result.
    pool = _present(
        {
            "pool_area_m2": raw.get("pool_area_m2", kernel_result.get("pool_area_m2")),
            "pool_depth_m": kernel_result.get("pool_depth_m"),
            "diameter_used_m": raw.get("diameter_used_m", kernel_result.get("diameter_used_m")),
            "aspect_ratio": raw.get("aspect_ratio"),
            "radiation_geometry": raw.get("radiation_geometry"),
            "geometry_note": raw.get("geometry_note"),
            "edge_note": raw.get("edge_note"),
            "confinement_mode": kernel_result.get("confinement_mode"),
            "bund_overflow": kernel_result.get("bund_overflow"),
            "polygon_xy_m": plot_pool.get("polygon_xy_m"),
            "shape": plot_pool.get("shape"),
        }
    )
    flame = _present(
        {
            "length_m": raw.get("flame_length_m", plot_flame.get("length_m")),
            "tilt_from_vertical_deg": raw.get("tilt_from_vertical_deg", plot_flame.get("tilt_from_vertical_deg")),
            "u_c_m_s": raw.get("u_c_m_s"),
            "u_star": raw.get("u_star"),
            "axis": plot_flame.get("axis"),
            "base_radius_m": plot_flame.get("base_radius_m"),
            "top_centre_m": plot_flame.get("top_centre_m"),
            "elevation_outline_xz": plot_flame.get("elevation_outline_xz"),
            "radiation_geometry": plot_flame.get("radiation_geometry", raw.get("radiation_geometry")),
        }
    )
    burning = _present(
        {
            "burning_flux_kg_m2_s": raw.get("burning_flux_kg_m2_s"),
            "burning_rate_source": raw.get("burning_rate_source"),
            "burning_rate_model": raw.get("burning_rate_model"),
            "mass_burning_rate_kg_s": raw.get("mass_burning_rate_kg_s"),
            "combustion_power_kW": raw.get("combustion_power_kW"),
            "heat_of_combustion_kJ_kg": raw.get("heat_of_combustion_kJ_kg"),
            "heat_of_combustion_source": raw.get("heat_of_combustion_source"),
            "radiative_fraction_chi_r": raw.get("chi_r"),
            "radiative_fraction_note": raw.get("chi_r_note"),
            "sep_calculated_kW_m2": raw.get("sep_calculated_kW_m2"),
            "sep_used_kW_m2": raw.get("sep_used_kW_m2"),
            "sep_source": raw.get("sep_source"),
            "sep_area_basis": raw.get("sep_area_basis"),
        }
    )

    return {
        "schema_version": REPORT_DETAIL_SCHEMA_VERSION,
        "kind": "pool_fire",
        "deterministic": True,
        "headline": {
            "pool_area_m2": kernel_result.get("pool_area_m2"),
            "pool_depth_m": kernel_result.get("pool_depth_m"),
            "diameter_used_m": kernel_result.get("diameter_used_m"),
            "radius_m": kernel_result.get("radius_m"),
            "max_selected_radiation_kw_m2": kernel_result.get("max_selected_radiation_kw_m2"),
            "confinement_mode": kernel_result.get("confinement_mode"),
            "bund_overflow": kernel_result.get("bund_overflow"),
        },
        "module_identity": {
            "module_key": raw.get("module_key", "pool-fire-thermal-radiation"),
            "module_version": raw.get("module_version"),
            "methodology_key": raw.get("methodology_key"),
            "screening_badge": raw.get("screening_badge"),
        },
        "pool": _copy(pool),
        "flame": _copy(flame),
        "burning_and_radiation_basis": _copy(burning),
        "metrics": _copy(raw.get("metrics", {})),
        "receptors": _copy(raw.get("receptors", [])),
        "contours": _copy(raw.get("contours", [])),
        "plot": _copy(plot),
        "sensitivity": _copy(raw.get("sensitivity", [])),
        "method_ids": _copy(raw.get("method_ids", [])),
        "origins": _copy(raw.get("origins", {})),
        "assumptions": _copy(raw.get("assumptions", [])),
        "assumptions_register": _copy(raw.get("assumptions_register", [])),
        "warnings": _copy(raw.get("warnings", [])),
        "warning_details": _copy(raw.get("warning_details", [])),
        "verification_gaps": _copy(raw.get("verification_gaps", [])),
        "calculation_trace": _copy(raw.get("calculation_trace", [])),
        "log": _copy(raw.get("log", [])),
        "disclaimer": raw.get("disclaimer"),
        "raw_engine_result": _copy(raw),
        "reporting_note": (
            "Use the stored pool polygon, flame geometry and radiation contour polylines where present. "
            "The current QRA pool-formation basis may be fixed-depth screening; preserve that limitation "
            "and the actual fuel/burning-correlation basis stated in the stored result."
        ),
    }


def _explosion_detail(kernel_result: dict[str, Any]) -> dict[str, Any]:
    return {
        "schema_version": REPORT_DETAIL_SCHEMA_VERSION,
        "kind": "explosion",
        "deterministic": True,
        "headline": _copy(kernel_result),
        "module_identity": {
            "module_key": "integrated_qra_explosion_kernel",
            "module_version": None,
        },
        "reporting_note": (
            "This is the QRA screening overpressure kernel, not a dedicated VCE solver. Report the "
            "screening basis and limitations explicitly and do not imply CFD or a validated detailed VCE method."
        ),
    }


def _generic_detail(mode: str, kernel_result: dict[str, Any]) -> dict[str, Any]:
    return {
        "schema_version": REPORT_DETAIL_SCHEMA_VERSION,
        "kind": mode,
        "deterministic": True,
        "stored_result": _copy(kernel_result),
        "reporting_note": (
            "A dedicated AI-report adapter has not yet been added for this consequence mode. Preserve the "
            "stored deterministic payload exactly; do not invent missing fields."
        ),
    }


def build_ai_consequence_detail(mode: str, kernel_result: dict[str, Any]) -> dict[str, Any]:
    """Build a report-oriented detail object from an already-computed kernel result."""
    normalized = mode.strip().lower()
    if normalized == "jet_fire":
        return _jet_fire_detail(kernel_result)
    if normalized == "dispersion":
        return _dispersion_detail(kernel_result)
    if normalized == "pool_fire":
        return _pool_fire_detail(kernel_result)
    if normalized == "explosion":
        return _explosion_detail(kernel_result)
    return _generic_detail(normalized, kernel_result)
