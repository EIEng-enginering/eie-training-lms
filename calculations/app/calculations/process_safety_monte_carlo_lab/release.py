"""Single-phase gas and liquid equivalent-orifice screening models."""
from __future__ import annotations

import math

from .constants import EPS, G_M_PER_S2, R_UNIVERSAL_J_PER_MOL_K
from .errors import ApplicabilityError, NumericalCalculationError


def warning(code: str, severity: str, scope: str, message: str, *, technical_detail: str = "", affected_fields=None):
    return {
        "code": code,
        "severity": severity,
        "scope": scope,
        "message": message,
        "technical_detail": technical_detail,
        "affected_fields": affected_fields or [],
        "sample_count_affected": None,
        "requires_acknowledgement": severity in {"high", "invalidating"},
        "reference_id": None,
    }


def circular_orifice_area(diameter_m: float) -> float:
    d = float(diameter_m)
    if d <= 0:
        raise ApplicabilityError("Orifice diameter must be greater than zero.")
    return math.pi * d * d / 4.0


def gas_specific_constant(molecular_weight_kg_per_mol: float) -> float:
    mw = float(molecular_weight_kg_per_mol)
    if mw <= 0:
        raise ApplicabilityError("Molecular weight must be greater than zero.")
    return R_UNIVERSAL_J_PER_MOL_K / mw


def critical_pressure_ratio(gamma: float) -> float:
    gamma = float(gamma)
    if gamma <= 1.0:
        raise ApplicabilityError("Heat-capacity ratio must be greater than 1.")
    return (2.0 / (gamma + 1.0)) ** (gamma / (gamma - 1.0))


def gas_mass_flow_rate(
    *,
    upstream_pressure_abs_pa: float,
    downstream_pressure_abs_pa: float,
    upstream_temperature_k: float,
    orifice_diameter_m: float,
    discharge_coefficient: float,
    molecular_weight_kg_per_mol: float,
    heat_capacity_ratio: float,
    compressibility_factor: float = 1.0,
) -> dict:
    p1 = float(upstream_pressure_abs_pa)
    p2 = float(downstream_pressure_abs_pa)
    t1 = float(upstream_temperature_k)
    cd = float(discharge_coefficient)
    gamma = float(heat_capacity_ratio)
    z = float(compressibility_factor)
    if p1 <= 0 or p2 <= 0 or p1 <= p2:
        raise ApplicabilityError("Upstream absolute pressure must be greater than downstream absolute pressure.")
    if t1 <= 0 or not (0.0 < cd <= 1.0) or z <= 0 or gamma <= 1.0:
        raise ApplicabilityError("Gas release properties are outside the valid mathematical domain.")

    area = circular_orifice_area(orifice_diameter_m)
    rspec = gas_specific_constant(molecular_weight_kg_per_mol)
    ratio = p2 / p1
    crit = critical_pressure_ratio(gamma)
    if ratio <= crit:
        factor = (2.0 / (gamma + 1.0)) ** ((gamma + 1.0) / (gamma - 1.0))
        mdot = cd * area * p1 * math.sqrt(gamma / (z * rspec * t1) * factor)
        regime = "choked"
    else:
        bracket = ratio ** (2.0 / gamma) - ratio ** ((gamma + 1.0) / gamma)
        bracket = max(bracket, 0.0)
        mdot = cd * area * p1 * math.sqrt(
            (2.0 * gamma / (z * rspec * t1 * (gamma - 1.0))) * bracket
        )
        regime = "subcritical"
    density = p1 / (z * rspec * t1)
    if not all(math.isfinite(v) for v in [mdot, density, ratio, crit]):
        raise NumericalCalculationError("Gas release calculation produced a non-finite value.")
    return {
        "mass_flow_kg_s": mdot,
        "flow_regime": regime,
        "orifice_area_m2": area,
        "pressure_ratio": ratio,
        "critical_pressure_ratio": crit,
        "upstream_density_kg_m3": density,
        "specific_gas_constant_j_kg_k": rspec,
    }


def calculate_gas_release(data: dict) -> dict:
    core = gas_mass_flow_rate(**{k: data[k] for k in [
        "upstream_pressure_abs_pa", "downstream_pressure_abs_pa", "upstream_temperature_k",
        "orifice_diameter_m", "discharge_coefficient", "molecular_weight_kg_per_mol",
        "heat_capacity_ratio", "compressibility_factor"
    ]})
    duration = data.get("duration_s")
    if duration is not None:
        core["released_mass_constant_condition_kg"] = core["mass_flow_kg_s"] * float(duration)
    warnings = [warning(
        "PSMCL-W-REL-001", "advisory", "gas_release",
        "Single-phase, short-equivalent-opening, constant-property screening method; piping/friction/phase change are not represented."
    )]
    metrics = {
        "mass_flow_kg_s": core["mass_flow_kg_s"],
        "critical_pressure_ratio": core["critical_pressure_ratio"],
        "pressure_ratio": core["pressure_ratio"],
    }
    if duration is not None:
        metrics["released_mass_constant_condition_kg"] = core["released_mass_constant_condition_kg"]
    return {
        "metrics": metrics,
        "details": core,
        "warnings": warnings,
        "assumptions": [
            "Single-phase gas through a short equivalent circular opening.",
            "Constant molecular weight, heat-capacity ratio and compressibility factor during the calculation.",
            "Upstream state is treated as fixed for a release calculation; use blowdown mode for depletion."
        ],
        "time_series": [],
        "tables": {},
        "quality_checks": {"finite": True, "applicability_status": "screening"},
    }


def calculate_liquid_release(data: dict) -> dict:
    rho = float(data["liquid_density_kg_m3"])
    p_up = float(data["upstream_pressure_abs_pa"])
    p_down = float(data["downstream_pressure_abs_pa"])
    head = float(data.get("elevation_head_m", 0.0))
    cd = float(data["discharge_coefficient"])
    area = circular_orifice_area(data["orifice_diameter_m"])
    if rho <= 0 or p_up <= 0 or p_down <= 0 or not (0 < cd <= 1):
        raise ApplicabilityError("Liquid release properties are outside the valid mathematical domain.")
    delta_p_eff = (p_up - p_down) + rho * G_M_PER_S2 * head
    if delta_p_eff <= 0:
        q = 0.0
        mdot = 0.0
        regime = "no_flow"
    else:
        q = cd * area * math.sqrt(2.0 * delta_p_eff / rho)
        mdot = rho * q
        regime = "positive_flow"
    warnings = []
    vapour_pressure = data.get("vapour_pressure_abs_pa")
    applicability = "screening"
    if vapour_pressure is not None and p_down <= float(vapour_pressure):
        warnings.append(warning(
            "PSMCL-W-REL-002", "high", "liquid_release",
            "Vapour-pressure/backpressure conditions indicate flashing or cavitation may be material; the incompressible result is outside intended applicability.",
            affected_fields=["release.vapour_pressure_abs_pa", "release.downstream_pressure_abs_pa"]
        ))
        applicability = "outside_baseline"
    details = {
        "mass_flow_kg_s": mdot,
        "volumetric_flow_m3_s": q,
        "flow_regime": regime,
        "effective_delta_p_pa": delta_p_eff,
        "orifice_area_m2": area,
    }
    duration = data.get("duration_s")
    if duration is not None:
        details["released_mass_constant_condition_kg"] = mdot * float(duration)
    return {
        "metrics": {k: v for k, v in details.items() if k in {
            "mass_flow_kg_s", "volumetric_flow_m3_s", "effective_delta_p_pa", "released_mass_constant_condition_kg"
        }},
        "details": details,
        "warnings": warnings,
        "assumptions": [
            "Single-phase incompressible liquid with constant density.",
            "Equivalent-orifice Bernoulli relation; flashing and cavitation are not modelled."
        ],
        "time_series": [],
        "tables": {},
        "quality_checks": {"finite": True, "applicability_status": applicability},
    }


def calculate_release(data: dict) -> dict:
    phase = data.get("release_phase", "gas")
    if phase == "gas":
        return calculate_gas_release(data)
    if phase == "liquid":
        return calculate_liquid_release(data)
    raise ApplicabilityError(f"Unsupported release phase: {phase}")
