"""Canonical engineering-variable dictionary and unit conversions
(Integrated Consequence/QRA/ChatGPT Engineering Assistant programme,
Phase 2 -- docs/consequence/INTEGRATED_QRA_PROGRAMME.md).

`docs/consequence/ARCHITECTURE.md` section 3 deliberately scoped its own
canonical-unit table to the 4 variables that actually crossed a Phase 1
module boundary (`massFlowRate`, `pressure`, `windSpeed`, `holeDiameter`),
as markdown only, and explicitly proposed (but never built) a
`consequence/units.py` file "so the *next* integration... has somewhere
to register its canonical unit." This module is that file, built now that
a second real integration (the pool-formation edge, `poolArea`) exists and
a much larger integrated programme needs one place to look up canonical
names rather than inventing them per phase.

**What this module honestly is and is not.** It is a reference registry
plus a small set of real, tested, reusable unit-conversion functions. It
is NOT a retroactive rename of any existing module's field names, and it
does NOT change any existing module's payload/output shape. The unit
conversions below (bar gauge <-> Pa absolute, Celsius <-> Kelvin, mm <-> m,
g/mol <-> kg/mol) are extracted from patterns already duplicated -- with
the exact same magic numbers (1.01325, 273.15, 1000.0/1e5) -- independently
in `release_flow_rates.py`, `jet_fire_radiation.py`,
`gas_dispersion_screening.py`, `pool_fire_thermal_radiation.py`,
`smoke_fire_visibility.py`, and `consequence/screening_kernels.py`
(confirmed by direct grep before writing this module, not assumed).
**None of those existing, validated modules have been edited to use these
functions** -- migrating a validated physics module's internals onto a
shared conversion helper is a separate, deliberate, individually-tested
change per module (`MATERIAL_UNITS_PROPERTY_SPEC.md` section 6: "Do not
immediately replace all existing modules... migrate progressively"), not
something to bundle into building the registry itself. New code in this
programme (this module and anything built on top of it) should use these
functions rather than re-inlining the magic numbers a seventh time.

`CANONICAL_VARIABLES`' `producer_modules`/`consumer_modules` fields only
ever assert a connection that is actually real and traceable in the
current codebase (verified against `consequence/mappings.py`'s
`CHAIN_MAPPINGS` for the two variables that are genuinely wired
cross-module today: `massFlowRate` and `poolArea`). For every other
variable, `producer_modules`/`consumer_modules` are honestly empty --
each existing module already computes/consumes that physical quantity
internally under its own local field name, but no cross-module mapping
connects them yet. Asserting a false connection here would be exactly the
kind of overstated maturity this codebase's documentation has
consistently avoided (see `docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md`'s
own "Real, honest gaps" sections). Extend this registry's
producer/consumer lists only when a real mapping is added, in the same
commit as that mapping -- not speculatively ahead of it.
"""
from __future__ import annotations

from dataclasses import dataclass, field

# ---------------------------------------------------------------------
# Unit conversions -- deterministic, tested, reusable. See module
# docstring: not yet wired into any existing validated physics module.
# ---------------------------------------------------------------------

ATMOSPHERIC_PRESSURE_BAR: float = 1.01325
ATMOSPHERIC_PRESSURE_PA: float = ATMOSPHERIC_PRESSURE_BAR * 1.0e5
KELVIN_OFFSET_C: float = 273.15


def bar_gauge_to_pa_absolute(pressure_barg: float) -> float:
    """Matches `(pressure_barg + 1.01325) * 1e5`, already duplicated in
    `release_flow_rates.py`, `jet_fire_radiation.py`, `smoke_fire_visibility.py`
    and `consequence/screening_kernels.py`."""
    return (pressure_barg + ATMOSPHERIC_PRESSURE_BAR) * 1.0e5


def pa_absolute_to_bar_gauge(pressure_pa: float) -> float:
    return pressure_pa / 1.0e5 - ATMOSPHERIC_PRESSURE_BAR


def bar_absolute_to_pa(pressure_bar_a: float) -> float:
    return pressure_bar_a * 1.0e5


def pa_to_bar_absolute(pressure_pa: float) -> float:
    return pressure_pa / 1.0e5


def celsius_to_kelvin(temperature_c: float) -> float:
    return temperature_c + KELVIN_OFFSET_C


def kelvin_to_celsius(temperature_k: float) -> float:
    return temperature_k - KELVIN_OFFSET_C


def mm_to_m(length_mm: float) -> float:
    return length_mm / 1000.0


def m_to_mm(length_m: float) -> float:
    return length_m * 1000.0


def g_per_mol_to_kg_per_mol(molecular_weight_g_mol: float) -> float:
    return molecular_weight_g_mol / 1000.0


def kg_per_mol_to_g_per_mol(molecular_weight_kg_mol: float) -> float:
    return molecular_weight_kg_mol * 1000.0


# ---------------------------------------------------------------------
# Canonical variable dictionary
# ---------------------------------------------------------------------


@dataclass(frozen=True)
class CanonicalVariable:
    name: str
    definition: str
    dimension: str
    si_unit: str
    allowed_units: tuple[str, ...]
    conversion_notes: str
    # None where no single engineering-justified universal range exists
    # (development prompt: "valid range where justified" -- do not invent
    # one to fill the field).
    valid_range: tuple[float, float] | None = None
    # Only ever populated when a real consequence/mappings.py CHAIN_MAPPINGS
    # entry backs the claim -- see module docstring.
    producer_modules: tuple[str, ...] = field(default_factory=tuple)
    consumer_modules: tuple[str, ...] = field(default_factory=tuple)
    notes: str = ""


CANONICAL_VARIABLES: dict[str, CanonicalVariable] = {
    "pressureAbsolute": CanonicalVariable(
        name="pressureAbsolute", definition="Absolute (not gauge) static pressure.",
        dimension="pressure", si_unit="Pa", allowed_units=("Pa", "kPa", "MPa", "bar(a)", "psia"),
        conversion_notes="bar(a) -> Pa: multiply by 1e5. See bar_absolute_to_pa().",
        notes="Thermodynamic/flash calculations require absolute pressure internally (development prompt section 15).",
    ),
    "pressureGauge": CanonicalVariable(
        name="pressureGauge", definition="Gauge pressure (relative to local atmospheric pressure).",
        dimension="pressure", si_unit="Pa", allowed_units=("Pa", "kPa", "bar(g)", "psig"),
        conversion_notes="bar(g) -> Pa(a): add 1.01325 bar then multiply by 1e5. See bar_gauge_to_pa_absolute().",
        notes="Most user-entered process pressures in this codebase are gauge; must be explicitly converted to absolute before any thermodynamic use.",
        producer_modules=(), consumer_modules=(),
    ),
    "temperature": CanonicalVariable(
        name="temperature", definition="Absolute thermodynamic temperature.",
        dimension="temperature", si_unit="K", allowed_units=("K", "degC", "degF"),
        conversion_notes="degC -> K: add 273.15. See celsius_to_kelvin().",
        valid_range=(0.0, float("inf")),  # 0 K = absolute zero; no engineering-justified upper bound
        notes="User-entered temperatures in this codebase are Celsius; converted to Kelvin only where the underlying physics requires it (e.g. ideal-gas relations).",
    ),
    "mass": CanonicalVariable(
        name="mass", definition="Total mass (e.g. a vessel/pipeline inventory).",
        dimension="mass", si_unit="kg", allowed_units=("kg", "t", "lb"),
        conversion_notes="No conversion currently needed cross-module; all existing modules already use kg.",
    ),
    "liquidVolume": CanonicalVariable(
        name="liquidVolume", definition="Liquid-phase volume.",
        dimension="volume", si_unit="m3", allowed_units=("m3", "L", "bbl"),
        conversion_notes="Not currently exchanged cross-module.",
    ),
    "vesselVolume": CanonicalVariable(
        name="vesselVolume", definition="Total internal volume of a vessel/pipe section.",
        dimension="volume", si_unit="m3", allowed_units=("m3", "L"),
        conversion_notes="Not currently exchanged cross-module.",
    ),
    "massFlowRate": CanonicalVariable(
        name="massFlowRate", definition="Mass release/discharge rate.",
        dimension="mass_flow", si_unit="kg/s", allowed_units=("kg/s", "kg/h", "t/h"),
        conversion_notes="All producing/consuming modules already use kg/s -- no conversion needed for the existing wiring.",
        producer_modules=("release-flow-rates",),
        consumer_modules=("gas-dispersion-screening", "jet-fire-radiation", "pool-fire-thermal-radiation"),
        notes="The one variable Phase 1 of the original consequence-engine work (docs/consequence/ARCHITECTURE.md) proved could cross a module boundary with zero conversion. pool-fire-thermal-radiation's dependency is `derived=True` in consequence/mappings.py (via poolArea, not a direct passthrough).",
    ),
    "volumetricFlowRate": CanonicalVariable(
        name="volumetricFlowRate", definition="Volumetric release/discharge rate.",
        dimension="volumetric_flow", si_unit="m3/s", allowed_units=("m3/s", "m3/h"),
        conversion_notes="release-flow-rates' liquid_discharge() already returns vol_flow_m3_s in m3/s.",
        notes="Currently consumed internally by consequence/screening_kernels.py to derive density_kg_m3 (mass_flow_kg_s / vol_flow_m3_s), not exchanged as its own canonical value yet.",
    ),
    "releaseDuration": CanonicalVariable(
        name="releaseDuration", definition="Duration of the release event.",
        dimension="time", si_unit="s", allowed_units=("s", "min", "h"),
        conversion_notes="All modules already use seconds.",
    ),
    "holeDiameter": CanonicalVariable(
        name="holeDiameter", definition="Effective release-orifice diameter.",
        dimension="length", si_unit="m", allowed_units=("m", "mm", "in"),
        conversion_notes="mm -> m: divide by 1000. See mm_to_m(). Most schemas (release-flow-rates' d_mm, jet-fire-radiation's hole_diameter_mm) store mm as the user-facing unit.",
    ),
    "releaseArea": CanonicalVariable(
        name="releaseArea", definition="Effective release-orifice area.",
        dimension="area", si_unit="m2", allowed_units=("m2", "mm2"),
        conversion_notes="area_m2 = pi * (holeDiameter/2)^2; already computed internally by release_flow_rates.py's area_from_diameter().",
    ),
    "density": CanonicalVariable(
        name="density", definition="Fluid density at the stated conditions.",
        dimension="density", si_unit="kg/m3", allowed_units=("kg/m3",),
        conversion_notes="No conversion needed; all existing modules already use kg/m3.",
        producer_modules=(), consumer_modules=(),
        notes="estimate_source_term()'s density_kg_m3 output (liquid regime only) is the one place this is already exposed as a named cross-function value, but it is not yet a registered consequence/mappings.py edge.",
    ),
    "molecularWeight": CanonicalVariable(
        name="molecularWeight", definition="Molecular weight of a pure component or mixture.",
        dimension="molar_mass", si_unit="kg/mol", allowed_units=("kg/mol", "g/mol", "kg/kmol"),
        conversion_notes="g/mol -> kg/mol: divide by 1000. See g_per_mol_to_kg_per_mol(). Most schemas store g/mol (e.g. QRAMaterial.molecular_weight_g_mol); jet-fire-radiation's gas_components use kg/kmol, which is numerically identical to g/mol -- a real, existing unit-labelling inconsistency, not invented by this dictionary.",
    ),
    "vaporPressure": CanonicalVariable(
        name="vaporPressure", definition="Equilibrium vapor pressure at the stated temperature.",
        dimension="pressure", si_unit="Pa", allowed_units=("Pa", "bar"),
        conversion_notes="pool_fire_thermal_radiation.py already computes this internally in Pa via an Antoine-form correlation (see its own p_sat helper).",
    ),
    "windSpeed": CanonicalVariable(
        name="windSpeed", definition="Ambient wind speed used for dispersion/fire-tilt correlations.",
        dimension="velocity", si_unit="m/s", allowed_units=("m/s", "knot", "mph"),
        conversion_notes="All existing modules already use m/s.",
        notes="Shared across dispersion and jet-fire nodes via ConsequenceScenarioModule's meteorology field (docs/consequence/ARCHITECTURE.md), but that is scenario-level convenience wiring, not a consequence/mappings.py CHAIN_MAPPINGS edge -- honestly not counted as a producer/consumer pair here.",
    ),
    "windDirection": CanonicalVariable(
        name="windDirection", definition="Wind direction (meteorological convention: direction wind blows FROM) or sector.",
        dimension="angle", si_unit="deg", allowed_units=("deg", "sector"),
        conversion_notes="Not currently exchanged cross-module; QRA uses named sectors (wind_direction_sector), other modules do not model direction at all yet.",
    ),
    "stabilityClass": CanonicalVariable(
        name="stabilityClass", definition="Pasquill-Gifford atmospheric stability class.",
        dimension="categorical", si_unit="-", allowed_units=("A-F",),
        conversion_notes="No conversion; a controlled category, not a continuous unit.",
    ),
    "surfaceRoughness": CanonicalVariable(
        name="surfaceRoughness", definition="Ground-surface roughness length used by dispersion correlations.",
        dimension="length", si_unit="m", allowed_units=("m",),
        conversion_notes="Not currently exposed as a user-facing field in any registered module (confirmed by EXISTING_MODULE_AUDIT.md) -- gas-dispersion-screening's own correlation basis should be checked before this is claimed as consumed anywhere.",
    ),
    "ambientTemperature": CanonicalVariable(
        name="ambientTemperature", definition="Ambient (not process) temperature used for atmospheric/combustion-air calculations.",
        dimension="temperature", si_unit="K", allowed_units=("K", "degC"),
        conversion_notes="degC -> K: add 273.15. See celsius_to_kelvin().",
    ),
    "relativeHumidity": CanonicalVariable(
        name="relativeHumidity", definition="Ambient relative humidity.",
        dimension="dimensionless_fraction", si_unit="-", allowed_units=("%", "fraction"),
        conversion_notes="% -> fraction: divide by 100.",
    ),
    "LFL": CanonicalVariable(
        name="LFL", definition="Lower flammable limit concentration.",
        dimension="concentration_volume_fraction", si_unit="ppm", allowed_units=("ppm", "vol%"),
        conversion_notes="vol% -> ppm: multiply by 10,000.",
        notes="Stored per-material as flammable_endpoint_ppm on both QRAMaterial and HazardousMaterial (confirmed field-for-field identical by EXISTING_MODULE_AUDIT.md).",
    ),
    "UFL": CanonicalVariable(
        name="UFL", definition="Upper flammable limit concentration.",
        dimension="concentration_volume_fraction", si_unit="ppm", allowed_units=("ppm", "vol%"),
        conversion_notes="vol% -> ppm: multiply by 10,000.",
        notes="Not currently modelled as a distinct field anywhere in this codebase -- only LFL-basis endpoints are used for flammable dispersion screening today.",
    ),
    "concentrationMass": CanonicalVariable(
        name="concentrationMass", definition="Mass-basis concentration (e.g. toxic dose calculations).",
        dimension="concentration_mass", si_unit="kg/m3", allowed_units=("kg/m3", "mg/m3"),
        conversion_notes="Not currently modelled anywhere in this codebase (no toxic-dispersion engine exists yet -- NOT_IMPLEMENTED).",
    ),
    "concentrationVolume": CanonicalVariable(
        name="concentrationVolume", definition="Volume-basis (mole-fraction-equivalent) concentration.",
        dimension="concentration_volume_fraction", si_unit="ppm", allowed_units=("ppm", "vol%", "mole_fraction"),
        conversion_notes="mole_fraction -> ppm: multiply by 1e6.",
        notes="gas-dispersion-screening's max_centerline_concentration_ppm is this variable under a local name.",
    ),
    "poolArea": CanonicalVariable(
        name="poolArea", definition="Liquid pool footprint area for pool-fire consequence screening.",
        dimension="area", si_unit="m2", allowed_units=("m2",),
        conversion_notes="No conversion needed; the pool-formation kernel and pool-fire-thermal-radiation both already use m2.",
        producer_modules=("release-flow-rates",),  # via consequence/screening_kernels.py::estimate_pool_formation(), see notes
        consumer_modules=("pool-fire-thermal-radiation",),
        notes="Registered in consequence/mappings.py CHAIN_MAPPINGS with derived=True: computed from massFlowRate and volumetricFlowRate (via density) by estimate_pool_formation(), not a literal passthrough of either.",
    ),
    "poolDepth": CanonicalVariable(
        name="poolDepth", definition="Assumed/derived liquid pool depth used by the fixed-depth mass-balance pool-formation model.",
        dimension="length", si_unit="m", allowed_units=("m", "mm"),
        conversion_notes="mm -> m: divide by 1000. See mm_to_m().",
        notes="estimate_pool_formation()'s pool_depth_m output. Deliberately has no built-in default for the unconfined case (docs/consequence/POOL_FORMATION_MODEL_SCOPE.md).",
    ),
    "heatFlux": CanonicalVariable(
        name="heatFlux", definition="Incident thermal radiative heat flux at a receptor.",
        dimension="heat_flux", si_unit="kW/m2", allowed_units=("kW/m2", "W/m2"),
        conversion_notes="W/m2 -> kW/m2: divide by 1000.",
        notes="jet-fire-radiation and pool-fire-thermal-radiation both already report kW/m2 natively -- this is the one heat-flux unit already consistent across every fire module in this codebase.",
    ),
    "thermalDose": CanonicalVariable(
        name="thermalDose", definition="Time-integrated thermal exposure (heat flux ^ 4/3 x duration, or an approved dose-response basis).",
        dimension="thermal_dose", si_unit="(kW/m2)^(4/3)*s", allowed_units=("(kW/m2)^(4/3)*s",),
        conversion_notes="Not currently calculated anywhere in this codebase -- receptor exposure duration is not modelled yet (docs/consequence/KNOWN_LIMITATIONS_AND_TODOS.md).",
    ),
    "overpressure": CanonicalVariable(
        name="overpressure", definition="Peak explosion overpressure.",
        dimension="pressure", si_unit="kPa", allowed_units=("kPa", "bar", "psi"),
        conversion_notes="bar -> kPa: multiply by 100.",
        notes="consequence/screening_kernels.py::run_explosion_screening()'s peak_overpressure_kpa is this variable under a local name; c-semem-explosion (the standalone module-explosion engine) is not wired to this screening kernel at all (confirmed independent by EXISTING_MODULE_AUDIT.md).",
    ),
    "impulse": CanonicalVariable(
        name="impulse", definition="Positive-phase blast impulse.",
        dimension="pressure_time", si_unit="kPa*s", allowed_units=("kPa*s", "bar*ms"),
        conversion_notes="Not currently calculated anywhere in this codebase.",
    ),
    "toxicDose": CanonicalVariable(
        name="toxicDose", definition="Concentration-time toxic dose (probit-basis).",
        dimension="toxic_dose", si_unit="ppm^n * min", allowed_units=("ppm^n * min",),
        conversion_notes="Not currently calculated anywhere in this codebase -- no toxic dispersion/dose engine exists yet (NOT_IMPLEMENTED).",
    ),
    "probability": CanonicalVariable(
        name="probability", definition="A dimensionless conditional or branch probability.",
        dimension="dimensionless_fraction", si_unit="-", allowed_units=("fraction", "%"),
        conversion_notes="% -> fraction: divide by 100.",
        valid_range=(0.0, 1.0),
        notes="QRAEventTreeBranch already validates 0 <= probability <= 1.",
    ),
    "annualFrequency": CanonicalVariable(
        name="annualFrequency", definition="Event frequency, annualized.",
        dimension="frequency", si_unit="1/yr", allowed_units=("1/yr",),
        conversion_notes="No conversion needed; every frequency value in this codebase is already per-year.",
        valid_range=(0.0, float("inf")),
    ),
    "xCoordinate": CanonicalVariable(
        name="xCoordinate", definition="Local plant X coordinate.",
        dimension="length", si_unit="m", allowed_units=("m",),
        conversion_notes="No conversion needed; QRA's population/equipment points already use metres in a local frame with no stated CRS.",
        notes="See docs/consequence/GEOSPATIAL groundwork planned for a later phase -- no CRS/geographic transform exists yet.",
    ),
    "yCoordinate": CanonicalVariable(
        name="yCoordinate", definition="Local plant Y coordinate.",
        dimension="length", si_unit="m", allowed_units=("m",),
        conversion_notes="No conversion needed.",
    ),
    "elevation": CanonicalVariable(
        name="elevation", definition="Height above a stated reference datum (e.g. grade).",
        dimension="length", si_unit="m", allowed_units=("m",),
        conversion_notes="No conversion needed; release_height_m is already this variable under a local name in every relevant module.",
    ),
}


def get_canonical_variable(name: str) -> CanonicalVariable:
    try:
        return CANONICAL_VARIABLES[name]
    except KeyError:
        raise KeyError(
            f"{name!r} is not a registered canonical variable. See "
            "consequence/canonical_variables.py::CANONICAL_VARIABLES for the full list."
        ) from None
