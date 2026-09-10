"""Local standalone export helpers. Portal integration should reuse existing export stack where possible."""
from __future__ import annotations

import csv
import json
from pathlib import Path

from .constants import DEVELOPMENT_STATUS_WORDING
from .errors import ExportError


def export_json(result: dict, path: str | Path):
    path = Path(path)
    try:
        path.write_text(json.dumps(result, indent=2, sort_keys=True, default=str, allow_nan=False), encoding="utf-8")
        return path
    except Exception as exc:
        raise ExportError("The calculation result is saved, but the JSON export could not be generated.") from exc


def export_metrics_csv(result: dict, path: str | Path):
    path = Path(path)
    try:
        with path.open("w", newline="", encoding="utf-8") as f:
            writer = csv.writer(f)
            writer.writerow(["development_status", DEVELOPMENT_STATUS_WORDING])
            writer.writerow(["module_version", result.get("module_version")])
            writer.writerow(["result_hash", result.get("result_hash")])
            writer.writerow([])
            writer.writerow(["key", "label", "value", "unit", "status"])
            for metric in result.get("metrics", []):
                writer.writerow([metric.get("key"), metric.get("label"), metric.get("value"), metric.get("unit"), metric.get("status")])
        return path
    except Exception as exc:
        raise ExportError("The calculation result is saved, but the CSV export could not be generated.") from exc


def export_xlsx(result: dict, path: str | Path):
    path = Path(path)
    try:
        from openpyxl import Workbook
        wb = Workbook()
        ws = wb.active; ws.title = "01_Cover_Metadata"
        for row in [
            ("Development status", DEVELOPMENT_STATUS_WORDING),
            ("Module key", result.get("module_key")), ("Module version", result.get("module_version")),
            ("Configuration version", result.get("configuration_version")), ("Result hash", result.get("result_hash")),
            ("Run by", result.get("run_by")), ("Calculation timestamp", result.get("calculation_timestamp")),
        ]: ws.append(row)
        sheets = {
            "05_Metrics": result.get("metrics", []),
            "07_Warnings": result.get("warnings", []),
            "08_Calculation_Log": result.get("calculation_log", []),
            "09_Time_Series": result.get("time_series", []),
        }
        for name, rows in sheets.items():
            sh = wb.create_sheet(name)
            if rows:
                keys = sorted({k for r in rows if isinstance(r, dict) for k in r.keys()})
                sh.append(keys)
                for r in rows: sh.append([json.dumps(r.get(k), default=str) if isinstance(r.get(k), (dict, list)) else r.get(k) for k in keys])
        hashes = wb.create_sheet("12_Hashes_Runtime")
        hashes.append(["key", "value"])
        for k, v in (result.get("hashes") or {}).items(): hashes.append([k, v])
        wb.save(path)
        return path
    except Exception as exc:
        raise ExportError("The calculation result is saved, but the XLSX export could not be generated.") from exc


def export_docx(result: dict, path: str | Path):
    path = Path(path)
    try:
        from docx import Document
        doc = Document()
        doc.add_heading("Process Safety Monte Carlo Lab - Calculation Report", level=0)
        doc.add_paragraph(DEVELOPMENT_STATUS_WORDING)
        doc.add_heading("Run metadata", level=1)
        for key in ["module_key", "module_version", "configuration_version", "calculation_timestamp", "run_by", "result_hash"]:
            doc.add_paragraph(f"{key}: {result.get(key)}")
        doc.add_heading("Headline metrics", level=1)
        table = doc.add_table(rows=1, cols=4)
        for i, h in enumerate(["Metric", "Value", "Unit", "Status"]): table.rows[0].cells[i].text = h
        for m in result.get("metrics", []):
            cells = table.add_row().cells
            for i, value in enumerate([m.get("label", m.get("key")), m.get("value"), m.get("unit", ""), m.get("status", "")]): cells[i].text = str(value)
        doc.add_heading("Warnings and assumptions", level=1)
        for w in result.get("warnings", []): doc.add_paragraph(f"[{w.get('severity')}] {w.get('code')}: {w.get('message')}")
        for a in result.get("assumptions", []): doc.add_paragraph(str(a), style="List Bullet")
        doc.add_heading("Reproducibility", level=1)
        for k, v in (result.get("hashes") or {}).items(): doc.add_paragraph(f"{k}: {v}")
        doc.save(path)
        return path
    except Exception as exc:
        raise ExportError("The calculation result is saved, but the DOCX export could not be generated.") from exc


def export_pdf(result: dict, path: str | Path):
    path = Path(path)
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
        from reportlab.lib import colors
        from reportlab.lib.styles import getSampleStyleSheet
        styles = getSampleStyleSheet()
        story = [Paragraph("Process Safety Monte Carlo Lab - Calculation Report", styles["Title"]), Spacer(1, 10), Paragraph(DEVELOPMENT_STATUS_WORDING, styles["BodyText"]), Spacer(1, 12)]
        story.append(Paragraph("Headline metrics", styles["Heading2"]))
        data = [["Metric", "Value", "Unit"]] + [[m.get("label", m.get("key")), str(m.get("value")), m.get("unit", "")] for m in result.get("metrics", [])]
        tbl = Table(data, repeatRows=1); tbl.setStyle(TableStyle([("GRID", (0,0), (-1,-1), 0.25, colors.grey), ("BACKGROUND", (0,0), (-1,0), colors.lightgrey)])); story.append(tbl)
        story.append(Spacer(1, 12)); story.append(Paragraph("Warnings", styles["Heading2"]))
        for w in result.get("warnings", []): story.append(Paragraph(f"{w.get('code')}: {w.get('message')}", styles["BodyText"]))
        story.append(Spacer(1, 12)); story.append(Paragraph(f"Result hash: {result.get('result_hash')}", styles["BodyText"]))
        SimpleDocTemplate(str(path), pagesize=A4).build(story)
        return path
    except Exception as exc:
        raise ExportError("The calculation result is saved, but the PDF export could not be generated.") from exc
