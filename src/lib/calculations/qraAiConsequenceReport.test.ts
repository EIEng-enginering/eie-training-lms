import { describe, expect, it } from "vitest";
import { buildQraAiConsequenceReport, renderQraAiConsequenceReportMarkdown } from "./qraAiConsequenceReport";

/**
 * Fixture shaped from a real QRA run's module_result (the same run used
 * throughout the Integrated QRA programme's own live verification, plus
 * the new ai_report_detail/source_term fields this package attaches),
 * not an invented shape -- confirmed against qra_module.py's real
 * scenario_row assembly and ai_report_detail.py's real output shape
 * before writing this fixture.
 */
function realShapedOutput() {
  return {
    module_version: "v1.0.3",
    module_result: {
      project_setup: { project_id: "QRA-DEMO-001", facility_name: "Offshore Process Module A" },
      methodology: { selected_standard: "IOGP 434-01 + engineering XY risk screening" },
      source_basis: [{ ref_code: "REF-IOGP-434-01", title: "IOGP Report 434-01" }],
      materials: [{ name: "Separator gas" }],
      systems: [{ system_name: "Separator Train A" }],
      inventories: [],
      weather_sets: [{ name: "Neutral baseline" }],
      population_sets: [{ name: "Default", points: [] }],
      event_tree_branches: [],
      scenario_definitions: [],
      notes_and_assumptions: ["Screening-level model."],
      method_lines: [],
      frequency_foundation: {},
      consequence_settings: { enable_jet_fire: true },
      warnings: ["Explosion screening uses an integrated engineering overpressure kernel in QRA v1."],
      limitations: ["Screening-level model, not a substitute for detailed CFD."],
      scenario_rows: [
        {
          scenario_name: "Immediate ignition jet fire",
          tree_name: "Flammable gas release",
          system_name: "Separator Train A",
          equipment_label: "6 inch manual valve",
          hole_size_class: "50–150 mm",
          source_location: { x_m: 0, y_m: 0 },
          leak_frequency_per_year: 0.00000728,
          event_tree_probability_product: 0.00425,
          weather_probability: 0.45,
          wind_direction_probability: 0.25,
          weather_multiplier: 0.1125,
          physical_scenario_frequency_per_year: 3.094e-8,
          weather_conditioned_frequency_per_year: 3.48075e-9,
          occupancy_factor: 0.35,
          frequency_ledger: { baseFrequencyPerYear: 0.00000728, outcomeFrequencyPerYear: 3.48075e-9 },
          branch_trace: [{ tree_name: "Flammable gas release", branch_group: "ignition_outcome", branch_name: "Immediate ignition", probability: 0.05 }],
          frequency_conditioning_trace: [],
          weather_case_name: "Neutral baseline",
          consequence_modes: ["jet_fire"],
          source_term: {
            schema_version: "qra-ai-consequence-detail.v3",
            kind: "source_term",
            deterministic: true,
            values: { mass_rate_kg_s: 22.66, released_mass_kg: 6500, release_height_m: 6 },
            source_model_detail: { module_key: "release-flow-rates", module_version: "v1.0.0" },
          },
          consequence_results: {
            jet_fire: {
              radius_m: 57.572018,
              threshold_kw_m2: 12.5,
              max_selected_radiation_kw_m2: 388.483882,
              ai_report_detail: {
                schema_version: "qra-ai-consequence-detail.v3",
                kind: "jet_fire",
                deterministic: true,
                headline: { radius_m: 57.572018, max_selected_radiation_kw_m2: 388.483882 },
                module_identity: { module_key: "jet-fire-radiation", module_version: "v1.0.0" },
                flame_results: { flame_length_m: 18.2 },
                threshold_results: [{ threshold_kw_m2: 12.5, source_radius_m: 57.572018 }],
                visualisation: { flame_geometry: { flame_length_m: 18.2 } },
                engine_envelope: {},
              },
            },
          },
          population_impacts: [],
          warnings: [],
        },
      ],
    },
  };
}

describe("buildQraAiConsequenceReport", () => {
  it("assembles project/methodology/source data from the real run shape", () => {
    const report = buildQraAiConsequenceReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    expect(report.packageType).toBe("EIE_QRA_AI_CONSEQUENCE_REPORT_PACKAGE");
    expect(report.runId).toBe("24");
    expect(report.project).toEqual({ project_id: "QRA-DEMO-001", facility_name: "Offshore Process Module A" });
    expect(report.modelVersion).toBe("v1.0.3");
  });

  it("builds one scenario record per real scenario row, with a stable scenario-N id", () => {
    const report = buildQraAiConsequenceReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    expect(report.scenarios).toHaveLength(1);
    expect(report.scenarios[0].scenarioId).toBe("scenario-1");
    expect(report.scenarios[0].scenarioName).toBe("Immediate ignition jet fire");
  });

  it("marks a scenario's jet-fire model as detailed when ai_report_detail is present", () => {
    const report = buildQraAiConsequenceReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    const model = report.scenarios[0].consequenceModels[0];
    expect(model.consequenceMode).toBe("jet_fire");
    expect(model.detailAvailable).toBe(true);
    expect(model.deterministicDetail).not.toBeNull();
    expect(model.limitations).toEqual([]);
  });

  it("marks a legacy run's model (no ai_report_detail) as headline-only with a re-run limitation", () => {
    const output = realShapedOutput();
    delete (output.module_result.scenario_rows[0].consequence_results.jet_fire as { ai_report_detail?: unknown }).ai_report_detail;
    const report = buildQraAiConsequenceReport({ runId: "24", output, caseWorkflowStatus: "Draft" });
    const model = report.scenarios[0].consequenceModels[0];
    expect(model.detailAvailable).toBe(false);
    expect(model.deterministicDetail).toBeNull();
    expect(model.limitations.length).toBeGreaterThan(0);
  });

  it("generates real technical figure specs for a jet-fire scenario", () => {
    const report = buildQraAiConsequenceReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    expect(report.figureRegister.length).toBeGreaterThan(0);
    expect(report.figureRegister.some((figure) => figure.consequenceMode === "jet_fire")).toBe(true);
    expect(report.scenarios[0].imagePrompts.length).toBeGreaterThan(0);
  });

  it("uses the real source_term retention when present, not the legacy fallback", () => {
    const report = buildQraAiConsequenceReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    expect(report.scenarios[0].sourceTerm.kind).toBe("source_term");
  });

  it("reports data completeness accurately", () => {
    const report = buildQraAiConsequenceReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    expect(report.dataCompleteness.scenarioCount).toBe(1);
    expect(report.dataCompleteness.consequenceCalculationCount).toBe(1);
    expect(report.dataCompleteness.detailedCalculationCount).toBe(1);
    expect(report.dataCompleteness.legacyHeadlineOnlyCount).toBe(0);
    expect(report.dataCompleteness.consequenceModesPresent).toEqual(["jet_fire"]);
  });

  it("carries explicit authoritative/never-invent instructions for the receiving AI", () => {
    const report = buildQraAiConsequenceReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    expect(report.reportWriterInstructions.authoritativeRules.join(" ")).toContain("Never invent");
  });
});

describe("renderQraAiConsequenceReportMarkdown", () => {
  it("produces real Markdown containing the run id, scenario name and figure title", () => {
    const report = buildQraAiConsequenceReport({ runId: "24", output: realShapedOutput(), caseWorkflowStatus: "Draft" });
    const markdown = renderQraAiConsequenceReportMarkdown(report);
    expect(markdown).toContain("Run ID:** 24");
    expect(markdown).toContain("Immediate ignition jet fire");
    expect(markdown).toContain("Jet Fire Thermal Radiation");
  });

  it("never throws on a legacy run with no ai_report_detail anywhere", () => {
    const output = realShapedOutput();
    delete (output.module_result.scenario_rows[0].consequence_results.jet_fire as { ai_report_detail?: unknown }).ai_report_detail;
    const report = buildQraAiConsequenceReport({ runId: "24", output, caseWorkflowStatus: "Draft" });
    expect(() => renderQraAiConsequenceReportMarkdown(report)).not.toThrow();
  });
});
