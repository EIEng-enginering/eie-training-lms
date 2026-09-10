from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .base import CalculationModule


class JetFireDemoModule(CalculationModule):
    key = "jet-fire-demo"
    version = "v0.1-demo"
    title = "Jet Fire Modelling"
    warning = "Temporary demonstration calculation only. Not for engineering use."

    def input_schema(self) -> list[dict[str, Any]]:
        return [
            {"name": "case_name", "label": "Case name", "type": "text", "unit": None, "required": True},
            {"name": "project_name", "label": "Project name", "type": "text", "unit": None, "required": True},
            {"name": "fuel_type", "label": "Fuel type", "type": "text", "unit": None, "required": True},
            {"name": "release_rate", "label": "Release rate", "type": "number", "unit": "kg/s", "required": True},
            {"name": "pressure", "label": "Pressure", "type": "number", "unit": "bar(g)", "required": True},
            {"name": "temperature", "label": "Temperature", "type": "number", "unit": "degC", "required": True},
            {"name": "wind_speed", "label": "Wind speed", "type": "number", "unit": "m/s", "required": True},
            {"name": "receptor_distance", "label": "Receptor distance", "type": "number", "unit": "m", "required": True},
            {"name": "exposure_duration", "label": "Exposure duration", "type": "number", "unit": "s", "required": True},
            {"name": "notes", "label": "Notes / assumptions", "type": "textarea", "unit": None, "required": False},
        ]

    def validate(self, payload: dict[str, Any]) -> dict[str, Any]:
        cleaned: dict[str, Any] = {}
        errors: dict[str, str] = {}

        for field in self.input_schema():
            name = field["name"]
            value = payload.get(name)
            if field["required"] and (value is None or str(value).strip() == ""):
                errors[name] = "This field is required."
                continue
            if field["type"] == "number" and value not in (None, ""):
                try:
                    cleaned[name] = float(value)
                except (TypeError, ValueError):
                    errors[name] = "Enter a numeric value."
            else:
                cleaned[name] = str(value).strip() if value is not None else ""

        for numeric_field in [
            "release_rate",
            "pressure",
            "temperature",
            "wind_speed",
            "receptor_distance",
            "exposure_duration",
        ]:
            if numeric_field in cleaned and isinstance(cleaned[numeric_field], float) and cleaned[numeric_field] < 0:
                errors[numeric_field] = "Value must be zero or greater."

        if errors:
            raise ValueError(errors)
        return cleaned

    def execute(self, payload: dict[str, Any], *, actor_name: str) -> dict[str, Any]:
        data = self.validate(payload)
        release_rate = data["release_rate"]
        pressure = data["pressure"]
        temperature = data["temperature"]
        wind_speed = data["wind_speed"]
        receptor_distance = max(data["receptor_distance"], 1.0)
        exposure_duration = data["exposure_duration"]

        flame_length = round(release_rate * 0.42 + pressure * 0.15 + wind_speed * 0.9, 2)
        thermal_radiation = round((release_rate * 12.5) / receptor_distance + (temperature * 0.03), 2)
        exposure_factor = exposure_duration / 60
        severity_index = round(flame_length * 0.4 + thermal_radiation * 0.6 + exposure_factor, 2)

        if severity_index < 18:
            risk_category = "Low"
            review_note = "Routine engineering review is suitable before issue."
            matrix_cell = {"row": 0, "column": 1}
        elif severity_index < 34:
            risk_category = "Medium"
            review_note = "Independent checker sign-off is recommended before approval."
            matrix_cell = {"row": 1, "column": 1}
        else:
            risk_category = "High"
            review_note = "Escalate to senior review and formal issue controls."
            matrix_cell = {"row": 2, "column": 2}

        timestamp = datetime.now(timezone.utc).isoformat()
        return {
            "warning": self.warning,
            "metrics": {
                "flame_length": flame_length,
                "thermal_radiation": thermal_radiation,
                "severity_index": severity_index,
                "risk_category": risk_category,
            },
            "recommendations": {
                "review_note": review_note,
                "workflow_hint": f"{risk_category} consequence profile generated for demonstration only.",
            },
            "chart": {
                "title": "Indicative Jet Fire Profile",
                "series": [
                    {"label": "Release Rate", "value": round(release_rate, 2)},
                    {"label": "Flame Length", "value": flame_length},
                    {"label": "Thermal Radiation", "value": thermal_radiation},
                ],
            },
            "risk_matrix": {
                "title": "Demonstration Risk Matrix",
                "rows": ["Minor", "Moderate", "Severe"],
                "columns": ["Unlikely", "Possible", "Likely"],
                "selected": matrix_cell,
            },
            "log": [
                f"Validated manual inputs for {data['case_name']}.",
                f"Applied demonstration formula set {self.version}.",
                f"Prepared indicative result for {actor_name}.",
            ],
            "module_version": self.version,
            "calculation_timestamp": timestamp,
            "run_by": actor_name,
        }

    def export_context(self, result: dict[str, Any]) -> dict[str, Any]:
        metrics = result["metrics"]
        recommendations = result["recommendations"]
        return {
            "warning": result["warning"],
            "module_version": result["module_version"],
            "calculation_timestamp": result["calculation_timestamp"],
            "run_by": result["run_by"],
            "flame_length": metrics["flame_length"],
            "thermal_radiation": metrics["thermal_radiation"],
            "severity_index": metrics["severity_index"],
            "risk_category": metrics["risk_category"],
            "review_note": recommendations["review_note"],
        }
