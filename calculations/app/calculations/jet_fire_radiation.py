from __future__ import annotations

import math
from copy import deepcopy
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any

from .base import CalculationModule

WARNING_TEXT = (
    "This calculation is an engineering screening and engineering-support tool for jet-fire flame length and "
    "thermal radiation. Results depend strongly on release rate, fuel composition, combustion efficiency, "
    "radiative fraction, release geometry, atmospheric transmissivity, and receptor location. Point-source "
    "radiation is not suitable for close-range equipment exposure without engineering review. Liquid jet fires "
    "may involve atomisation, rainout, pool fire formation, or two-phase behaviour not fully represented by "
    "the default screening model. Results must be checked by a competent engineer before use in design, "
    "HAZOP/LOPA, emergency planning, or regulatory submissions."
)

CALCULATION_MODE_OPTIONS = ["screening_point_source", "engineering_solid_flame"]
FUEL_PHASE_OPTIONS = ["gas", "liquid", "two_phase"]
FUEL_PRESET_OPTIONS = ["methane", "diesel", "custom_gas", "custom_liquid"]
FLOW_BASIS_OPTIONS = ["burning_mass_flow", "total_release_mass_flow"]
LHV_BASIS_OPTIONS = ["preset_default", "user_lhv"]
RADIATIVE_FRACTION_BASIS_OPTIONS = [
    "default_by_fuel",
    "user_defined",
    "cook_velocity_correlation",
    "sensitivity_set",
]
TRANSMISSIVITY_BASIS_OPTIONS = ["conservative_1_0", "user_defined"]
SOLID_FLAME_GEOMETRY_OPTIONS = ["tilted_cylinder"]
FLAME_WIDTH_BASIS_OPTIONS = ["width_ratio", "manual_width"]
MASS_FLOW_SOURCE_OPTIONS = ["screening_orifice", "entered_mass_flow"]
JET_DIRECTION_OPTIONS = ["horizontal_downwind", "horizontal_upwind", "vertical_up", "custom_release_angle"]
RECEPTOR_ORIENTATION_OPTIONS = ["Omnidirectional point", "Facing flame"]

# Sharp-edged orifice screening constants. Not a certified discharge model.
SCREENING_ORIFICE_CD = 0.62
SCREENING_METHANE_K = 1.31
SCREENING_METHANE_MW_KG_KMOL = 16.0425
SCREENING_AMBIENT_TEMPERATURE_K = 288.15
SCREENING_ATMOSPHERIC_PRESSURE_PA = 101325.0
SCREENING_GAS_CONSTANT_J_KMOL_K = 8314.462618

DEFAULT_GAS_COMPONENTS = [
    {
        "component": "Methane",
        "molecular_weight_kg_kmol": 16.0425,
        "mole_fraction": 1.0,
        "lhv_mj_kg": 50.0,
    }
]

DEFAULT_LIQUID_COMPONENTS = [
    {
        "component": "Diesel pseudo-component",
        "mass_fraction": 1.0,
        "lhv_mj_kg": 42.8,
        "molecular_weight_kg_kmol": None,
    }
]

DEFAULT_RECEPTORS = [
    {
        "label": "Near-field equipment",
        "x_distance_m": 15.0,
        "crosswind_distance_m": 0.0,
        "receptor_height_m": 1.5,
        "orientation": "Facing flame",
        "notes": "Near-field check",
    },
    {
        "label": "Access walkway",
        "x_distance_m": 25.0,
        "crosswind_distance_m": 0.0,
        "receptor_height_m": 1.5,
        "orientation": "Facing flame",
        "notes": "Occupied route",
    },
    {
        "label": "Muster point",
        "x_distance_m": 50.0,
        "crosswind_distance_m": 0.0,
        "receptor_height_m": 1.5,
        "orientation": "Omnidirectional point",
        "notes": "Reference occupied location",
    },
]

DEFAULT_THRESHOLDS = [
    {"description": "Pain within 60 seconds", "threshold_kw_m2": 2.0},
    {"description": "Injury", "threshold_kw_m2": 5.0},
    {"description": "Potentially lethal exposure", "threshold_kw_m2": 10.0},
    {"description": "Escalation", "threshold_kw_m2": 12.5},
    {"description": "Equipment", "threshold_kw_m2": 37.5},
]

DEFAULT_SENSITIVITY_FRACTIONS = {
    "methane": [0.10, 0.20, 0.30],
    "diesel": [0.20, 0.30, 0.40],
    "custom_gas": [0.10, 0.20, 0.30],
    "custom_liquid": [0.20, 0.30, 0.40],
    "two_phase": [0.15, 0.25, 0.35],
}

METHODOLOGY_LINES = [
    "MODE OVERVIEW",
    "Engineering-support jet-fire consequence module with mandatory point-source screening.",
    "",
    "ASSUMPTIONS",
    "- Heat release is derived from burning mass flow, lower heating value, and combustion efficiency.",
    "- Cook et al. flame length is used for quasi-steady jet fires after any initial fireball has dissipated.",
    "- Point-source radiation is the mandatory baseline for threshold distances and screening comparisons.",
    "- Solid-flame mode in version 1.0.0 uses a numerical tilted-cylinder surface discretisation with user-supplied width guidance.",
    "- Atmospheric transmissivity defaults to 1.0 unless the user supplies an override.",
    "",
    "METHOD TRACE",
    "1. Validate fuel, release, composition, receptor, and threshold inputs.",
    "2. Resolve mixture molecular weight, mixture lower heating value, and radiative fraction basis.",
    "3. Compute heat release rate, Cook flame length, and effective source-point geometry.",
    "4. Evaluate point-source radiation for receptors and thermal threshold contours.",
    "5. Evaluate solid-flame receptor radiation only when geometry is sufficient.",
    "6. Package structured tables, charts, methodology notes, and export context.",
    "",
    "KEY EQUATIONS",
    "Eq. 1  MW_mix = sum(y_i * MW_i)",
    "Eq. 2  w_i = (y_i * MW_i) / sum(y_i * MW_i)",
    "Eq. 3  LHV_mix = sum(w_i * LHV_i)",
    "Eq. 4  Q_MW = eta_c * m_burning * LHV_mix",
    "Eq. 5  L_f = 1.555 * Q_MW^0.467",
    "Eq. 6  q'' = tau_a * chi_r * Q_kW / (4 * pi * R^2)",
    "Eq. 7  E = chi_r * Q_kW / A_f",
]

REFERENCE_LINES = [
    "HSE RR1188: Comparison of consequence modelling methods for jet-fire dimensions; Cook et al. identified as suitable for quasi-steady flame length.",
    "HSE RR1196: Thermal radiation modelling notes covering point-source and solid-flame methods, radiative fraction, view factor, and transmissivity.",
    "NIST Chemistry WebBook: Methane thermochemistry basis for default methane lower heating value reference handling.",
    "Sandia Engine Combustion Network D2 fuel table: Diesel lower heating value default of 42.8 MJ/kg.",
    "NOAA ALOHA restoration guidance: 2, 5, and 10 kW/m² included as optional interpretation markers only.",
]

SEVERITY_ORDER = {"info": 0, "caution": 1, "warning": 2, "critical": 3}
PLAN_VIEW_DEFAULT_HEIGHT_M = 1.5
GRID_SIZE_STANDARD = 121
DISPLAY_FLAME_WIDTH_RATIO = 0.15
DISPLAY_THRESHOLDS = [
    {
        "value_kw_m2": 37.5,
        "label": "Equipment",
        "plain_label": "Equipment",
        "featured": True,
        "severity": "critical",
        "color": "#7f1d1d",
    },
    {
        "value_kw_m2": 12.5,
        "label": "Escalation",
        "plain_label": "Escalation",
        "featured": True,
        "severity": "severe",
        "color": "#b91c1c",
    },
    {
        "value_kw_m2": 10.0,
        "label": "Potentially lethal within 60 seconds",
        "plain_label": "Lethal exposure",
        "featured": False,
        "severity": "high",
        "color": "#ea580c",
    },
    {
        "value_kw_m2": 5.0,
        "label": "Injury",
        "plain_label": "Injury",
        "featured": True,
        "severity": "medium",
        "color": "#f59e0b",
    },
    {
        "value_kw_m2": 2.0,
        "label": "Pain within 60 seconds",
        "plain_label": "Pain",
        "featured": False,
        "severity": "low",
        "color": "#eab308",
    },
    {
        "value_kw_m2": 0.0,
        "label": "Below displayed threshold",
        "plain_label": "Below displayed threshold",
        "featured": False,
        "severity": "background",
        "color": "#dbeafe",
    },
]


class ValidationError(ValueError):
    pass


@dataclass
class JetFireEngineResult:
    title: str
    model_status: str
    module_warning_text: str
    warning_summary: str
    summary_lines: list[str] = field(default_factory=list)
    interpretation_lines: list[str] = field(default_factory=list)
    applicability_notes: list[str] = field(default_factory=list)
    method_lines: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    warning_items: list[dict[str, Any]] = field(default_factory=list)
    assumptions: list[str] = field(default_factory=list)
    references: list[str] = field(default_factory=list)
    inputs_used: dict[str, Any] = field(default_factory=dict)
    input_summary_table: list[dict[str, Any]] = field(default_factory=list)
    fuel_properties_table: list[dict[str, Any]] = field(default_factory=list)
    receptor_rows: list[dict[str, Any]] = field(default_factory=list)
    threshold_results: list[dict[str, Any]] = field(default_factory=list)
    calculation_log_rows: list[dict[str, Any]] = field(default_factory=list)
    outputs: dict[str, Any] = field(default_factory=dict)
    fuel_properties: dict[str, Any] = field(default_factory=dict)
    release_results: dict[str, Any] = field(default_factory=dict)
    flame_results: dict[str, Any] = field(default_factory=dict)
    radiation_results: dict[str, Any] = field(default_factory=dict)
    series: dict[str, Any] = field(default_factory=dict)
    visualisation: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class JetFireRadiationModule(CalculationModule):
    key = "jet-fire-radiation"
    version = "v1.0.0"
    title = "Jet Fire Modelling"
    warning = WARNING_TEXT

    def input_schema(self) -> list[dict[str, Any]]:
        return [
            {"name": "case_name", "label": "Case name", "type": "hidden", "unit": None, "required": False, "default": "Jet Fire Case"},
            {
                "name": "calculation_basis",
                "label": "Calculation basis",
                "type": "hidden",
                "unit": None,
                "required": False,
                "default": "",
            },
            {
                "name": "case_reference",
                "label": "Case reference",
                "type": "text",
                "unit": None,
                "required": False,
                "default": "EIE-JF-001",
                "help_text": "Internal reference carried into exports and report headers.",
            },
            {
                "name": "calculation_mode",
                "label": "Calculation mode",
                "type": "select",
                "unit": None,
                "required": True,
                "default": "screening_point_source",
                "options": CALCULATION_MODE_OPTIONS,
                "help_text": "Screening mode requires mass flow, fuel, and receptor distances. Engineering mode adds solid-flame geometry for near-field review.",
            },
            {
                "name": "fuel_phase",
                "label": "Fuel phase",
                "type": "select",
                "unit": None,
                "required": True,
                "default": "gas",
                "options": FUEL_PHASE_OPTIONS,
                "help_text": "Two-phase remains a preliminary engineering-support path in version 1.0.0.",
            },
            {
                "name": "fuel_preset",
                "label": "Fuel preset",
                "type": "select",
                "unit": None,
                "required": True,
                "default": "methane",
                "options": FUEL_PRESET_OPTIONS,
                "help_text": "Choose methane or diesel defaults, or switch to a structured custom composition table.",
            },
            {
                "name": "mass_flow_source",
                "label": "Mass flow source",
                "type": "select",
                "unit": None,
                "required": False,
                "default": "screening_orifice",
                "options": MASS_FLOW_SOURCE_OPTIONS,
                "help_text": "Screening orifice estimates burning mass flow from hole size and pressure. Switch to entered mass flow only when a release rate is already known.",
            },
            {
                "name": "hole_diameter_mm",
                "label": "Hole size",
                "type": "number",
                "unit": "mm",
                "required": False,
                "default": 10.0,
                "help_text": "Leak hole diameter used by the screening orifice estimate.",
            },
            {
                "name": "upstream_pressure_bar",
                "label": "Pressure",
                "type": "number",
                "unit": "bar g",
                "required": False,
                "default": 10.0,
                "help_text": "Gauge pressure. The screening estimate adds 1.01325 bar to obtain absolute stagnation pressure.",
            },
            {
                "name": "wind_speed_m_s",
                "label": "Wind",
                "type": "number",
                "unit": "m/s",
                "required": False,
                "default": 5.0,
                "help_text": "Wind speed used for the screening flame tilt. Not a certified wind-bent trajectory.",
            },
            {
                "name": "jet_direction",
                "label": "Direction",
                "type": "select",
                "unit": None,
                "required": False,
                "default": "horizontal_downwind",
                "options": JET_DIRECTION_OPTIONS,
                "help_text": "Horizontal jet pointing downwind is the meeting-picture default.",
            },
            {
                "name": "mass_flow_kg_s",
                "label": "Mass flow",
                "type": "number",
                "unit": "kg/s",
                "required": True,
                "default": 0.093,
                "help_text": "Burning mass flow. Filled from the screening orifice estimate unless Advanced uses an entered mass flow.",
            },
            {
                "name": "flow_basis",
                "label": "Flow basis",
                "type": "select",
                "unit": None,
                "required": True,
                "default": "burning_mass_flow",
                "options": FLOW_BASIS_OPTIONS,
                "help_text": "Use total release mass flow only when you also define a burning fraction.",
            },
            {
                "name": "burning_fraction",
                "label": "Burning fraction",
                "type": "number",
                "unit": "-",
                "required": False,
                "default": 1.0,
                "help_text": "Applied only when total release mass flow is entered.",
            },
            {
                "name": "combustion_efficiency",
                "label": "Combustion efficiency",
                "type": "number",
                "unit": "-",
                "required": True,
                "default": 1.0,
                "help_text": "Version 1.0.0 assumes 1.0 by default. Adjust only when the engineering basis requires it.",
            },
            {
                "name": "lhv_basis",
                "label": "Lower heating value basis",
                "type": "select",
                "unit": None,
                "required": True,
                "default": "preset_default",
                "options": LHV_BASIS_OPTIONS,
                "help_text": "Keep the preset or mixture-derived LHV unless an approved engineering override is required.",
            },
            {
                "name": "user_lhv_mj_kg",
                "label": "User lower heating value",
                "type": "number",
                "unit": "MJ/kg",
                "required": False,
                "default": 50.0,
                "help_text": "Used only when the LHV basis is switched to a user override.",
            },
            {
                "name": "gas_components",
                "label": "Gas composition table",
                "type": "table",
                "unit": None,
                "required": False,
                "default": deepcopy(DEFAULT_GAS_COMPONENTS),
                "help_text": "Each custom gas row requires component name, molecular weight, mole fraction, and LHV.",
            },
            {
                "name": "liquid_components",
                "label": "Liquid pseudo-component table",
                "type": "table",
                "unit": None,
                "required": False,
                "default": deepcopy(DEFAULT_LIQUID_COMPONENTS),
                "help_text": "Each custom liquid row requires component name, mass fraction, and LHV. Molecular weight is optional.",
            },
            {
                "name": "radiative_fraction_basis",
                "label": "Radiative fraction basis",
                "type": "select",
                "unit": None,
                "required": True,
                "default": "default_by_fuel",
                "options": RADIATIVE_FRACTION_BASIS_OPTIONS,
                "help_text": "Sensitivity mode generates multiple radiation series for screening comparison.",
            },
            {
                "name": "radiative_fraction_user",
                "label": "User radiative fraction",
                "type": "number",
                "unit": "-",
                "required": False,
                "default": 0.20,
                "help_text": "Used only when the basis is user-defined.",
            },
            {
                "name": "jet_velocity_m_s",
                "label": "Jet velocity",
                "type": "number",
                "unit": "m/s",
                "required": False,
                "default": 80.0,
                "help_text": "Required only when the optional Cook velocity radiative-fraction correlation is used.",
            },
            {
                "name": "sensitivity_radiative_fractions",
                "label": "Sensitivity radiative fractions",
                "type": "table",
                "unit": None,
                "required": False,
                "default": [{"fraction": 0.10}, {"fraction": 0.20}, {"fraction": 0.30}],
                "help_text": "Optional sensitivity values used when the radiative-fraction basis is set to sensitivity mode.",
            },
            {
                "name": "atmospheric_transmissivity_basis",
                "label": "Atmospheric transmissivity basis",
                "type": "select",
                "unit": None,
                "required": True,
                "default": "conservative_1_0",
                "options": TRANSMISSIVITY_BASIS_OPTIONS,
                "help_text": "The default ignores attenuation and is conservative for received radiation.",
            },
            {
                "name": "atmospheric_transmissivity",
                "label": "Atmospheric transmissivity",
                "type": "number",
                "unit": "-",
                "required": False,
                "default": 1.0,
                "help_text": "Used only when the transmissivity basis is set to a manual override.",
            },
            {
                "name": "release_height_m",
                "label": "Release height",
                "type": "number",
                "unit": "m",
                "required": True,
                "default": 2.0,
                "help_text": "Height of the leak above grade. The meeting picture default is 2 m.",
            },
            {
                "name": "release_angle_deg",
                "label": "Release angle",
                "type": "number",
                "unit": "deg",
                "required": True,
                "default": 0.0,
                "help_text": "Jet exit angle. Horizontal downwind is 0 deg. A screening wind tilt is applied on top of this for the drawn flame and source point.",
            },
            {
                "name": "solid_flame_geometry",
                "label": "Solid flame geometry",
                "type": "select",
                "unit": None,
                "required": False,
                "default": "tilted_cylinder",
                "options": SOLID_FLAME_GEOMETRY_OPTIONS,
                "help_text": "Version 1.0.0 supports a tilted-cylinder engineering representation only.",
            },
            {
                "name": "flame_width_basis",
                "label": "Flame width basis",
                "type": "select",
                "unit": None,
                "required": False,
                "default": "width_ratio",
                "options": FLAME_WIDTH_BASIS_OPTIONS,
                "help_text": "Cook provides length only, so a user width or width ratio is required for the solid-flame surface area.",
            },
            {
                "name": "flame_width_m",
                "label": "Manual flame width",
                "type": "number",
                "unit": "m",
                "required": False,
                "default": 1.0,
                "help_text": "Used only when the flame-width basis is set to a manual width.",
            },
            {
                "name": "flame_width_ratio",
                "label": "Flame width ratio",
                "type": "number",
                "unit": "-",
                "required": False,
                "default": 0.12,
                "help_text": "Version 1.0.0 multiplies this ratio by the Cook flame length when width-ratio mode is selected.",
            },
            {
                "name": "receptors",
                "label": "Receptors",
                "type": "table",
                "unit": None,
                "required": True,
                "default": deepcopy(DEFAULT_RECEPTORS),
                "help_text": "Row fields: label, x distance, crosswind distance, receptor height, orientation, and notes.",
            },
            {
                "name": "thresholds",
                "label": "Thermal thresholds",
                "type": "table",
                "unit": None,
                "required": True,
                "default": deepcopy(DEFAULT_THRESHOLDS),
                "help_text": "2, 5, and 10 kW/m² align with ALOHA interpretation markers. 12.5 and 37.5 kW/m² remain configurable escalation markers.",
            },
            {
                "name": "calculation_notes",
                "label": "Calculation notes",
                "type": "textarea",
                "unit": None,
                "required": False,
                "default": "",
                "help_text": "Optional engineering notes carried into the saved result snapshot and exports.",
            },
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        validated = dict(payload)
        validated["case_name"] = str(validated.get("case_name", "Jet Fire Case")).strip() or "Jet Fire Case"
        validated["calculation_basis"] = str(validated.get("calculation_basis", "")).strip()
        validated["case_reference"] = str(validated.get("case_reference", "")).strip()
        validated["calculation_notes"] = str(validated.get("calculation_notes", "")).strip()
        validated["calculation_mode"] = _parse_choice(
            validated.get("calculation_mode", "screening_point_source"),
            CALCULATION_MODE_OPTIONS,
            "calculation_mode",
        )
        validated["fuel_phase"] = _parse_choice(validated.get("fuel_phase", "gas"), FUEL_PHASE_OPTIONS, "fuel_phase")
        validated["fuel_preset"] = _parse_choice(validated.get("fuel_preset", "methane"), FUEL_PRESET_OPTIONS, "fuel_preset")
        _validate_preset_compatibility(validated["fuel_phase"], validated["fuel_preset"])
        validated["flow_basis"] = _parse_choice(
            validated.get("flow_basis", "burning_mass_flow"),
            FLOW_BASIS_OPTIONS,
            "flow_basis",
        )
        validated["lhv_basis"] = _parse_choice(
            validated.get("lhv_basis", "preset_default"),
            LHV_BASIS_OPTIONS,
            "lhv_basis",
        )
        validated["radiative_fraction_basis"] = _parse_choice(
            validated.get("radiative_fraction_basis", "default_by_fuel"),
            RADIATIVE_FRACTION_BASIS_OPTIONS,
            "radiative_fraction_basis",
        )
        validated["atmospheric_transmissivity_basis"] = _parse_choice(
            validated.get("atmospheric_transmissivity_basis", "conservative_1_0"),
            TRANSMISSIVITY_BASIS_OPTIONS,
            "atmospheric_transmissivity_basis",
        )
        validated["solid_flame_geometry"] = _parse_choice(
            validated.get("solid_flame_geometry", "tilted_cylinder"),
            SOLID_FLAME_GEOMETRY_OPTIONS,
            "solid_flame_geometry",
        )
        validated["flame_width_basis"] = _parse_choice(
            validated.get("flame_width_basis", "width_ratio"),
            FLAME_WIDTH_BASIS_OPTIONS,
            "flame_width_basis",
        )

        validated["mass_flow_source"] = _parse_choice(
            validated.get("mass_flow_source", "entered_mass_flow"),
            MASS_FLOW_SOURCE_OPTIONS,
            "mass_flow_source",
        )
        validated["hole_diameter_mm"] = _parse_float(validated.get("hole_diameter_mm", 10.0), "hole_diameter_mm", minimum=0.0)
        validated["upstream_pressure_bar"] = _parse_float(
            validated.get("upstream_pressure_bar", 10.0),
            "upstream_pressure_bar",
            minimum=0.0,
        )
        validated["wind_speed_m_s"] = _parse_float(validated.get("wind_speed_m_s", 5.0), "wind_speed_m_s", minimum=0.0)
        validated["jet_direction"] = _parse_choice(
            validated.get("jet_direction", "horizontal_downwind"),
            JET_DIRECTION_OPTIONS,
            "jet_direction",
        )
        if "mass_flow_source" not in payload or payload.get("mass_flow_source") in (None, ""):
            validated["mass_flow_source"] = "entered_mass_flow"
        screening = _screening_orifice_estimate(
            hole_diameter_mm=validated["hole_diameter_mm"],
            pressure_bar_g=validated["upstream_pressure_bar"],
            molecular_weight_kg_kmol=SCREENING_METHANE_MW_KG_KMOL,
            heat_capacity_ratio=SCREENING_METHANE_K,
        )
        validated["screening_orifice"] = screening
        if validated["mass_flow_source"] == "screening_orifice":
            if screening["mass_flow_kg_s"] <= 0.0:
                raise ValidationError("Screening orifice mass flow must be greater than 0. Check hole size and pressure.")
            validated["mass_flow_kg_s"] = screening["mass_flow_kg_s"]
            validated["flow_basis"] = "burning_mass_flow"
        else:
            validated["mass_flow_kg_s"] = _parse_float(validated.get("mass_flow_kg_s"), "mass_flow_kg_s", minimum=0.0)
            if validated["mass_flow_kg_s"] <= 0.0:
                raise ValidationError("mass_flow_kg_s must be greater than 0.")
        direction_angle = {
            "horizontal_downwind": 0.0,
            "horizontal_upwind": 180.0,
            "vertical_up": 90.0,
        }
        if validated["jet_direction"] in direction_angle:
            validated["release_angle_deg"] = direction_angle[validated["jet_direction"]]
        validated["burning_fraction"] = _parse_float(validated.get("burning_fraction", 1.0), "burning_fraction", minimum=0.0)
        if validated["flow_basis"] == "total_release_mass_flow" and not 0.0 < validated["burning_fraction"] <= 1.0:
            raise ValidationError("burning_fraction must be > 0 and <= 1 when total release mass flow is entered.")
        if validated["flow_basis"] == "burning_mass_flow":
            validated["burning_fraction"] = 1.0

        validated["combustion_efficiency"] = _parse_float(
            validated.get("combustion_efficiency", 1.0),
            "combustion_efficiency",
            minimum=0.0,
        )
        if not 0.0 < validated["combustion_efficiency"] <= 1.0:
            raise ValidationError("combustion_efficiency must be > 0 and <= 1.")

        validated["user_lhv_mj_kg"] = _parse_optional_float(validated.get("user_lhv_mj_kg"), "user_lhv_mj_kg", minimum=0.0)
        validated["radiative_fraction_user"] = _parse_optional_float(
            validated.get("radiative_fraction_user"),
            "radiative_fraction_user",
            minimum=0.0,
        )
        if validated["radiative_fraction_user"] is not None and not 0.0 < validated["radiative_fraction_user"] <= 1.0:
            raise ValidationError("radiative_fraction_user must be > 0 and <= 1.")

        validated["jet_velocity_m_s"] = _parse_optional_float(validated.get("jet_velocity_m_s"), "jet_velocity_m_s", minimum=0.0)
        if validated["radiative_fraction_basis"] == "cook_velocity_correlation" and validated["jet_velocity_m_s"] is None:
            raise ValidationError("jet_velocity_m_s is required when cook_velocity_correlation is selected.")

        validated["atmospheric_transmissivity"] = _parse_optional_float(
            validated.get("atmospheric_transmissivity"),
            "atmospheric_transmissivity",
            minimum=0.0,
        )
        if validated["atmospheric_transmissivity_basis"] == "user_defined":
            if validated["atmospheric_transmissivity"] is None:
                raise ValidationError("atmospheric_transmissivity is required when a transmissivity override is selected.")
            if not 0.0 < validated["atmospheric_transmissivity"] <= 1.0:
                raise ValidationError("atmospheric_transmissivity must be > 0 and <= 1.")
        else:
            validated["atmospheric_transmissivity"] = 1.0

        validated["release_height_m"] = _parse_float(validated.get("release_height_m"), "release_height_m", minimum=0.0)
        validated["release_angle_deg"] = _parse_float(validated.get("release_angle_deg"), "release_angle_deg")
        validated["flame_width_m"] = _parse_optional_float(validated.get("flame_width_m"), "flame_width_m", minimum=0.0)
        validated["flame_width_ratio"] = _parse_optional_float(
            validated.get("flame_width_ratio"),
            "flame_width_ratio",
            minimum=0.0,
        )
        if validated["calculation_mode"] == "engineering_solid_flame":
            if validated["flame_width_basis"] == "manual_width" and (validated["flame_width_m"] is None or validated["flame_width_m"] <= 0.0):
                raise ValidationError("flame_width_m must be greater than 0 when the manual flame width basis is selected.")
            if validated["flame_width_basis"] == "width_ratio" and (validated["flame_width_ratio"] is None or validated["flame_width_ratio"] <= 0.0):
                raise ValidationError("flame_width_ratio must be greater than 0 when width_ratio is selected.")

        validated["gas_components"] = _coerce_gas_components(validated.get("gas_components", deepcopy(DEFAULT_GAS_COMPONENTS)))
        validated["liquid_components"] = _coerce_liquid_components(
            validated.get("liquid_components", deepcopy(DEFAULT_LIQUID_COMPONENTS))
        )
        validated["receptors"] = _coerce_receptors(validated.get("receptors", deepcopy(DEFAULT_RECEPTORS)))
        if not validated["receptors"]:
            raise ValidationError("At least one receptor row is required.")
        validated["thresholds"] = _coerce_thresholds(validated.get("thresholds", deepcopy(DEFAULT_THRESHOLDS)))
        if not validated["thresholds"]:
            raise ValidationError("At least one threshold row is required.")
        validated["sensitivity_radiative_fractions"] = _coerce_sensitivity_rows(
            validated.get("sensitivity_radiative_fractions")
        )
        return validated

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        validated = self.validate(payload)
        engine_result = _run_jet_fire_engine(validated)
        primary_fluxes = [row["selected_radiation_kw_m2"] for row in engine_result.receptor_rows if row.get("selected_radiation_kw_m2") is not None]
        max_flux = max(primary_fluxes) if primary_fluxes else 0.0
        highest_threshold = engine_result.outputs.get("highest_threshold_exceeded_kw_m2")
        selected_cell = _risk_matrix_cell(max_flux)
        summary_chart_rows = [
            {"label": f"{row['threshold_kw_m2']:g} kW/m²", "value": float(row["source_radius_m"] or 0.0)}
            for row in engine_result.threshold_results
            if row.get("source_radius_m") is not None
        ]
        calculation_timestamp = datetime.now(timezone.utc).isoformat()
        warning_count = len(engine_result.warning_items)
        review_note = _build_review_note(engine_result.model_status, max_flux, warning_count)

        return {
            "warning": self.warning,
            "metrics": {
                "model_status": engine_result.model_status,
                "heat_release_rate_mw": round(float(engine_result.release_results.get("heat_release_mw", 0.0)), 6),
                "flame_length_m": round(float(engine_result.flame_results.get("flame_length_m", 0.0)), 6),
                "max_receptor_radiation_kw_m2": round(max_flux, 6),
                "radiative_fraction_used": round(float(engine_result.radiation_results.get("radiative_fraction_used", 0.0)), 6),
                "highest_threshold_exceeded_kw_m2": highest_threshold if highest_threshold is not None else "<2",
                "warning_count": warning_count,
            },
            "recommendations": {
                "review_note": review_note,
                "workflow_hint": "Progress to Checked, Approved, or Issued only after competent engineering review of assumptions and warnings.",
                "warning_summary": engine_result.warning_summary,
                "highest_threshold_exceeded_kw_m2": highest_threshold,
                "model_status": engine_result.model_status,
            },
            "chart": {
                "title": "Point-source threshold radii",
                "series": summary_chart_rows[:8],
                "radiation_vs_distance": engine_result.series.get("radiation_profile", {}),
                "threshold_bars": engine_result.series.get("threshold_distance_profile", []),
                "sensitivity": engine_result.series.get("sensitivity_profiles", []),
            },
            "visualisation": engine_result.visualisation,
            "risk_matrix": {
                "title": "Thermal Radiation Screening Position",
                "rows": ["Exposure Limited", "Injury Credible", "Escalation Required"],
                "columns": ["Routine", "Review", "Critical"],
                "selected": selected_cell,
            },
            "log": [row["note"] for row in engine_result.calculation_log_rows if row.get("note")],
            "module_version": self.version,
            "calculation_timestamp": calculation_timestamp,
            "run_by": actor_name,
            "module_result": engine_result.to_dict(),
        }

    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        module_result = result.get("module_result", {}) if isinstance(result, dict) else {}
        visualisation = module_result.get("visualisation", {}) or {}
        return {
            "export_title": "Jet Fire Flame Length and Thermal Radiation Calculation",
            "module_key": self.key,
            "module_version": result.get("module_version"),
            "run_by": result.get("run_by"),
            "calculation_timestamp": result.get("calculation_timestamp"),
            "warning": result.get("warning"),
            "warning_summary": module_result.get("warning_summary"),
            "input_summary": module_result.get("input_summary_table", []),
            "fuel_properties": module_result.get("fuel_properties_table", []),
            "assumptions": module_result.get("assumptions", []),
            "warnings": module_result.get("warning_items", []),
            "key_results": [
                {"label": "Model status", "value": module_result.get("model_status"), "unit": None},
                {"label": "Heat release rate", "value": module_result.get("release_results", {}).get("heat_release_mw"), "unit": "MW"},
                {"label": "Flame length", "value": module_result.get("flame_results", {}).get("flame_length_m"), "unit": "m"},
                {
                    "label": "Maximum receptor radiation",
                    "value": module_result.get("radiation_results", {}).get("max_selected_radiation_kw_m2"),
                    "unit": "kW/m²",
                },
                {
                    "label": "Highest threshold exceeded",
                    "value": module_result.get("outputs", {}).get("highest_threshold_exceeded_kw_m2"),
                    "unit": "kW/m²",
                },
            ],
            "receptor_radiation_table": module_result.get("receptor_rows", []),
            "threshold_table": module_result.get("threshold_results", []),
            "chart_data": module_result.get("series", {}),
            "calculation_log": module_result.get("calculation_log_rows", []),
            "methodology_notes": module_result.get("method_lines", []),
            "interpretation_notes": module_result.get("interpretation_lines", []),
            "references": module_result.get("references", []),
            "visualisation_export": {
                "plan_view": visualisation.get("plan_view", {}),
                "elevation_view": visualisation.get("elevation_view", {}),
                "plan_view_grid": visualisation.get("plan_view", {}),
                "elevation_view_grid": visualisation.get("elevation_view", {}),
                "plan_slices": visualisation.get("plan_slices", []),
                "elevation_slices": visualisation.get("elevation_slices", []),
                "contour_summary": visualisation.get("contour_summary", []),
                "plot_metadata": visualisation.get("plot_metadata", {}),
                "display_warnings": visualisation.get("display_warnings", []),
                "display_thresholds": visualisation.get("display_thresholds", []),
                "flame_geometry": visualisation.get("flame_geometry", {}),
            },
        }


def _parse_choice(value: Any, options: list[str], field_name: str) -> str:
    text = str(value).strip()
    if text not in options:
        raise ValidationError(f"{field_name} must be one of: {', '.join(options)}.")
    return text


def _parse_float(value: Any, field_name: str, minimum: float | None = None) -> float:
    try:
        number = float(value)
    except Exception as exc:
        raise ValidationError(f"{field_name} must be a valid number.") from exc
    if minimum is not None and number < minimum:
        raise ValidationError(f"{field_name} must be >= {minimum:g}.")
    return number


def _parse_optional_float(value: Any, field_name: str, minimum: float | None = None) -> float | None:
    if value in (None, ""):
        return None
    return _parse_float(value, field_name, minimum=minimum)


def _validate_preset_compatibility(fuel_phase: str, fuel_preset: str) -> None:
    if fuel_phase == "gas" and fuel_preset not in {"methane", "custom_gas"}:
        raise ValidationError("fuel_preset must be methane or custom_gas when fuel_phase=gas.")
    if fuel_phase == "liquid" and fuel_preset not in {"diesel", "custom_liquid"}:
        raise ValidationError("fuel_preset must be diesel or custom_liquid when fuel_phase=liquid.")


def _coerce_gas_components(value: Any) -> list[dict[str, Any]]:
    rows = value if isinstance(value, list) else deepcopy(DEFAULT_GAS_COMPONENTS)
    cleaned: list[dict[str, Any]] = []
    for index, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            raise ValidationError("gas_components must be a list of component rows.")
        component = str(row.get("component", "")).strip() or f"Gas component {index}"
        mw = _parse_optional_float(row.get("molecular_weight_kg_kmol"), f"{component} molecular_weight_kg_kmol", minimum=0.0)
        mole_fraction = _parse_optional_float(row.get("mole_fraction"), f"{component} mole_fraction", minimum=0.0)
        lhv = _parse_optional_float(row.get("lhv_mj_kg"), f"{component} lhv_mj_kg", minimum=0.0)
        cleaned.append(
            {
                "component": component,
                "molecular_weight_kg_kmol": mw,
                "mole_fraction": mole_fraction,
                "lhv_mj_kg": lhv,
            }
        )
    return cleaned


def _coerce_liquid_components(value: Any) -> list[dict[str, Any]]:
    rows = value if isinstance(value, list) else deepcopy(DEFAULT_LIQUID_COMPONENTS)
    cleaned: list[dict[str, Any]] = []
    for index, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            raise ValidationError("liquid_components must be a list of component rows.")
        component = str(row.get("component", "")).strip() or f"Liquid component {index}"
        mass_fraction = _parse_optional_float(row.get("mass_fraction"), f"{component} mass_fraction", minimum=0.0)
        lhv = _parse_optional_float(row.get("lhv_mj_kg"), f"{component} lhv_mj_kg", minimum=0.0)
        mw = _parse_optional_float(row.get("molecular_weight_kg_kmol"), f"{component} molecular_weight_kg_kmol", minimum=0.0)
        cleaned.append(
            {
                "component": component,
                "mass_fraction": mass_fraction,
                "lhv_mj_kg": lhv,
                "molecular_weight_kg_kmol": mw,
            }
        )
    return cleaned


def _coerce_receptors(value: Any) -> list[dict[str, Any]]:
    rows = value if isinstance(value, list) else deepcopy(DEFAULT_RECEPTORS)
    cleaned: list[dict[str, Any]] = []
    for index, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            raise ValidationError("receptors must be a list of receptor rows.")
        label = str(row.get("label", "")).strip() or f"Receptor {index}"
        orientation = str(row.get("orientation", "Facing flame")).strip() or "Facing flame"
        if orientation not in RECEPTOR_ORIENTATION_OPTIONS:
            orientation = "Facing flame"
        cleaned.append(
            {
                "label": label,
                "x_distance_m": _parse_float(row.get("x_distance_m"), f"{label} x_distance_m", minimum=0.0),
                "crosswind_distance_m": _parse_float(row.get("crosswind_distance_m", 0.0), f"{label} crosswind_distance_m"),
                "receptor_height_m": _parse_float(row.get("receptor_height_m", 1.5), f"{label} receptor_height_m", minimum=0.0),
                "orientation": orientation,
                "notes": str(row.get("notes", "")).strip(),
            }
        )
    return cleaned


def _coerce_thresholds(value: Any) -> list[dict[str, Any]]:
    rows = value if isinstance(value, list) else deepcopy(DEFAULT_THRESHOLDS)
    cleaned: list[dict[str, Any]] = []
    for index, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            raise ValidationError("thresholds must be a list of threshold rows.")
        threshold_kw_m2 = _parse_float(row.get("threshold_kw_m2"), f"threshold row {index}", minimum=0.0)
        if threshold_kw_m2 <= 0.0:
            raise ValidationError("threshold_kw_m2 must be greater than 0.")
        cleaned.append(
            {
                "description": str(row.get("description", "")).strip() or f"Threshold {threshold_kw_m2:g} kW/m²",
                "threshold_kw_m2": threshold_kw_m2,
            }
        )
    return sorted(cleaned, key=lambda item: item["threshold_kw_m2"])


def _coerce_sensitivity_rows(value: Any) -> list[float]:
    if value in (None, ""):
        return []
    if not isinstance(value, list):
        raise ValidationError("sensitivity_radiative_fractions must be a list of fraction rows.")
    fractions: list[float] = []
    for index, row in enumerate(value, start=1):
        if not isinstance(row, dict):
            raise ValidationError("sensitivity_radiative_fractions rows must be objects with a fraction value.")
        fraction = _parse_float(row.get("fraction"), f"sensitivity fraction {index}", minimum=0.0)
        if not 0.0 < fraction <= 1.0:
            raise ValidationError("Sensitivity radiative fractions must be > 0 and <= 1.")
        fractions.append(round(fraction, 6))
    return sorted(set(fractions))



def _screening_orifice_estimate(
    *,
    hole_diameter_mm: float,
    pressure_bar_g: float,
    molecular_weight_kg_kmol: float,
    heat_capacity_ratio: float,
) -> dict[str, Any]:
    """Sharp-edged gas orifice screening estimate. Not a certified discharge model.

    Uses the ideal-gas critical-pressure test and the choked-gas orifice equation
    when the release is sonic, otherwise the subcritical gas orifice equation.
    Pressure is entered as bar gauge. Absolute stagnation pressure is
    P_g + 1.01325 bar. Discharge coefficient Cd = 0.62. Compressibility Z = 1.
    Ambient temperature is a screening value of 15 C, not a surveyed process temperature.
    """
    diameter_m = max(float(hole_diameter_mm), 0.0) / 1000.0
    area_m2 = math.pi * (diameter_m / 2.0) ** 2
    pressure_abs_pa = (max(float(pressure_bar_g), 0.0) + 1.01325) * 1.0e5
    k = float(heat_capacity_ratio)
    mw = max(float(molecular_weight_kg_kmol), 1.0e-6)
    rs = SCREENING_GAS_CONSTANT_J_KMOL_K / mw
    temperature_k = SCREENING_AMBIENT_TEMPERATURE_K
    downstream_pa = SCREENING_ATMOSPHERIC_PRESSURE_PA
    critical_ratio = (2.0 / (k + 1.0)) ** (k / (k - 1.0))
    choked = pressure_abs_pa > 0.0 and (downstream_pa / pressure_abs_pa) <= critical_ratio
    exit_velocity_m_s = math.sqrt(max(k * rs * temperature_k * 2.0 / (k + 1.0), 0.0))
    if area_m2 <= 0.0 or pressure_abs_pa <= 0.0:
        mass_flow = 0.0
        regime = "invalid screening orifice"
    elif choked:
        mass_flow = (
            SCREENING_ORIFICE_CD
            * area_m2
            * pressure_abs_pa
            * math.sqrt(k / (rs * temperature_k))
            * (2.0 / (k + 1.0)) ** ((k + 1.0) / (2.0 * (k - 1.0)))
        )
        regime = "choked gas screening"
    else:
        ratio = min(max(downstream_pa / pressure_abs_pa, 1.0e-9), 1.0)
        bracket = max(ratio ** (2.0 / k) - ratio ** ((k + 1.0) / k), 0.0)
        mass_flow = (
            SCREENING_ORIFICE_CD
            * area_m2
            * pressure_abs_pa
            * math.sqrt((2.0 * k) / (rs * temperature_k * (k - 1.0)) * bracket)
        )
        rho_exit = downstream_pa / rs / temperature_k
        exit_velocity_m_s = mass_flow / max(rho_exit * area_m2, 1.0e-12)
        regime = "subcritical gas screening"
    return {
        "label": "Screening orifice estimate",
        "is_certified_discharge_model": False,
        "mass_flow_kg_s": round(max(mass_flow, 0.0), 6),
        "hole_diameter_mm": round(float(hole_diameter_mm), 6),
        "pressure_bar_g": round(float(pressure_bar_g), 6),
        "pressure_abs_bar": round(pressure_abs_pa / 1.0e5, 6),
        "discharge_coefficient": SCREENING_ORIFICE_CD,
        "heat_capacity_ratio": round(k, 6),
        "molecular_weight_kg_kmol": round(mw, 6),
        "temperature_c": 15.0,
        "regime": regime,
        "exit_velocity_m_s": round(exit_velocity_m_s, 6),
        "note": (
            "Screening only. Sharp-edged orifice, Cd = 0.62, methane defaults, 15 C, Z = 1. "
            "Pressure is treated as bar gauge. Not a certified discharge model."
        ),
    }


def _screening_wind_tilt_deg(wind_speed_m_s: float, jet_velocity_m_s: float, flame_length_m: float) -> float:
    """Screening tilt of the flame axis from the jet exit direction.

    Momentum ratio U_wind / U_jet plus a small Froude buoyancy lift.
    Not a Chamberlain, Johnson, or API 521 certified trajectory.
    """
    jet_velocity = max(float(jet_velocity_m_s), 1.0)
    wind_speed = max(float(wind_speed_m_s), 0.0)
    momentum = math.atan(wind_speed / jet_velocity)
    buoyancy = math.atan((9.81 * max(float(flame_length_m), 0.0)) / (jet_velocity * jet_velocity))
    return math.degrees(min(momentum + buoyancy, math.radians(25.0)))


def _flame_axis_from_direction(jet_direction: str, exit_angle_deg: float, tilt_deg: float) -> tuple[float, float]:
    if jet_direction == "vertical_up":
        return 90.0 - tilt_deg, 0.0
    if jet_direction == "horizontal_upwind":
        return 180.0 - tilt_deg, 180.0
    if jet_direction == "horizontal_downwind":
        return tilt_deg, 0.0
    heading = 0.0 if math.cos(math.radians(exit_angle_deg)) >= 0.0 else 180.0
    return exit_angle_deg + tilt_deg, heading


def _run_jet_fire_engine(validated: dict[str, Any]) -> JetFireEngineResult:
    warning_items: list[dict[str, Any]] = []
    assumptions: list[str] = []
    calculation_log_rows: list[dict[str, Any]] = []

    def add_warning(severity: str, code: str, message: str) -> None:
        warning_items.append({"severity": severity, "code": code, "message": message})

    def add_log(step: str, calculation: str, value: Any, unit: str | None, note: str) -> None:
        calculation_log_rows.append(
            {"step": step, "calculation": calculation, "value": value, "unit": unit, "note": note}
        )

    burning_mass_flow_kg_s = (
        validated["mass_flow_kg_s"]
        if validated["flow_basis"] == "burning_mass_flow"
        else validated["mass_flow_kg_s"] * validated["burning_fraction"]
    )
    add_log("1", "Burning mass flow", round(burning_mass_flow_kg_s, 6), "kg/s", "Resolved from the selected flow basis.")

    fuel_resolution = _resolve_fuel_properties(validated, add_warning, add_log)
    if fuel_resolution["warnings"]:
        for warning in fuel_resolution["warnings"]:
            add_warning(warning["severity"], warning["code"], warning["message"])
    assumptions.extend(fuel_resolution["assumptions"])

    heat_release_mw = validated["combustion_efficiency"] * burning_mass_flow_kg_s * fuel_resolution["lhv_mix_mj_kg"]
    heat_release_kw = heat_release_mw * 1000.0
    add_log("2", "Heat release rate", round(heat_release_mw, 6), "MW", "eta_c * m_burning * LHV_mix")
    if heat_release_mw < 0.001:
        add_warning("warning", "low_heat_release", "Very low heat release; Cook correlation may not be meaningful.")

    flame_length_m = 1.555 * (heat_release_mw ** 0.467)
    screening = validated.get("screening_orifice") or {}
    jet_exit_velocity_m_s = float(screening.get("exit_velocity_m_s") or validated.get("jet_velocity_m_s") or 80.0)
    tilt_angle_deg = _screening_wind_tilt_deg(
        validated.get("wind_speed_m_s", 0.0),
        jet_exit_velocity_m_s,
        flame_length_m,
    )
    flame_axis_deg, heading_deg = _flame_axis_from_direction(
        validated.get("jet_direction", "horizontal_downwind"),
        validated["release_angle_deg"],
        tilt_angle_deg,
    )
    lift_off_m = 0.0
    theta_rad = math.radians(flame_axis_deg)
    heading_rad = math.radians(heading_deg)
    source_point = {
        "x_m": 0.5 * flame_length_m * math.cos(theta_rad) * math.cos(heading_rad),
        "y_m": 0.5 * flame_length_m * math.cos(theta_rad) * math.sin(heading_rad),
        "z_m": validated["release_height_m"] + 0.5 * flame_length_m * math.sin(theta_rad),
    }
    validated["flame_axis_deg"] = flame_axis_deg
    validated["tilt_angle_deg"] = tilt_angle_deg
    validated["heading_deg"] = heading_deg
    validated["lift_off_m"] = lift_off_m
    validated["jet_exit_velocity_m_s"] = jet_exit_velocity_m_s
    add_log("3", "Cook flame length", round(flame_length_m, 6), "m", "Cook et al. quasi-steady flame-length correlation.")
    add_log(
        "3b",
        "Screening wind tilt",
        round(tilt_angle_deg, 6),
        "deg",
        "Screening momentum-ratio tilt from the jet exit axis. Not a certified wind-bent trajectory.",
    )
    if validated.get("mass_flow_source") == "screening_orifice":
        assumptions.append(str(screening.get("note") or "Screening orifice estimate used for burning mass flow."))
        assumptions.append(
            "Flame drawing uses a screening wind tilt of the Cook flame length. This is not a certified discharge or trajectory model."
        )

    radiative_fraction_resolution = _resolve_radiative_fraction(validated, fuel_resolution, add_warning, add_log)
    assumptions.extend(radiative_fraction_resolution["assumptions"])
    transmissivity = validated["atmospheric_transmissivity"]
    if validated["atmospheric_transmissivity_basis"] == "conservative_1_0":
        assumptions.append("Atmospheric attenuation ignored; transmissivity fixed at 1.0.")
        add_warning(
            "caution",
            "transmissivity_default",
            "Atmospheric attenuation ignored because transmissivity defaults to 1.0. This is conservative for received radiation.",
        )
    else:
        assumptions.append(f"Atmospheric transmissivity user override applied: {transmissivity:.3f}.")
    add_log("4", "Atmospheric transmissivity", round(transmissivity, 6), "-", "Resolved from the selected transmissivity basis.")

    flame_width_m: float | None = None
    flame_area_m2: float | None = None
    solid_flame_available = False
    solid_flame_fallback_reason: str | None = None
    if validated["calculation_mode"] == "engineering_solid_flame":
        if validated["flame_width_basis"] == "manual_width":
            flame_width_m = validated["flame_width_m"]
        else:
            flame_width_m = (validated["flame_width_ratio"] or 0.0) * flame_length_m
        if flame_width_m and flame_width_m > 0.0:
            flame_area_m2 = math.pi * flame_width_m * flame_length_m
            solid_flame_available = flame_area_m2 > 0.0
            add_log("5", "Solid-flame width", round(flame_width_m, 6), "m", "Resolved from the selected flame-width basis.")
            add_log("6", "Solid-flame area", round(flame_area_m2, 6), "m²", "Tilted-cylinder lateral area used for average emissive power.")
            assumptions.append(
                "Solid-flame mode in version 1.0.0 uses a tilted-cylinder numerical surface discretisation and a facing-point receiver assumption."
            )
        else:
            solid_flame_fallback_reason = "Solid-flame width could not be resolved from the selected geometry basis."
    if validated["calculation_mode"] == "engineering_solid_flame" and not solid_flame_available:
        model_status = "Engineering fallback"
        solid_flame_fallback_reason = solid_flame_fallback_reason or (
            "Engineering solid-flame mode was requested but geometry was insufficient for a numerical view-factor calculation."
        )
        add_warning("warning", "engineering_fallback", solid_flame_fallback_reason)
    elif validated["calculation_mode"] == "engineering_solid_flame":
        model_status = "Engineering"
    else:
        model_status = "Screening"

    base_radiative_fraction = radiative_fraction_resolution["base_radiative_fraction"]
    receptor_rows: list[dict[str, Any]] = []
    max_point_flux = 0.0
    max_selected_flux = 0.0
    max_receptor_label = None
    any_near_field = False
    for receptor in validated["receptors"]:
        receptor_point = (
            receptor["x_distance_m"],
            receptor["crosswind_distance_m"],
            receptor["receptor_height_m"],
        )
        distance_to_source = _distance_3d(
            receptor_point,
            (source_point["x_m"], source_point["y_m"], source_point["z_m"]),
        )
        if distance_to_source <= 0.0:
            raise ValidationError(f"Receptor {receptor['label']} resolves to a non-positive distance from the source point.")
        point_flux = _point_source_flux(
            heat_release_kw=heat_release_kw,
            radiative_fraction=base_radiative_fraction,
            transmissivity=transmissivity,
            distance_m=distance_to_source,
        )
        solid_flux = None
        if solid_flame_available and flame_width_m is not None and flame_area_m2 is not None:
            solid_flux = _solid_flame_flux(
                heat_release_kw=heat_release_kw,
                radiative_fraction=base_radiative_fraction,
                transmissivity=transmissivity,
                flame_length_m=flame_length_m,
                flame_width_m=flame_width_m,
                release_height_m=validated["release_height_m"],
                release_angle_deg=validated["release_angle_deg"],
                receptor_point=receptor_point,
                receptor_orientation=receptor["orientation"],
            )
        selected_flux = solid_flux if solid_flux is not None else point_flux
        near_field_flag = distance_to_source < 2.0 * flame_length_m
        any_near_field = any_near_field or near_field_flag
        max_point_flux = max(max_point_flux, point_flux)
        if selected_flux is not None and selected_flux >= max_selected_flux:
            max_selected_flux = selected_flux
            max_receptor_label = receptor["label"]
        receptor_rows.append(
            {
                "label": receptor["label"],
                "x_distance_m": receptor["x_distance_m"],
                "crosswind_distance_m": receptor["crosswind_distance_m"],
                "receptor_height_m": receptor["receptor_height_m"],
                "orientation": receptor["orientation"],
                "distance_to_source_m": round(distance_to_source, 6),
                "distance_from_release_m": round(_distance_3d(receptor_point, (0.0, 0.0, validated["release_height_m"])), 6),
                "point_source_radiation_kw_m2": round(point_flux, 6),
                "solid_flame_radiation_kw_m2": None if solid_flux is None else round(solid_flux, 6),
                "selected_radiation_kw_m2": round(selected_flux, 6),
                "threshold_band": _threshold_band(selected_flux),
                "near_field_flag": near_field_flag,
                "notes": receptor["notes"],
            }
        )

    if any_near_field:
        add_warning(
            "warning",
            "near_field_point_source",
            "One or more receptors are inside two flame lengths of the effective source point. Point-source results in this zone are screening values only.",
        )
    if max_selected_flux >= 37.5:
        add_warning("critical", "high_radiation", "Maximum receptor radiation is at or above 37.5 kW/m².")
    elif max_selected_flux >= 10.0:
        add_warning("warning", "elevated_radiation", "Maximum receptor radiation is at or above 10 kW/m².")

    threshold_results: list[dict[str, Any]] = []
    for threshold_row in validated["thresholds"]:
        threshold = threshold_row["threshold_kw_m2"]
        source_radius_m = math.sqrt(
            max(transmissivity * base_radiative_fraction * heat_release_kw / (4.0 * math.pi * threshold), 0.0)
        )
        if not math.isfinite(source_radius_m):
            add_warning(
                "warning",
                "threshold_unavailable",
                f"Threshold radius for {threshold:g} kW/m² could not be resolved and has been suppressed.",
            )
            source_radius_m = None
            release_centreline_distance_m = None
        else:
            release_centreline_distance_m = source_radius_m + 0.5 * flame_length_m
        threshold_results.append(
            {
                "threshold_kw_m2": threshold,
                "description": threshold_row["description"],
                "source_radius_m": None if source_radius_m is None else round(source_radius_m, 6),
                "release_centreline_distance_m": None
                if release_centreline_distance_m is None
                else round(release_centreline_distance_m, 6),
                "notes": "Point-source threshold contour distance from the effective source point.",
            }
        )

    sensitivity_fractions = radiative_fraction_resolution["sensitivity_fractions"]
    x_values = _profile_x_values(validated["receptors"], threshold_results, flame_length_m)
    base_profile = _build_radiation_profile(
        x_values=x_values,
        heat_release_kw=heat_release_kw,
        transmissivity=transmissivity,
        radiative_fraction=base_radiative_fraction,
        source_point=source_point,
        receptor_height_m=1.5,
        solid_flame_available=solid_flame_available,
        flame_length_m=flame_length_m,
        flame_width_m=flame_width_m,
        release_height_m=validated["release_height_m"],
        release_angle_deg=validated["release_angle_deg"],
    )
    sensitivity_profiles = [
        _build_sensitivity_profile(
            fraction=fraction,
            x_values=x_values,
            heat_release_kw=heat_release_kw,
            transmissivity=transmissivity,
            source_point=source_point,
            receptor_height_m=1.5,
        )
        for fraction in sensitivity_fractions
    ]

    highest_threshold_exceeded = None
    for threshold_row in sorted(validated["thresholds"], key=lambda item: item["threshold_kw_m2"]):
        if max_selected_flux >= threshold_row["threshold_kw_m2"]:
            highest_threshold_exceeded = threshold_row["threshold_kw_m2"]

    fuel_properties_table = fuel_resolution["fuel_properties_table"]
    input_summary_table = _build_input_summary_table(validated, fuel_resolution, radiative_fraction_resolution, transmissivity)
    release_results = {
        "mass_flow_kg_s": round(validated["mass_flow_kg_s"], 6),
        "burning_mass_flow_kg_s": round(burning_mass_flow_kg_s, 6),
        "combustion_efficiency": round(validated["combustion_efficiency"], 6),
        "heat_release_mw": round(heat_release_mw, 6),
        "heat_release_kw": round(heat_release_kw, 6),
        "flow_basis": validated["flow_basis"],
        "mass_flow_source": validated.get("mass_flow_source", "entered_mass_flow"),
        "hole_diameter_mm": round(float(validated.get("hole_diameter_mm", 0.0)), 6),
        "upstream_pressure_bar": round(float(validated.get("upstream_pressure_bar", 0.0)), 6),
        "wind_speed_m_s": round(float(validated.get("wind_speed_m_s", 0.0)), 6),
        "jet_direction": validated.get("jet_direction", "horizontal_downwind"),
        "screening_orifice": validated.get("screening_orifice", {}),
    }
    flame_results = {
        "flame_length_m": round(flame_length_m, 6),
        "release_angle_deg": round(validated["release_angle_deg"], 6),
        "release_height_m": round(validated["release_height_m"], 6),
        "tilt_angle_deg": round(tilt_angle_deg, 6),
        "flame_axis_deg": round(flame_axis_deg, 6),
        "heading_deg": round(heading_deg, 6),
        "lift_off_m": round(lift_off_m, 6),
        "wind_speed_m_s": round(float(validated.get("wind_speed_m_s", 0.0)), 6),
        "jet_direction": validated.get("jet_direction", "horizontal_downwind"),
        "source_point": {key: round(value, 6) for key, value in source_point.items()},
        "flame_width_m": None if flame_width_m is None else round(flame_width_m, 6),
        "flame_area_m2": None if flame_area_m2 is None else round(flame_area_m2, 6),
        "solid_flame_available": solid_flame_available,
    }
    radiation_results = {
        "radiative_fraction_basis": validated["radiative_fraction_basis"],
        "radiative_fraction_used": round(base_radiative_fraction, 6),
        "transmissivity": round(transmissivity, 6),
        "max_point_source_radiation_kw_m2": round(max_point_flux, 6),
        "max_selected_radiation_kw_m2": round(max_selected_flux, 6),
        "max_receptor_label": max_receptor_label,
        "sensitivity_fractions": sensitivity_fractions,
    }
    outputs = {
        "highest_threshold_exceeded_kw_m2": highest_threshold_exceeded,
        "warning_count": len(warning_items),
        "max_receptor_label": max_receptor_label,
        "source_radius_table": threshold_results,
        "engineering_fallback": model_status == "Engineering fallback",
    }

    summary_lines = [
        f"{model_status} jet-fire run completed for {fuel_resolution['fuel_label']}.",
        f"Heat release rate is {heat_release_mw:,.2f} MW from {burning_mass_flow_kg_s:,.4f} kg/s burning mass flow and LHV {fuel_resolution['lhv_mix_mj_kg']:,.2f} MJ/kg.",
        f"Cook flame length is {flame_length_m:,.2f} m with an effective source point at x = {source_point['x_m']:,.2f} m and z = {source_point['z_m']:,.2f} m.",
        f"Maximum selected-model receptor radiation is {max_selected_flux:,.2f} kW/m² at {max_receptor_label or 'the defined receptors'}.",
    ]
    interpretation_lines = [
        (
            f"The maximum calculated receptor radiation is {max_selected_flux:,.2f} kW/m² at {max_receptor_label or 'the governing receptor'}."
        ),
        (
            "Point-source results should be treated as screening values when receptors are within two flame lengths of the effective source point."
            if any_near_field
            else "No receptors fall inside two flame lengths of the effective source point in this run."
        ),
        (
            "Engineering solid-flame radiation is shown where geometry was sufficient; otherwise the run falls back to screening results."
            if model_status != "Screening"
            else "This result uses the mandatory point-source screening path."
        ),
    ]
    applicability_notes = [
        "Cook flame length is for quasi-steady jet-fire flame length after any initial fireball has dissipated.",
        "Point-source radiation is a screening approximation and is not reliable for near-field receptors.",
        "Radiative fraction is uncertain and substance dependent.",
        "Radiation thresholds are consequence interpretation aids, not pass/fail design criteria.",
    ]
    if validated["fuel_preset"] == "diesel" or validated["fuel_phase"] == "liquid":
        applicability_notes.append(
            "Diesel liquid releases may form spray fires, rainout, or pool fires depending on pressure, atomisation, and release geometry."
        )
    if validated["fuel_phase"] == "two_phase":
        applicability_notes.append("Two-phase handling in version 1.0.0 is preliminary and not a detailed two-phase release model.")

    warning_summary = _warning_summary(warning_items)
    warnings = [item["message"] for item in warning_items]
    inputs_used = deepcopy(validated)
    method_lines = list(METHODOLOGY_LINES)
    method_lines.extend(
        [
            "",
            "METHOD TRACE",
            f"Resolved fuel preset: {fuel_resolution['fuel_label']}.",
            f"Resolved LHV mix: {fuel_resolution['lhv_mix_mj_kg']:.3f} MJ/kg.",
            f"Resolved radiative fraction: {base_radiative_fraction:.4f}.",
            f"Resolved atmospheric transmissivity: {transmissivity:.4f}.",
        ]
    )
    visualisation = _build_visualisation_payload(
        validated=validated,
        model_status=model_status,
        fuel_label=fuel_resolution["fuel_label"],
        heat_release_kw=heat_release_kw,
        flame_length_m=flame_length_m,
        source_point=source_point,
        threshold_results=threshold_results,
        receptor_rows=receptor_rows,
        release_height_m=validated["release_height_m"],
        release_angle_deg=validated["release_angle_deg"],
        radiative_fraction=base_radiative_fraction,
        transmissivity=transmissivity,
        solid_flame_available=solid_flame_available,
        flame_width_m=flame_width_m,
        summary_warning_items=warning_items,
        engine_warning_text=WARNING_TEXT,
    )

    return JetFireEngineResult(
        title="Jet Fire Flame Length and Thermal Radiation Calculator",
        model_status=model_status,
        module_warning_text=WARNING_TEXT,
        warning_summary=warning_summary,
        summary_lines=summary_lines,
        interpretation_lines=interpretation_lines,
        applicability_notes=applicability_notes,
        method_lines=method_lines,
        warnings=warnings,
        warning_items=warning_items,
        assumptions=assumptions,
        references=list(REFERENCE_LINES),
        inputs_used=inputs_used,
        input_summary_table=input_summary_table,
        fuel_properties_table=fuel_properties_table,
        receptor_rows=receptor_rows,
        threshold_results=threshold_results,
        calculation_log_rows=calculation_log_rows,
        outputs=outputs,
        fuel_properties=fuel_resolution,
        release_results=release_results,
        flame_results=flame_results,
        radiation_results=radiation_results,
        visualisation=visualisation,
        series={
            "radiation_profile": base_profile,
            "threshold_distance_profile": threshold_results,
            "sensitivity_profiles": sensitivity_profiles,
        },
    )


def _resolve_fuel_properties(
    validated: dict[str, Any],
    add_warning: Any,
    add_log: Any,
) -> dict[str, Any]:
    preset = validated["fuel_preset"]
    fuel_phase = validated["fuel_phase"]
    assumptions: list[str] = []
    warnings: list[dict[str, str]] = []
    fuel_properties_table: list[dict[str, Any]] = []

    if preset == "methane":
        mw_mix = 16.0425
        lhv_mix = 50.0
        default_radiative_fraction = 0.20
        fuel_label = "Methane"
        fuel_properties_table = [
            {
                "component": "Methane",
                "fraction_basis": "mole fraction",
                "fraction": 1.0,
                "molecular_weight_kg_kmol": mw_mix,
                "lhv_mj_kg": lhv_mix,
                "lhv_contribution_mj_kg": lhv_mix,
            }
        ]
        assumptions.append("Methane preset applied with MW = 16.0425 kg/kmol and LHV = 50.0 MJ/kg.")
    elif preset == "diesel":
        mw_mix = None
        lhv_mix = 42.8
        default_radiative_fraction = 0.30
        fuel_label = "Diesel pseudo-component"
        fuel_properties_table = [
            {
                "component": "Diesel pseudo-component",
                "fraction_basis": "mass fraction",
                "fraction": 1.0,
                "molecular_weight_kg_kmol": None,
                "lhv_mj_kg": lhv_mix,
                "lhv_contribution_mj_kg": lhv_mix,
            }
        ]
        assumptions.append("Diesel pseudo-component preset applied with default LHV = 42.8 MJ/kg.")
        warnings.append(
            {
                "severity": "warning",
                "code": "diesel_assumption",
                "message": "Diesel model assumes a full-burning spray jet with no rainout unless otherwise stated.",
            }
        )
    elif preset == "custom_gas":
        rows = validated["gas_components"]
        mole_sum = sum(row["mole_fraction"] or 0.0 for row in rows)
        if not math.isclose(mole_sum, 1.0, rel_tol=0.0, abs_tol=1e-3):
            raise ValidationError(f"Gas mole fractions must sum to 1.000 ± 0.001. Current sum = {mole_sum:.6f}.")
        if any(row["molecular_weight_kg_kmol"] is None or row["lhv_mj_kg"] is None for row in rows):
            raise ValidationError("Custom gas component requires molecular weight and LHV.")
        mw_mix = sum((row["mole_fraction"] or 0.0) * float(row["molecular_weight_kg_kmol"]) for row in rows)
        mass_fraction_denominator = sum((row["mole_fraction"] or 0.0) * float(row["molecular_weight_kg_kmol"]) for row in rows)
        mass_fractions = []
        for row in rows:
            mass_fraction = ((row["mole_fraction"] or 0.0) * float(row["molecular_weight_kg_kmol"])) / mass_fraction_denominator
            mass_fractions.append(mass_fraction)
        lhv_mix = sum(mass_fraction * float(row["lhv_mj_kg"]) for mass_fraction, row in zip(mass_fractions, rows, strict=False))
        dominant_component = max(rows, key=lambda item: item["mole_fraction"] or 0.0)
        default_radiative_fraction = 0.20 if dominant_component["component"].lower().startswith("methane") else 0.30
        fuel_label = "Custom gas mixture"
        for mass_fraction, row in zip(mass_fractions, rows, strict=False):
            fuel_properties_table.append(
                {
                    "component": row["component"],
                    "fraction_basis": "mole fraction",
                    "fraction": row["mole_fraction"],
                    "molecular_weight_kg_kmol": row["molecular_weight_kg_kmol"],
                    "lhv_mj_kg": row["lhv_mj_kg"],
                    "lhv_contribution_mj_kg": mass_fraction * float(row["lhv_mj_kg"]),
                }
            )
        assumptions.append(f"Custom gas mixture resolved with MW_mix = {mw_mix:.4f} kg/kmol.")
    else:
        rows = validated["liquid_components"]
        mass_sum = sum(row["mass_fraction"] or 0.0 for row in rows)
        if not math.isclose(mass_sum, 1.0, rel_tol=0.0, abs_tol=1e-3):
            raise ValidationError(f"Liquid mass fractions must sum to 1.000 ± 0.001. Current sum = {mass_sum:.6f}.")
        if any(row["lhv_mj_kg"] is None for row in rows):
            raise ValidationError("Custom liquid component requires mass fraction and LHV.")
        lhv_mix = sum((row["mass_fraction"] or 0.0) * float(row["lhv_mj_kg"]) for row in rows)
        weighted_mw_rows = [row for row in rows if row["molecular_weight_kg_kmol"] is not None]
        mw_mix = (
            sum((row["mass_fraction"] or 0.0) * float(row["molecular_weight_kg_kmol"]) for row in weighted_mw_rows)
            if len(weighted_mw_rows) == len(rows)
            else None
        )
        default_radiative_fraction = 0.30
        fuel_label = "Custom liquid pseudo-component mix"
        for row in rows:
            fuel_properties_table.append(
                {
                    "component": row["component"],
                    "fraction_basis": "mass fraction",
                    "fraction": row["mass_fraction"],
                    "molecular_weight_kg_kmol": row["molecular_weight_kg_kmol"],
                    "lhv_mj_kg": row["lhv_mj_kg"],
                    "lhv_contribution_mj_kg": (row["mass_fraction"] or 0.0) * float(row["lhv_mj_kg"]),
                }
            )
        assumptions.append("Custom liquid pseudo-component mix resolved by mass-fraction weighting.")

    if validated["lhv_basis"] == "user_lhv":
        if validated["user_lhv_mj_kg"] is None:
            raise ValidationError("user_lhv_mj_kg is required when a user LHV override is selected.")
        lhv_mix = validated["user_lhv_mj_kg"]
        assumptions.append(f"User LHV override applied: {lhv_mix:.3f} MJ/kg.")
        warnings.append(
            {
                "severity": "caution",
                "code": "lhv_override",
                "message": "User-defined lower heating value override is active. Confirm this value against the approved engineering basis.",
            }
        )
    add_log("1A", "Fuel lower heating value", round(lhv_mix, 6), "MJ/kg", "Resolved from preset, composition table, or approved user override.")
    return {
        "fuel_label": fuel_label,
        "mw_mix_kg_kmol": mw_mix,
        "lhv_mix_mj_kg": lhv_mix,
        "default_radiative_fraction": default_radiative_fraction,
        "fuel_phase": fuel_phase,
        "fuel_preset": preset,
        "fuel_properties_table": fuel_properties_table,
        "assumptions": assumptions,
        "warnings": warnings,
    }


def _resolve_radiative_fraction(
    validated: dict[str, Any],
    fuel_resolution: dict[str, Any],
    add_warning: Any,
    add_log: Any,
) -> dict[str, Any]:
    basis = validated["radiative_fraction_basis"]
    default_radiative_fraction = fuel_resolution["default_radiative_fraction"]
    assumptions: list[str] = []
    if basis == "default_by_fuel":
        base_fraction = default_radiative_fraction
        assumptions.append(f"Default radiative fraction applied from fuel basis: {base_fraction:.3f}.")
        add_warning(
            "caution",
            "radiative_fraction_default",
            "Default radiative fraction is in use. Radiative fraction is uncertain and substance dependent.",
        )
    elif basis == "user_defined":
        if validated["radiative_fraction_user"] is None:
            raise ValidationError("radiative_fraction_user is required when the user-defined basis is selected.")
        base_fraction = validated["radiative_fraction_user"]
        assumptions.append(f"User radiative-fraction override applied: {base_fraction:.3f}.")
        add_warning(
            "caution",
            "radiative_fraction_user",
            "User-defined radiative fraction is active. Confirm this assumption against the approved engineering basis.",
        )
    elif basis == "cook_velocity_correlation":
        velocity = validated["jet_velocity_m_s"]
        if velocity is None:
            raise ValidationError("jet_velocity_m_s is required when cook_velocity_correlation is selected.")
        base_fraction = 0.21 * math.exp(-0.00323 * velocity) + 0.11
        assumptions.append(f"Velocity-based radiative fraction applied at jet velocity {velocity:.3f} m/s.")
        if validated["fuel_phase"] != "gas":
            add_warning(
                "warning",
                "velocity_correlation_phase",
                "Cook velocity radiative-fraction correlation is being applied outside its preferred gas-phase basis. Review carefully.",
            )
    else:
        base_fraction = default_radiative_fraction
        assumptions.append(f"Sensitivity mode uses default baseline radiative fraction {base_fraction:.3f}.")
        add_warning(
            "info",
            "radiative_fraction_sensitivity",
            "Multiple radiation series will be produced for radiative-fraction sensitivity.",
        )
    add_log("1B", "Radiative fraction", round(base_fraction, 6), "-", "Resolved from the selected radiative-fraction basis.")

    if basis == "sensitivity_set":
        user_rows = validated["sensitivity_radiative_fractions"]
        if user_rows:
            sensitivity_fractions = user_rows
        else:
            if validated["fuel_phase"] == "two_phase":
                sensitivity_fractions = list(DEFAULT_SENSITIVITY_FRACTIONS["two_phase"])
            else:
                sensitivity_fractions = list(DEFAULT_SENSITIVITY_FRACTIONS[validated["fuel_preset"]])
        assumptions.append("Sensitivity fractions reported as screening comparison series only.")
    else:
        sensitivity_fractions = []

    return {
        "base_radiative_fraction": base_fraction,
        "sensitivity_fractions": sensitivity_fractions,
        "assumptions": assumptions,
    }


def _point_source_flux(
    *,
    heat_release_kw: float,
    radiative_fraction: float,
    transmissivity: float,
    distance_m: float,
) -> float:
    return transmissivity * radiative_fraction * heat_release_kw / (4.0 * math.pi * distance_m * distance_m)


def _solid_flame_flux(
    *,
    heat_release_kw: float,
    radiative_fraction: float,
    transmissivity: float,
    flame_length_m: float,
    flame_width_m: float,
    release_height_m: float,
    release_angle_deg: float,
    receptor_point: tuple[float, float, float],
    receptor_orientation: str,
) -> float:
    flame_area_m2 = math.pi * flame_width_m * flame_length_m
    if flame_area_m2 <= 0.0:
        raise ValidationError("Solid-flame area must be greater than 0.")
    emissive_power = radiative_fraction * heat_release_kw / flame_area_m2
    view_factor = _numerical_tilted_cylinder_view_factor(
        flame_length_m=flame_length_m,
        flame_width_m=flame_width_m,
        release_height_m=release_height_m,
        release_angle_deg=release_angle_deg,
        receptor_point=receptor_point,
    )
    source_point = (
        0.5 * flame_length_m * math.cos(math.radians(release_angle_deg)),
        0.0,
        release_height_m + 0.5 * flame_length_m * math.sin(math.radians(release_angle_deg)),
    )
    distance_to_centroid = max(_distance_3d(receptor_point, source_point), flame_width_m / 2.0)
    projected_area_m2 = flame_length_m * flame_width_m
    projected_view_factor = min(projected_area_m2 / (4.0 * math.pi * distance_to_centroid * distance_to_centroid), 1.0)
    orientation_factor = 1.0 if receptor_orientation == "Facing flame" else 0.9
    return transmissivity * emissive_power * max(view_factor, projected_view_factor) * orientation_factor


def _numerical_tilted_cylinder_view_factor(
    *,
    flame_length_m: float,
    flame_width_m: float,
    release_height_m: float,
    release_angle_deg: float,
    receptor_point: tuple[float, float, float],
) -> float:
    radius = flame_width_m / 2.0
    if radius <= 0.0 or flame_length_m <= 0.0:
        return 0.0
    axis = (
        math.cos(math.radians(release_angle_deg)),
        0.0,
        math.sin(math.radians(release_angle_deg)),
    )
    start_point = (0.0, 0.0, release_height_m)
    e1 = (0.0, 1.0, 0.0)
    e2 = _normalise(_cross(axis, e1))
    if _vector_norm(e2) == 0.0:
        e2 = (1.0, 0.0, 0.0)
    e1 = _normalise(_cross(e2, axis))
    n_length = 18
    n_circ = 24
    ds = flame_length_m / n_length
    dphi = (2.0 * math.pi) / n_circ
    view_factor = 0.0
    for index_length in range(n_length):
        s = (index_length + 0.5) * ds
        centerline_point = _add(start_point, _scale(axis, s))
        for index_circ in range(n_circ):
            phi = (index_circ + 0.5) * dphi
            normal = _normalise(_add(_scale(e1, math.cos(phi)), _scale(e2, math.sin(phi))))
            patch_center = _add(centerline_point, _scale(normal, radius))
            vector_to_receptor = _subtract(receptor_point, patch_center)
            distance = _vector_norm(vector_to_receptor)
            if distance <= 0.0:
                continue
            direction = _scale(vector_to_receptor, 1.0 / distance)
            cosine_source = max(0.0, _dot(normal, direction))
            if cosine_source <= 0.0:
                continue
            d_area = radius * dphi * ds
            view_factor += (cosine_source * d_area) / (math.pi * distance * distance)
    return max(0.0, min(view_factor, 1.0))


def _profile_x_values(
    receptors: list[dict[str, Any]],
    threshold_results: list[dict[str, Any]],
    flame_length_m: float,
) -> list[float]:
    max_receptor_x = max((float(row["x_distance_m"]) for row in receptors), default=25.0)
    max_threshold = max(
        (float(row["release_centreline_distance_m"]) for row in threshold_results if row.get("release_centreline_distance_m") is not None),
        default=max_receptor_x,
    )
    upper = max(max_receptor_x, max_threshold, 3.0 * flame_length_m, 60.0)
    values = []
    n_points = 90
    start = 1.0
    step = (upper - start) / max(n_points - 1, 1)
    for index in range(n_points):
        values.append(round(start + index * step, 6))
    return values


def _build_radiation_profile(
    *,
    x_values: list[float],
    heat_release_kw: float,
    transmissivity: float,
    radiative_fraction: float,
    source_point: dict[str, float],
    receptor_height_m: float,
    solid_flame_available: bool,
    flame_length_m: float,
    flame_width_m: float | None,
    release_height_m: float,
    release_angle_deg: float,
) -> dict[str, Any]:
    x_points: list[float] = []
    point_fluxes: list[float] = []
    solid_fluxes: list[float] = []
    for x_value in x_values:
        receptor_point = (x_value, 0.0, receptor_height_m)
        distance_to_source = _distance_3d(
            receptor_point,
            (source_point["x_m"], source_point["y_m"], source_point["z_m"]),
        )
        point_flux = _point_source_flux(
            heat_release_kw=heat_release_kw,
            radiative_fraction=radiative_fraction,
            transmissivity=transmissivity,
            distance_m=distance_to_source,
        )
        x_points.append(x_value)
        point_fluxes.append(round(point_flux, 6))
        if solid_flame_available and flame_width_m is not None:
            solid_flux = _solid_flame_flux(
                heat_release_kw=heat_release_kw,
                radiative_fraction=radiative_fraction,
                transmissivity=transmissivity,
                flame_length_m=flame_length_m,
                flame_width_m=flame_width_m,
                release_height_m=release_height_m,
                release_angle_deg=release_angle_deg,
                receptor_point=receptor_point,
                receptor_orientation="Facing flame",
            )
            solid_fluxes.append(round(solid_flux, 6))
    return {
        "x_m": x_points,
        "point_source_kw_m2": point_fluxes,
        "solid_flame_kw_m2": solid_fluxes if solid_fluxes else None,
    }


def _build_sensitivity_profile(
    *,
    fraction: float,
    x_values: list[float],
    heat_release_kw: float,
    transmissivity: float,
    source_point: dict[str, float],
    receptor_height_m: float,
) -> dict[str, Any]:
    values: list[float] = []
    for x_value in x_values:
        receptor_point = (x_value, 0.0, receptor_height_m)
        distance_to_source = _distance_3d(
            receptor_point,
            (source_point["x_m"], source_point["y_m"], source_point["z_m"]),
        )
        values.append(
            round(
                _point_source_flux(
                    heat_release_kw=heat_release_kw,
                    radiative_fraction=fraction,
                    transmissivity=transmissivity,
                    distance_m=distance_to_source,
                ),
                6,
            )
        )
    return {"fraction": fraction, "label": f"chi_r = {fraction:.2f}", "x_m": x_values, "radiation_kw_m2": values}


def _build_input_summary_table(
    validated: dict[str, Any],
    fuel_resolution: dict[str, Any],
    radiative_fraction_resolution: dict[str, Any],
    transmissivity: float,
) -> list[dict[str, Any]]:
    return [
        {"field": "Case reference", "value": validated["case_reference"], "unit": None, "source": "user"},
        {"field": "Calculation mode", "value": validated["calculation_mode"], "unit": None, "source": "user"},
        {"field": "Fuel phase", "value": validated["fuel_phase"], "unit": None, "source": "user"},
        {"field": "Fuel preset", "value": validated["fuel_preset"], "unit": None, "source": "user"},
        {"field": "Mass flow", "value": validated["mass_flow_kg_s"], "unit": "kg/s", "source": "user"},
        {"field": "Flow basis", "value": validated["flow_basis"], "unit": None, "source": "user"},
        {"field": "Burning fraction", "value": validated["burning_fraction"], "unit": "-", "source": "user"},
        {"field": "Combustion efficiency", "value": validated["combustion_efficiency"], "unit": "-", "source": "user"},
        {"field": "Resolved LHV", "value": fuel_resolution["lhv_mix_mj_kg"], "unit": "MJ/kg", "source": "default / calculated"},
        {
            "field": "Radiative fraction",
            "value": radiative_fraction_resolution["base_radiative_fraction"],
            "unit": "-",
            "source": "default / user / calculated",
        },
        {"field": "Atmospheric transmissivity", "value": transmissivity, "unit": "-", "source": "default / user"},
        {"field": "Release height", "value": validated["release_height_m"], "unit": "m", "source": "user"},
        {"field": "Release angle", "value": validated["release_angle_deg"], "unit": "deg", "source": "user"},
        {"field": "Mass flow source", "value": validated.get("mass_flow_source"), "unit": None, "source": "user"},
        {"field": "Hole size", "value": validated.get("hole_diameter_mm"), "unit": "mm", "source": "user"},
        {"field": "Pressure", "value": validated.get("upstream_pressure_bar"), "unit": "bar g", "source": "user"},
        {"field": "Wind", "value": validated.get("wind_speed_m_s"), "unit": "m/s", "source": "user"},
        {"field": "Jet direction", "value": validated.get("jet_direction"), "unit": None, "source": "user"},
        {"field": "Screening mass flow", "value": (validated.get("screening_orifice") or {}).get("mass_flow_kg_s"), "unit": "kg/s", "source": "screening orifice"},
    ]


def _build_visualisation_payload(
    *,
    validated: dict[str, Any],
    model_status: str,
    fuel_label: str,
    heat_release_kw: float,
    flame_length_m: float,
    source_point: dict[str, float],
    threshold_results: list[dict[str, Any]],
    receptor_rows: list[dict[str, Any]],
    release_height_m: float,
    release_angle_deg: float,
    radiative_fraction: float,
    transmissivity: float,
    solid_flame_available: bool,
    flame_width_m: float | None,
    summary_warning_items: list[dict[str, Any]],
    engine_warning_text: str,
) -> dict[str, Any]:
    threshold_entries = _build_display_thresholds(validated["thresholds"])
    max_contour_radius = max(
        (float(row["source_radius_m"]) for row in threshold_results if row.get("source_radius_m") is not None),
        default=0.0,
    )
    receptor_heights = [float(row["receptor_height_m"]) for row in validated["receptors"]]
    receptor_crosswinds = [float(row["crosswind_distance_m"]) for row in validated["receptors"]]
    highest_receptor_z = max(receptor_heights, default=PLAN_VIEW_DEFAULT_HEIGHT_M)
    plan_heights = _unique_sorted([0.0, PLAN_VIEW_DEFAULT_HEIGHT_M, *receptor_heights])
    elevation_slices = _unique_sorted([0.0, *receptor_crosswinds])
    plan_extent = _build_plan_extent(flame_length_m=flame_length_m, max_contour_radius=max_contour_radius)
    elevation_extent = _build_elevation_extent(
        flame_length_m=flame_length_m,
        max_contour_radius=max_contour_radius,
        highest_receptor_z=highest_receptor_z,
        release_height_m=release_height_m,
    )
    default_plan_slice_id = _plan_slice_id(PLAN_VIEW_DEFAULT_HEIGHT_M if PLAN_VIEW_DEFAULT_HEIGHT_M in plan_heights else plan_heights[0])
    default_elevation_slice_id = _elevation_slice_id(0.0)
    display_width_m, display_width_basis = _resolve_display_width(
        flame_width_m=flame_width_m,
        flame_length_m=flame_length_m,
        width_ratio=validated.get("flame_width_ratio"),
    )
    flame_axis_deg = float(validated.get("flame_axis_deg", release_angle_deg))
    flame_geometry = _build_flame_geometry_payload(
        flame_length_m=flame_length_m,
        release_height_m=release_height_m,
        release_angle_deg=release_angle_deg,
        source_point=source_point,
        display_width_m=display_width_m,
        display_width_basis=display_width_basis,
        flame_axis_deg=flame_axis_deg,
        tilt_angle_deg=float(validated.get("tilt_angle_deg", 0.0)),
        heading_deg=float(validated.get("heading_deg", 0.0)),
        lift_off_m=float(validated.get("lift_off_m", 0.0)),
        wind_speed_m_s=float(validated.get("wind_speed_m_s", 0.0)),
        jet_direction=str(validated.get("jet_direction", "horizontal_downwind")),
    )
    plan_slices_payload = [
        _build_plan_slice_payload(
            validated=validated,
            fixed_z_m=fixed_z_m,
            extent=plan_extent,
            heat_release_kw=heat_release_kw,
            radiative_fraction=radiative_fraction,
            transmissivity=transmissivity,
            source_point=source_point,
            flame_length_m=flame_length_m,
            flame_width_m=flame_width_m,
            release_height_m=release_height_m,
            release_angle_deg=flame_axis_deg,
            solid_flame_available=solid_flame_available,
            threshold_entries=threshold_entries,
            receptor_rows=receptor_rows,
        )
        for fixed_z_m in plan_heights
    ]
    elevation_slices_payload = [
        _build_elevation_slice_payload(
            validated=validated,
            fixed_y_m=fixed_y_m,
            extent=elevation_extent,
            heat_release_kw=heat_release_kw,
            radiative_fraction=radiative_fraction,
            transmissivity=transmissivity,
            source_point=source_point,
            flame_length_m=flame_length_m,
            flame_width_m=flame_width_m,
            release_height_m=release_height_m,
            release_angle_deg=flame_axis_deg,
            solid_flame_available=solid_flame_available,
            threshold_entries=threshold_entries,
            receptor_rows=receptor_rows,
        )
        for fixed_y_m in elevation_slices
    ]
    default_plan_view = next(
        (slice_row for slice_row in plan_slices_payload if slice_row["id"] == default_plan_slice_id),
        plan_slices_payload[0],
    )
    default_elevation_view = next(
        (slice_row for slice_row in elevation_slices_payload if slice_row["id"] == default_elevation_slice_id),
        elevation_slices_payload[0],
    )
    contour_summary = _build_contour_summary(
        threshold_entries=threshold_entries,
        default_plan_view=default_plan_view,
        default_elevation_view=default_elevation_view,
    )
    display_warnings = _build_display_warnings(
        validated=validated,
        model_status=model_status,
        solid_flame_available=solid_flame_available,
        plan_slices=plan_slices_payload,
        elevation_slices=elevation_slices_payload,
        threshold_entries=threshold_entries,
        contour_summary=contour_summary,
    )
    return {
        "coordinate_system": {
            "origin": "release_point_grade_projection",
            "x_axis": "down-flame direction",
            "y_axis": "crosswind direction",
            "z_axis": "height above grade",
            "units": "m",
        },
        "display_thresholds": threshold_entries + [DISPLAY_THRESHOLDS[-1]],
        "flame_geometry": flame_geometry,
        "plan_view": default_plan_view,
        "plan_slices": plan_slices_payload,
        "default_plan_slice_id": default_plan_slice_id,
        "elevation_view": default_elevation_view,
        "elevation_slices": elevation_slices_payload,
        "default_elevation_slice_id": default_elevation_slice_id,
        "contour_summary": contour_summary,
        "display_warnings": display_warnings,
        "plot_metadata": {
            "grid_resolution": "standard",
            "grid_size": f"{GRID_SIZE_STANDARD} x {GRID_SIZE_STANDARD}",
            "plan_view_height_m": default_plan_view["fixed_z_m"],
            "elevation_slice_m": default_elevation_view["fixed_y_m"],
            "available_plan_heights_m": [slice_row["fixed_z_m"] for slice_row in plan_slices_payload],
            "available_elevation_slices_m": [slice_row["fixed_y_m"] for slice_row in elevation_slices_payload],
            "model_mode": model_status,
            "fuel": fuel_label,
            "heat_release_kw": round(heat_release_kw, 6),
            "flame_length_m": round(flame_length_m, 6),
            "release_height_m": round(release_height_m, 6),
            "release_angle_deg": round(release_angle_deg, 6),
            "tilt_angle_deg": round(float(validated.get("tilt_angle_deg", 0.0)), 6),
            "flame_axis_deg": round(float(validated.get("flame_axis_deg", release_angle_deg)), 6),
            "heading_deg": round(float(validated.get("heading_deg", 0.0)), 6),
            "lift_off_m": round(float(validated.get("lift_off_m", 0.0)), 6),
            "wind_speed_m_s": round(float(validated.get("wind_speed_m_s", 0.0)), 6),
            "jet_direction": validated.get("jet_direction", "horizontal_downwind"),
            "radiative_fraction": round(radiative_fraction, 6),
            "transmissivity": round(transmissivity, 6),
            "threshold_basis": [row["threshold_kw_m2"] for row in threshold_results],
            "warning_count": len(summary_warning_items),
            "module_warning_text": engine_warning_text,
            "source_point_coordinates": {key: round(float(value), 6) for key, value in source_point.items()},
            "display_width_basis": display_width_basis,
            "display_width_m": round(display_width_m, 6),
            "scene_3d_basis": "axisymmetric_envelope_from_plan_and_elevation_slices",
        },
    }


def _build_display_thresholds(threshold_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    for row in sorted(threshold_rows, key=lambda item: float(item["threshold_kw_m2"]), reverse=True):
        threshold = float(row["threshold_kw_m2"])
        default_match = next(
            (
                item
                for item in DISPLAY_THRESHOLDS[:-1]
                if math.isclose(float(item["value_kw_m2"]), threshold, rel_tol=0.0, abs_tol=1e-9)
            ),
            None,
        )
        style = _threshold_style(threshold)
        entries.append(
            {
                "value_kw_m2": threshold,
                "label": default_match["label"] if default_match else str(row["description"]),
                "plain_label": default_match.get("plain_label") if default_match else str(row["description"]),
                "featured": bool(default_match.get("featured")) if default_match else False,
                "severity": default_match["severity"] if default_match else style["severity"],
                "color": default_match["color"] if default_match else style["color"],
                "description": str(row["description"]),
            }
        )
    return entries


def _threshold_style(value_kw_m2: float) -> dict[str, str]:
    if value_kw_m2 >= 37.5:
        return {"severity": "critical", "color": "#7f1d1d"}
    if value_kw_m2 >= 12.5:
        return {"severity": "severe", "color": "#b91c1c"}
    if value_kw_m2 >= 10.0:
        return {"severity": "high", "color": "#ea580c"}
    if value_kw_m2 >= 5.0:
        return {"severity": "medium", "color": "#f59e0b"}
    return {"severity": "low", "color": "#eab308"}


def _band_descriptor(value_kw_m2: float) -> dict[str, Any]:
    if value_kw_m2 >= 37.5:
        return {"label": ">=37.5 kW/m²", "severity": "critical", "color": "#7f1d1d", "sort": 5}
    if value_kw_m2 >= 12.5:
        return {"label": "12.5-37.5 kW/m²", "severity": "severe", "color": "#b91c1c", "sort": 4}
    if value_kw_m2 >= 10.0:
        return {"label": "10-12.5 kW/m²", "severity": "high", "color": "#ea580c", "sort": 3}
    if value_kw_m2 >= 5.0:
        return {"label": "5-10 kW/m²", "severity": "medium", "color": "#f59e0b", "sort": 2}
    if value_kw_m2 >= 2.0:
        return {"label": "2-5 kW/m²", "severity": "low", "color": "#eab308", "sort": 1}
    return {"label": "<2 kW/m²", "severity": "background", "color": "#dbeafe", "sort": 0}


def _unique_sorted(values: list[float]) -> list[float]:
    unique: list[float] = []
    for value in values:
        number = round(float(value), 6)
        if not any(math.isclose(number, existing, rel_tol=0.0, abs_tol=1e-9) for existing in unique):
            unique.append(number)
    return sorted(unique)


def _resolve_display_width(*, flame_width_m: float | None, flame_length_m: float, width_ratio: Any) -> tuple[float, str]:
    if flame_width_m is not None and flame_width_m > 0.0:
        return float(flame_width_m), "calculated_or_manual"
    ratio = float(width_ratio) if width_ratio not in (None, "") else DISPLAY_FLAME_WIDTH_RATIO
    width = max(flame_length_m * max(ratio, DISPLAY_FLAME_WIDTH_RATIO), 0.4)
    return width, "display_envelope_only"


def _build_plan_extent(*, flame_length_m: float, max_contour_radius: float) -> dict[str, float]:
    if max_contour_radius > 0.0:
        return {
            "x_min": round(-0.25 * max_contour_radius, 6),
            "x_max": round(max(flame_length_m * 1.25, max_contour_radius * 1.25), 6),
            "y_min": round(-1.25 * max_contour_radius, 6),
            "y_max": round(1.25 * max_contour_radius, 6),
        }
    plot_extent = max(5.0 * flame_length_m, 100.0)
    return {
        "x_min": round(-0.25 * plot_extent, 6),
        "x_max": round(plot_extent, 6),
        "y_min": round(-plot_extent, 6),
        "y_max": round(plot_extent, 6),
    }


def _build_elevation_extent(
    *,
    flame_length_m: float,
    max_contour_radius: float,
    highest_receptor_z: float,
    release_height_m: float,
) -> dict[str, float]:
    x_extent = max(max_contour_radius, flame_length_m, 1.0)
    z_extent = max(release_height_m + flame_length_m, max_contour_radius, highest_receptor_z, 1.0)
    return {
        "x_min": round(-0.25 * x_extent, 6),
        "x_max": round(max(flame_length_m * 1.25, x_extent * 1.25), 6),
        "z_min": 0.0,
        "z_max": round(z_extent * 1.25, 6),
    }


def _plan_slice_id(fixed_z_m: float) -> str:
    return f"plan_z_{fixed_z_m:.3f}".replace(".", "p").replace("-", "m")


def _elevation_slice_id(fixed_y_m: float) -> str:
    return f"elevation_y_{fixed_y_m:.3f}".replace(".", "p").replace("-", "m")


def _build_flame_geometry_payload(
    *,
    flame_length_m: float,
    release_height_m: float,
    release_angle_deg: float,
    source_point: dict[str, float],
    display_width_m: float,
    display_width_basis: str,
    flame_axis_deg: float | None = None,
    tilt_angle_deg: float | None = None,
    heading_deg: float | None = None,
    lift_off_m: float | None = None,
    wind_speed_m_s: float | None = None,
    jet_direction: str | None = None,
) -> dict[str, Any]:
    axis_deg = release_angle_deg if flame_axis_deg is None else float(flame_axis_deg)
    heading = 0.0 if heading_deg is None else float(heading_deg)
    lift = 0.0 if lift_off_m is None else float(lift_off_m)
    axis_rad = math.radians(axis_deg)
    heading_rad = math.radians(heading)
    exit_rad = math.radians(release_angle_deg)
    release_point = {"x_m": 0.0, "y_m": 0.0, "z_m": round(release_height_m, 6)}
    flame_root = {
        "x_m": round(lift * math.cos(exit_rad) * math.cos(heading_rad), 6),
        "y_m": round(lift * math.cos(exit_rad) * math.sin(heading_rad), 6),
        "z_m": round(release_height_m + lift * math.sin(exit_rad), 6),
    }
    flame_tip = {
        "x_m": round(flame_root["x_m"] + flame_length_m * math.cos(axis_rad) * math.cos(heading_rad), 6),
        "y_m": round(flame_root["y_m"] + flame_length_m * math.cos(axis_rad) * math.sin(heading_rad), 6),
        "z_m": round(flame_root["z_m"] + flame_length_m * math.sin(axis_rad), 6),
    }
    half_width = max(display_width_m / 2.0, 0.2)
    plan_dx = flame_tip["x_m"] - flame_root["x_m"]
    plan_dy = flame_tip["y_m"] - flame_root["y_m"]
    plan_len = math.hypot(plan_dx, plan_dy) or 1.0
    plan_ux, plan_uy = plan_dx / plan_len, plan_dy / plan_len
    plan_nx, plan_ny = -plan_uy, plan_ux
    plan_polygon = []
    for fraction, width_scale in ((0.0, 0.42), (0.18, 0.70), (0.55, 0.55), (0.82, 0.28), (1.0, 0.08)):
        px = flame_root["x_m"] + fraction * plan_dx
        py = flame_root["y_m"] + fraction * plan_dy
        half = half_width * width_scale
        plan_polygon.append({"x_m": round(px + half * plan_nx, 6), "y_m": round(py + half * plan_ny, 6)})
    for fraction, width_scale in ((1.0, 0.08), (0.82, 0.28), (0.55, 0.55), (0.18, 0.70), (0.0, 0.42)):
        px = flame_root["x_m"] + fraction * plan_dx
        py = flame_root["y_m"] + fraction * plan_dy
        half = half_width * width_scale
        plan_polygon.append({"x_m": round(px - half * plan_nx, 6), "y_m": round(py - half * plan_ny, 6)})

    elev_dx = flame_tip["x_m"] - flame_root["x_m"]
    elev_dz = flame_tip["z_m"] - flame_root["z_m"]
    elev_len = math.hypot(elev_dx, elev_dz) or 1.0
    elev_ux, elev_uz = elev_dx / elev_len, elev_dz / elev_len
    elev_nx, elev_nz = -elev_uz, elev_ux
    elevation_polygon = []
    for fraction, width_scale in ((0.0, 0.36), (0.16, 0.78), (0.48, 0.62), (0.78, 0.30), (1.0, 0.06)):
        px = flame_root["x_m"] + fraction * elev_dx
        pz = flame_root["z_m"] + fraction * elev_dz
        half = half_width * width_scale
        elevation_polygon.append({"x_m": round(px + half * elev_nx, 6), "z_m": round(pz + half * elev_nz, 6)})
    for fraction, width_scale in ((1.0, 0.06), (0.78, 0.30), (0.48, 0.62), (0.16, 0.78), (0.0, 0.36)):
        px = flame_root["x_m"] + fraction * elev_dx
        pz = flame_root["z_m"] + fraction * elev_dz
        half = half_width * width_scale
        elevation_polygon.append({"x_m": round(px - half * elev_nx, 6), "z_m": round(max(pz - half * elev_nz, 0.0), 6)})

    centreline_plan = [
        {"x_m": release_point["x_m"], "y_m": release_point["y_m"]},
        {"x_m": flame_root["x_m"], "y_m": flame_root["y_m"]},
        {"x_m": round((flame_root["x_m"] + flame_tip["x_m"]) / 2.0, 6), "y_m": round((flame_root["y_m"] + flame_tip["y_m"]) / 2.0, 6)},
        {"x_m": flame_tip["x_m"], "y_m": flame_tip["y_m"]},
    ]
    centreline_elevation = [
        {"x_m": 0.0, "z_m": round(release_height_m, 6)},
        {"x_m": flame_root["x_m"], "z_m": flame_root["z_m"]},
        {"x_m": round((flame_root["x_m"] + flame_tip["x_m"]) / 2.0, 6), "z_m": round((flame_root["z_m"] + flame_tip["z_m"]) / 2.0, 6)},
        {"x_m": flame_tip["x_m"], "z_m": flame_tip["z_m"]},
    ]
    return {
        "release_point": release_point,
        "flame_root": flame_root,
        "source_point": {key: round(float(value), 6) for key, value in source_point.items()},
        "flame_tip": flame_tip,
        "flame_length_m": round(flame_length_m, 6),
        "release_height_m": round(release_height_m, 6),
        "release_angle_deg": round(release_angle_deg, 6),
        "tilt_angle_deg": round(0.0 if tilt_angle_deg is None else float(tilt_angle_deg), 6),
        "flame_axis_deg": round(axis_deg, 6),
        "heading_deg": round(heading, 6),
        "lift_off_m": round(lift, 6),
        "wind_speed_m_s": round(0.0 if wind_speed_m_s is None else float(wind_speed_m_s), 6),
        "jet_direction": jet_direction or "horizontal_downwind",
        "display_width_m": round(display_width_m, 6),
        "display_width_basis": display_width_basis,
        "plan_polygon": plan_polygon,
        "elevation_polygon": elevation_polygon,
        "centreline": {
            "plan": centreline_plan,
            "elevation": centreline_elevation,
        },
        "cone": _build_flame_cone_payload(
            flame_root=flame_root,
            flame_tip=flame_tip,
            release_point=release_point,
            flame_length_m=flame_length_m,
            display_width_m=display_width_m,
            half_width=half_width,
            lift_off_m=lift,
        ),
    }



def _build_flame_cone_payload(
    *,
    flame_root: dict[str, float],
    flame_tip: dict[str, float],
    release_point: dict[str, float],
    flame_length_m: float,
    display_width_m: float,
    half_width: float,
    lift_off_m: float,
) -> dict[str, Any]:
    """Phenomenological display cone. Extra payload only; does not change the radiation calculation."""
    axis_length = max(float(flame_length_m), 1e-9)
    axis = {
        "x": round((flame_tip["x_m"] - flame_root["x_m"]) / axis_length, 6),
        "y": round((flame_tip["y_m"] - flame_root["y_m"]) / axis_length, 6),
        "z": round((flame_tip["z_m"] - flame_root["z_m"]) / axis_length, 6),
    }
    radius_profile = [
        {"fraction": fraction, "radius_m": round(max(half_width * width_scale, 0.05), 6)}
        for fraction, width_scale in ((0.0, 0.36), (0.16, 0.78), (0.48, 0.62), (0.78, 0.30), (1.0, 0.06))
    ]
    return {
        "kind": "frustum",
        "display_basis": "phenomenological_cone_along_flame_axis",
        "release_point": release_point,
        "root": flame_root,
        "tip": flame_tip,
        "axis": axis,
        "length_m": round(float(flame_length_m), 6),
        "lift_off_m": round(float(lift_off_m), 6),
        "width_m": round(float(display_width_m), 6),
        "radius_profile": radius_profile,
    }


def _build_plan_slice_payload(
    *,
    validated: dict[str, Any],
    fixed_z_m: float,
    extent: dict[str, float],
    heat_release_kw: float,
    radiative_fraction: float,
    transmissivity: float,
    source_point: dict[str, float],
    flame_length_m: float,
    flame_width_m: float | None,
    release_height_m: float,
    release_angle_deg: float,
    solid_flame_available: bool,
    threshold_entries: list[dict[str, Any]],
    receptor_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    x_values = _linspace(extent["x_min"], extent["x_max"], GRID_SIZE_STANDARD)
    y_values = _linspace(extent["y_min"], extent["y_max"], GRID_SIZE_STANDARD)
    flux_grid: list[list[float]] = []
    for y_value in y_values:
        row: list[float] = []
        for x_value in x_values:
            row.append(
                round(
                    _selected_model_flux(
                        heat_release_kw=heat_release_kw,
                        radiative_fraction=radiative_fraction,
                        transmissivity=transmissivity,
                        source_point=source_point,
                        receptor_point=(x_value, y_value, fixed_z_m),
                        flame_length_m=flame_length_m,
                        flame_width_m=flame_width_m,
                        release_height_m=release_height_m,
                        release_angle_deg=release_angle_deg,
                        solid_flame_available=solid_flame_available,
                    ),
                    6,
                )
            )
        flux_grid.append(row)
    near_field_radius_m = _plane_intersection_radius(
        sphere_radius=2.0 * flame_length_m,
        fixed_axis_value=fixed_z_m,
        sphere_axis_value=source_point["z_m"],
    )
    contour_lines = _build_contour_payload(flux_grid, x_values, y_values, threshold_entries)
    receptors = [
        {
            "label": row["label"],
            "x_m": row["x_distance_m"],
            "y_m": row["crosswind_distance_m"],
            "z_m": row["receptor_height_m"],
            "radiation_kw_m2": row["selected_radiation_kw_m2"],
            "threshold_band": row["threshold_band"],
            "near_field_flag": row["near_field_flag"],
            "on_plane": math.isclose(float(row["receptor_height_m"]), fixed_z_m, rel_tol=0.0, abs_tol=1e-9),
            "height_delta_m": round(float(row["receptor_height_m"]) - fixed_z_m, 6),
            "notes": row.get("notes"),
        }
        for row in receptor_rows
    ]
    warnings = _slice_warnings(
        contour_lines=contour_lines,
        fixed_plane_value=fixed_z_m,
        default_plane_value=PLAN_VIEW_DEFAULT_HEIGHT_M,
        flame_length_m=flame_length_m,
        extent_min=extent["x_min"],
        extent_max=extent["x_max"],
        other_extent_min=extent["y_min"],
        other_extent_max=extent["y_max"],
        is_plan=True,
        near_field_present=near_field_radius_m is not None,
    )
    return {
        "id": _plan_slice_id(fixed_z_m),
        "label": f"Plan view at z = {fixed_z_m:g} m",
        "plane": "x_y",
        "fixed_z_m": round(fixed_z_m, 6),
        "x_values_m": x_values,
        "y_values_m": y_values,
        "flux_grid_kw_m2": flux_grid,
        "contour_lines": contour_lines,
        "contour_bands": [_band_definition(entry) for entry in threshold_entries],
        "receptors": receptors,
        "near_field_region": {
            "center_x_m": round(source_point["x_m"], 6),
            "center_y_m": round(source_point["y_m"], 6),
            "radius_m": None if near_field_radius_m is None else round(near_field_radius_m, 6),
        },
        "extent": extent,
        "warnings": warnings,
        "grid_spacing_m": {
            "x_step_m": round(abs(x_values[1] - x_values[0]), 6) if len(x_values) > 1 else 0.0,
            "y_step_m": round(abs(y_values[1] - y_values[0]), 6) if len(y_values) > 1 else 0.0,
        },
    }


def _build_elevation_slice_payload(
    *,
    validated: dict[str, Any],
    fixed_y_m: float,
    extent: dict[str, float],
    heat_release_kw: float,
    radiative_fraction: float,
    transmissivity: float,
    source_point: dict[str, float],
    flame_length_m: float,
    flame_width_m: float | None,
    release_height_m: float,
    release_angle_deg: float,
    solid_flame_available: bool,
    threshold_entries: list[dict[str, Any]],
    receptor_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    x_values = _linspace(extent["x_min"], extent["x_max"], GRID_SIZE_STANDARD)
    z_values = _linspace(extent["z_min"], extent["z_max"], GRID_SIZE_STANDARD)
    flux_grid: list[list[float]] = []
    for z_value in z_values:
        row: list[float] = []
        for x_value in x_values:
            row.append(
                round(
                    _selected_model_flux(
                        heat_release_kw=heat_release_kw,
                        radiative_fraction=radiative_fraction,
                        transmissivity=transmissivity,
                        source_point=source_point,
                        receptor_point=(x_value, fixed_y_m, z_value),
                        flame_length_m=flame_length_m,
                        flame_width_m=flame_width_m,
                        release_height_m=release_height_m,
                        release_angle_deg=release_angle_deg,
                        solid_flame_available=solid_flame_available,
                    ),
                    6,
                )
            )
        flux_grid.append(row)
    near_field_radius_m = _plane_intersection_radius(
        sphere_radius=2.0 * flame_length_m,
        fixed_axis_value=fixed_y_m,
        sphere_axis_value=source_point["y_m"],
    )
    contour_lines = _build_contour_payload(flux_grid, x_values, z_values, threshold_entries)
    receptors = [
        {
            "label": row["label"],
            "x_m": row["x_distance_m"],
            "z_m": row["receptor_height_m"],
            "y_m": row["crosswind_distance_m"],
            "radiation_kw_m2": row["selected_radiation_kw_m2"],
            "threshold_band": row["threshold_band"],
            "near_field_flag": row["near_field_flag"],
            "on_slice": math.isclose(float(row["crosswind_distance_m"]), fixed_y_m, rel_tol=0.0, abs_tol=1e-9),
            "crosswind_offset_m": round(float(row["crosswind_distance_m"]) - fixed_y_m, 6),
            "notes": row.get("notes"),
        }
        for row in receptor_rows
    ]
    warnings = _slice_warnings(
        contour_lines=contour_lines,
        fixed_plane_value=fixed_y_m,
        default_plane_value=0.0,
        flame_length_m=flame_length_m,
        extent_min=extent["x_min"],
        extent_max=extent["x_max"],
        other_extent_min=extent["z_min"],
        other_extent_max=extent["z_max"],
        is_plan=False,
        near_field_present=near_field_radius_m is not None,
    )
    return {
        "id": _elevation_slice_id(fixed_y_m),
        "label": f"Elevation view at y = {fixed_y_m:g} m",
        "plane": "x_z",
        "fixed_y_m": round(fixed_y_m, 6),
        "x_values_m": x_values,
        "z_values_m": z_values,
        "flux_grid_kw_m2": flux_grid,
        "contour_lines": contour_lines,
        "contour_bands": [_band_definition(entry) for entry in threshold_entries],
        "receptors_projected": receptors,
        "near_field_region": {
            "center_x_m": round(source_point["x_m"], 6),
            "center_z_m": round(source_point["z_m"], 6),
            "radius_m": None if near_field_radius_m is None else round(near_field_radius_m, 6),
        },
        "ground_line": {"z_m": 0.0, "x_min": extent["x_min"], "x_max": extent["x_max"]},
        "extent": extent,
        "warnings": warnings,
        "grid_spacing_m": {
            "x_step_m": round(abs(x_values[1] - x_values[0]), 6) if len(x_values) > 1 else 0.0,
            "z_step_m": round(abs(z_values[1] - z_values[0]), 6) if len(z_values) > 1 else 0.0,
        },
    }


def _slice_warnings(
    *,
    contour_lines: list[dict[str, Any]],
    fixed_plane_value: float,
    default_plane_value: float,
    flame_length_m: float,
    extent_min: float,
    extent_max: float,
    other_extent_min: float,
    other_extent_max: float,
    is_plan: bool,
    near_field_present: bool,
) -> list[str]:
    warnings: list[str] = []
    if any(row.get("touches_extent") for row in contour_lines):
        warnings.append("One or more contours extend beyond the displayed plot boundary.")
    if abs(fixed_plane_value - default_plane_value) > 1e-9 and is_plan:
        warnings.append("Plan-view contours are height-specific and may differ at ground level or elevated platforms.")
    step_estimate = max(abs(extent_max - extent_min), abs(other_extent_max - other_extent_min)) / max(GRID_SIZE_STANDARD - 1, 1)
    if step_estimate > max(flame_length_m / 15.0, 2.0):
        warnings.append("Contour resolution reduced for performance; use the stored standard grid with care for final reporting.")
    if near_field_present:
        warnings.append(
            "Near-field region shown; point-source contours may be unreliable close to the flame."
        )
    return warnings


def _build_contour_payload(
    grid: list[list[float]],
    x_values: list[float],
    y_values: list[float],
    threshold_entries: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    payload: list[dict[str, Any]] = []
    for entry in sorted(threshold_entries, key=lambda item: float(item["value_kw_m2"]), reverse=True):
        threshold = float(entry["value_kw_m2"])
        segments = _build_contour_segments(grid, x_values, y_values, threshold)
        payload.append(
            {
                "threshold_kw_m2": threshold,
                "label": entry["label"],
                "plain_label": entry.get("plain_label") or entry["label"],
                "featured": bool(entry.get("featured")),
                "severity": entry["severity"],
                "color": entry["color"],
                "segments": segments,
                "contour_available": bool(segments),
                "touches_extent": _segments_touch_extent(segments, x_values, y_values),
            }
        )
    return payload


def _build_contour_segments(grid: list[list[float]], x_values: list[float], y_values: list[float], level: float) -> list[dict[str, float]]:
    segments: list[dict[str, float]] = []
    segment_map: dict[int, list[tuple[int, int]]] = {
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
    for row_index in range(len(y_values) - 1):
        for column_index in range(len(x_values) - 1):
            p0 = (x_values[column_index], y_values[row_index])
            p1 = (x_values[column_index + 1], y_values[row_index])
            p2 = (x_values[column_index + 1], y_values[row_index + 1])
            p3 = (x_values[column_index], y_values[row_index + 1])
            v0 = grid[row_index][column_index]
            v1 = grid[row_index][column_index + 1]
            v2 = grid[row_index + 1][column_index + 1]
            v3 = grid[row_index + 1][column_index]
            index = (
                (1 if v0 >= level else 0)
                | ((1 if v1 >= level else 0) << 1)
                | ((1 if v2 >= level else 0) << 2)
                | ((1 if v3 >= level else 0) << 3)
            )
            if index in {0, 15}:
                continue
            edge_points = [
                _interpolate_edge(p0, v0, p1, v1, level),
                _interpolate_edge(p1, v1, p2, v2, level),
                _interpolate_edge(p2, v2, p3, v3, level),
                _interpolate_edge(p3, v3, p0, v0, level),
            ]
            for from_edge, to_edge in segment_map.get(index, []):
                from_point = edge_points[from_edge]
                to_point = edge_points[to_edge]
                segments.append(
                    {
                        "x1_m": round(from_point[0], 6),
                        "y1_m": round(from_point[1], 6),
                        "x2_m": round(to_point[0], 6),
                        "y2_m": round(to_point[1], 6),
                    }
                )
    return segments


def _interpolate_edge(
    point_a: tuple[float, float],
    value_a: float,
    point_b: tuple[float, float],
    value_b: float,
    level: float,
) -> tuple[float, float]:
    if math.isclose(value_a, value_b, rel_tol=0.0, abs_tol=1e-12):
        return ((point_a[0] + point_b[0]) / 2.0, (point_a[1] + point_b[1]) / 2.0)
    ratio = max(0.0, min((level - value_a) / (value_b - value_a), 1.0))
    return (
        point_a[0] + (point_b[0] - point_a[0]) * ratio,
        point_a[1] + (point_b[1] - point_a[1]) * ratio,
    )


def _segments_touch_extent(segments: list[dict[str, float]], x_values: list[float], y_values: list[float]) -> bool:
    if not segments:
        return False
    x_min = min(x_values)
    x_max = max(x_values)
    y_min = min(y_values)
    y_max = max(y_values)
    for segment in segments:
        if any(
            math.isclose(segment[key], boundary, rel_tol=0.0, abs_tol=1e-3)
            for key, boundary in (
                ("x1_m", x_min),
                ("x1_m", x_max),
                ("x2_m", x_min),
                ("x2_m", x_max),
                ("y1_m", y_min),
                ("y1_m", y_max),
                ("y2_m", y_min),
                ("y2_m", y_max),
            )
        ):
            return True
    return False


def _selected_model_flux(
    *,
    heat_release_kw: float,
    radiative_fraction: float,
    transmissivity: float,
    source_point: dict[str, float],
    receptor_point: tuple[float, float, float],
    flame_length_m: float,
    flame_width_m: float | None,
    release_height_m: float,
    release_angle_deg: float,
    solid_flame_available: bool,
) -> float:
    distance_to_source = max(
        _distance_3d(receptor_point, (source_point["x_m"], source_point["y_m"], source_point["z_m"])),
        1e-6,
    )
    point_flux = _point_source_flux(
        heat_release_kw=heat_release_kw,
        radiative_fraction=radiative_fraction,
        transmissivity=transmissivity,
        distance_m=distance_to_source,
    )
    if solid_flame_available and flame_width_m is not None:
        return _solid_flame_flux(
            heat_release_kw=heat_release_kw,
            radiative_fraction=radiative_fraction,
            transmissivity=transmissivity,
            flame_length_m=flame_length_m,
            flame_width_m=flame_width_m,
            release_height_m=release_height_m,
            release_angle_deg=release_angle_deg,
            receptor_point=receptor_point,
            receptor_orientation="Facing flame",
        )
    return point_flux


def _plane_intersection_radius(*, sphere_radius: float, fixed_axis_value: float, sphere_axis_value: float) -> float | None:
    remaining = sphere_radius * sphere_radius - (fixed_axis_value - sphere_axis_value) ** 2
    if remaining <= 0.0:
        return None
    return math.sqrt(remaining)


def _linspace(start: float, stop: float, count: int) -> list[float]:
    if count <= 1:
        return [round(start, 6)]
    step = (stop - start) / float(count - 1)
    return [round(start + step * index, 6) for index in range(count)]


def _build_contour_summary(
    *,
    threshold_entries: list[dict[str, Any]],
    default_plan_view: dict[str, Any],
    default_elevation_view: dict[str, Any],
) -> list[dict[str, Any]]:
    summary_rows: list[dict[str, Any]] = []
    for entry in sorted(threshold_entries, key=lambda item: float(item["value_kw_m2"]), reverse=True):
        threshold = float(entry["value_kw_m2"])
        plan_metrics = _extract_plane_metrics(
            x_values=default_plan_view["x_values_m"],
            y_values=default_plan_view["y_values_m"],
            flux_grid=default_plan_view["flux_grid_kw_m2"],
            threshold=threshold,
        )
        elevation_metrics = _extract_plane_metrics(
            x_values=default_elevation_view["x_values_m"],
            y_values=default_elevation_view["z_values_m"],
            flux_grid=default_elevation_view["flux_grid_kw_m2"],
            threshold=threshold,
        )
        summary_rows.append(
            {
                "threshold_kw_m2": threshold,
                "label": entry["label"],
                "plan": {
                    "max_downflame_distance_m": plan_metrics["max_x"],
                    "max_upflame_distance_m": None if plan_metrics["min_x"] is None else abs(min(plan_metrics["min_x"], 0.0)),
                    "max_crosswind_distance_m": plan_metrics["max_abs_y"],
                    "approximate_area_m2": plan_metrics["area"],
                    "contour_available": plan_metrics["available"],
                },
                "elevation": {
                    "max_downflame_distance_m": elevation_metrics["max_x"],
                    "max_height_m": elevation_metrics["max_abs_y"],
                    "max_ground_intersection_m": elevation_metrics["ground_intersection"],
                    "contour_available": elevation_metrics["available"],
                },
                "notes": f"Summary derived from plan z = {default_plan_view['fixed_z_m']:g} m and elevation y = {default_elevation_view['fixed_y_m']:g} m.",
            }
        )
    return summary_rows


def _extract_plane_metrics(
    *,
    x_values: list[float],
    y_values: list[float],
    flux_grid: list[list[float]],
    threshold: float,
) -> dict[str, Any]:
    active_points: list[tuple[float, float]] = []
    for row_index, y_value in enumerate(y_values):
        for column_index, x_value in enumerate(x_values):
            if flux_grid[row_index][column_index] >= threshold:
                active_points.append((x_value, y_value))
    if not active_points:
        return {"available": False, "max_x": None, "min_x": None, "max_abs_y": None, "area": None, "ground_intersection": None}
    dx = abs(x_values[1] - x_values[0]) if len(x_values) > 1 else 0.0
    dy = abs(y_values[1] - y_values[0]) if len(y_values) > 1 else 0.0
    ground_candidates = [x for x, y in active_points if abs(y - y_values[0]) <= max(dy, 1e-9)]
    return {
        "available": True,
        "max_x": round(max(x for x, _ in active_points), 6),
        "min_x": round(min(x for x, _ in active_points), 6),
        "max_abs_y": round(max(abs(y) for _, y in active_points), 6),
        "area": round(len(active_points) * dx * dy, 6) if dx and dy else None,
        "ground_intersection": round(max(ground_candidates), 6) if ground_candidates else None,
    }


def _build_display_warnings(
    *,
    validated: dict[str, Any],
    model_status: str,
    solid_flame_available: bool,
    plan_slices: list[dict[str, Any]],
    elevation_slices: list[dict[str, Any]],
    threshold_entries: list[dict[str, Any]],
    contour_summary: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    warnings: list[dict[str, Any]] = []
    warnings.append(
        {
            "severity": "info",
            "code": "plan_view_point_source_basis" if model_status == "Screening" else "plan_view_selected_model_basis",
            "message": (
                "Plan-view contours are based on point-source screening radiation."
                if model_status == "Screening"
                else "Plan-view contours use the selected saved radiation model for this result."
            ),
        }
    )
    if not solid_flame_available and model_status != "Screening":
        warnings.append(
            {
                "severity": "warning",
                "code": "solid_flame_display_unavailable",
                "message": "Solid-flame contour display unavailable; displaying screening point-source contours.",
            }
        )
    if validated["fuel_preset"] == "diesel" or validated["fuel_phase"] == "liquid":
        warnings.append(
            {
                "severity": "warning",
                "code": "diesel_display_assumption",
                "message": "Displayed contours assume full-burning diesel spray with no rainout or pool-fire contribution.",
            }
        )
    if any(slice_row["warnings"] for slice_row in plan_slices + elevation_slices):
        warnings.append(
            {
                "severity": "warning",
                "code": "near_field_display",
                "message": "Near-field region shown; point-source contours may be unreliable close to the flame.",
            }
        )
    if any(
        summary_row["plan"]["contour_available"] and summary_row["plan"]["max_downflame_distance_m"] == max(slice_row["extent"]["x_max"] for slice_row in plan_slices)
        for summary_row in contour_summary
    ):
        warnings.append(
            {
                "severity": "warning",
                "code": "contour_extent_boundary",
                "message": "One or more contours extend beyond the displayed plot boundary.",
            }
        )
    if any(len(slice_row["x_values_m"]) < GRID_SIZE_STANDARD for slice_row in plan_slices):
        warnings.append(
            {
                "severity": "caution",
                "code": "grid_resolution_reduced",
                "message": "Contour resolution reduced for performance; use high-resolution export for final reporting.",
            }
        )
    threshold_labels = ", ".join(f"{row['value_kw_m2']:g} kW/m²" for row in threshold_entries)
    warnings.append(
        {
            "severity": "info",
            "code": "threshold_basis",
            "message": f"Contours are shown for the saved threshold set: {threshold_labels}.",
        }
    )
    return warnings


def _band_definition(entry: dict[str, Any]) -> dict[str, Any]:
    return {
        "threshold_kw_m2": entry["value_kw_m2"],
        "label": entry["label"],
        "severity": entry["severity"],
        "color": entry["color"],
    }

def _threshold_band(value_kw_m2: float) -> str:
    if value_kw_m2 < 2.0:
        return "<2 kW/m²"
    if value_kw_m2 < 5.0:
        return "2 to <5 kW/m²"
    if value_kw_m2 < 10.0:
        return "5 to <10 kW/m²"
    if value_kw_m2 < 12.5:
        return "10 to <12.5 kW/m²"
    if value_kw_m2 < 37.5:
        return "12.5 to <37.5 kW/m²"
    return ">=37.5 kW/m²"


def _risk_matrix_cell(max_flux: float) -> dict[str, int]:
    if max_flux < 2.0:
        return {"row": 0, "column": 0}
    if max_flux < 5.0:
        return {"row": 0, "column": 1}
    if max_flux < 10.0:
        return {"row": 1, "column": 1}
    if max_flux < 12.5:
        return {"row": 1, "column": 2}
    if max_flux < 37.5:
        return {"row": 2, "column": 1}
    return {"row": 2, "column": 2}


def _warning_summary(warning_items: list[dict[str, Any]]) -> str:
    if not warning_items:
        return "No execution warnings were triggered."
    highest = max(warning_items, key=lambda item: SEVERITY_ORDER.get(item["severity"], 0))
    return f"{highest['severity'].title()} warning summary: {highest['message']}"


def _build_review_note(model_status: str, max_flux: float, warning_count: int) -> str:
    if model_status == "Engineering fallback":
        return "Engineering mode fell back to screening output. Review geometry assumptions before issue."
    if max_flux >= 37.5:
        return "Critical thermal radiation indicated. Escalate to senior review and formal issue controls."
    if max_flux >= 10.0:
        return "Elevated thermal radiation indicated. Independent engineering review is recommended before approval."
    if warning_count:
        return "Warnings are present. Review assumptions and applicability notes before progressing the workflow."
    return "Screening output is internally consistent for the provided inputs. Proceed with normal engineering review."


def _distance_3d(point_a: tuple[float, float, float], point_b: tuple[float, float, float]) -> float:
    return math.sqrt(
        (point_a[0] - point_b[0]) ** 2 + (point_a[1] - point_b[1]) ** 2 + (point_a[2] - point_b[2]) ** 2
    )


def _add(left: tuple[float, float, float], right: tuple[float, float, float]) -> tuple[float, float, float]:
    return (left[0] + right[0], left[1] + right[1], left[2] + right[2])


def _subtract(left: tuple[float, float, float], right: tuple[float, float, float]) -> tuple[float, float, float]:
    return (left[0] - right[0], left[1] - right[1], left[2] - right[2])


def _scale(vector: tuple[float, float, float], factor: float) -> tuple[float, float, float]:
    return (vector[0] * factor, vector[1] * factor, vector[2] * factor)


def _dot(left: tuple[float, float, float], right: tuple[float, float, float]) -> float:
    return left[0] * right[0] + left[1] * right[1] + left[2] * right[2]


def _cross(left: tuple[float, float, float], right: tuple[float, float, float]) -> tuple[float, float, float]:
    return (
        left[1] * right[2] - left[2] * right[1],
        left[2] * right[0] - left[0] * right[2],
        left[0] * right[1] - left[1] * right[0],
    )


def _vector_norm(vector: tuple[float, float, float]) -> float:
    return math.sqrt(_dot(vector, vector))


def _normalise(vector: tuple[float, float, float]) -> tuple[float, float, float]:
    magnitude = _vector_norm(vector)
    if magnitude == 0.0:
        return (0.0, 0.0, 0.0)
    return (vector[0] / magnitude, vector[1] / magnitude, vector[2] / magnitude)
