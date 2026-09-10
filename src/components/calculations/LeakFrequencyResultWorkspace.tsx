import { useMemo, useState } from 'react'

import { api } from './portal-api'
import type { CaseRecord } from './types'
import { EmptyState, InfoBanner, InlineError, Panel, StatusPill } from './ui'

type LeakTab = 'summary' | 'inputs' | 'results' | 'trace' | 'references' | 'qa' | 'warnings'

type LeakModuleResult = {
  adjustment_factors?: Array<Record<string, unknown>>
  basis_totals?: Array<Record<string, unknown>>
  datasets?: Record<string, unknown>
  dataset_summary?: Record<string, unknown>
  equipment_type_totals?: Array<Record<string, unknown>>
  hole_totals?: Array<Record<string, unknown>>
  limitations?: string[]
  method_lines?: string[]
  notes_and_assumptions?: string[]
  part_count_rows?: Array<Record<string, unknown>>
  project_setup?: Record<string, unknown>
  references?: Array<Record<string, unknown>>
  row_results?: Array<Record<string, unknown>>
  run_settings?: Record<string, unknown>
  scenario_factors?: Array<Record<string, unknown>>
  scenario_results?: Array<Record<string, unknown>>
  selected_references?: string[]
  source_totals?: Array<Record<string, unknown>>
  summary_cards?: Array<Record<string, unknown>>
  system_totals?: Array<Record<string, unknown>>
  systems?: Array<Record<string, unknown>>
  top_contributors?: Array<Record<string, unknown>>
  trace_rows?: Array<Record<string, unknown>>
  warnings?: string[]
}

type QuestionResponse = {
  answer: string
  applicabilityNotes?: string
  citations?: Array<Record<string, unknown>>
  sourceType?: string
  structuredRows?: Array<Record<string, unknown>>
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function asArray(value: unknown) {
  return Array.isArray(value) ? value : []
}

function formatValue(value: unknown) {
  if (typeof value === 'number') {
    return value.toLocaleString(undefined, { maximumFractionDigits: 8 })
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (value === null || value === undefined || value === '') {
    return 'Not available'
  }
  if (typeof value === 'object') {
    return JSON.stringify(value)
  }
  return String(value)
}

function prettyLabel(value: string) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}

function ResultTabButton({
  id,
  label,
  selected,
  onClick,
}: {
  id: LeakTab
  label: string
  selected: LeakTab
  onClick: (next: LeakTab) => void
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
  columns,
}: {
  title: string
  description?: string
  rows: Array<Record<string, unknown>>
  columns: string[]
}) {
  if (!rows.length) {
    return (
      <Panel title={title} description={description}>
        <InfoBanner>No rows are available for this table in the saved result snapshot.</InfoBanner>
      </Panel>
    )
  }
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
            {rows.map((row, rowIndex) => (
              <tr key={`${title}-${rowIndex}`}>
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
        <InfoBanner>No saved values are available for this input section in the result snapshot.</InfoBanner>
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
        <InfoBanner>No saved entries are available for this section in the result snapshot.</InfoBanner>
      </Panel>
    )
  }
  return (
    <Panel title={title} description={description}>
      <div className="list-stack">
        {values.map((value, index) => (
          <div key={`${title}-${index}`} className="readout-card">
            <strong>{formatValue(value)}</strong>
          </div>
        ))}
      </div>
    </Panel>
  )
}

export function LeakFrequencyResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  const [selectedTab, setSelectedTab] = useState<LeakTab>('summary')
  const [question, setQuestion] = useState('What is the recommended leak frequency for a 6 inch manual valve?')
  const [questionResponse, setQuestionResponse] = useState<QuestionResponse | null>(null)
  const [questionBusy, setQuestionBusy] = useState(false)
  const [questionError, setQuestionError] = useState<string | null>(null)

  const moduleResult = useMemo(() => {
    if (!caseRecord.result) {
      return null
    }
    return (asRecord(caseRecord.result.summary.module_result) as LeakModuleResult | null) ?? null
  }, [caseRecord.result])
  const caseInputs = useMemo(() => asRecord(caseRecord.inputs) ?? {}, [caseRecord.inputs])

  if (!caseRecord.result || !moduleResult) {
    return (
      <EmptyState
        title="No leak-frequency result snapshot"
        description="Run the calculation to populate the parts-count frequency results, traceability tables, and Q&A context."
      />
    )
  }

  async function askQuestion() {
    setQuestionBusy(true)
    setQuestionError(null)
    try {
      const response = await api.askModuleQuestion(question)
      setQuestionResponse(response)
    } catch (caught) {
      setQuestionError(caught instanceof Error ? caught.message : 'Question lookup failed.')
    } finally {
      setQuestionBusy(false)
    }
  }

  const summaryCards = asArray(moduleResult.summary_cards)
  const holeTotals = asArray(moduleResult.hole_totals) as Array<Record<string, unknown>>
  const typeTotals = asArray(moduleResult.equipment_type_totals) as Array<Record<string, unknown>>
  const systemTotals = asArray(moduleResult.system_totals) as Array<Record<string, unknown>>
  const sourceTotals = asArray(moduleResult.source_totals) as Array<Record<string, unknown>>
  const topContributors = asArray(moduleResult.top_contributors) as Array<Record<string, unknown>>
  const rowResults = asArray(moduleResult.row_results) as Array<Record<string, unknown>>
  const traceRows = asArray(moduleResult.trace_rows) as Array<Record<string, unknown>>
  const references = asArray(moduleResult.references) as Array<Record<string, unknown>>
  const warnings = asArray(moduleResult.warnings)
  const methodLines = asArray(moduleResult.method_lines)
  const limitations = asArray(moduleResult.limitations)
  const scenarioResults = asArray(moduleResult.scenario_results) as Array<Record<string, unknown>>
  const datasetSummary = asRecord(moduleResult.dataset_summary) ?? {}
  const projectSetup = asRecord(moduleResult.project_setup) ?? asRecord(caseInputs.project_setup)
  const runSettings = asRecord(moduleResult.run_settings) ?? asRecord(caseInputs.run_settings)
  const datasets = asRecord(moduleResult.datasets) ?? asRecord(caseInputs.datasets)
  const systems = (asArray(moduleResult.systems).length ? asArray(moduleResult.systems) : asArray(caseInputs.systems)) as Array<Record<string, unknown>>
  const partCountRows = (asArray(moduleResult.part_count_rows).length ? asArray(moduleResult.part_count_rows) : asArray(caseInputs.part_count_rows)) as Array<Record<string, unknown>>
  const adjustmentFactors = (asArray(moduleResult.adjustment_factors).length ? asArray(moduleResult.adjustment_factors) : asArray(caseInputs.adjustment_factors)) as Array<Record<string, unknown>>
  const scenarioFactors = (asArray(moduleResult.scenario_factors).length ? asArray(moduleResult.scenario_factors) : asArray(caseInputs.scenario_factors)) as Array<Record<string, unknown>>
  const selectedReferences = (asArray(moduleResult.selected_references).length ? asArray(moduleResult.selected_references) : asArray(caseInputs.selected_references)).map((value) => String(value))
  const notesAndAssumptions = (asArray(moduleResult.notes_and_assumptions).length ? asArray(moduleResult.notes_and_assumptions) : asArray(caseInputs.notes_and_assumptions)).map((value) => String(value))

  return (
    <div className="stack">
      <div className="button-row result-tab-row">
        <ResultTabButton id="summary" label="Summary" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="inputs" label="Input Data" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="results" label="Results" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="trace" label="Trace" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="references" label="References" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="qa" label="Q&A" selected={selectedTab} onClick={setSelectedTab} />
        <ResultTabButton id="warnings" label="Warnings" selected={selectedTab} onClick={setSelectedTab} />
      </div>

      {selectedTab === 'summary' ? (
        <div className="stack">
          <InfoBanner tone="warning">
            This module is a deterministic parts-count frequency tool. The starter dataset is demonstration-only and should not be treated as a final design basis.
          </InfoBanner>
          <div className="metric-grid">
            {summaryCards.map((card, index) => {
              const row = asRecord(card)
              return (
                <div key={`metric-${index}`} className="metric-card">
                  <span>{formatValue(row?.label)}</span>
                  <strong>{formatValue(row?.value)}</strong>
                  <small>{formatValue(row?.unit)}</small>
                </div>
              )
            })}
          </div>
          <Panel title="Dataset Status" description="Current case-scoped dataset configuration and source basis.">
            <div className="detail-list">
              <div>
                <strong>Demo dataset enabled</strong>
                <span>{formatValue(datasetSummary.use_demo_dataset)}</span>
              </div>
              <div>
                <strong>Demo dataset name</strong>
                <span>{formatValue(datasetSummary.demo_dataset_name)}</span>
              </div>
              <div>
                <strong>Imported dataset</strong>
                <span>{formatValue(asRecord(datasetSummary.imported_frequency_dataset)?.file_name)}</span>
              </div>
            </div>
          </Panel>
          <div className="two-column">
            <TableCard title="Frequency by Hole-Size Bin" rows={holeTotals} columns={['hole_size_class', 'frequency_per_year']} />
            <TableCard title="Frequency by Equipment Type" rows={typeTotals} columns={['equipment_type', 'frequency_per_year']} />
          </div>
          <div className="two-column">
            <TableCard title="Frequency by System" rows={systemTotals} columns={['system_name', 'frequency_per_year']} />
            <TableCard title="Source Breakdown" rows={sourceTotals} columns={['source_document_ref', 'frequency_per_year']} />
          </div>
          <TableCard
            title="Top Contributors"
            description="These rows dominate the aggregated leak frequency and should be reviewed before consequence modelling."
            rows={topContributors}
            columns={['system_name', 'equipment_label', 'hole_size_label', 'representative_hole_mm', 'adjusted_frequency_per_year', 'source_document_ref']}
          />
        </div>
      ) : null}

      {selectedTab === 'inputs' ? (
        <div className="stack">
          <InfoBanner>
            These are the exact saved inputs used to generate this result snapshot, so you can compare the full basis directly against the calculated output.
          </InfoBanner>
          <div className="two-column">
            <ObjectCard
              title="Project Setup"
              description="Administrative and study-basis information carried into the saved run."
              value={projectSetup}
            />
            <ObjectCard
              title="Run Settings"
              description="Representative-hole and event-tree options that controlled how the frequencies were aggregated."
              value={runSettings}
            />
          </div>
          <TableCard
            title="Systems"
            description="Facility boundaries or isolatable sections included in this leak-frequency run."
            rows={systems}
            columns={[
              'system_name',
              'pid_number',
              'pid_revision',
              'fluid',
              'phase',
              'operating_pressure_barg',
              'operating_temperature_c',
              'inventory_kg',
              'segment_kind',
              'selected_basis',
              'basis_reason',
            ]}
          />
          <TableCard
            title="P&ID Parts Count Input"
            description="All counted rows that contributed to the output, including equipment type, quantity, size, and selected source basis."
            rows={partCountRows}
            columns={[
              'system_name',
              'pid_reference',
              'tag_number',
              'user_equipment_label',
              'canonical_equipment_type',
              'count',
              'length_m',
              'length_km',
              'nominal_diameter_mm',
              'connection_diameter_mm',
              'largest_connection_mm',
              'wall_thickness_mm',
              'material',
              'service',
              'operating_phase',
              'source_basis',
              'notes',
              'disabled',
            ]}
          />
          <div className="two-column">
            <TableCard
              title="Adjustment Factors"
              description="Explicit multipliers applied on top of the base source frequencies."
              rows={adjustmentFactors}
              columns={['name', 'value', 'justification', 'applies_to_system', 'applies_to_equipment_type', 'applies_to_basis']}
            />
            <TableCard
              title="Scenario / Event-Tree Factors"
              description="Optional scenario-frequency multipliers used when event-tree rows were enabled."
              rows={scenarioFactors}
              columns={['scenario_name', 'applies_to_system', 'applies_to_hole_size_class', 'branch_probability', 'notes']}
            />
          </div>
          <div className="two-column">
            <ObjectCard
              title="Dataset Selection"
              description="Saved dataset settings for this run, including whether the bundled demonstration set was used."
              value={datasets}
            />
            <ObjectCard
              title="Dataset Status"
              description="Resolved dataset summary carried into the result snapshot."
              value={datasetSummary}
            />
          </div>
          <div className="two-column">
            <StringListCard
              title="Selected Reference Codes"
              description="Reference documents intentionally selected for this run."
              values={selectedReferences}
            />
            <StringListCard
              title="Notes and Assumptions"
              description="Saved engineering notes and counting assumptions that accompany the run."
              values={notesAndAssumptions}
            />
          </div>
        </div>
      ) : null}

      {selectedTab === 'results' ? (
        <div className="stack">
          <TableCard
            title="Detailed Row Results"
            description="Each row shows the resolved basis, exposure quantity, hole-size bin, and final adjusted frequency."
            rows={rowResults}
            columns={[
              'system_name',
              'equipment_label',
              'equipment_type_label',
              'hole_size_label',
              'representative_hole_mm',
              'exposure_quantity',
              'exposure_unit',
              'base_frequency_per_year',
              'adjustment_factor_total',
              'adjusted_frequency_per_year',
              'selected_basis',
              'source_document_ref',
              'source_page',
              'size_resolution',
              'extrapolated',
            ]}
          />
          <TableCard
            title="Scenario Frequency Results"
            description="Scenario rows appear only when event-tree / scenario factors were enabled at run time."
            rows={scenarioResults}
            columns={['scenario_name', 'applies_to_system', 'applies_to_hole_size_class', 'leak_frequency_per_year', 'branch_probability', 'scenario_frequency_per_year']}
          />
        </div>
      ) : null}

      {selectedTab === 'trace' ? (
        <div className="stack">
          <InfoBanner>Every trace row records the exact input, source citation, frequency value, adjustments, and warnings used to build the final result.</InfoBanner>
          <TableCard
            title="Calculation Trace"
            rows={traceRows}
            columns={['input', 'source', 'calculation', 'warnings']}
          />
        </div>
      ) : null}

      {selectedTab === 'references' ? (
        <div className="stack">
          <TableCard
            title="Selected Reference Register"
            description="These references are carried through the saved result for traceability and source-selection guidance."
            rows={references}
            columns={['ref_code', 'title', 'source_type', 'recommended_for', 'applicability_notes', 'local_file_name']}
          />
        </div>
      ) : null}

      {selectedTab === 'qa' ? (
        <div className="stack">
          <Panel title="Structured Reference Q&A" description="Local placeholder only; no legacy portal question endpoint is called.">
            <div className="stack">
              <label className="field">
                <span>Question</span>
                <textarea rows={3} value={question} onChange={(event) => setQuestion(event.target.value)} />
              </label>
              <div className="button-row">
                <button className="primary-button" type="button" disabled={questionBusy} onClick={() => void askQuestion()}>
                  {questionBusy ? 'Checking…' : 'Ask question'}
                </button>
              </div>
              <InlineError message={questionError} />
              {questionResponse ? (
                <div className="stack">
                  <InfoBanner>{questionResponse.answer}</InfoBanner>
                  {questionResponse.applicabilityNotes ? <p>{questionResponse.applicabilityNotes}</p> : null}
                  <div className="list-stack">
                    {(questionResponse.citations ?? []).map((citation, index) => {
                      const row = asRecord(citation)
                      return (
                        <div key={`citation-${index}`} className="list-row">
                          <div>
                            <strong>{formatValue(row?.ref_code)}</strong>
                            <span>{formatValue(row?.title)}</span>
                          </div>
                          <small>
                            {formatValue(row?.basis)}
                            {row?.page ? ` | page ${formatValue(row.page)}` : ''}
                            {row?.table ? ` | ${formatValue(row.table)}` : ''}
                          </small>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <InfoBanner>Example: "What is the recommended leak frequency for a 6 inch manual valve?"</InfoBanner>
              )}
            </div>
          </Panel>
        </div>
      ) : null}

      {selectedTab === 'warnings' ? (
        <div className="stack">
          <Panel title="Warnings and Method Notes" description="Source applicability warnings, counting-boundary cautions, and module limitations stay visible in the saved result.">
            <div className="list-stack">
              {warnings.map((warning, index) => (
                <div key={`warning-${index}`} className="list-row">
                  <div>
                    <strong>Warning {index + 1}</strong>
                    <span>{formatValue(warning)}</span>
                  </div>
                  <StatusPill value="Warning" />
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Method Lines" description="Stored methodology notes carried into the result snapshot.">
            <div className="list-stack">
              {methodLines.map((line, index) => (
                <div key={`method-${index}`} className="readout-card">
                  <strong>{formatValue(line)}</strong>
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Limitations" description="The module keeps scope limits explicit so users can see when a different source or a higher-fidelity study is required.">
            <div className="list-stack">
              {limitations.map((line, index) => (
                <div key={`limitation-${index}`} className="readout-card">
                  <strong>{formatValue(line)}</strong>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  )
}
