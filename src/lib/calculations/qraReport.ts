/**
 * QRA integrated report assembly (Integrated QRA programme, Phase 9 --
 * docs/consequence/INTEGRATED_QRA_PROGRAMME.md).
 *
 * `REPORTING_AND_EXPORT_SPEC.md` section 1 lists the content an "QRA
 * report" must contain. Every field this module assembles is read
 * directly from an already-completed run's stored, deterministic output
 * (or the case's own workflow-status record) -- nothing here is
 * calculated or invented. `REPORTING_AND_EXPORT_SPEC.md` section 5:
 * "Numerical tables/charts must come from deterministic stored results,
 * not AI-generated numbers" -- this module has no AI involvement at all.
 *
 * **Honest scope**: no map-figure image exists (Phase 5's deferral,
 * unchanged -- no map-rendering UI exists in this codebase yet), so
 * `riskContourSummary` carries the real numeric/tabular contour data
 * (levels, segment count, peak-risk attribution) rather than a rendered
 * map image. `modelVersionRegister` distinguishes versions actually
 * recorded on this run (QRA's own, from `module_version`) from versions
 * read from the static portal catalogue for sub-modules QRA calls
 * internally (gas-dispersion-screening, jet-fire-radiation, pool-fire-
 * thermal-radiation) -- per-run sub-module version capture does not
 * exist yet (see Phase 9's decision record) so labelling that
 * distinction honestly matters more than hiding it.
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

export type QraModelVersionEntry = {
  moduleKey: string;
  title: string;
  version: string;
  versionSource: "recordedThisRun" | "currentlyRegisteredCatalogueVersion" | "internalKernelNotSeparatelyVersioned";
  role: string;
  invoked: boolean;
};

export type QraReviewApproval = {
  workflowStatus: string;
  checkedBy: string;
  approvedBy: string;
  requiredSignoffFields: string[];
  finalIssueReady: boolean;
  blockingReasons: string[];
};

export type QraReport = {
  reportId: string;
  runId: string;
  generatedAt: string;
  reportStatus: "DRAFT" | "FINAL";
  reviewApproval: QraReviewApproval;
  projectFacilityBasis: PlainRecord;
  methodologyAndCriteria: PlainRecord;
  dataSources: Array<{ refCode: unknown; title: unknown }>;
  equipmentInventorySummary: { systemCount: number; materialCount: number; inventoryCount: number; partsCountRowCount: number };
  leakFrequencyBasis: { totalLeakFrequencyPerYear: unknown; holeTotals: unknown[]; equipmentTypeTotals: unknown[] };
  eventTreeBasis: { branchCount: number };
  weatherBasis: unknown[];
  populationReceptorBasis: unknown[];
  consequenceModelBasis: PlainRecord;
  vulnerabilityBasis: { method: string; note: string };
  individualRiskResults: { maxIndividualRiskPerYear: unknown; coordinateSpace: unknown; peakRiskPointBreakdown: unknown };
  riskContourSummary: { contourLevelsPerYear: unknown; contourSegmentCount: number; note: string };
  pllPerYear: unknown;
  fnCurve: unknown[];
  topRiskContributors: unknown[];
  sensitivityResults: unknown[];
  assumptions: string[];
  overrides: string[];
  warnings: string[];
  limitations: string[];
  modelVersionRegister: QraModelVersionEntry[];
};

const SUB_MODULE_CATALOGUE_VERSIONS: Record<string, { title: string; version: string }> = {
  "leak-frequency-parts-count": { title: "Leak Frequency from P&ID Parts Count", version: "v1.0.0" },
  "gas-dispersion-screening": { title: "Gas Dispersion Screening", version: "v1.0.3" },
  "jet-fire-radiation": { title: "Jet Fire Modelling", version: "v1.0.0" },
  "pool-fire-thermal-radiation": { title: "Pool Fire & Thermal Radiation", version: "1.0-screening" },
};

function buildModelVersionRegister(output: PlainRecord, moduleResult: PlainRecord): QraModelVersionEntry[] {
  const scenarioRows = asArray(moduleResult.scenario_rows).map((row) => asRecord(row));
  const invokedModes = new Set<string>();
  for (const row of scenarioRows) {
    for (const mode of Object.keys(asRecord(row.consequence_results))) {
      invokedModes.add(mode);
    }
  }

  const entries: QraModelVersionEntry[] = [
    {
      moduleKey: "qra",
      title: "Quantitative Risk Assessment",
      version: typeof output.module_version === "string" ? output.module_version : "unknown",
      versionSource: "recordedThisRun",
      role: "Top-level orchestrator: event-tree/frequency conditioning, risk grid, risk aggregation.",
      invoked: true,
    },
    {
      moduleKey: "leak-frequency-parts-count",
      ...SUB_MODULE_CATALOGUE_VERSIONS["leak-frequency-parts-count"],
      versionSource: "currentlyRegisteredCatalogueVersion",
      role: "Leak-frequency basis (parts-count foundation).",
      invoked: true,
    },
    {
      moduleKey: "gas-dispersion-screening",
      ...SUB_MODULE_CATALOGUE_VERSIONS["gas-dispersion-screening"],
      versionSource: "currentlyRegisteredCatalogueVersion",
      role: "Dispersion consequence mode.",
      invoked: invokedModes.has("dispersion"),
    },
    {
      moduleKey: "jet-fire-radiation",
      ...SUB_MODULE_CATALOGUE_VERSIONS["jet-fire-radiation"],
      versionSource: "currentlyRegisteredCatalogueVersion",
      role: "Jet fire consequence mode.",
      invoked: invokedModes.has("jet_fire"),
    },
    {
      moduleKey: "pool-fire-thermal-radiation",
      ...SUB_MODULE_CATALOGUE_VERSIONS["pool-fire-thermal-radiation"],
      versionSource: "currentlyRegisteredCatalogueVersion",
      role: "Pool fire consequence mode.",
      invoked: invokedModes.has("pool_fire"),
    },
    {
      moduleKey: "explosion-screening-kernel",
      title: "Integrated engineering overpressure kernel",
      version: "n/a",
      versionSource: "internalKernelNotSeparatelyVersioned",
      role: "Explosion consequence mode -- an internal QRA kernel, not a separately registered/versioned module (see the run's own warnings for this caveat).",
      invoked: invokedModes.has("explosion"),
    },
  ];
  return entries;
}

export function buildQraReport(args: { runId: string; output: unknown; caseWorkflowStatus: string }): QraReport {
  const output = asRecord(args.output);
  const moduleResult = asRecord(output.module_result);
  const projectSetup = asRecord(moduleResult.project_setup);
  const methodology = asRecord(moduleResult.methodology);
  const riskGrid = asRecord(moduleResult.risk_grid);
  const frequencyFoundation = asRecord(moduleResult.frequency_foundation);
  const metrics = asRecord(output.metrics);

  const checkedBy = typeof projectSetup.checked_by === "string" ? projectSetup.checked_by.trim() : "";
  const approvedBy = typeof projectSetup.approved_by === "string" ? projectSetup.approved_by.trim() : "";
  const requiredSignoffFields = asStringArray(asRecord(moduleResult.review_approval).required_signoff_fields_for_final_issue);
  const blockingReasons: string[] = [];
  if (!["Approved", "Issued"].includes(args.caseWorkflowStatus)) {
    blockingReasons.push(`Case workflow status is '${args.caseWorkflowStatus}', not Approved or Issued.`);
  }
  if (requiredSignoffFields.includes("checked_by") && !checkedBy) {
    blockingReasons.push("Project setup's 'Checked by' field is not filled in.");
  }
  if (requiredSignoffFields.includes("approved_by") && !approvedBy) {
    blockingReasons.push("Project setup's 'Approved by' field is not filled in.");
  }
  const finalIssueReady = blockingReasons.length === 0;

  const scenarioSummaries = asArray(moduleResult.scenario_summaries);

  return {
    reportId: `qra-report-${args.runId}`,
    runId: args.runId,
    generatedAt: new Date().toISOString(),
    reportStatus: finalIssueReady ? "FINAL" : "DRAFT",
    reviewApproval: {
      workflowStatus: args.caseWorkflowStatus,
      checkedBy,
      approvedBy,
      requiredSignoffFields,
      finalIssueReady,
      blockingReasons,
    },
    projectFacilityBasis: {
      projectId: projectSetup.project_id,
      facilityName: projectSetup.facility_name,
      facilityType: projectSetup.facility_type,
      region: projectSetup.region,
      jurisdiction: projectSetup.jurisdiction,
      studyPurpose: projectSetup.study_purpose,
      reportIntent: projectSetup.report_intent,
    },
    methodologyAndCriteria: {
      selectedStandard: methodology.selected_standard,
      authoritativeResultMode: methodology.authoritative_result_mode,
      qraLevel: projectSetup.qra_level,
      defaultFrequencyBasis: projectSetup.default_frequency_basis,
      sourceHierarchyNote: methodology.source_hierarchy_note,
    },
    dataSources: asArray(moduleResult.source_basis).map((row) => {
      const record = asRecord(row);
      return { refCode: record.ref_code, title: record.title };
    }),
    equipmentInventorySummary: {
      systemCount: asArray(moduleResult.systems).length,
      materialCount: asArray(moduleResult.materials).length,
      inventoryCount: asArray(moduleResult.inventories).length,
      partsCountRowCount: asArray(moduleResult.parts_count_rows).length,
    },
    leakFrequencyBasis: {
      totalLeakFrequencyPerYear: metrics.total_leak_frequency_per_year,
      holeTotals: asArray(frequencyFoundation.hole_totals),
      equipmentTypeTotals: asArray(frequencyFoundation.equipment_type_totals),
    },
    eventTreeBasis: { branchCount: asArray(moduleResult.event_tree_branches).length },
    weatherBasis: asArray(moduleResult.weather_sets),
    populationReceptorBasis: asArray(moduleResult.population_sets),
    consequenceModelBasis: asRecord(moduleResult.consequence_settings),
    vulnerabilityBasis: {
      method: "SCREENING_LEGACY",
      note: "Generic radius-based screening vulnerability (Integrated QRA programme Phase 4) -- hazard-specific thermal/blast/toxic probit models are NOT_IMPLEMENTED pending an approved correlation.",
    },
    individualRiskResults: {
      maxIndividualRiskPerYear: riskGrid.max_individual_risk_per_year,
      coordinateSpace: riskGrid.coordinate_space,
      peakRiskPointBreakdown: riskGrid.risk_point_breakdown_at_max_individual_risk,
    },
    riskContourSummary: {
      contourLevelsPerYear: riskGrid.contour_levels_per_year,
      contourSegmentCount: asArray(riskGrid.contour_segments).length,
      note: "No rendered map figure is produced yet (Integrated QRA programme Phase 5's geospatial subsystem covers numeric contour data, not a map UI/image export).",
    },
    pllPerYear: metrics.pll_per_year,
    fnCurve: asArray(moduleResult.fn_curve_rows),
    topRiskContributors: scenarioSummaries.slice(0, 10),
    sensitivityResults: asArray(moduleResult.sensitivity_rows),
    assumptions: asStringArray(moduleResult.notes_and_assumptions),
    // No override-tracking exists for QRA inputs today (Integrated QRA
    // programme Phase 6's decision record: QRAMaterial, like every QRA
    // entity, has no structured provenance/override record) -- reported
    // honestly as empty rather than fabricated.
    overrides: [],
    warnings: asStringArray(moduleResult.warnings),
    limitations: asStringArray(moduleResult.limitations),
    modelVersionRegister: buildModelVersionRegister(output, moduleResult),
  };
}
