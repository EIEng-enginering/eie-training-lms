import { useMemo, useState } from 'react'

import { api } from './portal-api'
import { QRARiskContourPlot } from './QRARiskContourPlot'
import { QRAAiConsequenceReportExportPanel } from './QRAAiConsequenceReportExportPanel'
import type { CaseRecord } from './types'
import { EmptyState, InfoBanner, MetricCard, Panel, StatusPill } from './ui'

type QRATab =
  | 'summary'
  | 'inputs'
  | 'source'
  | 'frequency'
  | 'eventTree'
  | 'consequence'
  | 'contours'
  | 'fnCurve'
  | 'ranking'
  | 'uncertainty'
  | 'aiJobs'
  | 'review'
  | 'exports'

type TableRow = Record<string, unknown>

type QRAModuleResult = {
  ai_jobs?: TableRow[]
  ai_settings?: TableRow
  audit_trail?: TableRow
  consequence_settings?: TableRow
  event_tree_branches?: TableRow[]
  fn_input_rows?: TableRow[]
  fn_curve_rows?: TableRow[]
  frequency_foundation?: TableRow
  inventories?: TableRow[]
  limitations?: string[]
  materials?: TableRow[]
  method_lines?: string[]
  methodology?: TableRow
  monte_carlo?: TableRow
  monte_carlo_settings?: TableRow
  notes_and_assumptions?: string[]
  parts_count_rows?: TableRow[]
  population_sets?: TableRow[]
  project_setup?: TableRow
  review_approval?: TableRow
  risk_grid?: TableRow
  scenario_definitions?: TableRow[]
  scenario_rows?: TableRow[]
  scenario_summaries?: TableRow[]
  selected_references?: string[]
  sensitivity_rows?: TableRow[]
  source_basis?: TableRow[]
  summary_cards?: TableRow[]
  systems?: TableRow[]
  warnings?: string[]
  weather_sets?: TableRow[]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function formatValue(value: unknown): string {
  if (typeof value === 'number') {
    return value.toLocaleString(undefined, { maximumFractionDigits: 8 })
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (value === null || value === undefined || value === '') {
    return 'Not available'
  }
  if (Array.isArray(value)) {
    return value.map((entry) => formatValue(entry)).join(', ')
  }
  if (typeof value === 'object') {
    return JSON.stringify(value)
  }
  return String(value)
}

function prettyLabel(value: string) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}

function deriveColumns(rows: TableRow[], preferred: string[]) {
  const available = new Set<string>()
  for (const row of rows.slice(0, 10)) {
    Object.keys(row).forEach((key) => available.add(key))
  }
  const ordered = preferred.filter((column) => available.has(column))
  for (const column of available) {
    if (!ordered.includes(column)) {
      ordered.push(column)
    }
  }
  return ordered
}

function ResultTabButton({
  id,
  label,
  selected,
  onClick,
}: {
  id: QRATab
  label: string
  selected: QRATab
  onClick: (next: QRATab) => void
}) {
  return (
    <button className={`result-tab ${selected === id ? 'is-active' : ''}`.trim()} type="button" onClick={() => onClick(id)}>
      {label}
    </button>
  )
}

function TableCard({
  title,
  description,
  rows,
  preferredColumns,
}: {
  title: string
  description?: string
  rows: TableRow[]
  preferredColumns: string[]
}) {
  if (!rows.length) {
    return (
      <Panel title={title} description={description}>
        <InfoBanner>No saved rows are available for this section in the current result snapshot.</InfoBanner>
      </Panel>
    )
  }

  const columns = deriveColumns(rows, preferredColumns)
  return (
    <Panel title={title} description={description}>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column}>{prettyLabel(column)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${title}-${index}`}>
                {columns.map((column) => (
                  <td key={column}>{formatValue(row[column])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function ObjectCard({
  title,
  description,
  value,
}: {
  title: string
  description?: string
  value: Record<string, unknown> | null
}) {
  const entries = value ? Object.entries(value) : []
  if (!entries.length) {
    return (
      <Panel title={title} description={description}>
        <InfoBanner>No saved values are available for this section in the result snapshot.</InfoBanner>
      </Panel>
    )
  }
  return (
    <Panel title={title} description={description}>
      <div className="detail-list">
        {entries.map(([key, entry]) => (
          <div key={key}>
            <strong>{prettyLabel(key)}</strong>
            <span>{formatValue(entry)}</span>
          </div>
        ))}
      </div>
    </Panel>
  )
}

function StringListCard({
  title,
  description,
  values,
}: {
  title: string
  description?: string
  values: string[]
}) {
  if (!values.length) {
    return (
      <Panel title={title} description={description}>
        <InfoBanner>No saved items are available for this section.</InfoBanner>
      </Panel>
    )
  }
  return (
    <Panel title={title} description={description}>
      <div className="list-stack">
        {values.map((value, index) => (
          <div key={`${title}-${index}`} className="list-row">
            <div>
              <strong>{`${title} ${index + 1}`}</strong>
              <span>{value}</span>
            </div>
          </div>
        ))}
      </div>
    </Panel>
  )
}

export function QRAResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  const [selectedTab, setSelectedTab] = useState<QRATab>('summary')

  // Integrated QRA programme, Phase 7 (docs/consequence/INTEGRATED_QRA_PROGRAMME.md):
  // QRA Output Analyst review state. Kept entirely separate from the
  // deterministic result above -- the AI narrative is advisory only and
  // never merges with or overwrites any calculated value.
  const [interpretation, setInterpretation] = useState<Awaited<ReturnType<typeof api.interpretQraRun>> | null>(null)
  const [interpretationBusy, setInterpretationBusy] = useState(false)
  const [interpretationError, setInterpretationError] = useState<string | null>(null)

  // Integrated QRA programme, Phase 9 (docs/consequence/INTEGRATED_QRA_PROGRAMME.md):
  // integrated QRA report state. Purely a read/display of an already-
  // assembled report from the server; nothing here is calculated
  // client-side.
  const [report, setReport] = useState<Record<string, unknown> | null>(null)
  const [reportBusy, setReportBusy] = useState(false)
  const [reportError, setReportError] = useState<string | null>(null)

  async function loadQraReport() {
    if (!caseRecord.result) return
    setReportBusy(true)
    setReportError(null)
    try {
      const result = await api.getQraReport(caseRecord.result.id)
      setReport(result)
    } catch (error) {
      setReportError(error instanceof Error ? error.message : 'Could not generate the QRA report.')
    } finally {
      setReportBusy(false)
    }
  }

  function downloadQraReport() {
    if (!report) return
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${caseRecord.title || 'qra-report'}.report.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  async function askAiAnalyst() {
    if (!caseRecord.result) return
    setInterpretationBusy(true)
    setInterpretationError(null)
    try {
      const result = await api.interpretQraRun(caseRecord.result.id)
      setInterpretation(result)
    } catch (error) {
      setInterpretationError(error instanceof Error ? error.message : 'Could not reach the AI interpretation assistant.')
    } finally {
      setInterpretationBusy(false)
    }
  }

  const moduleResult = useMemo(() => {
    if (!caseRecord.result) {
      return null
    }
    return (asRecord(caseRecord.result.summary.module_result) as QRAModuleResult | null) ?? null
  }, [caseRecord.result])

  if (!caseRecord.result || !moduleResult) {
    return (
      <EmptyState
        title="No QRA result snapshot"
        description="Save the case inputs and run the calculation to populate the deterministic QRA results, source traceability, and export-ready outputs."
      />
    )
  }

  const summaryCards = (asArray(moduleResult.summary_cards) as TableRow[])
  const warnings = asArray(moduleResult.warnings).map((value) => String(value))
  const limitations = asArray(moduleResult.limitations).map((value) => String(value))
  const methodLines = asArray(moduleResult.method_lines).map((value) => String(value))
  const notes = asArray(moduleResult.notes_and_assumptions).map((value) => String(value))
  const sourceBasis = asArray(moduleResult.source_basis) as TableRow[]
  const selectedReferences = (moduleResult.selected_references ?? []).map((value) => String(value))
  const frequencyFoundation = asRecord(moduleResult.frequency_foundation) ?? {}
  const frequencyRows = asArray(frequencyFoundation.row_results) as TableRow[]
  const frequencyTraceRows = asArray(frequencyFoundation.trace_rows) as TableRow[]
  const holeTotals = asArray(frequencyFoundation.hole_totals) as TableRow[]
  const typeTotals = asArray(frequencyFoundation.equipment_type_totals) as TableRow[]
  const systemTotals = asArray(frequencyFoundation.system_totals) as TableRow[]
  const scenarioRows = asArray(moduleResult.scenario_rows) as TableRow[]
  const scenarioSummaries = asArray(moduleResult.scenario_summaries) as TableRow[]
  const contourSegments = asArray(asRecord(moduleResult.risk_grid)?.contour_segments) as TableRow[]
  const fnInputRows = asArray(moduleResult.fn_input_rows) as TableRow[]
  const fnCurveRows = asArray(moduleResult.fn_curve_rows) as TableRow[]
  const sensitivityRows = asArray(moduleResult.sensitivity_rows) as TableRow[]
  const aiJobs = asArray(moduleResult.ai_jobs) as TableRow[]
  const riskGrid = asRecord(moduleResult.risk_grid)
  const monteCarlo = asRecord(moduleResult.monte_carlo)
  const reviewApproval = asRecord(moduleResult.review_approval)
  const auditTrail = asRecord(moduleResult.audit_trail)
  const materials = asArray(moduleResult.materials) as TableRow[]
  const systems = asArray(moduleResult.systems) as TableRow[]
  const inventories = asArray(moduleResult.inventories) as TableRow[]
  const partsCountRows = asArray(moduleResult.parts_count_rows) as TableRow[]
  const eventTreeBranches = asArray(moduleResult.event_tree_branches) as TableRow[]
  const scenarioDefinitions = asArray(moduleResult.scenario_definitions) as TableRow[]
  const weatherSets = asArray(moduleResult.weather_sets) as TableRow[]
  const populationSets = asArray(moduleResult.population_sets) as TableRow[]
  const maxRisk = asRecord(caseRecord.result.summary.metrics)

  return (
    <div className="stack">
      <div className="button-row result-tab-row">
        <ResultTabButton id="summary" label="Summary" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="inputs" label="Inputs Used" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="source" label="Source Basis" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="frequency" label="Frequency Results" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="eventTree" label="Event Trees" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="consequence" label="Consequence Results" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="contours" label="Risk Contours" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="fnCurve" label="F-N Curve" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="ranking" label="Scenario Ranking" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="uncertainty" label="Sensitivity / Monte Carlo" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="aiJobs" label="AI Jobs" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="review" label="Review / Approval" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="exports" label="Export Data" selected={selectedTab} onClick={setSelectedTab} />
      </div>

      {selectedTab === 'summary' ? (
        <div className="stack">
          <InfoBanner tone="warning">
            This QRA result is an auditable engineering screening workflow. It is not a substitute for validated CFD, regulator-specific final QRA software, or reviewer-approved final design documentation.
          </InfoBanner>
          <div className="metric-grid">
            {summaryCards.map((card, index) => {
              const row = asRecord(card)
              return (
                <MetricCard
                  key={`summary-card-${index}`}
                  label={
                    row?.unit && String(row.unit).trim()
                      ? `${String(row?.label ?? `Metric ${index + 1}`)} (${String(row.unit)})`
                      : String(row?.label ?? `Metric ${index + 1}`)
                  }
                  value={formatValue(row?.value)}
                />
              )
            })}
          </div>
          <div className="two-column">
            <ObjectCard title="Project Setup" description="Saved QRA scope and engineering-grid basis." value={asRecord(moduleResult.project_setup)} />
            <ObjectCard title="Methodology" description="Authoritative method selection and AI-mode basis." value={asRecord(moduleResult.methodology)} />
          </div>
          <div className="two-column">
            <ObjectCard title="Risk Grid Summary" description="Maximum individual risk and contour metadata from the engineering XY grid." value={riskGrid} />
            <ObjectCard title="Metric Snapshot" description="Top-level saved metrics from the case result." value={maxRisk} />
          </div>
          <StringListCard title="Warnings" description="Visible warning list carried into reports and exports." values={warnings} />

          <Panel
            title="AI-assisted interpretation"
            description="Advisory only -- grounded in this run's own stored results. Never a substitute for, or a replacement of, the deterministic result above."
          >
            <button className="secondary-button" type="button" disabled={interpretationBusy} onClick={() => void askAiAnalyst()}>
              {interpretationBusy ? 'Thinking...' : interpretation ? 'Ask again' : 'Ask AI analyst'}
            </button>
            {interpretationError ? <InfoBanner tone="warning">{interpretationError}</InfoBanner> : null}
            {interpretation ? (
              <div className="stack">
                <InfoBanner>{interpretation.narrative}</InfoBanner>
                <p>
                  <strong>Most important result:</strong> {interpretation.mostImportantResult}
                </p>
                <StringListCard title="Principal result drivers" values={interpretation.principalResultDrivers} />
                <StringListCard title="Major assumptions" values={interpretation.majorAssumptions} />
                <StringListCard title="Noteworthy anomalies" values={interpretation.noteworthyAnomalies} />
                <StringListCard title="Limitations" values={interpretation.limitations} />
                <StringListCard title="Suggested next engineering checks" values={interpretation.suggestedNextChecks} />
              </div>
            ) : null}
          </Panel>
        </div>
      ) : null}

      {selectedTab === 'inputs' ? (
        <div className="stack">
          <InfoBanner>
            These are the exact saved inputs used to generate this QRA run, including methodology choices, source basis, parts-count data, event trees, and consequence settings.
          </InfoBanner>
          <div className="two-column">
            <ObjectCard title="Project Setup" description="Administrative scope and engineering-grid settings." value={asRecord(moduleResult.project_setup)} />
            <ObjectCard title="Methodology" description="Selected methodology, source hierarchy, and AI mode." value={asRecord(moduleResult.methodology)} />
          </div>
          <TableCard title="Materials" description="Representative hazardous materials used in the run." rows={materials} preferredColumns={['name', 'representative_substance', 'phase', 'hazard_class', 'lower_heating_value_mj_kg', 'flammable_endpoint_ppm', 'notes']} />
          <TableCard title="Systems / Segments" description="Systems and release origins carried into the risk grid." rows={systems} preferredColumns={['system_name', 'pid_number', 'fluid', 'phase', 'segment_kind', 'selected_basis', 'source_x_m', 'source_y_m', 'release_height_m']} />
          <TableCard title="Inventories" description="Inventories used to estimate source terms." rows={inventories} preferredColumns={['inventory_name', 'system_name', 'material_name', 'operating_pressure_barg', 'operating_temperature_c', 'inventory_kg', 'release_height_m', 'release_duration_s']} />
          <TableCard title="Parts-count input" description="Base frequency rows passed through the shared leak-frequency engine." rows={partsCountRows} preferredColumns={['system_name', 'tag_number', 'user_equipment_label', 'canonical_equipment_type', 'count', 'length_m', 'nominal_diameter_mm', 'largest_connection_mm', 'source_basis']} />
          <TableCard title="Event-tree branches" description="Explicit branch definitions used by the event-tree layer." rows={eventTreeBranches} preferredColumns={['tree_name', 'hazard_family', 'branch_group', 'branch_name', 'probability', 'source_ref', 'notes']} />
          <TableCard title="Scenario definitions" description="Saved scenario selections carried into consequence and risk calculations." rows={scenarioDefinitions} preferredColumns={['scenario_name', 'tree_name', 'material_name', 'inventory_name', 'applies_to_system', 'applies_to_hole_size_classes', 'selected_branch_names', 'consequence_modes', 'occupancy_factor', 'weather_case_name']} />
          <div className="two-column">
            <TableCard title="Weather sets" description="Weather and probability basis used for screening and weighting." rows={weatherSets} preferredColumns={['name', 'probability', 'stability_class', 'wind_speed_m_s', 'wind_direction_sector', 'notes']} />
            <TableCard title="Population sets" description="Population group definitions used for expected-fatality and risk calculations." rows={populationSets} preferredColumns={['name', 'points']} />
          </div>
          <div className="two-column">
            <ObjectCard title="Consequence settings" description="Enabled screening engines and threshold settings." value={asRecord(moduleResult.consequence_settings)} />
            <ObjectCard title="Monte Carlo settings" description="Stored uncertainty settings and reproducibility seed." value={asRecord(moduleResult.monte_carlo_settings)} />
          </div>
          <ObjectCard title="AI settings" description="AI assistance and internet-mode controls stored with the case." value={asRecord(moduleResult.ai_settings)} />
          <StringListCard title="Assumption" description="Saved assumptions carried into the report and audit object." values={notes} />
        </div>
      ) : null}

      {selectedTab === 'source' ? (
        <div className="stack">
          <div className="chip-row">
            {selectedReferences.map((referenceCode) => (
              <span key={referenceCode} className="chip">
                {referenceCode}
              </span>
            ))}
          </div>
          <TableCard title="Selected source basis" description="Reference metadata included in the saved QRA result snapshot." rows={sourceBasis} preferredColumns={['ref_code', 'title', 'publisher', 'publication_date', 'source_type', 'calculation_approved', 'source_filename', 'applicability_notes']} />
          <ObjectCard title="Audit Trail Source Summary" description="Machine-readable audit trail with source records used." value={asRecord(auditTrail?.methodology)} />
        </div>
      ) : null}

      {selectedTab === 'frequency' ? (
        <div className="stack">
          <TableCard title="Hole-size totals" description="Leak-frequency totals by hole-size class." rows={holeTotals} preferredColumns={['hole_size_class', 'frequency_per_year']} />
          <TableCard title="Equipment-type totals" description="Leak-frequency totals by canonical equipment type." rows={typeTotals} preferredColumns={['equipment_type', 'frequency_per_year']} />
          <TableCard title="System totals" description="Leak-frequency totals by system or segment." rows={systemTotals} preferredColumns={['system_name', 'frequency_per_year']} />
          <TableCard title="Detailed frequency rows" description="Row-by-row deterministic foundation before event-tree multiplication." rows={frequencyRows} preferredColumns={['system_name', 'equipment_label', 'hole_size_label', 'representative_hole_mm', 'source_frequency_value', 'source_frequency_unit', 'exposure_quantity', 'exposure_unit', 'base_frequency_per_year', 'adjusted_frequency_per_year', 'source_document_ref', 'source_page', 'source_table', 'size_resolution']} />
          <TableCard title="Calculation trace" description="Trace records showing how each row frequency was formed." rows={frequencyTraceRows} preferredColumns={['equipment_label', 'taxonomy', 'hole_size_class', 'adjusted_frequency', 'representative_hole_mm', 'source_document_ref']} />
        </div>
      ) : null}

      {selectedTab === 'eventTree' ? (
        <div className="stack">
          <TableCard title="Scenario summaries" description="Leak-frequency rows after explicit event-tree multiplication, weather conditioning, and row-level PLL aggregation." rows={scenarioSummaries} preferredColumns={['scenario_name', 'tree_name', 'system_name', 'selected_branches', 'physical_scenario_frequency_per_year', 'weather_conditioned_frequency_per_year', 'conditional_expected_fatalities', 'pll_per_year', 'dominant_mode', 'dominant_radius_m']} />
          <TableCard title="Scenario detail rows" description="Per-row event-tree, conditioning, and consequence detail behind each summary." rows={scenarioRows} preferredColumns={['scenario_name', 'system_name', 'equipment_label', 'hole_size_class', 'leak_frequency_per_year', 'physical_scenario_frequency_per_year', 'weather_conditioned_frequency_per_year', 'occupancy_factor', 'conditional_expected_fatalities', 'annual_pll_contribution_per_year', 'consequence_modes', 'weather_case_name']} />
        </div>
      ) : null}

      {selectedTab === 'consequence' ? (
        <div className="stack">
          <InfoBanner>
            Consequence rows in v1 are deterministic screening outputs built from the shared release, dispersion, jet-fire, and engineering explosion kernels.
          </InfoBanner>
          <TableCard title="Scenario consequence rows" description="Saved mode results for dispersion, jet fire, and explosion screening." rows={scenarioRows} preferredColumns={['scenario_name', 'equipment_label', 'mass_rate_kg_s', 'released_mass_kg', 'release_height_m', 'dominant_radius_m', 'consequence_results', 'conditional_expected_fatalities', 'annual_pll_contribution_per_year']} />
        </div>
      ) : null}

      {selectedTab === 'contours' ? (
        <div className="stack">
          <QRARiskContourPlot
            riskGrid={riskGrid ?? {}}
            contourSegments={contourSegments}
            systems={systems}
            populationSets={populationSets}
          />
          <div className="two-column">
            <ObjectCard title="Risk grid" description="Engineering XY risk-grid metadata and maximum individual risk." value={riskGrid} />
            <ObjectCard title="Audit contour basis" description="Audit-trail result summary for the risk engine." value={asRecord(auditTrail?.results)} />
          </div>
          <TableCard title="Contour segments" description="Calculated contour line segments for the engineering XY grid." rows={contourSegments.slice(0, 400)} preferredColumns={['level', 'x1', 'y1', 'x2', 'y2']} />
        </div>
      ) : null}

      {selectedTab === 'fnCurve' ? (
        <div className="stack">
          <TableCard title="F-N input rows" description="Row-level event pairs used to construct the F-N curve." rows={fnInputRows} preferredColumns={['scenario_name', 'system_name', 'equipment_label', 'frequency_per_year', 'conditional_expected_fatalities', 'fatalities_n']} />
          <TableCard title="F-N curve rows" description="Societal-risk exceedance rows generated from row-level event frequency-fatality pairs." rows={fnCurveRows} preferredColumns={['fatalities_n', 'exceedance_frequency_per_year']} />
        </div>
      ) : null}

      {selectedTab === 'ranking' ? (
        <div className="stack">
          <TableCard title="Scenario ranking" description="Top scenarios by weather-conditioned frequency, conditional expected fatalities, and PLL." rows={scenarioSummaries} preferredColumns={['scenario_name', 'physical_scenario_frequency_per_year', 'weather_conditioned_frequency_per_year', 'conditional_expected_fatalities', 'pll_per_year', 'dominant_mode', 'dominant_radius_m', 'weather_case_name']} />
        </div>
      ) : null}

      {selectedTab === 'uncertainty' ? (
        <div className="stack">
          <ObjectCard title="Monte Carlo summary" description="Stored random-seed summary for uncertainty screening." value={monteCarlo ? asRecord(monteCarlo.summary) : null} />
          <TableCard title="Monte Carlo convergence" description="Intermediate running means recorded for reproducibility and convergence review." rows={asArray(monteCarlo?.convergence) as TableRow[]} preferredColumns={['iteration', 'mean_total_frequency_per_year', 'mean_pll_per_year', 'mean_max_individual_risk_per_year']} />
          <TableCard title="Sensitivity rows" description="Deterministic sensitivity cases for source frequency, occupancy, ignition, and vulnerability multipliers." rows={sensitivityRows} preferredColumns={['factor', 'case', 'multiplier', 'event_tree_frequency_per_year', 'weather_conditioned_frequency_per_year', 'pll_per_year', 'max_individual_risk_per_year', 'sensitivity_basis_target']} />
        </div>
      ) : null}

      {selectedTab === 'aiJobs' ? (
        <div className="stack">
          <InfoBanner tone="warning">
            AI job outputs remain draft engineering aids until they are reviewed and approved. They do not silently replace the deterministic built-in QRA result.
          </InfoBanner>
          <TableCard title="AI jobs" description="Saved AI methodology and draft custom-code job placeholders included in the QRA run." rows={aiJobs} preferredColumns={['job_name', 'job_type', 'status', 'approval_status', 'provider', 'internet_mode', 'review_required', 'output_authority', 'code_hash', 'execution_log_status', 'database_write_access', 'network_access_default', 'scenario_count', 'summary']} />
        </div>
      ) : null}

      {selectedTab === 'review' ? (
        <div className="stack">
          <div className="two-column">
            <ObjectCard title="Review / approval" description="Workflow gating for AI output and final reports." value={reviewApproval} />
            <ObjectCard title="Machine-readable audit trail" description="Stored audit object proving reproducibility and source traceability." value={auditTrail} />
          </div>
          <Panel title="Case workflow" description="Current portal workflow state used for QRA approval gating.">
            <div className="list-row">
              <div>
                <strong>Workflow status</strong>
                <span>{caseRecord.workflowStatus}</span>
              </div>
              <StatusPill value={caseRecord.workflowStatus} />
            </div>
          </Panel>
          <StringListCard title="Method line" description="Methodology lines included in the report outputs." values={methodLines} />
          <StringListCard title="Limitation" description="Limitations repeated in the human-readable reports." values={limitations} />
        </div>
      ) : null}

      {selectedTab === 'exports' ? (
        <div className="stack">
          <InfoBanner>
            Draft QRA reports are allowed in Draft and Checked but should remain clearly marked as draft. Final reviewer-approved report issue remains gated by the workflow state and report endpoint.
          </InfoBanner>
          <div className="button-row">
            <button className="secondary-button" type="button" disabled>
              PDF unavailable
            </button>
            <button className="secondary-button" type="button" disabled>
              DOCX unavailable
            </button>
            <button className="secondary-button" type="button" disabled>
              XLSX unavailable
            </button>
            <button className="secondary-button" type="button" onClick={() => void api.downloadCaseExport(caseRecord.id, 'csv', `${caseRecord.title}.csv`)}>
              Export CSV
            </button>
            <button className="secondary-button" type="button" onClick={() => void api.downloadCaseExport(caseRecord.id, 'json', `${caseRecord.title}.json`)}>
              Export JSON
            </button>
          </div>
          <QRAAiConsequenceReportExportPanel runId={caseRecord.result.id} />
          <ObjectCard title="Review / approval gating" description="Saved final-report gating notes." value={reviewApproval} />

          <Panel
            title="Integrated QRA report"
            description="Assembles this run's own stored results into the report content REPORTING_AND_EXPORT_SPEC.md asks for -- project/facility basis, methodology, sources, frequency/event-tree/weather/population basis, consequence and vulnerability basis, individual-risk results, PLL, F-N curve, top contributors, sensitivity results, assumptions, warnings, limitations, a model/version register, and the review/approval record. No map figure image is produced yet (Phase 5's geospatial subsystem covers numeric contour data, not a rendered map)."
          >
            <div className="button-row">
              <button className="secondary-button" type="button" disabled={reportBusy} onClick={() => void loadQraReport()}>
                {reportBusy ? 'Generating...' : report ? 'Regenerate report' : 'Generate QRA report'}
              </button>
              {report ? (
                <button className="secondary-button" type="button" onClick={downloadQraReport}>
                  Download report JSON
                </button>
              ) : null}
            </div>
            {reportError ? <InfoBanner tone="warning">{reportError}</InfoBanner> : null}
            {report
              ? (() => {
                  const reviewApprovalReport = asRecord(report.reviewApproval) ?? {}
                  const blockingReasons = asArray(reviewApprovalReport.blockingReasons).map((value) => String(value))
                  return (
                    <div className="stack">
                      <InfoBanner tone={report.reportStatus === 'FINAL' ? 'default' : 'warning'}>
                        Report status: <strong>{String(report.reportStatus)}</strong>.{' '}
                        {blockingReasons.length
                          ? `Not ready for final issue: ${blockingReasons.join(' ')}`
                          : 'All final-issue review/approval prerequisites are satisfied.'}
                      </InfoBanner>
                      <ObjectCard title="Review / approval" value={reviewApprovalReport} />
                      <ObjectCard title="Model / version register" value={{ modules: report.modelVersionRegister }} />
                    </div>
                  )
                })()
              : null}
          </Panel>
        </div>
      ) : null}
    </div>
  )
}
