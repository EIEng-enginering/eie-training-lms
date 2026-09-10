"""Backend-created declarative chart data. Frontend should render, not recalculate."""
from __future__ import annotations

import numpy as np

from .weibull import weibull_reliability


def build_chart_specs(calculation_type: str, nominal: dict, stochastic: dict | None = None) -> list[dict]:
    charts = []
    d = nominal.get("details", {})
    ts = nominal.get("time_series", [])
    if calculation_type == "release" and d.get("flow_regime") in {"choked", "subcritical"}:
        charts.append({
            "id":"gas_release_regime", "title":"Gas release pressure-ratio regime", "type":"regime_marker",
            "x_label":"Downstream / upstream absolute pressure ratio", "y_label":"Regime",
            "data":{"current_pressure_ratio":d.get("pressure_ratio"),"critical_pressure_ratio":d.get("critical_pressure_ratio"),"regime":d.get("flow_regime")}
        })
    if calculation_type == "blowdown" and ts:
        for field, title, y_label in [
            ("pressure_abs_pa","Blowdown pressure history","Pressure (Pa abs)"),
            ("temperature_k","Blowdown temperature history","Temperature (K)"),
            ("mass_flow_kg_s","Blowdown mass-flow history","Mass flow (kg/s)"),
            ("mass_kg","Inventory history","Inventory mass (kg)"),
        ]:
            if field in ts[0]:
                charts.append({"id":field,"title":title,"type":"line","x_label":"Time (s)","y_label":y_label,"data":{"x":[r["time_s"] for r in ts],"y":[r[field] for r in ts]}})
    if calculation_type == "lopa_sis":
        vals=[d.get("initiating_frequency_per_year"),d.get("conditioned_frequency_per_year"),d.get("after_ipl_frequency_per_year"),d.get("mitigated_frequency_per_year")]
        if all(v is not None for v in vals):
            charts.append({"id":"lopa_frequency_waterfall","title":"LOPA scenario-frequency stages","type":"log_stage","x_label":"Stage","y_label":"Frequency (1/year)","data":{"stage":["Initiating event","After enabling","After credited IPLs","After modifiers"],"value":vals}})
    if calculation_type == "weibull" and d.get("fit_status") == "converged":
        beta, eta = float(d["beta"]), float(d["eta"])
        km = nominal.get("tables",{}).get("kaplan_meier",[])
        max_t=max([r.get("time",0) for r in km] or [eta])
        x=np.linspace(0,max(max_t,eta*1.5),120)
        y=weibull_reliability(x,beta,eta)
        charts.append({"id":"weibull_survival","title":"Weibull fitted survival and Kaplan-Meier","type":"survival","x_label":"Time","y_label":"Reliability","data":{"fit_x":[float(v) for v in x],"fit_y":[float(v) for v in y],"kaplan_meier":km}})
    if stochastic:
        for metric, pdata in stochastic.get("plot_data",{}).items():
            charts.append({"id":f"mc_hist_{metric}","title":f"Monte Carlo distribution - {metric}","type":"histogram","x_label":metric,"y_label":"Count","data":pdata.get("histogram",{})})
            charts.append({"id":f"mc_ecdf_{metric}","title":f"Monte Carlo ECDF - {metric}","type":"ecdf","x_label":metric,"y_label":"Cumulative probability","data":pdata.get("ecdf",{})})
        for metric, cps in stochastic.get("convergence",{}).items():
            charts.append({"id":f"mc_conv_{metric}","title":f"Monte Carlo convergence - {metric}","type":"convergence","x_label":"Successful evaluations","y_label":metric,"data":cps})
        for metric, rows in stochastic.get("sensitivity",{}).items():
            charts.append({"id":f"mc_sens_{metric}","title":f"Rank sensitivity - {metric}","type":"signed_bar","x_label":"Spearman rho","y_label":"Uncertain input","data":rows})
    return charts
