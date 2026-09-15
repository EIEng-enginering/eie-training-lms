import { describe, expect, it } from "vitest";
import { buildQraRunSummaryForAi } from "./qraRunSummary";

function realShapedOutput() {
  return {
    module_version: "1.0.0",
    warning: "Deterministic preliminary QRA workflow.",
    metrics: { max_individual_risk_per_year: 2.08e-7, pll_per_year: 1.2e-8, scenario_count: 32 },
    recommendations: { top_scenarios: [{ scenario_name: "A" }] },
    module_result: {
      methodology: { selected_standard: "IOGP-434", authoritative_result_mode: "deterministic" },
      warnings: ["Explosion screening uses an integrated engineering overpressure kernel in QRA v1."],
      limitations: ["Screening-level model, not a substitute for detailed CFD."],
      source_basis: [{ ref_code: "REF-IOGP-434-01", title: "IOGP Report 434-01" }, { ref_code: "REF-HSE-FRED" }],
      scenario_summaries: Array.from({ length: 12 }, (_, i) => ({
        scenario_name: `Scenario ${i}`,
        system_name: "Separator Train A",
        physical_scenario_frequency_per_year: 1e-6,
        weather_conditioned_frequency_per_year: 1e-7,
        conditional_expected_fatalities: 0.1,
        pll_per_year: 1e-8,
        dominant_mode: "jet_fire",
        dominant_radius_m: 50,
        // A field an "automatic run summary" should never need -- proves
        // pickFields() only copies the allowlisted fields, not everything.
        population_impacts: [{ point_name: "Control room", vulnerability: 0.5 }],
      })),
      risk_grid: {
        max_individual_risk_per_year: 2.08e-7,
        contour_levels_per_year: [1e-7, 1e-6, 1e-5, 1e-4, 1e-3],
        coordinate_space: { type: "LOCAL_XY" },
        risk_point_breakdown_at_max_individual_risk: { totalIndividualRiskPerYear: 2.08e-7, hazardContributions: [] },
        // A field an "automatic run summary" should never need.
        individual_risk_grid_per_year: [[0, 0], [0, 0]],
      },
      fn_curve_rows: [{ fatalities_n: 1 }, { fatalities_n: 2 }],
      sensitivity_rows: [{ factor: "Frequency source multiplier", case: "Low" }],
    },
  };
}

describe("buildQraRunSummaryForAi", () => {
  it("extracts key metrics, warning and methodology from the real run shape", () => {
    const summary = buildQraRunSummaryForAi(realShapedOutput());
    expect(summary.moduleKey).toBe("qra");
    expect(summary.moduleVersion).toBe("1.0.0");
    expect(summary.topLevelWarning).toBe("Deterministic preliminary QRA workflow.");
    expect(summary.keyMetrics).toEqual({ max_individual_risk_per_year: 2.08e-7, pll_per_year: 1.2e-8, scenario_count: 32 });
    expect(summary.methodology).toEqual({ selectedStandard: "IOGP-434", authoritativeResultMode: "deterministic" });
  });

  it("bounds the number of scenarios included, defaulting to 8", () => {
    const summary = buildQraRunSummaryForAi(realShapedOutput()) as { topScenarios: unknown[]; scenarioCount: number };
    expect(summary.topScenarios).toHaveLength(8);
    expect(summary.scenarioCount).toBe(12);
  });

  it("respects a custom scenario limit", () => {
    const summary = buildQraRunSummaryForAi(realShapedOutput(), 3) as { topScenarios: unknown[] };
    expect(summary.topScenarios).toHaveLength(3);
  });

  it("never includes per-population-point or per-grid-cell data (data minimization)", () => {
    const summary = JSON.stringify(buildQraRunSummaryForAi(realShapedOutput()));
    expect(summary).not.toContain("population_impacts");
    expect(summary).not.toContain("individual_risk_grid_per_year");
    expect(summary).not.toContain("Control room");
  });

  it("includes the Phase 5 peak-risk-point breakdown for real grounding", () => {
    const summary = buildQraRunSummaryForAi(realShapedOutput()) as { riskGridSummary: { peakRiskPointBreakdown: unknown } };
    expect(summary.riskGridSummary.peakRiskPointBreakdown).toEqual({ totalIndividualRiskPerYear: 2.08e-7, hazardContributions: [] });
  });

  it("copies warnings, limitations and source basis", () => {
    const summary = buildQraRunSummaryForAi(realShapedOutput()) as { modelWarnings: string[]; limitations: string[]; sourceBasis: unknown[] };
    expect(summary.modelWarnings).toEqual(["Explosion screening uses an integrated engineering overpressure kernel in QRA v1."]);
    expect(summary.limitations).toEqual(["Screening-level model, not a substitute for detailed CFD."]);
    expect(summary.sourceBasis).toEqual([{ refCode: "REF-IOGP-434-01", title: "IOGP Report 434-01" }, { refCode: "REF-HSE-FRED", title: undefined }]);
  });

  it("handles missing/malformed output gracefully rather than throwing", () => {
    expect(() => buildQraRunSummaryForAi(null)).not.toThrow();
    expect(() => buildQraRunSummaryForAi(undefined)).not.toThrow();
    expect(() => buildQraRunSummaryForAi({})).not.toThrow();
    expect(() => buildQraRunSummaryForAi("not an object")).not.toThrow();
    const summary = buildQraRunSummaryForAi({}) as { topScenarios: unknown[]; scenarioCount: number };
    expect(summary.topScenarios).toEqual([]);
    expect(summary.scenarioCount).toBe(0);
  });
});
