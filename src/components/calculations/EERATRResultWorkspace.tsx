import { useMemo, useState } from 'react'

import type { CaseRecord } from './types'
import { EmptyState, InfoBanner, MetricCard, Panel, StatusPill } from './ui'

type EERATab =
  | 'summary'
  | 'inputs'
  | 'questionnaire'
  | 'facility'
  | 'occupancy'
  | 'scenarios'
  | 'consequence'
  | 'criteria'
  | 'validation'
  | 'required'
  | 'audit'
  | 'exports'

type TableRow = Record<string, unknown>

type EERATRModuleResult = {
  module_version?: string
  project_setup?: TableRow
  questionnaire?: TableRow
  areas?: TableRow[]
  route_nodes?: TableRow[]
  route_edges?: TableRow[]
  occupancy_groups?: TableRow[]
  scenarios?: TableRow[]
  consequence_datasets?: TableRow[]
  criteria_registry?: TableRow[]
  selected_references?: string[]
  notes_and_assumptions?: string[]
  configuration_summary?: TableRow
  validation_findings?: TableRow[]
  scenario_screening_rows?: TableRow[]
  required_analysis_rows?: TableRow[]
  analysis_placeholders?: TableRow[]
  review_approval?: TableRow
  warnings?: string[]
  method_lines?: string[]
  limitations?: string[]
  methodology_notes?: string
  audit_trail?: TableRow
  summary_cards?: TableRow[]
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
  id: EERATab
  label: string
  selected: EERATab
  onClick: (next: EERATab) => void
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

function ObjectCard({ title, description, value }: { title: string; description?: string; value: Record<string, unknown> | null }) {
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

function StringListCard({ title, description, values }: { title: string; description?: string; values: string[] }) {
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

export function EERATRResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  const [selectedTab, setSelectedTab] = useState<EERATab>('summary')
  const moduleResult = useMemo(() => {
    if (!caseRecord.result) {
      return null
    }
    return (asRecord(caseRecord.result.summary.module_result) as EERATRModuleResult | null) ?? null
  }, [caseRecord.result])

  if (!caseRecord.result || !moduleResult) {
    return (
      <EmptyState
        title="No EERA TR result snapshot"
        description="Save the case inputs and run the Milestone 1 screening workflow to populate questionnaire defaults, validation findings, scenario screening, and report-ready outputs."
      />
    )
  }

  const summaryCards = (asArray(moduleResult.summary_cards) as TableRow[])
  const warnings = asArray(moduleResult.warnings).map((value) => String(value))
  const limitations = asArray(moduleResult.limitations).map((value) => String(value))
  const methodLines = asArray(moduleResult.method_lines).map((value) => String(value))
  const selectedReferences = (moduleResult.selected_references ?? []).map((value) => String(value))
  const notes = (moduleResult.notes_and_assumptions ?? []).map((value) => String(value))
  const questionnaire = asRecord(moduleResult.questionnaire)
  const questionnaireAnswers = asArray(questionnaire?.answers) as TableRow[]
  const configurationSummary = asRecord(moduleResult.configuration_summary)
  const validationFindings = asArray(moduleResult.validation_findings) as TableRow[]
  const scenarioScreeningRows = asArray(moduleResult.scenario_screening_rows) as TableRow[]
  const requiredAnalysisRows = asArray(moduleResult.required_analysis_rows) as TableRow[]
  const analysisPlaceholders = asArray(moduleResult.analysis_placeholders) as TableRow[]
  const reviewApproval = asRecord(moduleResult.review_approval)
  const auditTrail = asRecord(moduleResult.audit_trail)

  return (
    <div className="stack">
      <div className="result-tab-row">
        {[
          ['summary', 'Summary'],
          ['inputs', 'Inputs Used'],
          ['questionnaire', 'Questionnaire'],
          ['facility', 'Facility & Routes'],
          ['occupancy', 'Occupancy'],
          ['scenarios', 'Scenarios'],
          ['consequence', 'Consequence Basis'],
          ['criteria', 'Criteria Registry'],
          ['validation', 'Validation Issues'],
          ['required', 'Required Analyses'],
          ['audit', 'Audit Trail'],
          ['exports', 'Exports'],
        ].map(([id, label]) => (
          <ResultTabButton key={id} id={id as EERATab} label={label} selected={selectedTab} onClick={setSelectedTab} />
        ))}
      </div>

      {selectedTab === 'summary' ? (
        <>
          <div className="metric-grid">
            {summaryCards.map((card, index) => (
              <MetricCard key={`card-${index}`} label={String(card.label ?? `Metric ${index + 1}`)} value={formatValue(card.value)} />
            ))}
          </div>
          <div className="two-column">
            <ObjectCard title="Configuration Summary" description="Deterministic Milestone 1 readiness and screening status." value={configurationSummary} />
            <ObjectCard title="Review & Approval" description="Workflow and sign-off rules for this module." value={reviewApproval} />
          </div>
          <StringListCard title="Methodology Notes" description="Current implemented deterministic basis." values={methodLines} />
          <StringListCard title="Warnings" description="Visible limitations and deferred-analysis notices." values={warnings} />
          <StringListCard title="Limitations" description="Milestone 1 scope boundaries and engineering constraints." values={limitations} />
        </>
      ) : null}

      {selectedTab === 'inputs' ? (
        <>
          <ObjectCard title="Project Setup" description="Saved project-level EERA TR inputs." value={asRecord(moduleResult.project_setup)} />
          <StringListCard title="Selected Reference" description="Saved methodology and reference basis selections." values={selectedReferences} />
          <StringListCard title="Assumption" description="Saved notes and assumptions from the input snapshot." values={notes} />
        </>
      ) : null}

      {selectedTab === 'questionnaire' ? (
        <>
          <ObjectCard title="Questionnaire Header" description="Controlled questionnaire metadata." value={questionnaire ? { questionnaire_version: questionnaire.questionnaire_version, completed_by: questionnaire.completed_by } : null} />
          <TableCard title="Questionnaire Answers" description="Governed 50-question answer set with defaults and validity flags." rows={questionnaireAnswers} preferredColumns={['question_id', 'section', 'question_text', 'selection_mode', 'selected_option_ids', 'default_option_ids', 'default_used', 'required', 'valid']} />
        </>
      ) : null}

      {selectedTab === 'facility' ? (
        <>
          <TableCard title="Areas" description="Configured facility areas and connected route nodes." rows={(moduleResult.areas ?? []) as TableRow[]} preferredColumns={['area_id', 'name', 'deck', 'area_type', 'capacity_persons', 'normally_occupied', 'connected_route_nodes']} />
          <TableCard title="Route Nodes" description="Configured route-node graph vertices." rows={(moduleResult.route_nodes ?? []) as TableRow[]} preferredColumns={['node_id', 'name', 'area_id', 'node_type', 'capacity_persons']} />
          <TableCard title="Route Edges" description="Configured route-node graph edges." rows={(moduleResult.route_edges ?? []) as TableRow[]} preferredColumns={['edge_id', 'from_node', 'to_node', 'length_m', 'width_m', 'route_type', 'capacity_persons_per_min', 'normally_available', 'impairment_targets']} />
        </>
      ) : null}

      {selectedTab === 'occupancy' ? (
        <TableCard title="Occupancy Groups" description="Configured personnel groups and starting areas." rows={(moduleResult.occupancy_groups ?? []) as TableRow[]} preferredColumns={['group_id', 'name', 'count', 'start_area_id', 'operating_mode', 'mobility_class', 'response_delay_profile_id']} />
      ) : null}

      {selectedTab === 'scenarios' ? (
        <>
          <TableCard title="Scenario Register" description="Configured EERA TR scenario inputs." rows={(moduleResult.scenarios ?? []) as TableRow[]} preferredColumns={['scenario_id', 'title', 'hazard_type', 'screened_in', 'location_area_id', 'severity_class', 'consequence_dataset_ids', 'affected_targets', 'screening_reason']} />
          <TableCard title="Scenario Screening" description="Deterministic Milestone 1 scenario screening and downstream-analysis tagging." rows={scenarioScreeningRows} preferredColumns={['scenario_id', 'scenario_title', 'hazard_type', 'screened_in', 'status', 'preferred_source_type', 'required_modules', 'affected_targets', 'data_gaps', 'warnings']} />
        </>
      ) : null}

      {selectedTab === 'consequence' ? (
        <TableCard title="Consequence Datasets" description="Configured consequence basis, source type, and assumptions." rows={(moduleResult.consequence_datasets ?? []) as TableRow[]} preferredColumns={['dataset_id', 'scenario_id', 'source_type', 'model_tool', 'model_version', 'source_ref', 'assumptions', 'target_values']} />
      ) : null}

      {selectedTab === 'criteria' ? (
        <TableCard title="Criteria Registry" description="Controlled criteria rows used for screening and downstream method preparation." rows={(moduleResult.criteria_registry ?? []) as TableRow[]} preferredColumns={['criterion_id', 'target_type', 'parameter', 'limit_type', 'limit_value', 'unit', 'exposure_duration_s', 'source_ref', 'active']} />
      ) : null}

      {selectedTab === 'validation' ? (
        <TableCard title="Validation Findings" description="Deterministic configuration and topology findings for this run." rows={validationFindings} preferredColumns={['severity', 'status', 'code', 'message']} />
      ) : null}

      {selectedTab === 'required' ? (
        <>
          <TableCard title="Required Downstream Analyses" description="Modules and analyses required after Milestone 1 screening." rows={requiredAnalysisRows} preferredColumns={['analysis', 'status', 'required_by_screened_scenarios', 'scenario_ids', 'description']} />
          <TableCard title="Not Yet Implemented" description="Explicit placeholders for downstream numeric methods deferred beyond v0.1.1." rows={analysisPlaceholders} preferredColumns={['analysis', 'status', 'description']} />
        </>
      ) : null}

      {selectedTab === 'audit' ? (
        <ObjectCard title="Audit Trail" description="Machine-readable trace for defaults, validation, screening, and module status." value={auditTrail} />
      ) : null}

      {selectedTab === 'exports' ? (
        <div className="two-column">
          <Panel title="Export Availability" description="Use the case detail actions to download PDF, DOCX, XLSX, and JSON reports for this run.">
            <div className="list-stack">
              {['PDF', 'DOCX', 'XLSX', 'JSON'].map((format) => (
                <div key={format} className="list-row">
                  <div>
                    <strong>{format}</strong>
                    <span>Available from the case detail export actions.</span>
                  </div>
                  <StatusPill value="Ready" />
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Report Basis" description="Client-facing reports remain explicit about the milestone scope and deterministic status.">
            <div className="detail-list">
              <div>
                <strong>Module version</strong>
                <span>{formatValue(moduleResult.module_version)}</span>
              </div>
              <div>
                <strong>Deterministic authoritative</strong>
                <span>{formatValue(reviewApproval?.deterministic_authoritative)}</span>
              </div>
              <div>
                <strong>AI output status</strong>
                <span>{formatValue(reviewApproval?.ai_outputs_status)}</span>
              </div>
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  )
}
