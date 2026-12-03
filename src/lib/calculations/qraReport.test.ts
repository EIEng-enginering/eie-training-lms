import { describe, expect, it } from "vitest";
import { buildQraReport } from "./qraReport";

function realShapedOutput(overrides: { project_setup?: Record<string, unknown> } = {}) {
  return {
    module_version: "v1.2.0",
    metrics: { total_leak_frequency_per_year: 0.002, pll_per_year: 2.19e-7 },
    module_result: {
      project_setup: {
        project_id: "QRA-DEMO-001",
        facility_name: "Offshore Process Module A",
        facility_type: "offshore topsides",
        region: "North Sea",
        jurisdiction: "Generic / industry benchmark",
        study_purpose: "full_qra_screening",
        report_intent: "draft",
        qra_level: "Level 4",
        default_frequency_basis: "IOGP-434-01-2006-2015-demo",
        checked_by: "",
        approved_by: "",
        ...overrides.project_setup,
      },
      methodology: { selected_standard: "IOGP 434-01 + engineering XY risk screening", authoritative_result_mode: "deterministic_builtin", source_hierarchy_note: "note" },
      source_basis: [{ ref_code: "REF-IOGP-434-01", title: "IOGP Report 434-01" }],
      systems: [{ system_name: "Separator Train A" }],
      materials: [{ name: "Methane" }],
      inventories: [{ inventory_name: "Inv A" }],
      parts_count_rows: [{}, {}, {}, {}],
      event_tree_branches: [{}, {}, {}, {}, {}, {}, {}],
      weather_sets: [{ name: "Neutral baseline" }, { name: "Stable low wind" }],
      population_sets: [{ name: "Default", points: [{}, {}, {}, {}] }],
      consequence_settings: { enable_gas_dispersion: true, enable_jet_fire: true },
      frequency_foundation: { hole_totals: [{ hole: "10-50mm" }], equipment_type_totals: [{ type: "flange" }] },
      scenario_rows: [
        { scenario_name: "Immediate ignition jet fire", consequence_results: { jet_fire: { radius_m: 57.6 } } },
        { scenario_name: "Delayed ignition vapour cloud explosion", consequence_results: { explosion: { radius_m: 1291.5 }, dispersion: { radius_m: 100.0 } } },
      ],
      scenario_summaries: [
        { scenario_name: "Delayed ignition vapour cloud explosion", pll_per_year: 1.99e-7 },
        { scenario_name: "Immediate ignition jet fire", pll_per_year: 1.93e-8 },
      ],
      risk_grid: {
        max_individual_risk_per_year: 2.0767756872925964e-7,
        coordinate_space: { type: "LOCAL_XY" },
        risk_point_breakdown_at_max_individual_risk: { totalIndividualRiskPerYear: 2.08e-7 },
        contour_levels_per_year: [1e-7, 1e-6, 1e-5, 1e-4, 1e-3],
        contour_segments: [{ level: 1e-7 }, { level: 1e-7 }],
      },
      fn_curve_rows: [{ fatalities_n: 1 }, { fatalities_n: 2 }],
      sensitivity_rows: [{ factor: "Frequency source multiplier", case: "Low" }],
      notes_and_assumptions: ["Assumption 1", "Assumption 2"],
      warnings: ["Explosion screening uses an integrated engineering overpressure kernel in QRA v1."],
      limitations: ["Screening-level model, not a substitute for detailed CFD."],
      review_approval: { required_signoff_fields_for_final_issue: ["checked_by", "approved_by"] },
    },
  };
}

describe("buildQraReport", () => {
  it("assembles the project/facility basis and methodology from the real run shape", () => {
    const report = buildQraReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    expect(report.projectFacilityBasis.facilityName).toBe("Offshore Process Module A");
    expect(report.methodologyAndCriteria.selectedStandard).toBe("IOGP 434-01 + engineering XY risk screening");
  });

  it("marks the report DRAFT and lists blocking reasons when the case is not Approved/Issued", () => {
    const report = buildQraReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    expect(report.reportStatus).toBe("DRAFT");
    expect(report.reviewApproval.finalIssueReady).toBe(false);
    expect(report.reviewApproval.blockingReasons.join(" ")).toContain("Draft");
  });

  it("blocks final issue when the workflow status is Approved but checked_by/approved_by are empty", () => {
    const report = buildQraReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Approved" });
    expect(report.reviewApproval.finalIssueReady).toBe(false);
    expect(report.reviewApproval.blockingReasons.some((r) => r.includes("Checked by"))).toBe(true);
    expect(report.reviewApproval.blockingReasons.some((r) => r.includes("Approved by"))).toBe(true);
  });

  it("marks the report FINAL only when the workflow status is Approved/Issued AND signoff names are filled in", () => {
    const output = realShapedOutput({ project_setup: { checked_by: "A. Engineer", approved_by: "B. Manager" } });
    const report = buildQraReport({ runId: "24", output, caseWorkflowStatus: "Approved" });
    expect(report.reportStatus).toBe("FINAL");
    expect(report.reviewApproval.finalIssueReady).toBe(true);
    expect(report.reviewApproval.blockingReasons).toEqual([]);
  });

  it("copies key risk results including the Phase 5 peak-risk-point breakdown", () => {
    const report = buildQraReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    expect(report.individualRiskResults.maxIndividualRiskPerYear).toBe(2.0767756872925964e-7);
    expect(report.individualRiskResults.peakRiskPointBreakdown).toEqual({ totalIndividualRiskPerYear: 2.08e-7 });
    expect(report.pllPerYear).toBe(2.19e-7);
  });

  it("builds a model/version register recording QRA's own version and detecting which consequence modes were actually used", () => {
    const report = buildQraReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    const byKey = Object.fromEntries(report.modelVersionRegister.map((entry) => [entry.moduleKey, entry]));
    expect(byKey["qra"].version).toBe("v1.2.0");
    expect(byKey["qra"].versionSource).toBe("recordedThisRun");
    expect(byKey["jet-fire-radiation"].invoked).toBe(true);
    expect(byKey["gas-dispersion-screening"].invoked).toBe(true);
    expect(byKey["explosion-screening-kernel"].invoked).toBe(true);
    expect(byKey["explosion-screening-kernel"].versionSource).toBe("internalKernelNotSeparatelyVersioned");
    expect(byKey["pool-fire-thermal-radiation"].invoked).toBe(false);
  });

  it("carries warnings, limitations, assumptions and an honest empty overrides list", () => {
    const report = buildQraReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    expect(report.warnings).toEqual(["Explosion screening uses an integrated engineering overpressure kernel in QRA v1."]);
    expect(report.limitations).toEqual(["Screening-level model, not a substitute for detailed CFD."]);
    expect(report.assumptions).toEqual(["Assumption 1", "Assumption 2"]);
    expect(report.overrides).toEqual([]);
  });

  it("handles missing/malformed output gracefully rather than throwing", () => {
    expect(() => buildQraReport({ runId: "1", output: null, caseWorkflowStatus: "Draft" })).not.toThrow();
    expect(() => buildQraReport({ runId: "1", output: {}, caseWorkflowStatus: "Draft" })).not.toThrow();
    const report = buildQraReport({ runId: "1", output: {}, caseWorkflowStatus: "Draft" });
    expect(report.modelVersionRegister.length).toBeGreaterThan(0);
  });
});
