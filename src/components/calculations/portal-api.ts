import type { CaseRecord } from "./types";

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(status: number, detail: unknown) {
    super(typeof detail === "string" ? detail : "Request failed.");
    this.status = status;
    this.detail = detail;
  }
}

export type CaseExportSummary = {
  id: number;
  runId: number | null;
  exportType: string;
  fileName: string;
  note?: string | null;
  createdAt: string;
};

export type CaseExportFormat = "json" | "csv" | "pdf" | "xlsx" | "docx" | "geojson";

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as T | { error?: string } | null;
  if (!response.ok) {
    const message = body && typeof body === "object" && "error" in body ? body.error : "Request failed.";
    throw new ApiError(response.status, message);
  }
  return body as T;
}

function safeDownloadName(name: string) {
  return name.replace(/[/\\?%*:|"<>]+/g, "_");
}

async function downloadResponse(response: Response, fileName: string) {
  if (!response.ok) {
    throw new ApiError(response.status, "Export was not found.");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeDownloadName(fileName);
  link.click();
  URL.revokeObjectURL(url);
}

export const api = {
  async getCase<T = CaseRecord>(caseId: number | string): Promise<T> {
    const response = await fetch(`/api/calculations/cases/${caseId}`, { cache: "no-store" });
    const body = await readJson<{ case: T }>(response);
    return body.case;
  },

  async attachCaseFile(caseId: number | string, formData: FormData): Promise<{ uploadId: number }> {
    const response = await fetch(`/api/calculations/cases/${caseId}/uploads`, {
      method: "POST",
      body: formData,
    });
    const body = await readJson<{ upload: { uploadId: number } }>(response);
    return body.upload;
  },

  async getCaseExports(caseId: number | string): Promise<CaseExportSummary[]> {
    const response = await fetch(`/api/calculations/cases/${caseId}`, { cache: "no-store" });
    const body = await readJson<{ case: { exports?: CaseExportSummary[] } }>(response);
    return body.case.exports ?? [];
  },

  async downloadCaseExport(caseId: number | string, format: CaseExportFormat, fallbackName?: string): Promise<void> {
    const exports = await this.getCaseExports(caseId);
    const exportRecord = exports.find((item) => item.exportType.toLowerCase() === format);
    if (!exportRecord) {
      throw new ApiError(404, `${format.toUpperCase()} export is not available for this saved result.`);
    }
    const response = await fetch(`/api/calculations/exports/${exportRecord.id}`, { cache: "no-store" });
    await downloadResponse(response, fallbackName ?? exportRecord.fileName);
  },

  /**
   * Integrated QRA report (Integrated QRA programme, Phase 9 --
   * docs/consequence/INTEGRATED_QRA_PROGRAMME.md). Assembles an
   * already-completed run's stored, deterministic output into a
   * structured report -- never recalculates anything.
   */
  async getQraReport(runId: number | string): Promise<Record<string, unknown>> {
    const response = await fetch(`/api/calculations/qra/report/${runId}`, { cache: "no-store" });
    return readJson(response);
  },

  /**
   * QRA Output Analyst (Integrated QRA programme, Phase 7 --
   * docs/consequence/INTEGRATED_QRA_PROGRAMME.md). The AI never
   * recomputes the run; this only requests a grounded, advisory
   * interpretation of its already-stored deterministic output.
   */
  async interpretQraRun(runId: number | string): Promise<{
    narrative: string;
    mostImportantResult: string;
    principalResultDrivers: string[];
    majorAssumptions: string[];
    noteworthyAnomalies: string[];
    limitations: string[];
    suggestedNextChecks: string[];
    advisoryOnly: true;
  }> {
    const response = await fetch("/api/calculations/qra/ai/run-interpretation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runId }),
    });
    return readJson(response);
  },

  async askModuleQuestion(question: string): Promise<{ answer: string; sourceType: "local-placeholder" }> {
    return {
      answer:
        question.trim()
          ? "This local training-site placeholder does not query the old portal. Use the saved result tables and reference notes on this page for now."
          : "Enter a question to compare against the saved result tables and reference notes.",
      sourceType: "local-placeholder",
    };
  },
};
