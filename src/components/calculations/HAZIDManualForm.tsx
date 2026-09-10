import { useEffect, useMemo, useState } from 'react'

import { api } from './portal-api'
import type { CaseRecord, InputValue, ModuleDetail } from './types'
import { InfoBanner } from './ui'

type Props = {
  schema: ModuleDetail['inputSchema']
  values: Record<string, InputValue>
  onChange: (name: string, value: InputValue) => void
  caseId?: string
}

function asObject(value: InputValue | undefined, fallback: Record<string, InputValue> = {}) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, InputValue>
  }
  return fallback
}

function asArray(value: InputValue | undefined, fallback: InputValue[] = []) {
  return Array.isArray(value) ? value : fallback
}

function stringValue(value: unknown, fallback = '') {
  if (value === null || value === undefined) {
    return fallback
  }
  return String(value)
}

function numberValue(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function readDefault(schema: ModuleDetail['inputSchema'], fieldName: string) {
  return schema.find((field) => field.name === fieldName)?.default
}

function sectionHeader(title: string, description: string) {
  return (
    <div className="gas-form-section-header">
      <div>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
    </div>
  )
}

function updateArrayRow(rows: InputValue[], index: number, key: string, nextValue: InputValue) {
  return rows.map((row, rowIndex) => {
    if (rowIndex !== index || !row || typeof row !== 'object' || Array.isArray(row)) {
      return row
    }
    return { ...(row as Record<string, InputValue>), [key]: nextValue }
  })
}

function removeArrayRow(rows: InputValue[], index: number) {
  return rows.filter((_, rowIndex) => rowIndex !== index)
}

function pushRow(rows: InputValue[], template: Record<string, InputValue>) {
  return [...rows, template]
}

function splitCsv(value: string) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function sourceRoleFromName(name: string) {
  const lowered = name.toLowerCase()
  if (lowered.includes('hazid') || lowered.includes('hazard identification')) return 'methodology'
  if (lowered.includes('basis of design') || lowered.includes('bod')) return 'basis_of_design'
  if (lowered.includes('appendix') || lowered.includes('flare') || lowered.includes('map')) return 'layout_appendix'
  return 'other'
}

export function HAZIDManualForm({ schema, values, onChange, caseId }: Props) {
  const defaults = useMemo(
    () => ({
      projectSetup: asObject(readDefault(schema, 'project_setup') as InputValue | undefined),
      studyBasis: asObject(readDefault(schema, 'study_basis') as InputValue | undefined),
      uploadedSourceRefs: asArray(readDefault(schema, 'uploaded_source_refs') as InputValue | undefined),
      facilityAreas: asArray(readDefault(schema, 'facility_areas') as InputValue | undefined),
      operatingModes: asArray(readDefault(schema, 'operating_modes') as InputValue | undefined),
      activities: asArray(readDefault(schema, 'activities_or_simops') as InputValue | undefined),
      hazardCategories: asArray(readDefault(schema, 'hazard_categories') as InputValue | undefined),
      hazidRows: asArray(readDefault(schema, 'hazid_rows') as InputValue | undefined),
      riskMatrix: asObject(readDefault(schema, 'risk_matrix') as InputValue | undefined),
      actionRegister: asArray(readDefault(schema, 'action_register') as InputValue | undefined),
      assumptions: asArray(readDefault(schema, 'assumptions_and_limitations') as InputValue | undefined),
      references: asArray(readDefault(schema, 'selected_references') as InputValue | undefined),
    }),
    [schema],
  )

  const [availableUploads, setAvailableUploads] = useState<CaseRecord['uploads']>([])
  const [riskMatrixText, setRiskMatrixText] = useState(JSON.stringify(defaults.riskMatrix, null, 2))
  const [riskMatrixError, setRiskMatrixError] = useState('')

  const projectSetup = asObject(values.project_setup, defaults.projectSetup)
  const studyBasis = asObject(values.study_basis, defaults.studyBasis)
  const uploadedSourceRefs = asArray(values.uploaded_source_refs).length ? asArray(values.uploaded_source_refs) : defaults.uploadedSourceRefs
  const facilityAreas = asArray(values.facility_areas).length ? asArray(values.facility_areas) : defaults.facilityAreas
  const operatingModes = asArray(values.operating_modes).length ? asArray(values.operating_modes) : defaults.operatingModes
  const activities = asArray(values.activities_or_simops).length ? asArray(values.activities_or_simops) : defaults.activities
  const hazardCategories = asArray(values.hazard_categories).length ? asArray(values.hazard_categories) : defaults.hazardCategories
  const hazidRows = asArray(values.hazid_rows).length ? asArray(values.hazid_rows) : defaults.hazidRows
  const riskMatrix = asObject(values.risk_matrix, defaults.riskMatrix)
  const actionRegister = asArray(values.action_register).length ? asArray(values.action_register) : defaults.actionRegister
  const assumptions = asArray(values.assumptions_and_limitations).length ? asArray(values.assumptions_and_limitations) : defaults.assumptions
  const selectedReferences = asArray(values.selected_references).length ? asArray(values.selected_references) : defaults.references

  useEffect(() => {
    setRiskMatrixText(JSON.stringify(riskMatrix, null, 2))
  }, [values.risk_matrix]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!caseId) {
      setAvailableUploads([])
      return
    }
    const currentCaseId = caseId
    let cancelled = false
    async function loadCase() {
      try {
        const caseRecord = await api.getCase<CaseRecord>(currentCaseId)
        if (!cancelled) {
          setAvailableUploads(caseRecord.uploads)
        }
      } catch {
        if (!cancelled) {
          setAvailableUploads([])
        }
      }
    }
    void loadCase()
    return () => {
      cancelled = true
    }
  }, [caseId])

  const validationIssues: string[] = []
  if (!facilityAreas.length) validationIssues.push('Add at least one facility area before running HAZID drafting.')
  if (!operatingModes.length) validationIssues.push('Add at least one operating mode for workshop context.')
  if (!uploadedSourceRefs.length && !availableUploads.length) validationIssues.push('Upload or register at least one source document for source-assisted drafting.')

  function applyCurrentUploadsAsSourceRefs() {
    const refs = availableUploads.map((upload, index) => ({
      source_ref_id: `UPLOAD-${upload.id ?? index + 1}`,
      source_name: upload.originalName,
      source_role: sourceRoleFromName(upload.originalName),
      source_type: upload.originalName.toLowerCase().endsWith('.docx')
        ? 'docx'
        : upload.originalName.toLowerCase().endsWith('.pdf')
          ? 'pdf'
          : 'other',
      section_ref: 'Uploaded case source',
      evidence_snippet: '',
      selected_for_drafting: true,
      upload_id: upload.id,
    }))
    onChange('uploaded_source_refs', refs)
  }

  return (
    <div className="stack">
      {validationIssues.length ? (
        <InfoBanner tone="warning">
          <strong>Milestone 1 pre-run checks</strong>
          <ul>
            {validationIssues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </InfoBanner>
      ) : null}

      {sectionHeader('Project Setup', 'Define the HAZID study identity, workflow controls, and issue metadata.')}
      <div className="field-grid">
        <label className="field">
          <span>Project ID</span>
          <input value={stringValue(projectSetup.project_id)} onChange={(event) => onChange('project_setup', { ...projectSetup, project_id: event.target.value })} />
        </label>
        <label className="field field-span-2">
          <span>Study title</span>
          <input value={stringValue(projectSetup.study_title)} onChange={(event) => onChange('project_setup', { ...projectSetup, study_title: event.target.value })} />
        </label>
        <label className="field">
          <span>Facility name</span>
          <input value={stringValue(projectSetup.facility_name)} onChange={(event) => onChange('project_setup', { ...projectSetup, facility_name: event.target.value })} />
        </label>
        <label className="field">
          <span>Facility type</span>
          <input value={stringValue(projectSetup.facility_type)} onChange={(event) => onChange('project_setup', { ...projectSetup, facility_type: event.target.value })} />
        </label>
        <label className="field">
          <span>Jurisdiction</span>
          <input value={stringValue(projectSetup.jurisdiction)} onChange={(event) => onChange('project_setup', { ...projectSetup, jurisdiction: event.target.value })} />
        </label>
        <label className="field">
          <span>Lifecycle stage</span>
          <input value={stringValue(projectSetup.lifecycle_stage)} onChange={(event) => onChange('project_setup', { ...projectSetup, lifecycle_stage: event.target.value })} />
        </label>
        <label className="field">
          <span>Prepared by</span>
          <input value={stringValue(projectSetup.prepared_by)} onChange={(event) => onChange('project_setup', { ...projectSetup, prepared_by: event.target.value })} />
        </label>
        <label className="field">
          <span>Checked by</span>
          <input value={stringValue(projectSetup.checked_by)} onChange={(event) => onChange('project_setup', { ...projectSetup, checked_by: event.target.value })} />
        </label>
        <label className="field">
          <span>Approved by</span>
          <input value={stringValue(projectSetup.approved_by)} onChange={(event) => onChange('project_setup', { ...projectSetup, approved_by: event.target.value })} />
        </label>
        <label className="field">
          <span>Report intent</span>
          <select value={stringValue(projectSetup.report_intent, 'draft')} onChange={(event) => onChange('project_setup', { ...projectSetup, report_intent: event.target.value })}>
            {['draft', 'checked', 'final', 'issued'].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="field field-span-2">
          <span>Workshop reference</span>
          <input value={stringValue(projectSetup.workshop_reference)} onChange={(event) => onChange('project_setup', { ...projectSetup, workshop_reference: event.target.value })} />
        </label>
      </div>

      {sectionHeader('Study Basis', 'Capture the governed HAZID scope, maturity, and drafting mode basis for this release.')}
      <div className="field-grid">
        <label className="field field-span-2">
          <span>Study objective</span>
          <textarea rows={2} value={stringValue(studyBasis.study_objective)} onChange={(event) => onChange('study_basis', { ...studyBasis, study_objective: event.target.value })} />
        </label>
        <label className="field field-span-2">
          <span>Study scope</span>
          <textarea rows={2} value={stringValue(studyBasis.study_scope)} onChange={(event) => onChange('study_basis', { ...studyBasis, study_scope: event.target.value })} />
        </label>
        {[
          ['study_stage', 'Study stage'],
          ['facility_truth_status', 'Facility truth status'],
          ['include_simops', 'Include SIMOPS'],
          ['include_marine_offloading', 'Include marine/offloading'],
          ['include_escape_evacuation_interfaces', 'Include escape/evacuation interfaces'],
          ['include_external_hazards', 'Include external hazards'],
          ['risk_matrix_basis', 'Risk matrix basis'],
          ['draft_generation_mode', 'Draft generation mode'],
          ['authoritative_output_mode', 'Authoritative output mode'],
          ['workshop_ready_basis', 'Workshop-ready basis'],
        ].map(([fieldKey, label]) => (
          <label key={fieldKey} className="field">
            <span>{label}</span>
            <input value={stringValue(studyBasis[fieldKey])} onChange={(event) => onChange('study_basis', { ...studyBasis, [fieldKey]: event.target.value })} />
          </label>
        ))}
        <label className="field field-span-2">
          <span>Base data gap notes (one per line)</span>
          <textarea
            rows={4}
            value={asArray(studyBasis.base_data_gap_notes).map((item) => stringValue(item)).join('\n')}
            onChange={(event) =>
              onChange('study_basis', {
                ...studyBasis,
                base_data_gap_notes: event.target.value.split('\n').map((item) => item.trim()).filter(Boolean),
              })
            }
          />
        </label>
      </div>

      {sectionHeader('Uploaded Source Documents', 'Use saved case uploads as the basis for source-assisted draft generation and traceability.')}
      {caseId ? (
        availableUploads.length ? (
          <div className="stack">
            <div className="list-stack">
              {availableUploads.map((upload) => (
                <div key={upload.id} className="list-row">
                  <div>
                    <strong>{upload.originalName}</strong>
                    <span>{upload.contentType || 'Uploaded file'}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="button-row">
              <button className="secondary-button" type="button" onClick={applyCurrentUploadsAsSourceRefs}>
                Use current uploads as source refs
              </button>
            </div>
          </div>
        ) : (
          <InfoBanner>Save the draft case first, then upload the HAZID methodology and basis documents on the case detail page so they can be referenced here.</InfoBanner>
        )
      ) : (
        <InfoBanner>Save the draft case first to attach methodology and basis documents for source-assisted drafting.</InfoBanner>
      )}

      {uploadedSourceRefs.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`source-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field">
                <span>Source ref ID</span>
                <input value={stringValue(row.source_ref_id)} onChange={(event) => onChange('uploaded_source_refs', updateArrayRow(uploadedSourceRefs, index, 'source_ref_id', event.target.value))} />
              </label>
              <label className="field field-span-2">
                <span>Source name</span>
                <input value={stringValue(row.source_name)} onChange={(event) => onChange('uploaded_source_refs', updateArrayRow(uploadedSourceRefs, index, 'source_name', event.target.value))} />
              </label>
              <label className="field">
                <span>Source role</span>
                <input value={stringValue(row.source_role)} onChange={(event) => onChange('uploaded_source_refs', updateArrayRow(uploadedSourceRefs, index, 'source_role', event.target.value))} />
              </label>
              <label className="field">
                <span>Source type</span>
                <input value={stringValue(row.source_type)} onChange={(event) => onChange('uploaded_source_refs', updateArrayRow(uploadedSourceRefs, index, 'source_type', event.target.value))} />
              </label>
              <label className="field field-span-2">
                <span>Section reference</span>
                <input value={stringValue(row.section_ref)} onChange={(event) => onChange('uploaded_source_refs', updateArrayRow(uploadedSourceRefs, index, 'section_ref', event.target.value))} />
              </label>
              <label className="field field-span-2">
                <span>Evidence snippet</span>
                <textarea rows={3} value={stringValue(row.evidence_snippet)} onChange={(event) => onChange('uploaded_source_refs', updateArrayRow(uploadedSourceRefs, index, 'evidence_snippet', event.target.value))} />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('uploaded_source_refs', removeArrayRow(uploadedSourceRefs, index))}>
              Remove source reference
            </button>
          </div>
        )
      })}
      <button className="secondary-button" type="button" onClick={() => onChange('uploaded_source_refs', pushRow(uploadedSourceRefs, { source_ref_id: `SRC-${uploadedSourceRefs.length + 1}`, source_name: '', source_role: 'other', source_type: 'docx', section_ref: '', evidence_snippet: '', selected_for_drafting: true }))}>
        Add source reference
      </button>

      {sectionHeader('Facility / Area Register', 'Define the main HAZID areas that hazard rows and source cues will map onto.')}
      {facilityAreas.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`area-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field"><span>Area ID</span><input value={stringValue(row.area_id)} onChange={(event) => onChange('facility_areas', updateArrayRow(facilityAreas, index, 'area_id', event.target.value))} /></label>
              <label className="field field-span-2"><span>Name</span><input value={stringValue(row.name)} onChange={(event) => onChange('facility_areas', updateArrayRow(facilityAreas, index, 'name', event.target.value))} /></label>
              <label className="field"><span>Area type</span><input value={stringValue(row.area_type)} onChange={(event) => onChange('facility_areas', updateArrayRow(facilityAreas, index, 'area_type', event.target.value))} /></label>
              <label className="field"><span>Module / deck</span><input value={stringValue(row.module_or_deck)} onChange={(event) => onChange('facility_areas', updateArrayRow(facilityAreas, index, 'module_or_deck', event.target.value))} /></label>
              <label className="field field-span-2"><span>Notes</span><textarea rows={2} value={stringValue(row.notes)} onChange={(event) => onChange('facility_areas', updateArrayRow(facilityAreas, index, 'notes', event.target.value))} /></label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('facility_areas', removeArrayRow(facilityAreas, index))}>Remove area</button>
          </div>
        )
      })}
      <button className="secondary-button" type="button" onClick={() => onChange('facility_areas', pushRow(facilityAreas, { area_id: `AREA-${facilityAreas.length + 1}`, name: 'New area', area_type: 'process', module_or_deck: '', notes: '' }))}>
        Add facility area
      </button>

      {sectionHeader('Operating Modes and Activities', 'Define the modes and non-routine activities the HAZID register should reference.')}
      {operatingModes.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`mode-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field"><span>Mode ID</span><input value={stringValue(row.mode_id)} onChange={(event) => onChange('operating_modes', updateArrayRow(operatingModes, index, 'mode_id', event.target.value))} /></label>
              <label className="field"><span>Name</span><input value={stringValue(row.name)} onChange={(event) => onChange('operating_modes', updateArrayRow(operatingModes, index, 'name', event.target.value))} /></label>
              <label className="field field-span-2"><span>Description</span><textarea rows={2} value={stringValue(row.description)} onChange={(event) => onChange('operating_modes', updateArrayRow(operatingModes, index, 'description', event.target.value))} /></label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('operating_modes', removeArrayRow(operatingModes, index))}>Remove operating mode</button>
          </div>
        )
      })}
      <button className="secondary-button" type="button" onClick={() => onChange('operating_modes', pushRow(operatingModes, { mode_id: `MODE-${operatingModes.length + 1}`, name: 'New mode', description: '' }))}>Add operating mode</button>

      {activities.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`activity-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field"><span>Activity ID</span><input value={stringValue(row.activity_id)} onChange={(event) => onChange('activities_or_simops', updateArrayRow(activities, index, 'activity_id', event.target.value))} /></label>
              <label className="field"><span>Name</span><input value={stringValue(row.name)} onChange={(event) => onChange('activities_or_simops', updateArrayRow(activities, index, 'name', event.target.value))} /></label>
              <label className="field"><span>Category</span><input value={stringValue(row.category)} onChange={(event) => onChange('activities_or_simops', updateArrayRow(activities, index, 'category', event.target.value))} /></label>
              <label className="field field-span-2"><span>Description</span><textarea rows={2} value={stringValue(row.description)} onChange={(event) => onChange('activities_or_simops', updateArrayRow(activities, index, 'description', event.target.value))} /></label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('activities_or_simops', removeArrayRow(activities, index))}>Remove activity</button>
          </div>
        )
      })}
      <button className="secondary-button" type="button" onClick={() => onChange('activities_or_simops', pushRow(activities, { activity_id: `ACT-${activities.length + 1}`, name: 'New activity', category: 'simops', description: '', active: true }))}>Add activity / SIMOPS entry</button>

      {sectionHeader('Hazard Categories', 'Select the governed hazard categories to use for source-assisted draft generation and workshop review.')}
      <div className="chip-row">
        {defaults.hazardCategories.map((entry) => {
          const option = stringValue(entry)
          const selected = hazardCategories.map((item) => stringValue(item)).includes(option)
          return (
            <label key={option} className="checkbox-row">
              <input
                type="checkbox"
                checked={selected}
                onChange={(event) => {
                  const next = event.target.checked
                    ? [...hazardCategories, option]
                    : hazardCategories.filter((item) => stringValue(item) !== option)
                  onChange('hazard_categories', next)
                }}
              />
              <span>{option}</span>
            </label>
          )
        })}
      </div>

      {sectionHeader('Draft HAZID Register', 'Generated rows are editable here. Accept, edit, reject, split, merge, or add manual rows before issue.')}
      {!hazidRows.length ? <InfoBanner>Run the case to generate draft rows from the uploaded basis documents, or add manual rows now.</InfoBanner> : null}
      {hazidRows.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`hazid-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field"><span>Row ID</span><input value={stringValue(row.row_id)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'row_id', event.target.value))} /></label>
              <label className="field"><span>Area ID</span><input value={stringValue(row.area_id)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'area_id', event.target.value))} /></label>
              <label className="field"><span>Operating mode ID</span><input value={stringValue(row.operating_mode_id)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'operating_mode_id', event.target.value))} /></label>
              <label className="field"><span>Activity ID</span><input value={stringValue(row.activity_id)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'activity_id', event.target.value))} /></label>
              <label className="field"><span>Hazard category</span><input value={stringValue(row.hazard_category)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'hazard_category', event.target.value))} /></label>
              <label className="field"><span>Review status</span><select value={stringValue(row.review_status, 'draft')} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'review_status', event.target.value))}>{['draft', 'accepted', 'edited', 'manual', 'rejected', 'merged', 'split'].map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
              <label className="field field-span-2"><span>Hazard</span><input value={stringValue(row.hazard)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'hazard', event.target.value))} /></label>
              <label className="field field-span-2"><span>Initiating event</span><input value={stringValue(row.initiating_event)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'initiating_event', event.target.value))} /></label>
              <label className="field field-span-2"><span>Scenario statement</span><textarea rows={2} value={stringValue(row.scenario_statement)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'scenario_statement', event.target.value))} /></label>
              <label className="field"><span>Likelihood</span><input value={stringValue(row.likelihood_level)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'likelihood_level', event.target.value))} /></label>
              <label className="field"><span>Consequence</span><input value={stringValue(row.consequence_level)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'consequence_level', event.target.value))} /></label>
              <label className="field"><span>Risk ranking</span><input value={stringValue(row.qualitative_risk_ranking)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'qualitative_risk_ranking', event.target.value))} /></label>
              <label className="field field-span-2"><span>Causes / threats (comma separated)</span><input value={asArray(row.causes).map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'causes', splitCsv(event.target.value)))} /></label>
              <label className="field field-span-2"><span>Consequences (comma separated)</span><input value={asArray(row.consequences).map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'consequences', splitCsv(event.target.value)))} /></label>
              <label className="field field-span-2"><span>Affected receptors (comma separated)</span><input value={asArray(row.affected_receptors).map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'affected_receptors', splitCsv(event.target.value)))} /></label>
              <label className="field field-span-2"><span>Preventive barriers (comma separated)</span><input value={asArray(row.existing_preventive_barriers).map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'existing_preventive_barriers', splitCsv(event.target.value)))} /></label>
              <label className="field field-span-2"><span>Mitigative barriers (comma separated)</span><input value={asArray(row.existing_mitigative_barriers).map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'existing_mitigative_barriers', splitCsv(event.target.value)))} /></label>
              <label className="field field-span-2"><span>Recommendation / action</span><textarea rows={2} value={stringValue(row.recommendation)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'recommendation', event.target.value))} /></label>
              <label className="field"><span>Action owner</span><input value={stringValue(row.action_owner)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'action_owner', event.target.value))} /></label>
              <label className="field"><span>Action discipline</span><input value={stringValue(row.action_discipline)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'action_discipline', event.target.value))} /></label>
              <label className="field"><span>Action due date</span><input value={stringValue(row.action_due_date)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'action_due_date', event.target.value))} /></label>
              <label className="field"><span>Action status</span><input value={stringValue(row.action_status)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'action_status', event.target.value))} /></label>
              <label className="field field-span-2"><span>Required follow-up studies (comma separated)</span><input value={asArray(row.required_follow_up_studies).map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'required_follow_up_studies', splitCsv(event.target.value)))} /></label>
              <label className="field field-span-2"><span>Source reference IDs (comma separated)</span><input value={asArray(row.source_reference_ids).map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'source_reference_ids', splitCsv(event.target.value)))} /></label>
              <label className="field field-span-2"><span>Source evidence summary</span><textarea rows={2} value={stringValue(row.source_evidence_summary)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'source_evidence_summary', event.target.value))} /></label>
              <label className="field"><span>Provenance mode</span><input value={stringValue(row.provenance_mode)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'provenance_mode', event.target.value))} /></label>
              <label className="field"><span>AI confidence</span><input type="number" step="0.01" value={numberValue(row.ai_confidence)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'ai_confidence', Number(event.target.value)))} /></label>
              <label className="field"><span>Parent row IDs</span><input value={asArray(row.parent_row_ids).map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'parent_row_ids', splitCsv(event.target.value)))} /></label>
              <label className="field"><span>Merge group ID</span><input value={stringValue(row.merge_group_id)} onChange={(event) => onChange('hazid_rows', updateArrayRow(hazidRows, index, 'merge_group_id', event.target.value))} /></label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('hazid_rows', removeArrayRow(hazidRows, index))}>Remove HAZID row</button>
          </div>
        )
      })}
      <button className="secondary-button" type="button" onClick={() => onChange('hazid_rows', pushRow(hazidRows, { row_id: `HAZ-${hazidRows.length + 1}`, area_id: '', operating_mode_id: '', activity_id: '', hazard_category: '', hazard: '', initiating_event: '', scenario_statement: '', causes: [], consequences: [], affected_receptors: ['people'], existing_preventive_barriers: [], existing_mitigative_barriers: [], likelihood_level: 'possible', consequence_level: 'major', qualitative_risk_ranking: '', recommendation: '', action_owner: '', action_discipline: '', action_due_date: '', action_status: 'open', data_gaps: [], assumptions: [], required_follow_up_studies: [], source_reference_ids: [], source_evidence_summary: '', provenance_mode: 'manual', ai_confidence: 0, review_status: 'manual', parent_row_ids: [], merge_group_id: '' }))}>
        Add manual HAZID row
      </button>

      {sectionHeader('Risk Matrix and Actions', 'Review the governed qualitative matrix and maintain manual action records if needed.')}
      <label className="field">
        <span>Risk matrix JSON override</span>
        <textarea
          rows={8}
          value={riskMatrixText}
          onChange={(event) => {
            setRiskMatrixText(event.target.value)
            try {
              const parsed = JSON.parse(event.target.value)
              setRiskMatrixError('')
              onChange('risk_matrix', parsed)
            } catch {
              setRiskMatrixError('Risk matrix JSON is not currently valid.')
            }
          }}
        />
      </label>
      {riskMatrixError ? <InfoBanner tone="warning">{riskMatrixError}</InfoBanner> : null}

      {actionRegister.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`action-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field"><span>Action ID</span><input value={stringValue(row.action_id)} onChange={(event) => onChange('action_register', updateArrayRow(actionRegister, index, 'action_id', event.target.value))} /></label>
              <label className="field"><span>HAZID row ID</span><input value={stringValue(row.hazid_row_id)} onChange={(event) => onChange('action_register', updateArrayRow(actionRegister, index, 'hazid_row_id', event.target.value))} /></label>
              <label className="field field-span-2"><span>Description</span><textarea rows={2} value={stringValue(row.description)} onChange={(event) => onChange('action_register', updateArrayRow(actionRegister, index, 'description', event.target.value))} /></label>
              <label className="field"><span>Owner</span><input value={stringValue(row.owner)} onChange={(event) => onChange('action_register', updateArrayRow(actionRegister, index, 'owner', event.target.value))} /></label>
              <label className="field"><span>Discipline</span><input value={stringValue(row.discipline)} onChange={(event) => onChange('action_register', updateArrayRow(actionRegister, index, 'discipline', event.target.value))} /></label>
              <label className="field"><span>Due date</span><input value={stringValue(row.due_date)} onChange={(event) => onChange('action_register', updateArrayRow(actionRegister, index, 'due_date', event.target.value))} /></label>
              <label className="field"><span>Status</span><input value={stringValue(row.status)} onChange={(event) => onChange('action_register', updateArrayRow(actionRegister, index, 'status', event.target.value))} /></label>
              <label className="field field-span-2"><span>Source reference IDs</span><input value={asArray(row.source_reference_ids).map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('action_register', updateArrayRow(actionRegister, index, 'source_reference_ids', splitCsv(event.target.value)))} /></label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('action_register', removeArrayRow(actionRegister, index))}>Remove action</button>
          </div>
        )
      })}
      <button className="secondary-button" type="button" onClick={() => onChange('action_register', pushRow(actionRegister, { action_id: `ACTION-${actionRegister.length + 1}`, hazid_row_id: '', description: '', owner: '', discipline: '', due_date: '', status: 'open', source_reference_ids: [] }))}>Add manual action</button>

      {sectionHeader('Assumptions, Limitations, and References', 'Capture issue notes, assumptions, and the controlled reference list for the report and audit trail.')}
      <label className="field">
        <span>Selected references (comma separated)</span>
        <input value={selectedReferences.map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('selected_references', splitCsv(event.target.value))} />
      </label>
      <label className="field">
        <span>Assumptions and limitations (one per line)</span>
        <textarea rows={5} value={assumptions.map((item) => stringValue(item)).join('\n')} onChange={(event) => onChange('assumptions_and_limitations', event.target.value.split('\n').map((item) => item.trim()).filter(Boolean))} />
      </label>
    </div>
  )
}

export function HAZIDSavedInputs({ values }: { values: Record<string, InputValue> }) {
  const projectSetup = asObject(values.project_setup)
  const sourceRefs = asArray(values.uploaded_source_refs)
  const facilityAreas = asArray(values.facility_areas)
  const operatingModes = asArray(values.operating_modes)
  const hazardRows = asArray(values.hazid_rows)
  const actions = asArray(values.action_register)
  const references = asArray(values.selected_references)

  return (
    <div className="stack">
      <div className="summary-card-grid">
        <div className="summary-highlight-card">
          <span>Study</span>
          <strong>{stringValue(projectSetup.study_title, 'Not recorded')}</strong>
          <small>{stringValue(projectSetup.facility_name, 'No facility')}</small>
        </div>
        <div className="summary-highlight-card">
          <span>Source refs</span>
          <strong>{sourceRefs.length}</strong>
          <small>Uploaded/manual basis references</small>
        </div>
        <div className="summary-highlight-card">
          <span>Register</span>
          <strong>{hazardRows.length}</strong>
          <small>Editable HAZID rows saved in case inputs</small>
        </div>
      </div>
      <div className="field-grid">
        <div className="readout-card">
          <span>Facility areas</span>
          <strong>{facilityAreas.length}</strong>
        </div>
        <div className="readout-card">
          <span>Operating modes</span>
          <strong>{operatingModes.length}</strong>
        </div>
        <div className="readout-card">
          <span>Actions</span>
          <strong>{actions.length}</strong>
        </div>
      </div>
      {references.length ? (
        <div className="list-stack">
          {references.map((reference, index) => (
            <div key={`reference-${index}`} className="list-row">
              <div>
                <strong>{stringValue(reference)}</strong>
                <span>Selected methodology / reference basis</span>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
