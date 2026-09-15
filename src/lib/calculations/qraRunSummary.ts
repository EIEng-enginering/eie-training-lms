/**
 * Builds a bounded, data-minimized summary of a completed QRA run for the
 * Output Analyst (Integrated QRA programme, Phase 7 --
 * docs/consequence/INTEGRATED_QRA_PROGRAMME.md).
 *
 * SECURITY_AND_OPENAI_INTEGRATION.md section 2: "Send only the context
 * necessary for the specific AI task. Avoid transmitting an entire
 * project/document set when a narrower structured subset is enough."
 * A full QRA run's stored output includes every scenario row's full
 * population-impact breakdown, the complete numerical risk grid, and the
 * full frequency/audit trail -- real, valuable data, but far more than an
 * "automatic run summary" (AI_OUTPUT_ANALYST_SPEC.md section 4) needs.
 * This function extracts only the fields that spec section 4/11
 * actually ask an Output Analyst to explain (top scenarios, key metrics,
 * warnings/limitations, the peak-risk point's real attribution from
 * Phase 5's risk_point_breakdown), and nothing per-population-point or
 * per-grid-cell.
 *
 * Every value in the returned object is read directly from the run's
 * already-stored, already-computed output -- nothing here is invented or
 * recalculated, so anything the AI says about these numbers is grounded
 * in real, traceable stored data (AI_OUTPUT_ANALYST_SPEC.md section 19).
 */

type PlainRecord = Record<string, unknown>;

function asRecord(value: unknown): PlainRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as PlainRecord) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asStringArray(value: unknown): string[] {
  return asArray(value).map((entry) => String(entry));
}

const TOP_SCENARIO_FIELDS = [
  "scenario_name",
  "system_name",
  "physical_scenario_frequency_per_year",
  "weather_conditioned_frequency_per_year",
  "conditional_expected_fatalities",
  "pll_per_year",
  "dominant_mode",
  "dominant_radius_m",
] as const;

function pickFields(row: PlainRecord, fields: readonly string[]): PlainRecord {
  const picked: PlainRecord = {};
  for (const field of fields) {
    if (row[field] !== undefined) {
      picked[field] = row[field];
    }
  }
  return picked;
}

export function buildQraRunSummaryForAi(output: unknown, maxScenarios = 8): PlainRecord {
  const top = asRecord(output);
  const moduleResult = asRecord(top.module_result);
  const methodology = asRecord(moduleResult.methodology);
  const riskGrid = asRecord(moduleResult.risk_grid);
  const scenarioSummaries = asArray(moduleResult.scenario_summaries).map((row) => pickFields(asRecord(row), TOP_SCENARIO_FIELDS));
  const sourceBasis = asArray(moduleResult.source_basis).map((row) => {
    const record = asRecord(row);
    return { refCode: record.ref_code, title: record.title };
  });

  return {
    moduleKey: "qra",
    moduleVersion: top.module_version,
    methodology: {
      selectedStandard: methodology.selected_standard,
      authoritativeResultMode: methodology.authoritative_result_mode,
    },
    keyMetrics: asRecord(top.metrics),
    topLevelWarning: typeof top.warning === "string" ? top.warning : undefined,
    modelWarnings: asStringArray(moduleResult.warnings),
    limitations: asStringArray(moduleResult.limitations),
    sourceBasis,
    topScenarios: scenarioSummaries.slice(0, maxScenarios),
    scenarioCount: scenarioSummaries.length,
    riskGridSummary: {
      maxIndividualRiskPerYear: riskGrid.max_individual_risk_per_year,
      contourLevelsPerYear: riskGrid.contour_levels_per_year,
      coordinateSpace: riskGrid.coordinate_space,
      // Phase 5's real, traced peak-risk-point attribution -- ties the
      // Output Analyst directly to stored contribution data rather than
      // letting it guess why the peak risk point looks the way it does.
      peakRiskPointBreakdown: riskGrid.risk_point_breakdown_at_max_individual_risk,
    },
    fnCurvePointCount: asArray(moduleResult.fn_curve_rows).length,
    sensitivityRows: asArray(moduleResult.sensitivity_rows),
  };
}
