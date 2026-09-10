import { useMemo, useState } from 'react'

import type { CaseRecord } from './types'
import { EmptyState, InfoBanner, MetricCard, Panel, StatusPill } from './ui'

type HazidTab =
  | 'summary'
  | 'inputs'
  | 'sources'
  | 'facility'
  | 'drafts'
  | 'register'
  | 'risk'
  | 'actions'
  | 'gaps'
  | 'required'
  | 'audit'
  | 'exports'

type TableRow = Record<string, unknown>

type HazidModuleResult = {
  module_version?: string
  project_setup?: TableRow
  study_basis?: TableRow
  uploaded_source_refs?: TableRow[]
  facility_areas?: TableRow[]
  operating_modes?: TableRow[]
  activities_or_simops?: TableRow[]
  hazard_categories?: string[]
  drafted_hazid_rows?: TableRow[]
  reviewed_register_rows?: TableRow[]
  risk_matrix?: TableRow
  action_register?: TableRow[]
  validation_findings?: TableRow[]
  required_follow_up_rows?: TableRow[]
  assumptions_and_limitations?: string[]
  selected_references?: string[]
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
  id: HazidTab
  label: string
  selected: HazidTab
  onClick: (next: HazidTab) => void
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

export function HAZIDResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  const [selectedTab, setSelectedTab] = useState<HazidTab>('summary')
  const moduleResult = useMemo(() => {
    if (!caseRecord.result) {
      return null
    }
    return (asRecord(caseRecord.result.summary.module_result) as HazidModuleResult | null) ?? null
  }, [caseRecord.result])

  if (!caseRecord.result || !moduleResult) {
    return (
      <EmptyState
        title="No HAZID result snapshot"
        description="Save the case inputs and run the HAZID workflow to populate draft rows, reviewed register content, actions, and report-ready outputs."
      />
    )
  }

  const summaryCards = (asArray(moduleResult.summary_cards) as TableRow[])
  const warnings = asArray(moduleResult.warnings).map((value) => String(value))
  const limitations = asArray(moduleResult.limitations).map((value) => String(value))
  const methodLines = asArray(moduleResult.method_lines).map((value) => String(value))
  const selectedReferences = (moduleResult.selected_references ?? []).map((value) => String(value))
  const assumptions = (moduleResult.assumptions_and_limitations ?? []).map((value) => String(value))
  const reviewApproval = asRecord(moduleResult.review_approval)
  const auditTrail = asRecord(moduleResult.audit_trail)

  return (
    <div className="stack">
      <div className="result-tab-row">
        {[
          ['summary', 'Summary'],
          ['inputs', 'Inputs Used'],
          ['sources', 'Source Basis'],
          ['facility', 'Facility & Modes'],
          ['drafts', 'Drafted HAZID Rows'],
          ['register', 'Reviewed Register'],
          ['risk', 'Risk Ranking'],
          ['actions', 'Actions'],
          ['gaps', 'Data Gaps & Assumptions'],
          ['required', 'Required Follow-Up Studies'],
          ['audit', 'Audit Trail'],
          ['exports', 'Exports'],
        ].map(([id, label]) => (
          <ResultTabButton key={id} id={id as HazidTab} label={label} selected={selectedTab} onClick={setSelectedTab} />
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
            <ObjectCard title="Project Setup" description="Saved HAZID study controls." value={asRecord(moduleResult.project_setup)} />
            <ObjectCard title="Review & Approval" description="Workflow and issue rules for this module." value={reviewApproval} />
          </div>
          <StringListCard title="Methodology Note" description="Implemented Milestone 1 basis." values={methodLines} />
          <StringListCard title="Warning" description="Visible limitations and draft-assist notices." values={warnings} />
          <StringListCard title="Limitation" description="Milestone 1 scope boundaries." values={limitations} />
        </>
      ) : null}

      {selectedTab === 'inputs' ? (
        <>
          <ObjectCard title="Project Setup" description="Saved project-level HAZID inputs." value={asRecord(moduleResult.project_setup)} />
          <ObjectCard title="Study Basis" description="Saved governed HAZID basis fields." value={asRecord(moduleResult.study_basis)} />
          <StringListCard title="Selected Reference" description="Saved methodology/reference basis." values={selectedReferences} />
        </>
      ) : null}

      {selectedTab === 'sources' ? (
        <TableCard title="Uploaded Source References" description="Document references and evidence snippets used for drafting." rows={(moduleResult.uploaded_source_refs ?? []) as TableRow[]} preferredColumns={['source_ref_id', 'source_name', 'source_role', 'source_type', 'section_ref', 'evidence_snippet', 'selected_for_drafting']} />
      ) : null}

      {selectedTab === 'facility' ? (
        <>
          <TableCard title="Facility Areas" description="Area register used by the HAZID workflow." rows={(moduleResult.facility_areas ?? []) as TableRow[]} preferredColumns={['area_id', 'name', 'area_type', 'module_or_deck', 'notes']} />
          <TableCard title="Operating Modes" description="Operating modes used for row context." rows={(moduleResult.operating_modes ?? []) as TableRow[]} preferredColumns={['mode_id', 'name', 'description']} />
          <TableCard title="Activities / SIMOPS" description="Activities and SIMOPS used for row context." rows={(moduleResult.activities_or_simops ?? []) as TableRow[]} preferredColumns={['activity_id', 'name', 'category', 'description', 'active']} />
        </>
      ) : null}

      {selectedTab === 'drafts' ? (
        <TableCard title="Drafted HAZID Rows" description="Structured source-assisted draft rows before workshop review." rows={(moduleResult.drafted_hazid_rows ?? []) as TableRow[]} preferredColumns={['row_id', 'area_id', 'operating_mode_id', 'hazard_category', 'hazard', 'scenario_statement', 'likelihood_level', 'consequence_level', 'qualitative_risk_ranking', 'review_status', 'source_reference_ids']} />
      ) : null}

      {selectedTab === 'register' ? (
        <TableCard title="Reviewed Register" description="Saved reviewed register rows used as the authoritative output in this release." rows={(moduleResult.reviewed_register_rows ?? []) as TableRow[]} preferredColumns={['row_id', 'area_id', 'operating_mode_id', 'activity_id', 'hazard_category', 'hazard', 'initiating_event', 'scenario_statement', 'likelihood_level', 'consequence_level', 'qualitative_risk_ranking', 'recommendation', 'action_owner', 'action_status', 'required_follow_up_studies', 'review_status']} />
      ) : null}

      {selectedTab === 'risk' ? (
        <>
          <ObjectCard title="Risk Matrix" description="Governed qualitative workshop risk matrix used for row rankings." value={asRecord(moduleResult.risk_matrix)} />
          <TableCard title="Risk-Ranked Register Rows" description="Register rows with qualitative workshop rankings." rows={(moduleResult.reviewed_register_rows ?? []) as TableRow[]} preferredColumns={['row_id', 'hazard_category', 'hazard', 'likelihood_level', 'consequence_level', 'qualitative_risk_ranking', 'review_status']} />
        </>
      ) : null}

      {selectedTab === 'actions' ? (
        <TableCard title="Action Register" description="Tracked recommendations and actions linked to the HAZID register." rows={(moduleResult.action_register ?? []) as TableRow[]} preferredColumns={['action_id', 'hazid_row_id', 'description', 'owner', 'discipline', 'due_date', 'status', 'source_reference_ids']} />
      ) : null}

      {selectedTab === 'gaps' ? (
        <>
          <TableCard title="Validation Findings" description="Structured data gaps, improvement items, and governance findings." rows={(moduleResult.validation_findings ?? []) as TableRow[]} preferredColumns={['severity', 'status', 'code', 'message']} />
          <StringListCard title="Assumption" description="Saved assumptions and limitations recorded with the case." values={assumptions} />
        </>
      ) : null}

      {selectedTab === 'required' ? (
        <TableCard title="Required Follow-Up Studies" description="Downstream studies tagged from the reviewed register rows." rows={(moduleResult.required_follow_up_rows ?? []) as TableRow[]} preferredColumns={['study', 'required_by_rows', 'row_ids', 'hazard_categories']} />
      ) : null}

      {selectedTab === 'audit' ? (
        <ObjectCard title="Audit Trail" description="Machine-readable trace for source use, draft generation, validation, and register status." value={auditTrail} />
      ) : null}

      {selectedTab === 'exports' ? (
        <div className="two-column">
          <Panel title="Export Availability" description="Use the case detail actions to download PDF, DOCX, XLSX, CSV, and JSON reports for this run.">
            <div className="list-stack">
              {['PDF', 'DOCX', 'XLSX', 'CSV', 'JSON'].map((format) => (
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
          <Panel title="Report Basis" description="Client-facing reports remain explicit about milestone scope and draft-assist governance.">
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
                <span>{formatValue(reviewApproval?.ai_draft_status)}</span>
              </div>
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  )
}
