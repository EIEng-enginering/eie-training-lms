"""Rigid-vessel gas blowdown and simple liquid inventory depletion."""
from __future__ import annotations

import math

import numpy as np
from scipy.integrate import solve_ivp

from .constants import EPS, G_M_PER_S2
from .errors import ApplicabilityError, NumericalCalculationError
from .release import circular_orifice_area, gas_mass_flow_rate, gas_specific_constant, warning


def _gas_initial_mass(data: dict) -> float:
    rspec = gas_specific_constant(data["molecular_weight_kg_per_mol"])
    return (
        float(data["initial_pressure_abs_pa"]) * float(data["vessel_volume_m3"])
        / (float(data.get("compressibility_factor", 1.0)) * rspec * float(data["initial_temperature_k"]))
    )


def _gas_pressure(mass, temperature, data, rspec):
    return mass * float(data.get("compressibility_factor", 1.0)) * rspec * temperature / float(data["vessel_volume_m3"])


def calculate_gas_blowdown(data: dict, config: dict) -> dict:
    thermal = data.get("thermal_model", "adiabatic")
    rspec = gas_specific_constant(data["molecular_weight_kg_per_mol"])
    gamma = float(data["heat_capacity_ratio"])
    cv = rspec / (gamma - 1.0)
    m0 = _gas_initial_mass(data)
    t0 = float(data["initial_temperature_k"])
    p0 = float(data["initial_pressure_abs_pa"])
    target = float(data["target_pressure_abs_pa"])
    back = float(data["backpressure_abs_pa"])
    max_time = float(data.get("max_simulation_time_s", 7200.0))
    max_step = float(data.get("max_step_s", 5.0))
    rtol = float(data.get("rtol", 1e-7))
    atol = float(data.get("atol", 1e-9))
    output_interval = float(data.get("output_interval_s", 10.0))
    if not (p0 > target >= back > 0):
        raise ApplicabilityError("Target pressure must be between backpressure and initial pressure.")

    min_mass = max(m0 * 1e-10, 1e-12)
    temp_invalid = float(config["blowdown"].get("temperature_invalid_k", 70.0))

    def mdot_at(m, temp):
        p = _gas_pressure(max(m, min_mass), temp, data, rspec)
        if p <= back * (1.0 + 1e-12):
            return 0.0, "no_flow", p
        flow = gas_mass_flow_rate(
            upstream_pressure_abs_pa=p,
            downstream_pressure_abs_pa=back,
            upstream_temperature_k=temp,
            orifice_diameter_m=data["orifice_diameter_m"],
            discharge_coefficient=data["discharge_coefficient"],
            molecular_weight_kg_per_mol=data["molecular_weight_kg_per_mol"],
            heat_capacity_ratio=gamma,
            compressibility_factor=data.get("compressibility_factor", 1.0),
        )
        return flow["mass_flow_kg_s"], flow["flow_regime"], p

    if thermal == "isothermal":
        y0 = [m0, 0.0]

        def rhs(_, y):
            m = max(float(y[0]), min_mass)
            mdot, _, _ = mdot_at(m, t0)
            return [-mdot, mdot]

        def state_temp(_y):
            return t0
    elif thermal in {"adiabatic", "constant_ua"}:
        y0 = [m0, t0, 0.0]
        ua = float(data.get("ua_w_per_k", 0.0)) if thermal == "constant_ua" else 0.0
        tamb = float(data.get("ambient_temperature_k", t0))

        def rhs(_, y):
            m = max(float(y[0]), min_mass)
            temp = float(y[1])
            mdot, _, _ = mdot_at(m, temp)
            qdot = ua * (tamb - temp)
            dtemp = (-rspec * temp * mdot + qdot) / max(m * cv, EPS)
            return [-mdot, dtemp, mdot]

        def state_temp(y):
            return float(y[1])
    else:
        raise ApplicabilityError(f"Unsupported gas thermal model: {thermal}")

    def target_event(_, y):
        m = float(y[0]); temp = state_temp(y)
        return _gas_pressure(m, temp, data, rspec) - target
    target_event.terminal = True
    target_event.direction = -1

    def backpressure_event(_, y):
        m = float(y[0]); temp = state_temp(y)
        return _gas_pressure(m, temp, data, rspec) - back
    backpressure_event.terminal = True
    backpressure_event.direction = -1

    def mass_event(_, y):
        return float(y[0]) - min_mass
    mass_event.terminal = True
    mass_event.direction = -1

    events = [target_event, backpressure_event, mass_event]
    if thermal != "isothermal":
        def temperature_event(_, y):
            return float(y[1]) - temp_invalid
        temperature_event.terminal = True
        temperature_event.direction = -1
        events.append(temperature_event)

    sol = solve_ivp(
        rhs,
        (0.0, max_time),
        y0,
        method="RK45",
        dense_output=True,
        events=events,
        max_step=max_step,
        rtol=rtol,
        atol=atol,
    )
    if not sol.success or sol.sol is None:
        raise NumericalCalculationError("The transient solver did not complete successfully.", details={"message": sol.message})

    stop_time = float(sol.t[-1])
    stop_reason = "maximum_time"
    names = ["target_pressure", "backpressure", "minimum_mass"] + (["minimum_temperature"] if thermal != "isothermal" else [])
    for name, event_times in zip(names, sol.t_events):
        if len(event_times):
            t_event = float(event_times[0])
            if t_event <= stop_time + 1e-7:
                stop_time = t_event
                stop_reason = name
                break

    times = list(np.arange(0.0, stop_time, output_interval))
    if not times or abs(times[-1] - stop_time) > 1e-9:
        times.append(stop_time)
    arr = sol.sol(np.asarray(times))
    rows = []
    mdots = []
    pressures = []
    temperatures = []
    masses = []
    discharged_integral_state = []
    regimes = []
    for i, t in enumerate(times):
        m = max(float(arr[0, i]), 0.0)
        temp = t0 if thermal == "isothermal" else float(arr[1, i])
        q_state = float(arr[1, i]) if thermal == "isothermal" else float(arr[2, i])
        mdot, regime, p = mdot_at(max(m, min_mass), max(temp, temp_invalid * 0.5)) if m > min_mass else (0.0, "no_flow", back)
        masses.append(m); temperatures.append(temp); pressures.append(p); mdots.append(mdot); regimes.append(regime); discharged_integral_state.append(q_state)
        rows.append({
            "time_s": float(t), "mass_kg": m, "temperature_k": temp, "pressure_abs_pa": p,
            "mass_flow_kg_s": mdot, "flow_regime": regime, "integrated_discharged_mass_kg": q_state,
        })

    final_mass = masses[-1]
    released = m0 - final_mass
    q_state_final = discharged_integral_state[-1]
    residual_state = (released - q_state_final) / max(m0, EPS)
    q_trap = float(np.trapezoid(np.asarray(mdots), np.asarray(times))) if len(times) > 1 else 0.0
    residual_trap = (released - q_trap) / max(m0, EPS)

    warnings = [warning(
        "PSMCL-W-BLD-001", "advisory", "gas_blowdown",
        "Rigid well-mixed constant-property screening model; wall/real-gas/non-equilibrium effects are simplified."
    )]
    temp_warn = float(config["blowdown"].get("temperature_warning_k", 180.0))
    if min(temperatures) < temp_warn:
        warnings.append(warning(
            "PSMCL-W-BLD-002", "high", "gas_blowdown",
            "Predicted gas temperature is below the configured screening threshold; review real-gas, phase and material-temperature applicability."
        ))
    if stop_reason == "maximum_time":
        warnings.append(warning(
            "PSMCL-W-BLD-003", "high", "gas_blowdown",
            "Target pressure was not reached before maximum simulation time."
        ))

    hard = float(config["blowdown"].get("mass_balance_hard_limit", 1e-3))
    if abs(residual_state) > hard:
        raise NumericalCalculationError("Gas blowdown mass-balance residual exceeds configured hard limit.")

    details = {
        "initial_inventory_kg": m0,
        "final_inventory_kg": final_mass,
        "released_mass_kg": released,
        "time_to_stop_s": stop_time,
        "stop_reason": stop_reason,
        "final_pressure_abs_pa": pressures[-1],
        "final_temperature_k": temperatures[-1],
        "minimum_temperature_k": min(temperatures),
        "peak_mass_flow_kg_s": max(mdots),
        "mass_balance_relative_error": residual_state,
        "mass_balance_trapezoid_relative_error": residual_trap,
        "solver": {"name": "scipy.solve_ivp", "method": "RK45", "rtol": rtol, "atol": atol, "max_step_s": max_step, "nfev": int(sol.nfev)},
    }
    return {
        "metrics": {k: details[k] for k in [
            "initial_inventory_kg", "final_inventory_kg", "released_mass_kg", "time_to_stop_s",
            "final_pressure_abs_pa", "final_temperature_k", "minimum_temperature_k", "peak_mass_flow_kg_s",
            "mass_balance_relative_error"
        ]},
        "details": details,
        "warnings": warnings,
        "assumptions": [
            "Rigid, well-mixed vessel with constant molecular weight, heat-capacity ratio and compressibility factor.",
            f"Thermal model: {thermal}.",
            "Outlet represented by a short equivalent circular orifice."
        ],
        "time_series": rows,
        "tables": {},
        "quality_checks": {
            "mass_monotonic": bool(np.all(np.diff(np.asarray(masses)) <= 1e-8)),
            "pressure_monotonic": bool(np.all(np.diff(np.asarray(pressures)) <= max(p0 * 1e-10, 1e-4))),
            "mass_balance_relative_error": residual_state,
            "mass_balance_trapezoid_relative_error": residual_trap,
        },
    }


def calculate_liquid_depletion(data: dict, config: dict) -> dict:
    rho = float(data["liquid_density_kg_m3"])
    m0 = float(data["initial_liquid_mass_kg"])
    vessel_area = float(data["vessel_area_m2"])
    outlet_elevation = float(data.get("outlet_elevation_m", 0.0))
    blanket = float(data.get("blanket_pressure_abs_pa", 101325.0))
    back = float(data["backpressure_abs_pa"])
    cd = float(data["discharge_coefficient"])
    orifice_area = circular_orifice_area(data["orifice_diameter_m"])
    max_time = float(data.get("max_simulation_time_s", 7200.0))
    max_step = float(data.get("max_step_s", 5.0))
    rtol = float(data.get("rtol", 1e-7))
    atol = float(data.get("atol", 1e-9))
    output_interval = float(data.get("output_interval_s", 10.0))

    def state(m):
        h = max(m, 0.0) / (rho * vessel_area)
        dp = (blanket - back) + rho * G_M_PER_S2 * max(h - outlet_elevation, 0.0)
        mdot = cd * orifice_area * math.sqrt(2.0 * rho * dp) if dp > 0 and m > 0 else 0.0
        return h, dp, mdot

    def rhs(_, y):
        _, _, mdot = state(float(y[0]))
        return [-mdot, mdot]

    def empty_event(_, y):
        return float(y[0])
    empty_event.terminal = True; empty_event.direction = -1

    def no_head_event(_, y):
        _, dp, _ = state(float(y[0]))
        return dp
    no_head_event.terminal = True; no_head_event.direction = -1

    sol = solve_ivp(rhs, (0.0, max_time), [m0, 0.0], dense_output=True, events=[empty_event, no_head_event],
                    max_step=max_step, rtol=rtol, atol=atol)
    if not sol.success or sol.sol is None:
        raise NumericalCalculationError("The liquid depletion solver did not complete successfully.")
    stop_time = float(sol.t[-1])
    stop_reason = "maximum_time"
    if len(sol.t_events[0]): stop_time = float(sol.t_events[0][0]); stop_reason = "empty_inventory"
    elif len(sol.t_events[1]): stop_time = float(sol.t_events[1][0]); stop_reason = "loss_of_driving_head"
    times = list(np.arange(0.0, stop_time, output_interval))
    if not times or abs(times[-1] - stop_time) > 1e-9: times.append(stop_time)
    arr = sol.sol(np.asarray(times))
    rows=[]; masses=[]; mdots=[]
    for i,t in enumerate(times):
        m=max(float(arr[0,i]),0.0); h,dp,mdot=state(m); masses.append(m); mdots.append(mdot)
        rows.append({"time_s":float(t),"mass_kg":m,"liquid_height_m":h,"effective_delta_p_pa":dp,"mass_flow_kg_s":mdot,"integrated_discharged_mass_kg":float(arr[1,i])})
    released=m0-masses[-1]
    residual=(released-float(arr[1,-1]))/max(m0,EPS)
    details={
        "initial_inventory_kg":m0,"final_inventory_kg":masses[-1],"released_mass_kg":released,
        "time_to_stop_s":stop_time,"stop_reason":stop_reason,"final_liquid_height_m":rows[-1]["liquid_height_m"],
        "peak_mass_flow_kg_s":max(mdots),"mass_balance_relative_error":residual,
    }
    return {
        "metrics":details.copy(),"details":details,"warnings":[],
        "assumptions":["Constant-density liquid, constant vessel cross-sectional area and constant blanket pressure."],
        "time_series":rows,"tables":{},
        "quality_checks":{"mass_monotonic":bool(np.all(np.diff(np.asarray(masses))<=1e-8)),"mass_balance_relative_error":residual},
    }


def calculate_blowdown(data: dict, config: dict) -> dict:
    phase = data.get("inventory_phase", "gas")
    if phase == "gas":
        return calculate_gas_blowdown(data, config)
    if phase == "liquid":
        return calculate_liquid_depletion(data, config)
    raise ApplicabilityError(f"Unsupported inventory phase: {phase}")
