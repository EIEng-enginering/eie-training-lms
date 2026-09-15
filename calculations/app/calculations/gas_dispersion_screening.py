from __future__ import annotations

import math
from copy import deepcopy
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any

from .base import CalculationModule

R_UNIVERSAL = 8.314462618  # J/mol/K

DEFAULT_WEATHER_CASES = [
    {
        "name": "Stability C / 5.0 m/s",
        "stability_class": "C",
        "wind_speed_m_s": 5.0,
        "notes": "Unstable daytime screening case.",
    },
    {
        "name": "Stability D / 3.5 m/s",
        "stability_class": "D",
        "wind_speed_m_s": 3.5,
        "notes": "Neutral baseline screening case.",
    },
    {
        "name": "Stability F / 2.0 m/s",
        "stability_class": "F",
        "wind_speed_m_s": 2.0,
        "notes": "Stable low-wind screening case.",
    },
]

MODE_OPTIONS = ["Neutral Continuous Plume"]
DEFAULT_WEATHER_CASE_NAMES = [case["name"] for case in DEFAULT_WEATHER_CASES]

DEFAULT_COMPOSITION_ROWS = [
    "Methane,16.043,0.90",
    "Ethane,30.070,0.06",
    "Carbon Dioxide,44.010,0.02",
    "Nitrogen,28.014,0.02",
]

DEFAULT_POI_ROWS = [
    "Control Room,400,0,1.5,Reference occupied location",
    "Boundary Fence,800,60,1.5,Downwind boundary screening point",
]

METHODOLOGY_LINES = [
    "MODE OVERVIEW",
    "Neutral continuous plume screening with reflected Gaussian concentration estimation.",
    "",
    "ASSUMPTIONS",
    "- Steady-state continuous release.",
    "- Pasquill-Gifford sigma correlations by stability class.",
    "- Ground-level reflection term included.",
    "- No obstacle wake, chemistry, deposition, terrain, or CFD effects.",
    "",
    "METHOD TRACE",
    "1. Validate scenario, weather, composition, and list inputs.",
    "2. Compute centerline and weather comparison profiles.",
    "3. Evaluate threshold distances and POI concentrations.",
    "4. Package results for portal display and exports.",
    "",
    "KEY EQUATIONS",
    "Eq. 1  M_mix = sum(y_i * M_i)",
    "Eq. 2  C(x,y,z) = Q/(2*pi*u*sigma_y*sigma_z) * exp(-y^2/(2*sigma_y^2)) * [exp(-(z-H)^2/(2*sigma_z^2)) + exp(-(z+H)^2/(2*sigma_z^2))]",
    "Eq. 3  C_ppm = 10^6 * (C_mass * R_u * T_a) / (M_mix * P_a)",
]


class ValidationError(ValueError):
    pass


@dataclass
class EngineResult:
    mode: str
    title: str
    summary_lines: list[str] = field(default_factory=list)
    method_lines: list[str] = field(default_factory=list)
    inputs_used: dict[str, Any] = field(default_factory=dict)
    outputs: dict[str, Any] = field(default_factory=dict)
    series: dict[str, Any] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)
    weather_case_name: str | None = None
    concentrations_of_interest: list[float] = field(default_factory=list)
    distances_of_interest: list[float] = field(default_factory=list)
    threshold_results: list[dict[str, Any]] = field(default_factory=list)
    poi_results: list[dict[str, Any]] = field(default_factory=list)
    plot_metadata: dict[str, Any] = field(default_factory=dict)
    spatial_data: dict[str, Any] = field(default_factory=dict)
    interpretation_lines: list[str] = field(default_factory=list)
    applicability_notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class GasDispersionScreeningModule(CalculationModule):
    key = "gas-dispersion-screening"
    version = "v1.0.0"
    title = "Gas Dispersion Screening"
    warning = (
        "Screening-level engineering output only. Results are suitable for rapid consequence checks, "
        "not as a substitute for higher-fidelity modelling where required."
    )

    def input_schema(self) -> list[dict[str, Any]]:
        return [
            {
                "name": "mode",
                "label": "Mode",
                "type": "select",
                "unit": None,
                "required": True,
                "default": MODE_OPTIONS[0],
                "options": MODE_OPTIONS,
                "help_text": "Working web-enabled gas-dispersion calculation mode.",
            },
            {
                "name": "case_name",
                "label": "Case name",
                "type": "text",
                "unit": None,
                "required": True,
                "default": "Sample Gas Dispersion Case",
                "help_text": "Scenario label used in saved results and exports.",
            },
            {
                "name": "use_default_weather_cases",
                "label": "Use default weather cases",
                "type": "checkbox",
                "unit": None,
                "required": False,
                "default": True,
                "help_text": "Use the standard screening weather presets instead of manual weather entry.",
            },
            {
                "name": "weather_case_name",
                "label": "Selected weather case",
                "type": "select",
                "unit": None,
                "required": False,
                "default": "Stability D / 3.5 m/s",
                "options": DEFAULT_WEATHER_CASE_NAMES,
                "help_text": "Select one of the built-in screening weather cases. If custom weather JSON is used, the first matching user-defined case will be selected.",
            },
            {
                "name": "wind_speed_m_s",
                "label": "Wind speed",
                "type": "number",
                "unit": "m/s",
                "required": True,
                "default": 3.5,
                "help_text": "Mean wind speed at release height.",
            },
            {
                "name": "stability_class",
                "label": "Stability class",
                "type": "select",
                "unit": None,
                "required": True,
                "default": "D",
                "options": ["A", "B", "C", "D", "E", "F"],
                "help_text": "Atmospheric stability class used for plume-spread correlations.",
            },
            {
                "name": "roughness",
                "label": "Surface roughness",
                "type": "select",
                "unit": None,
                "required": True,
                "default": "Industrial",
                "options": ["Open Country", "Industrial", "Offshore Open Sea", "Offshore Platform"],
                "help_text": "Surface context used for traceability and warnings.",
            },
            {
                "name": "mass_rate_kg_s",
                "label": "Mass rate",
                "type": "number",
                "unit": "kg/s",
                "required": True,
                "default": 1.2,
                "help_text": "Continuous release rate used by the screening plume solver.",
            },
            {
                "name": "release_height_m",
                "label": "Release height",
                "type": "number",
                "unit": "m",
                "required": True,
                "default": 3.0,
                "help_text": "Effective release height in the reflected Gaussian equation.",
            },
            {
                "name": "ambient_temp_c",
                "label": "Ambient temperature",
                "type": "number",
                "unit": "degC",
                "required": True,
                "default": 20.0,
                "help_text": "Ambient temperature used in the ppm conversion.",
            },
            {
                "name": "ambient_pressure_kpa",
                "label": "Ambient pressure",
                "type": "number",
                "unit": "kPa",
                "required": True,
                "default": 101.325,
                "help_text": "Ambient pressure used in the ppm conversion.",
            },
            {
                "name": "target_concentration_ppm",
                "label": "Primary threshold",
                "type": "number",
                "unit": "ppm",
                "required": True,
                "default": 10000.0,
                "help_text": "Main endpoint concentration used for threshold-distance reporting.",
            },
            {
                "name": "x_min_m",
                "label": "Downwind minimum",
                "type": "number",
                "unit": "m",
                "required": True,
                "default": 1.0,
                "help_text": "Lower plotting bound for downwind profile generation.",
            },
            {
                "name": "x_max_m",
                "label": "Downwind maximum",
                "type": "number",
                "unit": "m",
                "required": True,
                "default": 2000.0,
                "help_text": "Upper plotting bound for downwind profile generation.",
            },
            {
                "name": "n_points",
                "label": "Profile points",
                "type": "number",
                "unit": None,
                "required": True,
                "default": 250,
                "help_text": "Number of downwind profile points used for the curves.",
            },
            {
                "name": "unit_system",
                "label": "Unit system",
                "type": "select",
                "unit": None,
                "required": True,
                "default": "SI",
                "options": ["SI", "US Customary (Display Only)"],
                "help_text": "Controls result display formatting only. Internal calculations remain SI-based.",
            },
            {
                "name": "concentrations_of_interest",
                "label": "Custom concentrations of interest",
                "type": "text",
                "unit": "ppm",
                "required": False,
                "default": "",
                "help_text": "Optional extra threshold values for tables and plots.",
            },
            {
                "name": "distances_of_interest",
                "label": "Distances of interest",
                "type": "text",
                "unit": "m",
                "required": False,
                "default": "50,100,250,500,1000",
                "help_text": "Downwind locations where concentrations will be reported.",
            },
            {
                "name": "composition_rows",
                "label": "Composition rows",
                "type": "textarea",
                "unit": None,
                "required": True,
                "default": "\n".join(DEFAULT_COMPOSITION_ROWS),
                "help_text": "Format per line: Component,mw_g_mol,mole_fraction",
            },
            {
                "name": "poi_points",
                "label": "Points of interest",
                "type": "textarea",
                "unit": None,
                "required": False,
                "default": "\n".join(DEFAULT_POI_ROWS),
                "help_text": "Format per line: Name,x,y,z(optional),comments(optional)",
            },
            {
                "name": "weather_cases_json",
                "label": "Manual weather cases JSON (optional)",
                "type": "textarea",
                "unit": None,
                "required": False,
                "default": "",
                "help_text": "Optional list of weather cases for comparison when not using defaults.",
            },
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        validated = dict(payload)
        validated["mode"] = str(validated.get("mode", "Neutral Continuous Plume")).strip() or "Neutral Continuous Plume"
        validated["case_name"] = str(validated.get("case_name", "Untitled Case")).strip() or "Untitled Case"
        validated["weather_case_name"] = str(validated.get("weather_case_name", "")).strip()
        validated["roughness"] = str(validated.get("roughness", "Industrial")).strip() or "Industrial"
        validated["stability_class"] = str(validated.get("stability_class", "D")).strip().upper()
        validated["unit_system"] = str(validated.get("unit_system", "SI")).strip() or "SI"
        validated["use_default_weather_cases"] = _parse_bool(validated.get("use_default_weather_cases", True))

        numeric_specs = {
            "mass_rate_kg_s": 0.0,
            "wind_speed_m_s": 0.01,
            "release_height_m": 0.0,
            "ambient_temp_c": -273.15,
            "ambient_pressure_kpa": 0.01,
            "target_concentration_ppm": 0.001,
            "x_min_m": 0.01,
            "x_max_m": 0.01,
            "n_points": 10.0,
        }
        for field_name, minimum in numeric_specs.items():
            validated[field_name] = _parse_float(validated.get(field_name), field_name, minimum=minimum)
        if validated["x_max_m"] <= validated["x_min_m"]:
            raise ValidationError("x_max_m must be greater than x_min_m.")
        validated["n_points"] = max(int(validated["n_points"]), 10)
        if validated["stability_class"] not in {"A", "B", "C", "D", "E", "F"}:
            raise ValidationError("Stability class must be one of A, B, C, D, E, or F.")

        concentrations_raw = validated.get("concentrations_of_interest", "")
        if isinstance(concentrations_raw, list):
            validated["concentrations_of_interest"] = _coerce_float_list(concentrations_raw, "concentrations_of_interest", minimum=0.001)
        else:
            validated["concentrations_of_interest"] = _parse_number_list(str(concentrations_raw or ""), "concentrations_of_interest", minimum=0.001)

        distances_raw = validated.get("distances_of_interest", "")
        if isinstance(distances_raw, list):
            validated["distances_of_interest"] = _coerce_float_list(distances_raw, "distances_of_interest", minimum=0.0)
        else:
            validated["distances_of_interest"] = _parse_number_list(str(distances_raw or ""), "distances_of_interest", minimum=0.0)

        validated["poi_points"] = _coerce_poi_payload(validated.get("poi_points", ""))
        validated["composition"] = _coerce_composition_payload(validated.get("composition_rows"))
        validated["weather_cases"] = _coerce_weather_cases_payload(validated, validated.get("weather_cases_json"))
        return validated

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        validated = self.validate(payload)
        if validated["mode"] != "Neutral Continuous Plume":
            raise ValidationError("Only 'Neutral Continuous Plume' is currently implemented in this portal module.")

        engine_result = _calculate_neutral(validated)
        max_centerline = float(engine_result.outputs.get("max_centerline_concentration_ppm", 0.0) or 0.0)
        endpoint = float(engine_result.outputs.get("selected_endpoint_ppm", 0.0) or 0.0)
        endpoint_distance = engine_result.outputs.get("selected_endpoint_distance_m")
        severity_ratio = (max_centerline / endpoint) if endpoint > 0 else 0.0
        if severity_ratio < 1.0:
            risk_category = "Low"
            selected_cell = {"row": 0, "column": 0}
            review_note = "Selected threshold is not exceeded within the modeled range."
        elif severity_ratio < 5.0:
            risk_category = "Medium"
            selected_cell = {"row": 1, "column": 1}
            review_note = "Threshold exceedance is present. Confirm with project meteorology and design basis."
        else:
            risk_category = "High"
            selected_cell = {"row": 2, "column": 2}
            review_note = "High consequence potential indicated by screening output. Escalate to higher-fidelity review."

        threshold_chart_series = []
        for row in engine_result.threshold_results[:6]:
            distance_value = row.get("distance_m")
            threshold_chart_series.append(
                {
                    "label": f"{float(row['concentration_ppm']):,.0f} ppm",
                    "value": float(distance_value) if distance_value is not None else 0.0,
                }
            )

        calculation_timestamp = datetime.now(timezone.utc).isoformat()
        summary_dict = engine_result.to_dict()
        portal_result = {
            "warning": self.warning,
            "metrics": {
                "mode": engine_result.mode,
                "weather_case": engine_result.weather_case_name,
                "max_centerline_concentration_ppm": round(max_centerline, 6),
                "selected_threshold_ppm": round(endpoint, 6),
                "selected_threshold_distance_m": endpoint_distance,
                "distance_0p5x_threshold_m": engine_result.outputs.get("distance_0p5x_endpoint_m"),
                "distance_1p0x_threshold_m": engine_result.outputs.get("distance_1p0x_endpoint_m"),
                "cloud_width_m_at_threshold": engine_result.outputs.get("cloud_width_m_at_selected_endpoint"),
                "cloud_height_m_at_threshold": engine_result.outputs.get("cloud_height_m_at_selected_endpoint"),
                "risk_category": risk_category,
            },
            "recommendations": {
                "review_note": review_note,
                "workflow_hint": "Screening module output generated. Progress workflow only after engineering review.",
                "interpretation_lines": engine_result.interpretation_lines,
                "applicability_notes": engine_result.applicability_notes,
            },
            "chart": {
                "title": "Threshold Distance Comparison",
                "series": threshold_chart_series,
            },
            "risk_matrix": {
                "title": "Screening Risk Position",
                "rows": ["Limited", "Notable", "Severe"],
                "columns": ["Contained", "Credible", "Critical"],
                "selected": selected_cell,
            },
            "log": [
                f"Validated input payload for case '{validated['case_name']}'.",
                f"Computed neutral plume profile for weather case '{engine_result.weather_case_name}'.",
                f"Calculated threshold distances and POI concentrations for {len(engine_result.poi_results)} receptors.",
                f"Packaged portal result using module {self.version}.",
            ],
            "module_version": self.version,
            "calculation_timestamp": calculation_timestamp,
            "run_by": actor_name,
            "module_result": summary_dict,
        }
        return portal_result

    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        metrics = result.get("metrics", {})
        recommendations = result.get("recommendations", {})
        module_result = result.get("module_result", {})
        outputs = module_result.get("outputs", {})
        return {
            "module_title": self.title,
            "module_version": result.get("module_version"),
            "calculation_timestamp": result.get("calculation_timestamp"),
            "run_by": result.get("run_by"),
            "warning": result.get("warning"),
            "metrics": metrics,
            "recommendations": recommendations,
            "summary_lines": module_result.get("summary_lines", []),
            "warnings": module_result.get("warnings", []),
            "threshold_results": module_result.get("threshold_results", []),
            "distance_results": outputs.get("distance_results_table", []),
            "weather_case_comparison": outputs.get("weather_case_comparison_table", []),
            "poi_results": module_result.get("poi_results", []),
        }


def _parse_float(value: Any, field_name: str, minimum: float | None = None) -> float:
    try:
        number = float(value)
    except Exception as exc:
        raise ValidationError(f"{field_name} must be a valid number.") from exc
    if minimum is not None and number < minimum:
        raise ValidationError(f"{field_name} must be >= {minimum:g}.")
    return number


def _parse_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    return text in {"1", "true", "yes", "on"}


def _parse_number_list(text: str, field_name: str, minimum: float = 0.0) -> list[float]:
    cleaned = text.strip()
    if not cleaned:
        return []
    values: list[float] = []
    for token in cleaned.replace(";", ",").split(","):
        token = token.strip()
        if not token:
            continue
        values.append(_parse_float(token, field_name, minimum=minimum))
    return sorted({round(value, 8) for value in values})


def _coerce_float_list(values: Any, field_name: str, minimum: float = 0.0) -> list[float]:
    if values is None:
        return []
    if not isinstance(values, list):
        raise ValidationError(f"{field_name} must be a list of numbers.")
    return sorted({round(_parse_float(value, field_name, minimum=minimum), 8) for value in values})


def _coerce_poi_payload(value: Any) -> list[dict[str, Any]]:
    if isinstance(value, list):
        parsed: list[dict[str, Any]] = []
        for idx, item in enumerate(value, start=1):
            if not isinstance(item, dict):
                raise ValidationError(f"POI row {idx} must be an object with at least name, x, y.")
            name = str(item.get("name", f"POI {idx}")).strip() or f"POI {idx}"
            parsed.append(
                {
                    "name": name,
                    "x": _parse_float(item.get("x"), f"POI {name} x", minimum=0.0),
                    "y": _parse_float(item.get("y"), f"POI {name} y"),
                    "z": _parse_float(item.get("z", 1.5), f"POI {name} z"),
                    "comments": str(item.get("comments", "")).strip(),
                }
            )
        return parsed

    rows = [line.strip() for line in str(value or "").splitlines() if line.strip()]
    parsed_rows: list[dict[str, Any]] = []
    for idx, row in enumerate(rows, start=1):
        parts = [part.strip() for part in row.split(",")]
        if len(parts) < 3:
            raise ValidationError(
                f"POI line {idx} must have at least name, x, y. Example: Gate A,150,20,1.5,optional note"
            )
        name = parts[0] or f"POI {idx}"
        parsed_rows.append(
            {
                "name": name,
                "x": _parse_float(parts[1], f"POI {name} x", minimum=0.0),
                "y": _parse_float(parts[2], f"POI {name} y"),
                "z": _parse_float(parts[3], f"POI {name} z") if len(parts) > 3 and parts[3] else 1.5,
                "comments": parts[4] if len(parts) > 4 else "",
            }
        )
    return parsed_rows


def _coerce_composition_payload(value: Any) -> list[dict[str, Any]]:
    if isinstance(value, list):
        composition = value
    else:
        text = str(value or "").strip()
        if not text:
            text = "\n".join(DEFAULT_COMPOSITION_ROWS)
        composition = []
        for idx, row_text in enumerate([line.strip() for line in text.splitlines() if line.strip()], start=1):
            parts = [part.strip() for part in row_text.split(",")]
            if len(parts) < 3:
                raise ValidationError(
                    f"Composition line {idx} must contain component,mw_g_mol,mole_fraction."
                )
            composition.append({"component": parts[0], "mw_g_mol": parts[1], "mole_fraction": parts[2]})

    if not composition:
        raise ValidationError("At least one composition row is required.")
    cleaned: list[dict[str, Any]] = []
    mole_sum = 0.0
    for idx, row in enumerate(composition, start=1):
        component = str(row.get("component", "")).strip() or f"Component {idx}"
        mw_g_mol = _parse_float(row.get("mw_g_mol"), f"{component} molecular weight", minimum=0.0001)
        mole_fraction = _parse_float(row.get("mole_fraction"), f"{component} mole fraction", minimum=0.0)
        mole_sum += mole_fraction
        cleaned.append({"component": component, "mw_g_mol": mw_g_mol, "mole_fraction": mole_fraction})
    if not math.isclose(mole_sum, 1.0, rel_tol=0.0, abs_tol=1e-3):
        raise ValidationError(f"Composition mole fractions must sum to 1.0 within tolerance. Current sum = {mole_sum:.6f}.")
    return cleaned


def _coerce_weather_cases_payload(validated: dict[str, Any], weather_cases_json: Any) -> list[dict[str, Any]]:
    if validated.get("use_default_weather_cases", True):
        return deepcopy(DEFAULT_WEATHER_CASES)

    parsed: list[dict[str, Any]] = []
    raw = weather_cases_json
    if isinstance(raw, list):
        candidates = raw
    else:
        text = str(raw or "").strip()
        if not text:
            candidates = []
        else:
            import json

            try:
                loaded = json.loads(text)
            except Exception as exc:
                raise ValidationError("weather_cases_json must be valid JSON when provided.") from exc
            if not isinstance(loaded, list):
                raise ValidationError("weather_cases_json must be a JSON list of weather-case objects.")
            candidates = loaded

    for idx, case in enumerate(candidates, start=1):
        if not isinstance(case, dict):
            continue
        name = str(case.get("name", f"Weather Case {idx}")).strip() or f"Weather Case {idx}"
        stability_class = str(case.get("stability_class", validated["stability_class"])).strip().upper()
        if stability_class not in {"A", "B", "C", "D", "E", "F"}:
            stability_class = validated["stability_class"]
        wind_speed = _parse_float(case.get("wind_speed_m_s", validated["wind_speed_m_s"]), f"{name} wind_speed_m_s", minimum=0.01)
        parsed.append(
            {
                "name": name,
                "stability_class": stability_class,
                "wind_speed_m_s": wind_speed,
                "notes": str(case.get("notes", "")).strip(),
            }
        )
    if not parsed:
        parsed = [
            {
                "name": f"User-defined {validated['stability_class']} / {validated['wind_speed_m_s']:.2f} m/s",
                "stability_class": validated["stability_class"],
                "wind_speed_m_s": validated["wind_speed_m_s"],
                "notes": "Generated from manually set stability and wind speed.",
            }
        ]
    return parsed


def _calculate_neutral(validated: dict[str, Any]) -> EngineResult:
    composition = validated["composition"]
    weather_cases = validated["weather_cases"]
    selected_weather = _resolve_selected_weather_case(validated["weather_case_name"], weather_cases)

    mixture_mw_g_mol = _mixture_mw_g_mol(composition)
    mixture_mw_kg_mol = mixture_mw_g_mol / 1000.0
    ambient_temp_k = validated["ambient_temp_c"] + 273.15
    ambient_pressure_pa = validated["ambient_pressure_kpa"] * 1000.0
    n_points = int(validated["n_points"])

    selected_profile = _compute_case_profile(
        case_name=selected_weather["name"],
        stability_class=selected_weather["stability_class"],
        wind_speed_m_s=selected_weather["wind_speed_m_s"],
        mass_rate_kg_s=validated["mass_rate_kg_s"],
        release_height_m=validated["release_height_m"],
        ambient_temp_k=ambient_temp_k,
        ambient_pressure_pa=ambient_pressure_pa,
        mixture_mw_kg_mol=mixture_mw_kg_mol,
        x_min_m=validated["x_min_m"],
        x_max_m=validated["x_max_m"],
        n_points=n_points,
    )
    comparison_profiles = [
        _compute_case_profile(
            case_name=case["name"],
            stability_class=case["stability_class"],
            wind_speed_m_s=case["wind_speed_m_s"],
            mass_rate_kg_s=validated["mass_rate_kg_s"],
            release_height_m=validated["release_height_m"],
            ambient_temp_k=ambient_temp_k,
            ambient_pressure_pa=ambient_pressure_pa,
            mixture_mw_kg_mol=mixture_mw_kg_mol,
            x_min_m=validated["x_min_m"],
            x_max_m=validated["x_max_m"],
            n_points=n_points,
        )
        for case in weather_cases
    ]

    concentrations_of_interest = _merge_concentration_presets(
        validated["target_concentration_ppm"], validated["concentrations_of_interest"]
    )
    threshold_results = _build_threshold_results(selected_profile, concentrations_of_interest)
    _inject_profile_thresholds(comparison_profiles, concentrations_of_interest)
    distance_results = _build_distance_of_interest_results(selected_profile, validated["distances_of_interest"])
    poi_results = _build_poi_results(
        pois=validated["poi_points"],
        profile=selected_profile,
        selected_endpoint_ppm=validated["target_concentration_ppm"],
        release_height_m=validated["release_height_m"],
        mass_rate_kg_s=validated["mass_rate_kg_s"],
        ambient_temp_k=ambient_temp_k,
        ambient_pressure_pa=ambient_pressure_pa,
        mixture_mw_kg_mol=mixture_mw_kg_mol,
    )
    weather_comparison_table = _build_weather_comparison_rows(comparison_profiles, validated["target_concentration_ppm"])

    selected_endpoint = validated["target_concentration_ppm"]
    selected_endpoint_distance = _lookup_threshold_distance(threshold_results, selected_endpoint)
    half_endpoint_distance = _lookup_threshold_distance(threshold_results, 0.5 * selected_endpoint)
    full_endpoint_distance = _lookup_threshold_distance(threshold_results, 1.0 * selected_endpoint)
    dominant_threshold = _dominant_threshold_row(threshold_results)

    warnings = _build_warnings(validated, selected_endpoint_distance)
    interpretation_lines = [
        f"The selected weather case ({selected_weather['name']}) predicts a maximum centerline concentration of {selected_profile['max_centerline_concentration_ppm']:,.0f} ppm.",
        f"The selected threshold ({selected_endpoint:,.0f} ppm) {'is exceeded' if selected_endpoint_distance else 'is not exceeded'} within the modeled range.",
        "Weather overlays are sensitivity scenarios, not probability-weighted forecasts.",
    ]
    summary_lines = [
        "Neutral continuous plume screening run completed.",
        f"Selected weather case: {selected_weather['name']}.",
        f"Max centerline concentration: {selected_profile['max_centerline_concentration_ppm']:,.0f} ppm at x = {selected_profile['max_centerline_distance_m']:,.1f} m.",
        (
            f"Distance at or above selected threshold ({selected_endpoint:,.0f} ppm): {selected_endpoint_distance:,.1f} m."
            if selected_endpoint_distance is not None
            else f"Selected threshold ({selected_endpoint:,.0f} ppm) was not exceeded within x <= {validated['x_max_m']:,.0f} m."
        ),
    ]

    method_lines = list(METHODOLOGY_LINES)
    method_lines.extend(
        [
            "",
            "MODE-SPECIFIC TRACE",
            f"Reflected Gaussian profile solved with Q = {validated['mass_rate_kg_s']:.4g} kg/s and H = {validated['release_height_m']:.4g} m.",
            f"Selected weather case uses stability {selected_weather['stability_class']} and wind speed {selected_weather['wind_speed_m_s']:.3g} m/s.",
            f"Mixture molecular weight from composition is {mixture_mw_g_mol:.3f} g/mol.",
            f"Concentration conversion to ppm used ambient T = {ambient_temp_k:.2f} K and P = {ambient_pressure_pa:.1f} Pa.",
        ]
    )

    outputs = {
        "release_type": "Continuous screening release",
        "mixture_mw_g_mol": round(mixture_mw_g_mol, 6),
        "max_centerline_concentration_ppm": round(selected_profile["max_centerline_concentration_ppm"], 6),
        "max_centerline_distance_m": round(selected_profile["max_centerline_distance_m"], 6),
        "selected_endpoint_ppm": round(selected_endpoint, 6),
        "selected_endpoint_distance_m": None if selected_endpoint_distance is None else round(selected_endpoint_distance, 6),
        "distance_0p5x_endpoint_m": None if half_endpoint_distance is None else round(half_endpoint_distance, 6),
        "distance_1p0x_endpoint_m": None if full_endpoint_distance is None else round(full_endpoint_distance, 6),
        "dominant_endpoint_ppm": None if dominant_threshold is None else dominant_threshold["concentration_ppm"],
        "dominant_endpoint_distance_m": None if dominant_threshold is None else dominant_threshold["distance_m"],
        "threshold_results_table": threshold_results,
        "distance_results_table": distance_results,
        "weather_case_comparison_table": weather_comparison_table,
        "cloud_width_m_at_selected_endpoint": _lookup_threshold_metric(threshold_results, selected_endpoint, "width_m"),
        "cloud_height_m_at_selected_endpoint": _lookup_threshold_metric(threshold_results, selected_endpoint, "height_m"),
        "plume_travel_direction": "Downwind +x direction",
        "effective_source_mass_rate_kg_s": validated["mass_rate_kg_s"],
    }

    series = {
        "centerline_concentration_profile": {
            "x_m": selected_profile["x_m"],
            "concentration_ppm": selected_profile["centerline_concentration_ppm"],
            "concentration_kg_m3": selected_profile["centerline_concentration_kg_m3"],
        },
        "width_profile": {
            "x_m": selected_profile["x_m"],
            "full_width_m": selected_profile["width_full_m"],
            "half_width_m": selected_profile["width_half_m"],
        },
        "height_profile": {
            "x_m": selected_profile["x_m"],
            "height_m": selected_profile["height_m"],
        },
        "case_comparison_profiles": comparison_profiles,
        "distance_of_interest_profile": distance_results,
    }

    plot_metadata = {
        "units": {"distance": "m", "concentration": "ppm", "width": "m", "height": "m"},
        "selected_endpoint_ppm": selected_endpoint,
        "default_case_name": selected_weather["name"],
        "plot_availability": {
            "centerline": True,
            "width": True,
            "height": True,
            "threshold_distance_comparison": True,
            "poi_concentration": bool(poi_results),
            "time_history": False,
            "spatial": True,
        },
        "unavailable_reasons": {
            "time_history": "This mode is steady-state. Time history is only available for transient/puff-capable modes."
        },
    }
    spatial_data = _build_spatial_data(
        selected_profile=selected_profile,
        comparison_profiles=comparison_profiles,
        concentrations_of_interest=concentrations_of_interest,
        selected_endpoint_ppm=selected_endpoint,
        poi_points=validated["poi_points"],
        release_height_m=validated["release_height_m"],
        mass_rate_kg_s=validated["mass_rate_kg_s"],
        ambient_temp_k=ambient_temp_k,
        ambient_pressure_pa=ambient_pressure_pa,
        mixture_mw_kg_mol=mixture_mw_kg_mol,
    )
    applicability_notes = [
        "Steady-state screening curves are provided; transient dynamics are not represented in this mode.",
        "Plan-view contours are generated from the same screening assumptions as the centerline profile.",
    ]

    inputs_used = deepcopy(validated)
    inputs_used["composition"] = composition
    return EngineResult(
        mode="Neutral Continuous Plume",
        title="Neutral Continuous Plume Screening",
        summary_lines=summary_lines,
        method_lines=method_lines,
        inputs_used=inputs_used,
        outputs=outputs,
        series=series,
        warnings=warnings,
        weather_case_name=selected_weather["name"],
        concentrations_of_interest=concentrations_of_interest,
        distances_of_interest=validated["distances_of_interest"],
        threshold_results=threshold_results,
        poi_results=poi_results,
        plot_metadata=plot_metadata,
        spatial_data=spatial_data,
        interpretation_lines=interpretation_lines,
        applicability_notes=applicability_notes,
    )


def _resolve_selected_weather_case(weather_case_name: str, weather_cases: list[dict[str, Any]]) -> dict[str, Any]:
    if weather_case_name:
        for case in weather_cases:
            if case["name"] == weather_case_name:
                return case
    return weather_cases[0]


def _compute_case_profile(
    case_name: str,
    stability_class: str,
    wind_speed_m_s: float,
    mass_rate_kg_s: float,
    release_height_m: float,
    ambient_temp_k: float,
    ambient_pressure_pa: float,
    mixture_mw_kg_mol: float,
    x_min_m: float,
    x_max_m: float,
    n_points: int,
) -> dict[str, Any]:
    x_values = _log_space(x_min_m, x_max_m, n_points)
    sigma_y_values: list[float] = []
    sigma_z_values: list[float] = []
    c_mass_values: list[float] = []
    c_ppm_values: list[float] = []

    for x_val in x_values:
        sigma_y, sigma_z = _pasquill_gifford_sigmas(x_val, stability_class)
        sigma_y_values.append(sigma_y)
        sigma_z_values.append(sigma_z)
        c_mass = _gaussian_concentration(
            q_kg_s=mass_rate_kg_s,
            u_m_s=wind_speed_m_s,
            sigma_y_m=sigma_y,
            sigma_z_m=sigma_z,
            y_m=0.0,
            z_m=0.0,
            height_m=release_height_m,
        )
        c_mass_values.append(c_mass)
        c_ppm_values.append(_mass_concentration_to_ppm(c_mass, ambient_temp_k, ambient_pressure_pa, mixture_mw_kg_mol))

    max_ppm = max(c_ppm_values)
    max_idx = c_ppm_values.index(max_ppm)
    width_full = [4.3 * sigma for sigma in sigma_y_values]
    return {
        "case_name": case_name,
        "stability_class": stability_class,
        "wind_speed_m_s": wind_speed_m_s,
        "x_m": x_values,
        "centerline_concentration_ppm": c_ppm_values,
        "centerline_concentration_kg_m3": c_mass_values,
        "sigma_y_m": sigma_y_values,
        "sigma_z_m": sigma_z_values,
        "width_full_m": width_full,
        "width_half_m": [0.5 * value for value in width_full],
        "height_m": [4.3 * sigma for sigma in sigma_z_values],
        "max_centerline_concentration_ppm": max_ppm,
        "max_centerline_distance_m": x_values[max_idx],
        "threshold_distances_ppm": {},
    }


def _build_threshold_results(profile: dict[str, Any], concentrations_of_interest: list[float]) -> list[dict[str, Any]]:
    x_values = profile["x_m"]
    c_values = profile["centerline_concentration_ppm"]
    width_values = profile["width_full_m"]
    height_values = profile["height_m"]
    rows: list[dict[str, Any]] = []
    for concentration in sorted(concentrations_of_interest):
        crossing_distance = _threshold_crossing_distance(x_values, c_values, concentration)
        width_m = _value_at_distance(x_values, width_values, crossing_distance) if crossing_distance is not None else None
        height_m = _value_at_distance(x_values, height_values, crossing_distance) if crossing_distance is not None else None
        rows.append(
            {
                "concentration_ppm": round(concentration, 6),
                "distance_m": None if crossing_distance is None else round(crossing_distance, 6),
                "width_m": None if width_m is None else round(width_m, 6),
                "height_m": None if height_m is None else round(height_m, 6),
            }
        )
    return rows


def _inject_profile_thresholds(profiles: list[dict[str, Any]], concentrations_of_interest: list[float]) -> None:
    for profile in profiles:
        distance_map: dict[str, float | None] = {}
        for concentration in concentrations_of_interest:
            key = f"{round(concentration, 6):.6f}"
            distance_map[key] = _threshold_crossing_distance(
                profile["x_m"],
                profile["centerline_concentration_ppm"],
                concentration,
            )
        profile["threshold_distances_ppm"] = distance_map


def _build_distance_of_interest_results(profile: dict[str, Any], distances: list[float]) -> list[dict[str, Any]]:
    if not distances:
        return []
    rows: list[dict[str, Any]] = []
    x_values = profile["x_m"]
    c_values = profile["centerline_concentration_ppm"]
    for distance in sorted(distances):
        concentration = _value_at_distance(x_values, c_values, distance)
        rows.append(
            {
                "distance_m": round(distance, 6),
                "centerline_concentration_ppm": None if concentration is None else round(concentration, 6),
            }
        )
    return rows


def _build_poi_results(
    pois: list[dict[str, Any]],
    profile: dict[str, Any],
    selected_endpoint_ppm: float,
    release_height_m: float,
    mass_rate_kg_s: float,
    ambient_temp_k: float,
    ambient_pressure_pa: float,
    mixture_mw_kg_mol: float,
) -> list[dict[str, Any]]:
    if not pois:
        return []
    rows: list[dict[str, Any]] = []
    selected_endpoint_value = float(selected_endpoint_ppm)
    stability = profile["stability_class"]
    wind_speed = profile["wind_speed_m_s"]
    for poi in pois:
        x_pos = float(poi["x"])
        y_pos = float(poi["y"])
        z_pos = float(poi.get("z", 1.5))
        sigma_y, sigma_z = _pasquill_gifford_sigmas(max(x_pos, 1.0), stability)
        c_mass = _gaussian_concentration(
            q_kg_s=mass_rate_kg_s,
            u_m_s=wind_speed,
            sigma_y_m=sigma_y,
            sigma_z_m=sigma_z,
            y_m=y_pos,
            z_m=z_pos,
            height_m=release_height_m,
        )
        concentration_ppm = _mass_concentration_to_ppm(c_mass, ambient_temp_k, ambient_pressure_pa, mixture_mw_kg_mol)
        ratio = concentration_ppm / selected_endpoint_value if selected_endpoint_value > 0 else None
        rows.append(
            {
                "name": poi["name"],
                "x": x_pos,
                "y": y_pos,
                "z": z_pos,
                "concentration": round(concentration_ppm, 6),
                "threshold_ratio": None if ratio is None else round(ratio, 6),
                "comments": poi.get("comments", ""),
            }
        )
    return rows


def _build_weather_comparison_rows(profiles: list[dict[str, Any]], selected_endpoint_ppm: float) -> list[dict[str, Any]]:
    endpoint_key = f"{round(selected_endpoint_ppm, 6):.6f}"
    rows: list[dict[str, Any]] = []
    for profile in profiles:
        threshold_value = profile["threshold_distances_ppm"].get(endpoint_key)
        rows.append(
            {
                "weather_case": profile["case_name"],
                "stability_class": profile["stability_class"],
                "wind_speed_m_s": round(profile["wind_speed_m_s"], 6),
                "max_centerline_concentration_ppm": round(profile["max_centerline_concentration_ppm"], 6),
                "max_centerline_distance_m": round(profile["max_centerline_distance_m"], 6),
                "selected_endpoint_distance_m": None if threshold_value is None else round(float(threshold_value), 6),
            }
        )
    return rows


def _build_spatial_data(
    selected_profile: dict[str, Any],
    comparison_profiles: list[dict[str, Any]],
    concentrations_of_interest: list[float],
    selected_endpoint_ppm: float,
    poi_points: list[dict[str, Any]],
    release_height_m: float,
    mass_rate_kg_s: float,
    ambient_temp_k: float,
    ambient_pressure_pa: float,
    mixture_mw_kg_mol: float,
) -> dict[str, Any]:
    default_slice_height_m = 1.0
    x_max = max(selected_profile["x_m"])
    y_span = max(50.0, 1.3 * max(selected_profile["width_full_m"]))
    x_grid = [i * x_max / 119.0 for i in range(120)]
    y_grid = [(-y_span + i * (2.0 * y_span / 119.0)) for i in range(120)]
    selected_grid = _ground_concentration_grid(
        x_grid=x_grid,
        y_grid=y_grid,
        stability_class=selected_profile["stability_class"],
        wind_speed_m_s=selected_profile["wind_speed_m_s"],
        mass_rate_kg_s=mass_rate_kg_s,
        release_height_m=release_height_m,
        ambient_temp_k=ambient_temp_k,
        ambient_pressure_pa=ambient_pressure_pa,
        mixture_mw_kg_mol=mixture_mw_kg_mol,
        slice_height_m=default_slice_height_m,
    )
    weather_overlay_grids: dict[str, dict[str, Any]] = {}
    for profile in comparison_profiles:
        weather_overlay_grids[profile["case_name"]] = {
            "x_grid_m": x_grid,
            "y_grid_m": y_grid,
            "concentration_grid_ppm": _ground_concentration_grid(
                x_grid=x_grid,
                y_grid=y_grid,
                stability_class=profile["stability_class"],
                wind_speed_m_s=profile["wind_speed_m_s"],
                mass_rate_kg_s=mass_rate_kg_s,
                release_height_m=release_height_m,
                ambient_temp_k=ambient_temp_k,
                ambient_pressure_pa=ambient_pressure_pa,
                mixture_mw_kg_mol=mixture_mw_kg_mol,
                slice_height_m=default_slice_height_m,
            ),
        }
    return {
        "available": True,
        "default_slice_height_m": default_slice_height_m,
        "release_point": {"x": 0.0, "y": 0.0},
        "wind_vector": {"dx": 1.0, "dy": 0.0, "speed_m_s": selected_profile["wind_speed_m_s"]},
        "contour_levels": sorted({round(v, 6) for v in concentrations_of_interest if v > 0.0}),
        "x_grid_m": x_grid,
        "y_grid_m": y_grid,
        "contour_grids": {
            "selected_case_name": selected_profile["case_name"],
            "selected_case_concentration_ppm": selected_grid,
            "weather_overlay_grids": weather_overlay_grids,
        },
        "poi_points": poi_points,
        "default_extent": {"x_min": -30.0, "x_max": x_max, "y_min": -y_span, "y_max": y_span},
        "selected_endpoint_ppm": selected_endpoint_ppm,
    }


def _ground_concentration_grid(
    x_grid: list[float],
    y_grid: list[float],
    stability_class: str,
    wind_speed_m_s: float,
    mass_rate_kg_s: float,
    release_height_m: float,
    ambient_temp_k: float,
    ambient_pressure_pa: float,
    mixture_mw_kg_mol: float,
    slice_height_m: float = 1.0,
) -> list[list[float]]:
    # Performance (Integrated QRA programme, Phase 8 -- docs/consequence/
    # INTEGRATED_QRA_PROGRAMME.md): sigma_y/sigma_z depend only on x_val and
    # stability_class -- confirmed by reading _pasquill_gifford_sigmas()'s
    # signature, which takes no y argument -- so they were being needlessly
    # recomputed once per (x_val, y_val) grid cell instead of once per
    # x_val. Precomputing them once per x_val and reusing across every
    # y_val row produces bit-for-bit identical output to the previous
    # nested-loop version (same function, same inputs, same floating-point
    # operations at each cell) -- only the number of redundant calls
    # changes. Profiled on the real demo QRA project before this change:
    # this was 703,248 of the run's calls to _pasquill_gifford_sigmas
    # across its dispersion-mode scenarios.
    sigmas_by_x = [_pasquill_gifford_sigmas(max(x_val, 1.0), stability_class) for x_val in x_grid]
    rows: list[list[float]] = []
    for y_val in y_grid:
        row: list[float] = []
        for sigma_y, sigma_z in sigmas_by_x:
            c_mass = _gaussian_concentration(
                q_kg_s=mass_rate_kg_s,
                u_m_s=wind_speed_m_s,
                sigma_y_m=sigma_y,
                sigma_z_m=sigma_z,
                y_m=y_val,
                z_m=slice_height_m,
                height_m=release_height_m,
            )
            row.append(_mass_concentration_to_ppm(c_mass, ambient_temp_k, ambient_pressure_pa, mixture_mw_kg_mol))
        rows.append(row)
    return rows


def _build_warnings(validated: dict[str, Any], threshold_distance: float | None) -> list[str]:
    warnings: list[str] = []
    if validated["roughness"] in {"Offshore Platform", "Industrial"}:
        warnings.append("This screening model does not resolve obstacle wake or building-congestion effects.")
    if validated["stability_class"] in {"E", "F"}:
        warnings.append("Stable classes can increase persistence. Validate with site meteorology for design decisions.")
    if threshold_distance is None:
        warnings.append("Selected threshold not exceeded within current downwind range. Increase x_max_m for a longer sweep.")
    if validated["unit_system"] != "SI":
        warnings.append("US Customary display mode is informational; internal calculations remain in SI units.")
    return warnings


def _lookup_threshold_distance(threshold_results: list[dict[str, Any]], concentration_ppm: float) -> float | None:
    target = round(concentration_ppm, 6)
    for row in threshold_results:
        if round(float(row["concentration_ppm"]), 6) == target:
            value = row.get("distance_m")
            return None if value is None else float(value)
    return None


def _lookup_threshold_metric(
    threshold_results: list[dict[str, Any]],
    concentration_ppm: float,
    field_name: str,
) -> float | None:
    target = round(concentration_ppm, 6)
    for row in threshold_results:
        if round(float(row["concentration_ppm"]), 6) == target:
            value = row.get(field_name)
            return None if value is None else float(value)
    return None


def _dominant_threshold_row(threshold_results: list[dict[str, Any]]) -> dict[str, Any] | None:
    qualified = [row for row in threshold_results if row.get("distance_m") is not None]
    if not qualified:
        return None
    return max(qualified, key=lambda row: float(row["distance_m"]))


def _mixture_mw_g_mol(composition: list[dict[str, Any]]) -> float:
    return sum(row["mole_fraction"] * row["mw_g_mol"] for row in composition)


def _gaussian_concentration(
    q_kg_s: float,
    u_m_s: float,
    sigma_y_m: float,
    sigma_z_m: float,
    y_m: float,
    z_m: float,
    height_m: float,
) -> float:
    if sigma_y_m <= 0 or sigma_z_m <= 0:
        raise ValidationError("Sigma values must be greater than zero.")
    prefactor = q_kg_s / (2.0 * math.pi * u_m_s * sigma_y_m * sigma_z_m)
    lateral = math.exp(-(y_m**2) / (2.0 * sigma_y_m**2))
    vertical = math.exp(-((z_m - height_m) ** 2) / (2.0 * sigma_z_m**2)) + math.exp(-((z_m + height_m) ** 2) / (2.0 * sigma_z_m**2))
    return prefactor * lateral * vertical


def _mass_concentration_to_ppm(c_mass_kg_m3: float, temp_k: float, pressure_pa: float, mw_kg_mol: float) -> float:
    return 1.0e6 * (c_mass_kg_m3 * R_UNIVERSAL * temp_k) / (mw_kg_mol * pressure_pa)


def _threshold_crossing_distance(x_values: list[float], y_values: list[float], target: float) -> float | None:
    if not x_values or not y_values:
        return None
    qualifying = [idx for idx, y_val in enumerate(y_values) if y_val >= target]
    if not qualifying:
        return None
    max_idx = max(qualifying)
    if max_idx >= len(x_values) - 1:
        return x_values[max_idx]
    x0 = x_values[max_idx]
    x1 = x_values[max_idx + 1]
    y0 = y_values[max_idx]
    y1 = y_values[max_idx + 1]
    if y0 == y1:
        return x0
    ratio = (target - y0) / (y1 - y0)
    ratio = min(max(ratio, 0.0), 1.0)
    return x0 + ratio * (x1 - x0)


def _value_at_distance(x_values: list[float], y_values: list[float], target_x: float | None) -> float | None:
    if target_x is None or not x_values or not y_values:
        return None
    if target_x <= x_values[0]:
        return y_values[0]
    if target_x >= x_values[-1]:
        return y_values[-1]
    for idx in range(len(x_values) - 1):
        x0 = x_values[idx]
        x1 = x_values[idx + 1]
        if x0 <= target_x <= x1:
            y0 = y_values[idx]
            y1 = y_values[idx + 1]
            if x1 == x0:
                return y0
            return y0 + (y1 - y0) * ((target_x - x0) / (x1 - x0))
    return None


def _log_space(start: float, stop: float, count: int) -> list[float]:
    log_start = math.log10(start)
    log_stop = math.log10(stop)
    if count == 1:
        return [start]
    return [10 ** (log_start + idx * (log_stop - log_start) / (count - 1)) for idx in range(count)]


def _pasquill_gifford_sigmas(x_m: float, stability_class: str) -> tuple[float, float]:
    stability_class = stability_class.upper()
    x_val = max(x_m, 1.0)
    sigma_y_params = {
        "A": (0.22, 0.0001),
        "B": (0.16, 0.0001),
        "C": (0.11, 0.0001),
        "D": (0.08, 0.0001),
        "E": (0.06, 0.0001),
        "F": (0.04, 0.0001),
    }
    ay, by = sigma_y_params[stability_class]
    sigma_y = ay * x_val / math.sqrt(1.0 + by * x_val)
    sigma_z_map = {
        "A": lambda s: 0.20 * s,
        "B": lambda s: 0.12 * s,
        "C": lambda s: 0.08 * s / math.sqrt(1.0 + 0.0002 * s),
        "D": lambda s: 0.06 * s / math.sqrt(1.0 + 0.0015 * s),
        "E": lambda s: 0.03 * s / (1.0 + 0.0003 * s),
        "F": lambda s: 0.016 * s / (1.0 + 0.0003 * s),
    }
    sigma_z = sigma_z_map[stability_class](x_val)
    return max(sigma_y, 0.1), max(sigma_z, 0.1)


def _merge_concentration_presets(primary_threshold: float, custom_values: list[float]) -> list[float]:
    presets = [0.5 * primary_threshold, 1.0 * primary_threshold, 2.0 * primary_threshold]
    merged = presets + custom_values + [primary_threshold]
    return sorted({round(value, 8) for value in merged if value > 0.0})
