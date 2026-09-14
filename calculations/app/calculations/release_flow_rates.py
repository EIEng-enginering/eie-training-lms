from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from .base import CalculationModule

R_UNIVERSAL = 8.314462618  # J/mol/K
T_REF = 298.15
P_REF = 101325.0

MODE_OPTIONS = [
    "Liquid Leak / Restriction",
    "Gas Leak / Restriction",
    "Two-Phase / Flashing Restriction",
    "ISO 5167 Metering Orifice",
    "Vessel Blowdown",
    "Auto (Regime-Detected)",
]

METHOD_TEXT = {
    "Liquid Leak / Restriction": (
        "Uses the single-phase liquid discharge equation m_dot = C_d*A*sqrt(2*rho*(P1-P2)). "
        "The module first estimates the upstream phase from the composition-based screening property model."
    ),
    "Gas Leak / Restriction": (
        "Uses the gas critical-pressure test. If choked, the critical gas-flow equation is used; otherwise the subcritical gas equation is used."
    ),
    "Two-Phase / Flashing Restriction": (
        "Uses the homogeneous-equilibrium / homogeneous-direct-integration screening method. "
        "The module constructs candidate throat states along an isentropic path and selects the peak mass flux."
    ),
    "ISO 5167 Metering Orifice": (
        "Uses the ISO 5167 single-phase full-pipe orifice form with an expansibility factor for gas and a user-editable discharge coefficient."
    ),
    "Vessel Blowdown": (
        "Uses explicit transient mass and energy balances with both a leak path and a blowdown path, plus repeated state recovery using the screening thermodynamic model. "
        "For separator service, two named cases are solved: leak in liquid layer and leak in gas layer."
    ),
}

DEFAULT_SEPARATOR_COMPOSITION: dict[str, float] = {
    "Methane": 0.620,
    "Ethane": 0.095,
    "Propane": 0.070,
    "i-Butane": 0.020,
    "n-Butane": 0.030,
    "n-Pentane": 0.030,
    "n-Hexane": 0.020,
    "Carbon Dioxide": 0.020,
    "Nitrogen": 0.010,
    "Water": 0.085,
}

DEFAULT_INPUTS: dict[str, Any] = {
    "mode": "Vessel Blowdown",
    "P1_bar_a": 12.0,
    "T1_C": 45.0,
    "P2_bar_a": 1.01325,
    "d_mm": 10.0,
    "D_mm": 80.0,
    "Cd": 0.62,
    "C_iso": 0.61,
    "vessel_volume_m3": 50.0,
    "initial_liquid_fill_fraction": 0.45,
    "bd_diameter_mm": 25.0,
    "bd_downstream_bar_a": 1.20,
    "heat_input_kw": 0.0,
    "sim_time_s": 3600.0,
    "blowdown_delay_s": 30.0,
    "dt_s": 2.0,
    "target_pressure_bar_a": 1.50,
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalized_default_composition_rows() -> list[dict[str, Any]]:
    total = sum(DEFAULT_SEPARATOR_COMPOSITION.values())
    return [
        {"component": name, "mole_fraction": DEFAULT_SEPARATOR_COMPOSITION.get(name, 0.0) / total}
        for name in DEFAULT_COMPONENT_ORDER
    ]


class ValidationError(ValueError):
    pass


@dataclass(frozen=True)
class ComponentData:
    name: str
    mw_g_mol: float
    tc_k: float
    pc_pa: float
    omega: float
    cp_gas_j_kgk: float
    cp_liq_j_kgk: float
    rho_liq_kg_m3: float
    h_vap_j_kg: float


COMPONENTS: dict[str, ComponentData] = {
    "Methane": ComponentData("Methane", 16.043, 190.56, 4.5992e6, 0.011, 2220.0, 3500.0, 422.0, 510000.0),
    "Ethane": ComponentData("Ethane", 30.070, 305.32, 4.8720e6, 0.099, 1730.0, 2600.0, 544.0, 370000.0),
    "Propane": ComponentData("Propane", 44.097, 369.83, 4.2480e6, 0.152, 1670.0, 2500.0, 582.0, 330000.0),
    "i-Butane": ComponentData("i-Butane", 58.123, 407.81, 3.6480e6, 0.184, 1650.0, 2400.0, 563.0, 300000.0),
    "n-Butane": ComponentData("n-Butane", 58.123, 425.12, 3.7960e6, 0.200, 1650.0, 2400.0, 601.0, 290000.0),
    "n-Pentane": ComponentData("n-Pentane", 72.150, 469.70, 3.3700e6, 0.251, 1680.0, 2350.0, 626.0, 260000.0),
    "n-Hexane": ComponentData("n-Hexane", 86.177, 507.60, 3.0250e6, 0.301, 1700.0, 2300.0, 659.0, 230000.0),
    "Carbon Dioxide": ComponentData("Carbon Dioxide", 44.010, 304.13, 7.3773e6, 0.225, 850.0, 2100.0, 770.0, 240000.0),
    "Nitrogen": ComponentData("Nitrogen", 28.013, 126.19, 3.3958e6, 0.037, 1040.0, 2000.0, 808.0, 200000.0),
    "Water": ComponentData("Water", 18.015, 647.10, 22.0640e6, 0.344, 1860.0, 4180.0, 997.0, 2257000.0),
}

DEFAULT_COMPONENT_ORDER = list(COMPONENTS.keys())


@dataclass
class FlashResult:
    pressure_pa: float
    temperature_k: float
    phase: str
    vapor_fraction: float
    z: dict[str, float]
    x: dict[str, float]
    y: dict[str, float]
    mw_mix_kg_mol: float
    rho_v_kg_m3: float
    rho_l_kg_m3: float
    rho_bulk_kg_m3: float
    cp_gas_j_kgk: float
    cp_liq_j_kgk: float
    cp_bulk_j_kgk: float
    cv_bulk_j_kgk: float
    h_j_kg: float
    u_j_kg: float
    s_j_kgk: float
    k_ratio: float
    z_factor: float
    bubble_pressure_pa: float
    dew_pressure_pa: float


class ScreeningThermo:
    def normalize_composition(self, z: dict[str, float]) -> dict[str, float]:
        ordered = {name: max(0.0, float(z.get(name, 0.0))) for name in DEFAULT_COMPONENT_ORDER}
        total = sum(ordered.values())
        if total <= 0.0:
            count = len(ordered)
            return {k: 1.0 / count for k in ordered}
        return {k: v / total for k, v in ordered.items()}

    def molar_mass(self, z: dict[str, float]) -> float:
        z = self.normalize_composition(z)
        return sum(z_i * COMPONENTS[name].mw_g_mol for name, z_i in z.items()) / 1000.0

    def specific_gas_constant(self, z: dict[str, float]) -> float:
        return R_UNIVERSAL / self.molar_mass(z)

    def _mass_fractions(self, z: dict[str, float]) -> dict[str, float]:
        z = self.normalize_composition(z)
        denom = sum(z_i * COMPONENTS[name].mw_g_mol for name, z_i in z.items())
        if denom <= 0:
            return {name: 1.0 / len(z) for name in z}
        return {name: z_i * COMPONENTS[name].mw_g_mol / denom for name, z_i in z.items()}

    def _mix_property_mass_weighted(self, z: dict[str, float], attr: str) -> float:
        w = self._mass_fractions(z)
        return sum(w_i * getattr(COMPONENTS[name], attr) for name, w_i in w.items())

    def cp_gas(self, z: dict[str, float]) -> float:
        return self._mix_property_mass_weighted(z, "cp_gas_j_kgk")

    def cp_liquid(self, z: dict[str, float]) -> float:
        return self._mix_property_mass_weighted(z, "cp_liq_j_kgk")

    def latent_heat(self, z: dict[str, float]) -> float:
        return self._mix_property_mass_weighted(z, "h_vap_j_kg")

    def liquid_density(self, z: dict[str, float], temperature_k: float) -> float:
        w = self._mass_fractions(z)
        v_mix = 0.0
        for name, w_i in w.items():
            base = COMPONENTS[name].rho_liq_kg_m3
            alpha = 8e-4
            rho_t = max(50.0, base * (1.0 - alpha * (temperature_k - T_REF)))
            v_mix += w_i / rho_t
        return 1.0 / max(v_mix, 1e-12)

    def _pr_params(self, T: float, z: dict[str, float]) -> tuple[float, float, float]:
        zs = self.normalize_composition(z)
        a_i: dict[str, float] = {}
        b_i: dict[str, float] = {}
        for name, zi in zs.items():
            comp = COMPONENTS[name]
            tr = max(0.1, T / comp.tc_k)
            kappa = 0.37464 + 1.54226 * comp.omega - 0.26992 * comp.omega * comp.omega
            alpha = (1.0 + kappa * (1.0 - math.sqrt(tr))) ** 2
            a_i[name] = 0.45724 * (R_UNIVERSAL**2) * (comp.tc_k**2) / comp.pc_pa * alpha
            b_i[name] = 0.07780 * R_UNIVERSAL * comp.tc_k / comp.pc_pa
        a_mix = 0.0
        for name_i, zi in zs.items():
            for name_j, zj in zs.items():
                a_mix += zi * zj * math.sqrt(a_i[name_i] * a_i[name_j])
        b_mix = sum(zs[name] * b_i[name] for name in zs)
        mw = self.molar_mass(zs)
        return a_mix, b_mix, mw

    def gas_density_pr(self, P: float, T: float, z: dict[str, float]) -> tuple[float, float]:
        a_mix, b_mix, mw = self._pr_params(T, z)
        A = a_mix * P / (R_UNIVERSAL**2 * T**2)
        B = b_mix * P / (R_UNIVERSAL * T)
        c2 = -(1.0 - B)
        c1 = A - 3.0 * B * B - 2.0 * B
        c0 = -(A * B - B * B - B**3)
        roots = _solve_cubic_real(1.0, c2, c1, c0)
        positive_real = [r for r in roots if r > max(B + 1e-8, 1e-8)]
        z_factor = max(positive_real) if positive_real else 1.0
        rho = P * mw / (max(z_factor, 1e-6) * R_UNIVERSAL * T)
        return rho, z_factor

    def wilson_k_values(self, P: float, T: float, z: dict[str, float]) -> dict[str, float]:
        zs = self.normalize_composition(z)
        ks: dict[str, float] = {}
        for name, zi in zs.items():
            comp = COMPONENTS[name]
            exponent = 5.37 * (1.0 + comp.omega) * (1.0 - comp.tc_k / max(T, 1.0))
            ks[name] = (comp.pc_pa / max(P, 1.0)) * math.exp(exponent)
            ks[name] = min(max(ks[name], 1e-6), 1e6)
        return ks

    def bubble_dew_pressures(self, T: float, z: dict[str, float]) -> tuple[float, float]:
        zs = self.normalize_composition(z)
        p_sats: dict[str, float] = {}
        for name, zi in zs.items():
            comp = COMPONENTS[name]
            exponent = 5.37 * (1.0 + comp.omega) * (1.0 - comp.tc_k / max(T, 1.0))
            p_sats[name] = comp.pc_pa * math.exp(exponent)
            p_sats[name] = min(max(p_sats[name], 100.0), 1e9)
        bubble = sum(zs[name] * p_sats[name] for name in zs)
        dew = 1.0 / sum(zs[name] / max(p_sats[name], 1e-9) for name in zs)
        return bubble, dew

    def phase_flash(self, P: float, T: float, z: dict[str, float]) -> FlashResult:
        z = self.normalize_composition(z)
        bubble_p, dew_p = self.bubble_dew_pressures(T, z)
        ks = self.wilson_k_values(P, T, z)

        f0 = sum(z[name] * (ks[name] - 1.0) for name in z)
        f1 = sum(z[name] * (1.0 - 1.0 / ks[name]) for name in z)

        if f0 <= 0.0:
            beta = 0.0
            x = dict(z)
            y = {name: z[name] * ks[name] for name in z}
            y = self.normalize_composition(y)
            phase = "liquid"
        elif f1 >= 0.0:
            beta = 1.0
            y = dict(z)
            x = {name: z[name] / ks[name] for name in z}
            x = self.normalize_composition(x)
            phase = "vapor"
        else:
            beta = _solve_rachford_rice(z, ks)
            x = {name: z[name] / (1.0 + beta * (ks[name] - 1.0)) for name in z}
            y = {name: ks[name] * x[name] for name in z}
            x = self.normalize_composition(x)
            y = self.normalize_composition(y)
            phase = "two-phase"

        rho_l = self.liquid_density(x if phase != "vapor" else z, T)
        rho_v, z_factor = self.gas_density_pr(P, T, y if phase != "liquid" else z)
        rho_bulk = 1.0 / max(beta / max(rho_v, 1e-9) + (1.0 - beta) / max(rho_l, 1e-9), 1e-12)

        cp_g = self.cp_gas(y)
        cp_l = self.cp_liquid(x)
        cp_bulk = beta * cp_g + (1.0 - beta) * cp_l
        r_spec = self.specific_gas_constant(y if phase != "liquid" else z)
        cv_bulk = max(50.0, cp_bulk - beta * r_spec)
        h_vap = self.latent_heat(x)

        h_g = h_vap + cp_g * T
        h_l = cp_l * T
        h = beta * h_g + (1.0 - beta) * h_l
        u = h - P / max(rho_bulk, 1e-9)

        s_g = cp_g * math.log(max(T / T_REF, 1e-9)) - r_spec * math.log(max(P / P_REF, 1e-9))
        s_l = cp_l * math.log(max(T / T_REF, 1e-9))
        s = beta * s_g + (1.0 - beta) * s_l
        k_ratio = cp_g / max(cp_g - r_spec, 1e-6)

        if phase == "liquid" and P < bubble_p:
            phase = "flashing-liquid"
        elif phase == "vapor" and P > dew_p:
            phase = "dense-vapor"

        return FlashResult(
            pressure_pa=P,
            temperature_k=T,
            phase=phase,
            vapor_fraction=beta,
            z=z,
            x=x,
            y=y,
            mw_mix_kg_mol=self.molar_mass(z),
            rho_v_kg_m3=rho_v,
            rho_l_kg_m3=rho_l,
            rho_bulk_kg_m3=rho_bulk,
            cp_gas_j_kgk=cp_g,
            cp_liq_j_kgk=cp_l,
            cp_bulk_j_kgk=cp_bulk,
            cv_bulk_j_kgk=cv_bulk,
            h_j_kg=h,
            u_j_kg=u,
            s_j_kgk=s,
            k_ratio=k_ratio,
            z_factor=z_factor,
            bubble_pressure_pa=bubble_p,
            dew_pressure_pa=dew_p,
        )

    def bulk_density(self, P: float, T: float, z: dict[str, float]) -> float:
        return self.phase_flash(P, T, z).rho_bulk_kg_m3

    def isentropic_flash(self, P_target: float, s_target: float, z: dict[str, float], T_hint: float | None = None) -> FlashResult:
        t_min, t_max = 170.0, 650.0
        if T_hint is not None:
            t_min = max(120.0, T_hint * 0.6)
            t_max = min(800.0, T_hint * 1.4 + 30.0)
        return self._root_flash(P_target, z, target=s_target, kind="s", lo=t_min, hi=t_max)

    def _root_flash(
        self,
        P: float,
        z: dict[str, float],
        target: float,
        kind: str,
        lo: float,
        hi: float,
    ) -> FlashResult:
        def value(temp_k: float) -> float:
            st = self.phase_flash(P, temp_k, z)
            return st.s_j_kgk if kind == "s" else st.h_j_kg

        v_lo = value(lo) - target
        v_hi = value(hi) - target
        expand = 0
        while v_lo * v_hi > 0 and expand < 8:
            lo = max(120.0, lo - 20.0)
            hi = min(1000.0, hi + 40.0)
            v_lo = value(lo) - target
            v_hi = value(hi) - target
            expand += 1
        if v_lo * v_hi > 0:
            return self.phase_flash(P, 0.5 * (lo + hi), z)
        for _ in range(35):
            mid = 0.5 * (lo + hi)
            v_mid = value(mid) - target
            if v_lo * v_mid <= 0:
                hi = mid
                v_hi = v_mid
            else:
                lo = mid
                v_lo = v_mid
        return self.phase_flash(P, 0.5 * (lo + hi), z)


@dataclass
class CalculationResult:
    mode: str
    title: str
    summary_lines: list[str]
    method_lines: list[str]
    inputs_used: dict[str, float | str]
    outputs: dict[str, float | str]
    series: dict[str, list[float]] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)


@dataclass
class BlowdownPoint:
    time_s: float
    pressure_bar_a: float
    temperature_c: float
    total_mass_kg: float
    leak_rate_kg_s: float
    blowdown_rate_kg_s: float
    total_rate_kg_s: float
    vapor_fraction: float


class FlowCalculator:
    def __init__(self, thermo: ScreeningThermo) -> None:
        self.thermo = thermo

    @staticmethod
    def area_from_diameter(d_m: float) -> float:
        return math.pi * d_m * d_m / 4.0

    def liquid_discharge(self, P1: float, P2: float, d_m: float, Cd: float, rho: float) -> dict[str, float]:
        dp = max(P1 - P2, 0.0)
        a = self.area_from_diameter(d_m)
        m_dot = Cd * a * math.sqrt(max(2.0 * rho * dp, 0.0))
        q = m_dot / max(rho, 1e-9)
        return {"mass_flow_kg_s": m_dot, "vol_flow_m3_s": q, "area_m2": a}

    def gas_critical_ratio(self, k: float) -> float:
        return (2.0 / (k + 1.0)) ** (k / (k - 1.0))

    def gas_discharge(self, P1: float, T1: float, P2: float, d_m: float, Cd: float, k: float, Rs: float) -> dict[str, float]:
        a = self.area_from_diameter(d_m)
        critical_ratio = self.gas_critical_ratio(k)
        pressure_ratio = max(P2, 1.0) / max(P1, 1.0)
        if pressure_ratio <= critical_ratio:
            m_dot = Cd * a * P1 * math.sqrt(k / (Rs * T1)) * (2.0 / (k + 1.0)) ** ((k + 1.0) / (2.0 * (k - 1.0)))
            regime = "choked gas"
        else:
            bracket = ((pressure_ratio) ** (2.0 / k) - (pressure_ratio) ** ((k + 1.0) / k))
            bracket = max(bracket, 0.0)
            m_dot = Cd * a * P1 * math.sqrt((2.0 * k) / (Rs * T1 * (k - 1.0)) * bracket)
            regime = "subcritical gas"
        return {
            "mass_flow_kg_s": m_dot,
            "area_m2": a,
            "critical_ratio": critical_ratio,
            "pressure_ratio": pressure_ratio,
            "regime": regime,
        }

    def iso5167_metering(
        self,
        P1: float,
        P2: float,
        d_m: float,
        D_m: float,
        C: float,
        rho1: float,
        mu: float,
        k: float,
        gas_case: bool,
    ) -> dict[str, float]:
        beta = min(max(d_m / max(D_m, 1e-9), 1e-6), 0.99)
        a = self.area_from_diameter(d_m)
        delta_p = max(P1 - P2, 0.0)
        if gas_case:
            Y = 1.0 - (0.351 + 0.256 * beta**4 + 0.93 * beta**8) * (1.0 - (max(P2, 1.0) / max(P1, 1.0)) ** (1.0 / max(k, 1.01)))
            Y = max(0.2, min(1.0, Y))
        else:
            Y = 1.0
        m_dot = C * Y * a * math.sqrt((2.0 * rho1 * delta_p) / max(1.0 - beta**4, 1e-9))
        re_d = 4.0 * m_dot / max(math.pi * D_m * mu, 1e-12)
        return {
            "mass_flow_kg_s": m_dot,
            "area_m2": a,
            "beta": beta,
            "Y": Y,
            "Re_D": re_d,
            "delta_p_pa": delta_p,
        }

    def two_phase_hem_hdi(
        self,
        P1: float,
        T1: float,
        P2: float,
        d_m: float,
        Cd: float,
        z: dict[str, float],
        num_points: int = 8,
    ) -> dict[str, float]:
        inlet = self.thermo.phase_flash(P1, T1, z)
        s_in = inlet.s_j_kgk
        a = self.area_from_diameter(d_m)
        p_low = max(P2, 0.05 * P1, 2.0e4)
        p_candidates = [P1 - (P1 - p_low) * i / max(num_points - 1, 1) for i in range(1, num_points)]
        best_G = 0.0
        best_p_t = p_low

        for p_t in p_candidates:
            path_pressures = [P1 - (P1 - p_t) * i / max(num_points - 1, 1) for i in range(num_points)]
            path_states = [self.thermo.isentropic_flash(p, s_in, z, T_hint=T1) for p in path_pressures]
            path_vs = [1.0 / max(st.rho_bulk_kg_m3, 1e-9) for st in path_states]
            integral = 0.0
            for i in range(len(path_pressures) - 1):
                dp = abs(path_pressures[i + 1] - path_pressures[i])
                integral += 0.5 * (path_vs[i] + path_vs[i + 1]) * dp
            throat_state = path_states[-1]
            G = throat_state.rho_bulk_kg_m3 * math.sqrt(max(2.0 * integral, 0.0))
            if G > best_G:
                best_G = G
                best_p_t = p_t

        m_dot = Cd * a * best_G
        return {
            "mass_flow_kg_s": m_dot,
            "area_m2": a,
            "mass_flux_kg_m2_s": best_G,
            "throat_pressure_pa": best_p_t,
            "regime": "two-phase / flashing",
        }

    def auto_path_discharge_fast(self, state: FlashResult, P2: float, d_m: float, Cd: float) -> dict[str, float | str]:
        if state.phase in {"vapor", "dense-vapor"} and state.vapor_fraction >= 0.999:
            return self.gas_discharge(
                state.pressure_pa,
                state.temperature_k,
                P2,
                d_m,
                Cd,
                state.k_ratio,
                self.thermo.specific_gas_constant(state.y),
            )
        if state.phase in {"liquid", "flashing-liquid"} and P2 >= 0.95 * state.bubble_pressure_pa:
            res = self.liquid_discharge(state.pressure_pa, P2, d_m, Cd, state.rho_l_kg_m3)
            res["regime"] = "liquid"
            return res
        a = self.area_from_diameter(d_m)
        dp = max(state.pressure_pa - P2, 0.0)
        rho_eff = max(state.rho_bulk_kg_m3, 1.0)
        flashing_factor = 0.85 if state.vapor_fraction > 0.05 else 1.0
        m_dot = flashing_factor * Cd * a * math.sqrt(max(2.0 * rho_eff * dp, 0.0))
        return {
            "mass_flow_kg_s": m_dot,
            "area_m2": a,
            "regime": "screening two-phase / flashing",
        }

    def calculate_mode(self, mode: str, inputs: dict[str, float], z: dict[str, float]) -> CalculationResult:
        P1 = inputs["P1_bar_a"] * 1e5
        P2 = inputs["P2_bar_a"] * 1e5
        T1 = inputs["T1_C"] + 273.15
        d_m = inputs["d_mm"] / 1000.0
        D_m = inputs["D_mm"] / 1000.0
        Cd = inputs["Cd"]
        C_iso = inputs["C_iso"]
        state = self.thermo.phase_flash(P1, T1, z)
        warnings: list[str] = []

        if mode == "Liquid Leak / Restriction":
            out = self.liquid_discharge(P1, P2, d_m, Cd, state.rho_l_kg_m3)
            if P2 < state.bubble_pressure_pa:
                warnings.append("Downstream pressure is below the estimated bubble pressure. A two-phase result may be more appropriate.")
            return CalculationResult(
                mode=mode,
                title="Single-Phase Liquid Restriction Result",
                summary_lines=[
                    f"Calculated liquid mass flow = {out['mass_flow_kg_s']:.3f} kg/s",
                    f"Calculated liquid volumetric flow = {out['vol_flow_m3_s']:.6f} m^3/s",
                    f"Upstream screening liquid density = {state.rho_l_kg_m3:.1f} kg/m^3",
                ],
                method_lines=[
                    "Equation used: m_dot = C_d*A*sqrt(2*rho*(P1-P2))",
                    "Method intended for nonflashing liquid service.",
                ],
                inputs_used={**inputs, "phase_screen": state.phase},
                outputs=out,
                warnings=warnings,
            )

        if mode == "Gas Leak / Restriction":
            out = self.gas_discharge(P1, T1, P2, d_m, Cd, state.k_ratio, self.thermo.specific_gas_constant(state.y))
            return CalculationResult(
                mode=mode,
                title="Gas Restriction Result",
                summary_lines=[
                    f"Calculated gas mass flow = {out['mass_flow_kg_s']:.3f} kg/s",
                    f"Regime = {out['regime']}",
                    f"Critical pressure ratio = {out['critical_ratio']:.4f}",
                ],
                method_lines=[
                    "Choked-flow test: P2/P1 <= (2/(k+1))^(k/(k-1))",
                    "Then either the choked or subcritical gas equation is applied.",
                ],
                inputs_used={**inputs, "k_ratio": state.k_ratio},
                outputs=out,
                warnings=warnings,
            )

        if mode == "Two-Phase / Flashing Restriction":
            out = self.two_phase_hem_hdi(P1, T1, P2, d_m, Cd, z)
            return CalculationResult(
                mode=mode,
                title="Two-Phase / Flashing Restriction Result",
                summary_lines=[
                    f"Calculated two-phase mass flow = {out['mass_flow_kg_s']:.3f} kg/s",
                    f"Peak mass flux = {out['mass_flux_kg_m2_s']:.1f} kg/m^2/s",
                    f"Selected critical throat pressure = {out['throat_pressure_pa'] / 1e5:.3f} bar(a)",
                ],
                method_lines=[
                    "Method used: HEM / HDI screening implementation.",
                    "The solver samples candidate throat states along an isentropic path and selects the peak mass flux.",
                ],
                inputs_used={**inputs, "inlet_phase": state.phase},
                outputs=out,
                warnings=warnings,
            )

        if mode == "Auto (Regime-Detected)":
            # Same dispatch _process_job's blowdown simulation already uses
            # internally for its own leak/blowdown legs (see
            # auto_path_discharge_fast below) -- exposed here as a first-class
            # mode so callers (standalone users, and
            # consequence_scenario_module.py / qra_module.py orchestration)
            # get one real release rate without first having to guess which
            # of Liquid/Gas/Two-Phase applies to a given composition/P/T.
            out = self.auto_path_discharge_fast(state, P2, d_m, Cd)
            if out.get("regime") == "screening two-phase / flashing":
                warnings.append(
                    "Auto-detected a two-phase/flashing regime and used a fast screening "
                    "estimate, not the full HEM/HDI method -- use 'Two-Phase / Flashing "
                    "Restriction' directly for a rigorous result in that regime."
                )
            return CalculationResult(
                mode=mode,
                title="Auto Regime-Detected Restriction Result",
                summary_lines=[
                    f"Calculated mass flow = {out['mass_flow_kg_s']:.3f} kg/s",
                    f"Detected regime = {out['regime']}",
                ],
                method_lines=[
                    "Flashes the upstream composition at P1/T1, then automatically selects "
                    "the gas, liquid, or screening two-phase/flashing discharge equation "
                    "based on the resulting phase and vapor fraction.",
                ],
                inputs_used={**inputs, "detected_phase": state.phase, "vapor_fraction": state.vapor_fraction},
                outputs=out,
                warnings=warnings,
            )

        if mode == "ISO 5167 Metering Orifice":
            gas_case = state.vapor_fraction > 0.5
            mu = 1.3e-5 if gas_case else 2.5e-3
            out = self.iso5167_metering(P1, P2, d_m, D_m, C_iso, state.rho_bulk_kg_m3, mu, state.k_ratio, gas_case)
            if state.phase not in {"liquid", "vapor", "dense-vapor"}:
                warnings.append("ISO 5167 is outside scope when the fluid is two-phase.")
            return CalculationResult(
                mode=mode,
                title="ISO 5167 Metering Orifice Result",
                summary_lines=[
                    f"Calculated metered mass flow = {out['mass_flow_kg_s']:.3f} kg/s",
                    f"Diameter ratio beta = {out['beta']:.4f}",
                    f"Expansion factor Y = {out['Y']:.4f}",
                ],
                method_lines=[
                    "Equation used: m_dot = C*Y*A*sqrt((2*rho*DeltaP)/(1-beta^4))",
                    "Applicability is limited to single-phase, full-pipe, subsonic differential-pressure metering.",
                ],
                inputs_used={**inputs, "gas_case": gas_case},
                outputs=out,
                warnings=warnings,
            )

        return self._calculate_blowdown(inputs, z)

    def _calculate_blowdown(self, inputs: dict[str, float], z: dict[str, float]) -> CalculationResult:
        P0 = inputs["P1_bar_a"] * 1e5
        T0 = inputs["T1_C"] + 273.15
        V = inputs["vessel_volume_m3"]
        fill = min(max(inputs["initial_liquid_fill_fraction"], 0.01), 0.99)
        leak_d = inputs["d_mm"] / 1000.0
        bd_d = inputs["bd_diameter_mm"] / 1000.0
        p_leak = inputs["P2_bar_a"] * 1e5
        p_bd = inputs["bd_downstream_bar_a"] * 1e5
        Cd = inputs["Cd"]
        qdot = inputs["heat_input_kw"] * 1000.0
        dt = max(inputs["dt_s"], 0.5)
        t_end = max(inputs["sim_time_s"], dt)
        blowdown_delay_s = max(inputs.get("blowdown_delay_s", 30.0), 0.0)
        target_p = inputs["target_pressure_bar_a"] * 1e5

        initial_state = self.thermo.phase_flash(P0, T0, z)
        rho_l = initial_state.rho_l_kg_m3
        rho_v = initial_state.rho_v_kg_m3
        m_l = fill * V * rho_l
        m_v = (1.0 - fill) * V * rho_v
        initial_mass = max(m_l + m_v, 1.0)

        warnings: list[str] = [
            "Blowdown state recovery in this open implementation uses a screening transient update. For final design, validate against an approved EOS-based depressuring workflow."
        ]

        def simulate_case(leak_location: str) -> tuple[list[BlowdownPoint], float]:
            current_p = P0
            current_t = T0
            time_s = 0.0
            min_temp_local = current_t
            M = initial_mass
            points: list[BlowdownPoint] = []

            while time_s <= t_end:
                state = self.thermo.phase_flash(current_p, current_t, z)

                if leak_location == "liquid":
                    leak = self.liquid_discharge(current_p, p_leak, leak_d, Cd, max(state.rho_l_kg_m3, 1.0))
                else:
                    leak = self.gas_discharge(
                        current_p,
                        current_t,
                        p_leak,
                        leak_d,
                        Cd,
                        max(state.k_ratio, 1.01),
                        max(self.thermo.specific_gas_constant(state.y), 1.0),
                    )
                m_leak = float(leak["mass_flow_kg_s"])

                if time_s >= blowdown_delay_s:
                    bd = self.auto_path_discharge_fast(state, p_bd, bd_d, Cd)
                    m_bd = float(bd["mass_flow_kg_s"])
                else:
                    m_bd = 0.0

                m_total = max(m_leak + m_bd, 0.0)

                points.append(
                    BlowdownPoint(
                        time_s=time_s,
                        pressure_bar_a=current_p / 1e5,
                        temperature_c=current_t - 273.15,
                        total_mass_kg=M,
                        leak_rate_kg_s=m_leak,
                        blowdown_rate_kg_s=m_bd,
                        total_rate_kg_s=m_total,
                        vapor_fraction=state.vapor_fraction,
                    )
                )
                min_temp_local = min(min_temp_local, current_t)

                if current_p <= target_p or M <= 1.0:
                    break

                M_new = max(0.5, M - m_total * dt)
                mass_ratio = max(M_new / max(M, 1e-9), 1e-9)

                if state.vapor_fraction >= 0.9:
                    exponent = max(1.05, min(state.k_ratio, 1.35))
                elif state.vapor_fraction >= 0.4:
                    exponent = 1.10
                else:
                    exponent = 1.03

                P_new = max(p_bd, current_p * mass_ratio**exponent)
                cp_eff = max(state.cp_bulk_j_kgk, 100.0)
                delta_t_heat = (qdot * dt) / max(M_new * cp_eff, 1.0)
                pressure_ratio = max(P_new / max(current_p, 1.0), 1e-9)
                delta_t_iso = current_t * (pressure_ratio ** ((exponent - 1.0) / exponent) - 1.0)
                current_t = max(170.0, current_t + delta_t_iso + delta_t_heat)
                current_p = P_new
                M = M_new
                time_s += dt

            return points, min_temp_local

        liquid_points, min_temp_liquid = simulate_case("liquid")
        gas_points, min_temp_gas = simulate_case("gas")

        def final_stats(points: list[BlowdownPoint], min_temp_k: float) -> dict[str, float]:
            final_p = points[-1].pressure_bar_a if points else P0 / 1e5
            final_t = points[-1].temperature_c if points else T0 - 273.15
            vented = max(points[0].total_mass_kg - points[-1].total_mass_kg, 0.0) if len(points) >= 2 else 0.0
            return {
                "final_pressure_bar_a": final_p,
                "final_temperature_c": final_t,
                "minimum_temperature_c": min_temp_k - 273.15,
                "estimated_total_vented_kg": vented,
                "steps": float(len(points)),
            }

        liquid_stats = final_stats(liquid_points, min_temp_liquid)
        gas_stats = final_stats(gas_points, min_temp_gas)

        series = {
            "time_s_liquid_leak": [p.time_s for p in liquid_points],
            "pressure_bar_a_liquid_leak": [p.pressure_bar_a for p in liquid_points],
            "temperature_c_liquid_leak": [p.temperature_c for p in liquid_points],
            "mass_kg_liquid_leak": [p.total_mass_kg for p in liquid_points],
            "leak_rate_kg_s_liquid_leak": [p.leak_rate_kg_s for p in liquid_points],
            "blowdown_rate_kg_s_liquid_leak": [p.blowdown_rate_kg_s for p in liquid_points],
            "time_s_gas_leak": [p.time_s for p in gas_points],
            "pressure_bar_a_gas_leak": [p.pressure_bar_a for p in gas_points],
            "temperature_c_gas_leak": [p.temperature_c for p in gas_points],
            "mass_kg_gas_leak": [p.total_mass_kg for p in gas_points],
            "leak_rate_kg_s_gas_leak": [p.leak_rate_kg_s for p in gas_points],
            "blowdown_rate_kg_s_gas_leak": [p.blowdown_rate_kg_s for p in gas_points],
        }

        return CalculationResult(
            mode="Vessel Blowdown",
            title="Vessel Blowdown Result (Two Leak Cases)",
            summary_lines=[
                "Case 1 - Leak in Liquid Layer",
                f"Final pressure = {liquid_stats['final_pressure_bar_a']:.2f} bar(a), min temperature = {liquid_stats['minimum_temperature_c']:.2f} C, vented mass = {liquid_stats['estimated_total_vented_kg']:.1f} kg",
                "Case 2 - Leak in Gas Layer",
                f"Final pressure = {gas_stats['final_pressure_bar_a']:.2f} bar(a), min temperature = {gas_stats['minimum_temperature_c']:.2f} C, vented mass = {gas_stats['estimated_total_vented_kg']:.1f} kg",
            ],
            method_lines=[
                "Mass balance: dM/dt = m_dot_in - m_dot_leak - m_dot_BD",
                "Energy balance context: dU/dt = Q_dot + m_dot_in*h_in - m_dot_leak*h_leak - m_dot_BD*h_BD",
                "Two named blowdown cases are solved: Case 1 (leak in liquid layer) and Case 2 (leak in gas layer).",
                "The blowdown path activates only after the user-defined delay time.",
            ],
            inputs_used={**inputs, "initial_phase": initial_state.phase},
            outputs={
                "liquid_case_final_pressure_bar_a": liquid_stats["final_pressure_bar_a"],
                "liquid_case_final_temperature_c": liquid_stats["final_temperature_c"],
                "liquid_case_minimum_temperature_c": liquid_stats["minimum_temperature_c"],
                "liquid_case_estimated_total_vented_kg": liquid_stats["estimated_total_vented_kg"],
                "liquid_case_steps": liquid_stats["steps"],
                "gas_case_final_pressure_bar_a": gas_stats["final_pressure_bar_a"],
                "gas_case_final_temperature_c": gas_stats["final_temperature_c"],
                "gas_case_minimum_temperature_c": gas_stats["minimum_temperature_c"],
                "gas_case_estimated_total_vented_kg": gas_stats["estimated_total_vented_kg"],
                "gas_case_steps": gas_stats["steps"],
            },
            series=series,
            warnings=warnings,
        )


class ReleaseFlowRatesModule(CalculationModule):
    key = "release-flow-rates"
    version = "v1.0.0"
    title = "Release Flow Rates and Vessel Blowdown"
    warning = (
        "Screening-level output only. Use approved detailed thermodynamic/depressuring workflows for final design and safety-critical certification."
    )

    def input_schema(self) -> list[dict[str, Any]]:
        return [
            {
                "name": "mode",
                "label": "Calculation Mode",
                "type": "select",
                "unit": None,
                "required": True,
                "default": DEFAULT_INPUTS["mode"],
                "options": MODE_OPTIONS,
                "help_text": "Select the release-flow method path to run.",
            },
            {
                "name": "P1_bar_a",
                "label": "Upstream / Vessel Pressure",
                "type": "number",
                "unit": "bar(a)",
                "required": True,
                "default": DEFAULT_INPUTS["P1_bar_a"],
                "help_text": "Upstream pressure or initial vessel pressure.",
            },
            {
                "name": "T1_C",
                "label": "Upstream / Vessel Temperature",
                "type": "number",
                "unit": "C",
                "required": True,
                "default": DEFAULT_INPUTS["T1_C"],
                "help_text": "Upstream temperature or initial vessel temperature.",
            },
            {
                "name": "P2_bar_a",
                "label": "Leak Downstream Pressure",
                "type": "number",
                "unit": "bar(a)",
                "required": True,
                "default": DEFAULT_INPUTS["P2_bar_a"],
                "help_text": "Downstream pressure at the leak outlet.",
            },
            {
                "name": "d_mm",
                "label": "Leak / Orifice Diameter",
                "type": "number",
                "unit": "mm",
                "required": True,
                "default": DEFAULT_INPUTS["d_mm"],
                "help_text": "Leak or restriction diameter.",
            },
            {
                "name": "D_mm",
                "label": "Pipe ID for ISO 5167",
                "type": "number",
                "unit": "mm",
                "required": True,
                "default": DEFAULT_INPUTS["D_mm"],
                "help_text": "Pipe internal diameter used for ISO 5167 mode.",
            },
            {
                "name": "Cd",
                "label": "Discharge Coefficient C_d",
                "type": "number",
                "unit": "-",
                "required": True,
                "default": DEFAULT_INPUTS["Cd"],
                "help_text": "Discharge coefficient for leak and blowdown restrictions.",
            },
            {
                "name": "C_iso",
                "label": "ISO 5167 C",
                "type": "number",
                "unit": "-",
                "required": True,
                "default": DEFAULT_INPUTS["C_iso"],
                "help_text": "ISO 5167 metering coefficient.",
            },
            {
                "name": "vessel_volume_m3",
                "label": "Vessel Volume",
                "type": "number",
                "unit": "m^3",
                "required": True,
                "default": DEFAULT_INPUTS["vessel_volume_m3"],
                "help_text": "Separator vessel volume used by blowdown mode.",
            },
            {
                "name": "initial_liquid_fill_fraction",
                "label": "Initial Liquid Fill Fraction",
                "type": "number",
                "unit": "-",
                "required": True,
                "default": DEFAULT_INPUTS["initial_liquid_fill_fraction"],
                "help_text": "Initial vessel liquid fill fraction (0 to 1).",
            },
            {
                "name": "bd_diameter_mm",
                "label": "Blowdown Diameter",
                "type": "number",
                "unit": "mm",
                "required": True,
                "default": DEFAULT_INPUTS["bd_diameter_mm"],
                "help_text": "Blowdown/relief restriction diameter.",
            },
            {
                "name": "bd_downstream_bar_a",
                "label": "Blowdown Downstream Pressure",
                "type": "number",
                "unit": "bar(a)",
                "required": True,
                "default": DEFAULT_INPUTS["bd_downstream_bar_a"],
                "help_text": "Downstream pressure in the blowdown path.",
            },
            {
                "name": "heat_input_kw",
                "label": "Heat Input",
                "type": "number",
                "unit": "kW",
                "required": True,
                "default": DEFAULT_INPUTS["heat_input_kw"],
                "help_text": "External heat input to the vessel.",
            },
            {
                "name": "sim_time_s",
                "label": "Calculation Time Limit",
                "type": "number",
                "unit": "s",
                "required": True,
                "default": DEFAULT_INPUTS["sim_time_s"],
                "help_text": "Maximum simulated time for blowdown calculations.",
            },
            {
                "name": "blowdown_delay_s",
                "label": "Blowdown Activation Delay",
                "type": "number",
                "unit": "s",
                "required": True,
                "default": DEFAULT_INPUTS["blowdown_delay_s"],
                "help_text": "Delay before the blowdown path becomes active.",
            },
            {
                "name": "dt_s",
                "label": "Time Step",
                "type": "number",
                "unit": "s",
                "required": True,
                "default": DEFAULT_INPUTS["dt_s"],
                "help_text": "Simulation time step for transient blowdown calculations.",
            },
            {
                "name": "target_pressure_bar_a",
                "label": "Blowdown Target Pressure",
                "type": "number",
                "unit": "bar(a)",
                "required": True,
                "default": DEFAULT_INPUTS["target_pressure_bar_a"],
                "help_text": "Pressure target for stopping blowdown calculations.",
            },
            {
                "name": "separator_composition",
                "label": "Separator Composition (Mole Fractions)",
                "type": "table",
                "unit": None,
                "required": True,
                "default": normalized_default_composition_rows(),
                "help_text": "Editable mixture composition used by the screening thermodynamic model.",
            },
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        data = dict(payload)
        mode = str(data.get("mode", DEFAULT_INPUTS["mode"])).strip()
        if mode not in MODE_OPTIONS:
            raise ValidationError("Invalid calculation mode.")

        validated: dict[str, Any] = {"mode": mode}
        validated["P1_bar_a"] = _parse_float(data.get("P1_bar_a"), "P1_bar_a", minimum=0.05)
        validated["T1_C"] = _parse_float(data.get("T1_C"), "T1_C", minimum=-220.0)
        validated["P2_bar_a"] = _parse_float(data.get("P2_bar_a"), "P2_bar_a", minimum=0.01)
        validated["d_mm"] = _parse_float(data.get("d_mm"), "d_mm", minimum=0.01)
        validated["D_mm"] = _parse_float(data.get("D_mm"), "D_mm", minimum=0.01)
        validated["Cd"] = _parse_float(data.get("Cd"), "Cd", minimum=0.01, maximum=1.5)
        validated["C_iso"] = _parse_float(data.get("C_iso"), "C_iso", minimum=0.01, maximum=1.5)
        validated["vessel_volume_m3"] = _parse_float(data.get("vessel_volume_m3"), "vessel_volume_m3", minimum=0.001)
        validated["initial_liquid_fill_fraction"] = _parse_float(
            data.get("initial_liquid_fill_fraction"),
            "initial_liquid_fill_fraction",
            minimum=0.0,
            maximum=1.0,
        )
        validated["bd_diameter_mm"] = _parse_float(data.get("bd_diameter_mm"), "bd_diameter_mm", minimum=0.01)
        validated["bd_downstream_bar_a"] = _parse_float(data.get("bd_downstream_bar_a"), "bd_downstream_bar_a", minimum=0.01)
        validated["heat_input_kw"] = _parse_float(data.get("heat_input_kw"), "heat_input_kw", minimum=-1e6, maximum=1e6)
        validated["sim_time_s"] = _parse_float(data.get("sim_time_s"), "sim_time_s", minimum=1.0)
        validated["blowdown_delay_s"] = _parse_float(data.get("blowdown_delay_s"), "blowdown_delay_s", minimum=0.0)
        validated["dt_s"] = _parse_float(data.get("dt_s"), "dt_s", minimum=0.1)
        validated["target_pressure_bar_a"] = _parse_float(data.get("target_pressure_bar_a"), "target_pressure_bar_a", minimum=0.01)

        if mode == "ISO 5167 Metering Orifice" and validated["D_mm"] <= validated["d_mm"]:
            raise ValidationError("For ISO 5167 mode, D_mm must be greater than d_mm.")

        composition = _parse_composition(data.get("separator_composition"))
        validated["separator_composition"] = composition
        validated["separator_composition_normalized"] = _normalize_fraction_rows(composition)
        return validated

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        validated = self.validate(payload)

        mode = validated["mode"]
        composition_map = {row["component"]: float(row["mole_fraction"]) for row in validated["separator_composition_normalized"]}
        numeric_inputs = {key: float(value) for key, value in validated.items() if key in DEFAULT_INPUTS and key != "mode"}

        calculator = FlowCalculator(ScreeningThermo())
        result = calculator.calculate_mode(mode, numeric_inputs, composition_map)

        metrics = self._build_metrics(result)
        recommendations = self._build_recommendations(result)
        chart = self._build_chart(result)
        log = [
            f"Validated release-flow input payload for mode '{mode}'.",
            f"Calculated result title: {result.title}.",
            "Generated structured summary, methodology, and series payload for portal display and exports.",
        ]
        if result.mode == "Vessel Blowdown":
            log.append("Solved two named blowdown cases: Case 1 leak in liquid layer and Case 2 leak in gas layer.")
            log.append(f"Blowdown delay applied: {numeric_inputs.get('blowdown_delay_s', 0.0):.2f} s.")

        module_result = {
            "mode": result.mode,
            "title": result.title,
            "summary_lines": result.summary_lines,
            "method_lines": result.method_lines,
            "method_overview": METHOD_TEXT.get(result.mode, ""),
            "inputs_used": result.inputs_used,
            "outputs": result.outputs,
            "series": result.series,
            "warnings": result.warnings,
            "separator_composition": validated["separator_composition_normalized"],
            "equations": _equations_for_mode(result.mode),
            "interpretation_lines": _interpretation_lines_for_mode(result.mode),
            "limitations": _limitations_for_mode(result.mode),
        }

        return {
            "warning": self.warning,
            "metrics": metrics,
            "recommendations": recommendations,
            "chart": chart,
            "risk_matrix": None,
            "log": log,
            "module_version": self.version,
            "calculation_timestamp": _now_iso(),
            "run_by": actor_name,
            "module_result": module_result,
        }

    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        module_result = result.get("module_result", {}) if isinstance(result.get("module_result"), dict) else {}
        inputs_used = module_result.get("inputs_used", {}) if isinstance(module_result.get("inputs_used"), dict) else {}
        outputs = module_result.get("outputs", {}) if isinstance(module_result.get("outputs"), dict) else {}
        series = module_result.get("series", {}) if isinstance(module_result.get("series"), dict) else {}
        composition = module_result.get("separator_composition", []) if isinstance(module_result.get("separator_composition"), list) else []

        input_table = []
        for key, unit in _input_units().items():
            if key in inputs_used:
                input_table.append(
                    {
                        "field": key,
                        "label": key.replace("_", " ").title(),
                        "value": _format_number(inputs_used[key]),
                        "unit": unit,
                    }
                )

        output_table = []
        for key, value in outputs.items():
            output_table.append(
                {
                    "parameter": key,
                    "value": _format_number(value),
                    "unit": _unit_for_output(key),
                }
            )

        liquid_rows = _build_blowdown_rows(series, suffix="liquid_leak")
        gas_rows = _build_blowdown_rows(series, suffix="gas_leak")

        return {
            "module_title": self.title,
            "module_version": result.get("module_version"),
            "calculation_timestamp": result.get("calculation_timestamp"),
            "run_by": result.get("run_by"),
            "warning": result.get("warning"),
            "mode": module_result.get("mode"),
            "title": module_result.get("title"),
            "summary_lines": module_result.get("summary_lines", []),
            "method_overview": module_result.get("method_overview", ""),
            "method_lines": module_result.get("method_lines", []),
            "equations": module_result.get("equations", []),
            "limitations": module_result.get("limitations", []),
            "warnings": module_result.get("warnings", []),
            "input_table": input_table,
            "composition_table": composition,
            "output_table": output_table,
            "liquid_case_series_table": liquid_rows,
            "gas_case_series_table": gas_rows,
            "chart_data": chart_data_for_export(series),
        }

    def _build_metrics(self, result: CalculationResult) -> dict[str, Any]:
        metrics: dict[str, Any] = {"mode": result.mode}
        if result.mode == "Vessel Blowdown":
            metrics.update(
                {
                    "liquid_case_final_pressure_bar_a": _as_number(result.outputs.get("liquid_case_final_pressure_bar_a")),
                    "gas_case_final_pressure_bar_a": _as_number(result.outputs.get("gas_case_final_pressure_bar_a")),
                    "liquid_case_minimum_temperature_c": _as_number(result.outputs.get("liquid_case_minimum_temperature_c")),
                    "gas_case_minimum_temperature_c": _as_number(result.outputs.get("gas_case_minimum_temperature_c")),
                    "liquid_case_estimated_total_vented_kg": _as_number(result.outputs.get("liquid_case_estimated_total_vented_kg")),
                    "gas_case_estimated_total_vented_kg": _as_number(result.outputs.get("gas_case_estimated_total_vented_kg")),
                }
            )
        else:
            for key, value in result.outputs.items():
                if isinstance(value, (int, float)):
                    metrics[key] = value
        return metrics

    def _build_recommendations(self, result: CalculationResult) -> dict[str, Any]:
        return {
            "mode_note": METHOD_TEXT.get(result.mode, ""),
            "review_note": "Use this as screening output and confirm with approved detailed methods before final design decisions.",
            "workflow_hint": "Save the case, run, review warnings, and move through Draft -> Checked -> Approved -> Issued.",
            "interpretation_lines": _interpretation_lines_for_mode(result.mode),
            "limitations": _limitations_for_mode(result.mode),
        }

    def _build_chart(self, result: CalculationResult) -> dict[str, Any]:
        if result.mode == "Vessel Blowdown":
            chart_series = [
                {"label": "Case 1 Final Pressure [bar(a)]", "value": float(result.outputs.get("liquid_case_final_pressure_bar_a", 0.0))},
                {"label": "Case 2 Final Pressure [bar(a)]", "value": float(result.outputs.get("gas_case_final_pressure_bar_a", 0.0))},
                {"label": "Case 1 Vented Mass [kg]", "value": float(result.outputs.get("liquid_case_estimated_total_vented_kg", 0.0))},
                {"label": "Case 2 Vented Mass [kg]", "value": float(result.outputs.get("gas_case_estimated_total_vented_kg", 0.0))},
            ]
            return {"title": "Blowdown Case Summary", "series": chart_series}

        numeric_items = [
            (key, float(value))
            for key, value in result.outputs.items()
            if isinstance(value, (int, float)) and math.isfinite(float(value))
        ][:8]
        return {"title": result.title, "series": [{"label": key, "value": value} for key, value in numeric_items]}


def _parse_float(value: Any, field_name: str, minimum: float | None = None, maximum: float | None = None) -> float:
    try:
        number = float(value)
    except Exception as exc:
        raise ValidationError(f"{field_name} must be a valid number.") from exc
    if minimum is not None and number < minimum:
        raise ValidationError(f"{field_name} must be >= {minimum:g}.")
    if maximum is not None and number > maximum:
        raise ValidationError(f"{field_name} must be <= {maximum:g}.")
    return number


def _parse_composition(value: Any) -> list[dict[str, float]]:
    rows = value
    if rows is None:
        rows = normalized_default_composition_rows()
    if not isinstance(rows, list) or not rows:
        raise ValidationError("separator_composition must be a non-empty list of component rows.")
    parsed: list[dict[str, float]] = []
    for index, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            raise ValidationError(f"Composition row {index} must be an object with component and mole_fraction.")
        component = str(row.get("component", "")).strip()
        mole_value_raw = row.get("mole_fraction", "")
        if not component and str(mole_value_raw).strip() == "":
            continue
        if not component:
            raise ValidationError(f"Composition row {index} is missing component.")
        if component not in COMPONENTS:
            raise ValidationError(
                f"Composition row {index} component '{component}' is not in the supported list."
            )
        mole_fraction = _parse_float(mole_value_raw, f"{component} mole_fraction", minimum=0.0)
        parsed.append({"component": component, "mole_fraction": mole_fraction})
    total = sum(item["mole_fraction"] for item in parsed)
    if total <= 0.0:
        raise ValidationError("Separator composition total must be greater than zero.")
    return parsed


def _normalize_fraction_rows(rows: list[dict[str, float]]) -> list[dict[str, float]]:
    total = sum(max(0.0, row["mole_fraction"]) for row in rows)
    if total <= 0:
        return normalized_default_composition_rows()
    as_map = {row["component"]: max(0.0, row["mole_fraction"]) / total for row in rows}
    return [{"component": name, "mole_fraction": as_map.get(name, 0.0)} for name in DEFAULT_COMPONENT_ORDER]


def _build_blowdown_rows(series: dict[str, Any], suffix: str) -> list[dict[str, Any]]:
    time_values = series.get(f"time_s_{suffix}", []) if isinstance(series.get(f"time_s_{suffix}", []), list) else []
    pressure_values = series.get(f"pressure_bar_a_{suffix}", []) if isinstance(series.get(f"pressure_bar_a_{suffix}", []), list) else []
    temperature_values = series.get(f"temperature_c_{suffix}", []) if isinstance(series.get(f"temperature_c_{suffix}", []), list) else []
    mass_values = series.get(f"mass_kg_{suffix}", []) if isinstance(series.get(f"mass_kg_{suffix}", []), list) else []
    leak_values = series.get(f"leak_rate_kg_s_{suffix}", []) if isinstance(series.get(f"leak_rate_kg_s_{suffix}", []), list) else []
    relief_values = series.get(f"blowdown_rate_kg_s_{suffix}", []) if isinstance(series.get(f"blowdown_rate_kg_s_{suffix}", []), list) else []
    max_len = max(
        len(time_values),
        len(pressure_values),
        len(temperature_values),
        len(mass_values),
        len(leak_values),
        len(relief_values),
        0,
    )
    rows: list[dict[str, Any]] = []
    for idx in range(max_len):
        rows.append(
            {
                "time_s": time_values[idx] if idx < len(time_values) else None,
                "pressure_bar_a": pressure_values[idx] if idx < len(pressure_values) else None,
                "temperature_c": temperature_values[idx] if idx < len(temperature_values) else None,
                "mass_kg": mass_values[idx] if idx < len(mass_values) else None,
                "leak_rate_kg_s": leak_values[idx] if idx < len(leak_values) else None,
                "blowdown_rate_kg_s": relief_values[idx] if idx < len(relief_values) else None,
            }
        )
    return rows


def _input_units() -> dict[str, str]:
    return {
        "P1_bar_a": "bar(a)",
        "T1_C": "C",
        "P2_bar_a": "bar(a)",
        "d_mm": "mm",
        "D_mm": "mm",
        "Cd": "-",
        "C_iso": "-",
        "vessel_volume_m3": "m^3",
        "initial_liquid_fill_fraction": "-",
        "bd_diameter_mm": "mm",
        "bd_downstream_bar_a": "bar(a)",
        "heat_input_kw": "kW",
        "sim_time_s": "s",
        "blowdown_delay_s": "s",
        "dt_s": "s",
        "target_pressure_bar_a": "bar(a)",
    }


def _unit_for_output(key: str) -> str | None:
    if key.endswith("_kg_s"):
        return "kg/s"
    if key.endswith("_m3_s"):
        return "m^3/s"
    if key.endswith("_bar_a"):
        return "bar(a)"
    if key.endswith("_temperature_c") or key.endswith("_minimum_temperature_c"):
        return "C"
    if key.endswith("_vented_kg") or key.endswith("_mass_kg"):
        return "kg"
    if "pressure_pa" in key:
        return "Pa"
    if "area_m2" in key:
        return "m^2"
    if "mass_flux_kg_m2_s" in key:
        return "kg/m^2/s"
    if key == "Re_D":
        return "-"
    if key == "beta":
        return "-"
    if key == "Y":
        return "-"
    return None


def _format_number(value: Any) -> str:
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if value is None:
        return ""
    if isinstance(value, (int, float)):
        if not math.isfinite(float(value)):
            return ""
        as_float = float(value)
        if abs(as_float - round(as_float)) < 1e-9:
            return str(int(round(as_float)))
        return f"{as_float:.6f}".rstrip("0").rstrip(".")
    return str(value)


def _as_number(value: Any) -> float | None:
    try:
        out = float(value)
    except Exception:
        return None
    return out if math.isfinite(out) else None


def chart_data_for_export(series: dict[str, Any]) -> dict[str, Any]:
    return {
        "time_s_liquid_leak": series.get("time_s_liquid_leak", []),
        "pressure_bar_a_liquid_leak": series.get("pressure_bar_a_liquid_leak", []),
        "temperature_c_liquid_leak": series.get("temperature_c_liquid_leak", []),
        "leak_rate_kg_s_liquid_leak": series.get("leak_rate_kg_s_liquid_leak", []),
        "blowdown_rate_kg_s_liquid_leak": series.get("blowdown_rate_kg_s_liquid_leak", []),
        "time_s_gas_leak": series.get("time_s_gas_leak", []),
        "pressure_bar_a_gas_leak": series.get("pressure_bar_a_gas_leak", []),
        "temperature_c_gas_leak": series.get("temperature_c_gas_leak", []),
        "leak_rate_kg_s_gas_leak": series.get("leak_rate_kg_s_gas_leak", []),
        "blowdown_rate_kg_s_gas_leak": series.get("blowdown_rate_kg_s_gas_leak", []),
    }


def _equations_for_mode(mode: str) -> list[str]:
    if mode == "Liquid Leak / Restriction":
        return ["m_dot = C_d*A*sqrt(2*rho_1*(P_1 - P_2))"]
    if mode == "Gas Leak / Restriction":
        return [
            "(P_2/P_1)_crit = (2/(k + 1))^(k/(k - 1))",
            "m_dot = C_d*A*P_1*sqrt(k/(R_s*T_1))*(2/(k + 1))^((k + 1)/(2*(k - 1)))",
        ]
    if mode == "Two-Phase / Flashing Restriction":
        return [
            "rho_HEM = 1/(x/rho_V + (1 - x)/rho_L)",
            "G(P_t) = rho_t*sqrt(2*Integral(v dP, P = P_t to P_1))",
            "m_dot = C_d*A*max(G(P_t))",
        ]
    if mode == "ISO 5167 Metering Orifice":
        return [
            "m_dot = C*Y*A*sqrt((2*rho_1*DeltaP)/(1 - beta^4))",
            "beta = d/D",
        ]
    return [
        "dM/dt = m_dot_in - m_dot_leak - m_dot_BD",
        "dU/dt = Q_dot + m_dot_in*h_in - m_dot_leak*h_leak - m_dot_BD*h_BD",
        "M_(n+1) = M_n + (m_dot_in - m_dot_leak - m_dot_BD)*Delta t",
        "U_(n+1) = U_n + (Q_dot + m_dot_in*h_in - m_dot_leak*h_leak - m_dot_BD*h_BD)*Delta t",
    ]


def _interpretation_lines_for_mode(mode: str) -> list[str]:
    if mode == "Vessel Blowdown":
        return [
            "Case 1 assumes the leak hole is in the liquid layer and Case 2 assumes the leak hole is in the gas layer.",
            "Leak and blowdown mass-flow trends should be checked together when reviewing depressuring performance.",
            "If the target pressure is not reached inside the selected time limit, extend simulation time and rerun.",
        ]
    return [
        "For the selected mode, compare output regime flags and pressure ratios against expected operating behaviour.",
        "When bubble/dew proximity warnings appear, two-phase behaviour may control and requires additional review.",
    ]


def _limitations_for_mode(mode: str) -> list[str]:
    if mode == "ISO 5167 Metering Orifice":
        return ["ISO 5167 output in this module is intended for screening and single-phase applicability checks only."]
    if mode == "Vessel Blowdown":
        return [
            "Transient state recovery is screening-grade and should be benchmarked against approved EOS-based depressuring tools.",
            "No external inflow is modeled in this build; extend methodology if inflow is required.",
        ]
    return [
        "This is a screening model and does not replace detailed certified design calculations.",
    ]


def _solve_rachford_rice(z: dict[str, float], K: dict[str, float]) -> float:
    lo, hi = 0.0, 1.0
    for _ in range(100):
        mid = 0.5 * (lo + hi)
        f_mid = sum(z[i] * (K[i] - 1.0) / (1.0 + mid * (K[i] - 1.0)) for i in z)
        if f_mid > 0.0:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def _solve_cubic_real(a: float, b: float, c: float, d: float) -> list[float]:
    if abs(a) < 1e-16:
        raise ValueError("Leading coefficient cannot be zero.")
    b /= a
    c /= a
    d /= a
    p = c - b * b / 3.0
    q = 2.0 * b**3 / 27.0 - b * c / 3.0 + d
    discriminant = (q / 2.0) ** 2 + (p / 3.0) ** 3
    roots: list[float] = []
    if discriminant > 0:
        sqrt_disc = math.sqrt(discriminant)
        u = _cuberoot(-q / 2.0 + sqrt_disc)
        v = _cuberoot(-q / 2.0 - sqrt_disc)
        roots.append(u + v - b / 3.0)
    elif abs(discriminant) <= 1e-14:
        u = _cuberoot(-q / 2.0)
        roots.extend([2.0 * u - b / 3.0, -u - b / 3.0])
    else:
        r = math.sqrt(-(p**3) / 27.0)
        phi = math.acos(max(-1.0, min(1.0, -q / (2.0 * r))))
        m = 2.0 * math.sqrt(-p / 3.0)
        roots.extend(
            [
                m * math.cos(phi / 3.0) - b / 3.0,
                m * math.cos((phi + 2.0 * math.pi) / 3.0) - b / 3.0,
                m * math.cos((phi + 4.0 * math.pi) / 3.0) - b / 3.0,
            ]
        )
    return roots


def _cuberoot(x: float) -> float:
    return math.copysign(abs(x) ** (1.0 / 3.0), x)
