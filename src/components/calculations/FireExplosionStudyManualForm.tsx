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
  if (lowered.includes('fire and explosion') || lowered.includes('fea')) return 'methodology'
  if (lowered.includes('basis of design') || lowered.includes('bod')) return 'basis_of_design'
  if (lowered.includes('appendix') || lowered.includes('flare') || lowered.includes('layout')) return 'layout_appendix'
  if (lowered.includes('hazid')) return 'hazid_output'
  return 'other'
}

export function FireExplosionStudyManualForm({ schema, values, onChange, caseId }: Props) {
  const defaults = useMemo(
    () => ({
      projectSetup: asObject(readDefault(schema, 'project_setup') as InputValue | undefined),
      studyBasis: asObject(readDefault(schema, 'study_basis') as InputValue | undefined),
      uploadedSourceRefs: asArray(readDefault(schema, 'uploaded_source_refs') as InputValue | undefined),
      facilityAreas: asArray(readDefault(schema, 'facility_areas') as InputValue | undefined),
      operatingModes: asArray(readDefault(schema, 'operating_modes') as InputValue | undefined),
      materials: asArray(readDefault(schema, 'hazardous_materials') as InputValue | undefined),
      scenarios: asArray(readDefault(schema, 'fire_explosion_scenarios') as InputValue | undefined),
      actions: asArray(readDefault(schema, 'action_register') as InputValue | undefined),
      assumptions: asArray(readDefault(schema, 'assumptions_and_limitations') as InputValue | undefined),
      references: asArray(readDefault(schema, 'selected_references') as InputValue | undefined),
    }),
    [schema],
  )

  const [availableUploads, setAvailableUploads] = useState<CaseRecord['uploads']>([])
  const projectSetup = asObject(values.project_setup, defaults.projectSetup)
  const studyBasis = asObject(values.study_basis, defaults.studyBasis)
  const uploadedSourceRefs = asArray(values.uploaded_source_refs).length ? asArray(values.uploaded_source_refs) : defaults.uploadedSourceRefs
  const facilityAreas = asArray(values.facility_areas).length ? asArray(values.facility_areas) : defaults.facilityAreas
  const operatingModes = asArray(values.operating_modes).length ? asArray(values.operating_modes) : defaults.operatingModes
  const materials = asArray(values.hazardous_materials).length ? asArray(values.hazardous_materials) : defaults.materials
  const scenarios = asArray(values.fire_explosion_scenarios).length ? asArray(values.fire_explosion_scenarios) : defaults.scenarios
  const actions = asArray(values.action_register).length ? asArray(values.action_register) : defaults.actions
  const assumptions = asArray(values.assumptions_and_limitations).length ? asArray(values.assumptions_and_limitations) : defaults.assumptions
  const selectedReferences = asArray(values.selected_references).length ? asArray(values.selected_references) : defaults.references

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
  if (!facilityAreas.length) validationIssues.push('Add at least one facility area before running the study.')
  if (!operatingModes.length) validationIssues.push('Add at least one operating mode before running the study.')
  if (!materials.length) validationIssues.push('Add at least one representative material before running the study.')
  if (!uploadedSourceRefs.length && !availableUploads.length) validationIssues.push('Upload or register at least one source document for source-assisted scenario drafting.')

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
          <strong>Study setup checks</strong>
          <ul>
            {validationIssues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </InfoBanner>
      ) : null}

      {sectionHeader('Project Setup', 'Define the study identity, signoff metadata, and issue state.') }
      <div className="field-grid">
        {[
          ['project_id', 'Project ID'],
          ['study_title', 'Study title'],
          ['facility_name', 'Facility name'],
          ['facility_type', 'Facility type'],
          ['lifecycle_stage', 'Lifecycle stage'],
          ['prepared_by', 'Prepared by'],
          ['checked_by', 'Checked by'],
          ['approved_by', 'Approved by'],
          ['study_status', 'Study status'],
        ].map(([key, label]) => (
          <label key={key} className="field">
            <span>{label}</span>
            <input value={stringValue(projectSetup[key])} onChange={(event) => onChange('project_setup', { ...projectSetup, [key]: event.target.value })} />
          </label>
        ))}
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
      </div>

      {sectionHeader('Study Basis', 'Capture the governed basis, included consequence modes, and release basis.') }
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
          ['release_basis_mode', 'Release basis mode'],
          ['include_dispersion', 'Include dispersion'],
          ['include_jet_fire', 'Include jet fire'],
          ['include_explosion_screening', 'Include explosion screening'],
          ['authoritative_output_mode', 'Authoritative output mode'],
          ['draft_generation_mode', 'Draft generation mode'],
          ['detailed_explosion_mode', 'Detailed explosion mode'],
          ['impairment_note', 'Impairment note'],
        ].map(([key, label]) => (
          <label key={key} className="field">
            <span>{label}</span>
            <input value={stringValue(studyBasis[key])} onChange={(event) => onChange('study_basis', { ...studyBasis, [key]: event.target.value })} />
          </label>
        ))}
        <label className="field field-span-2">
          <span>Analysis basis notes (one per line)</span>
          <textarea
            rows={4}
            value={asArray(studyBasis.analysis_basis_notes).map((item) => stringValue(item)).join('\n')}
            onChange={(event) =>
              onChange('study_basis', {
                ...studyBasis,
                analysis_basis_notes: event.target.value.split('\n').map((item) => item.trim()).filter(Boolean),
              })
            }
          />
        </label>
      </div>

      {sectionHeader('Uploaded Source Documents', 'Use saved case uploads as the basis for source-assisted scenario drafting.') }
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
          <InfoBanner>Save the draft case first, then upload the fire/explosion methodology and basis documents on the case detail page so they can be referenced here.</InfoBanner>
        )
      ) : (
        <InfoBanner>Save the draft case first to attach methodology and basis documents for source-assisted drafting.</InfoBanner>
      )}

      {uploadedSourceRefs.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`source-${index}`} className="panel card">
            <div className="field-grid">
              {[
                ['source_ref_id', 'Source ref ID'],
                ['source_name', 'Source name'],
                ['source_role', 'Source role'],
                ['source_type', 'Source type'],
                ['section_ref', 'Section reference'],
              ].map(([key, label]) => (
                <label key={key} className={`field ${key === 'source_name' || key === 'section_ref' ? 'field-span-2' : ''}`}>
                  <span>{label}</span>
                  <input value={stringValue(row[key])} onChange={(event) => onChange('uploaded_source_refs', updateArrayRow(uploadedSourceRefs, index, key, event.target.value))} />
                </label>
              ))}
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

      {sectionHeader('Facility Areas', 'Define the main study areas the representative scenarios map onto.') }
      {facilityAreas.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`area-${index}`} className="panel card">
            <div className="field-grid">
              {[
                ['area_id', 'Area ID'],
                ['name', 'Name'],
                ['area_type', 'Area type'],
                ['deck', 'Deck'],
              ].map(([key, label]) => (
                <label key={key} className={key === 'name' ? 'field field-span-2' : 'field'}>
                  <span>{label}</span>
                  <input value={stringValue(row[key])} onChange={(event) => onChange('facility_areas', updateArrayRow(facilityAreas, index, key, event.target.value))} />
                </label>
              ))}
              <label className="field">
                <span>Source X (m)</span>
                <input type="number" value={numberValue(row.source_x_m)} onChange={(event) => onChange('facility_areas', updateArrayRow(facilityAreas, index, 'source_x_m', Number(event.target.value)))} />
              </label>
              <label className="field">
                <span>Source Y (m)</span>
                <input type="number" value={numberValue(row.source_y_m)} onChange={(event) => onChange('facility_areas', updateArrayRow(facilityAreas, index, 'source_y_m', Number(event.target.value)))} />
              </label>
              <label className="field field-span-2">
                <span>Notes</span>
                <textarea rows={2} value={stringValue(row.notes)} onChange={(event) => onChange('facility_areas', updateArrayRow(facilityAreas, index, 'notes', event.target.value))} />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('facility_areas', removeArrayRow(facilityAreas, index))}>
              Remove area
            </button>
          </div>
        )
      })}
      <button className="secondary-button" type="button" onClick={() => onChange('facility_areas', pushRow(facilityAreas, { area_id: `AREA-${facilityAreas.length + 1}`, name: 'New area', area_type: 'process', deck: '', source_x_m: 0, source_y_m: 0, notes: '' }))}>
        Add facility area
      </button>

      {sectionHeader('Operating Modes', 'Define the operating modes used in the representative scenario register.') }
      {operatingModes.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`mode-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field">
                <span>Mode ID</span>
                <input value={stringValue(row.mode_id)} onChange={(event) => onChange('operating_modes', updateArrayRow(operatingModes, index, 'mode_id', event.target.value))} />
              </label>
              <label className="field">
                <span>Name</span>
                <input value={stringValue(row.name)} onChange={(event) => onChange('operating_modes', updateArrayRow(operatingModes, index, 'name', event.target.value))} />
              </label>
              <label className="field field-span-2">
                <span>Description</span>
                <textarea rows={2} value={stringValue(row.description)} onChange={(event) => onChange('operating_modes', updateArrayRow(operatingModes, index, 'description', event.target.value))} />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('operating_modes', removeArrayRow(operatingModes, index))}>
              Remove operating mode
            </button>
          </div>
        )
      })}
      <button className="secondary-button" type="button" onClick={() => onChange('operating_modes', pushRow(operatingModes, { mode_id: `MODE-${operatingModes.length + 1}`, name: 'New mode', description: '' }))}>
        Add operating mode
      </button>

      {sectionHeader('Hazardous Materials', 'Define the representative materials used by the consequence methods.') }
      {materials.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`material-${index}`} className="panel card">
            <div className="field-grid">
              {[
                ['material_id', 'Material ID'],
                ['name', 'Name'],
                ['representative_substance', 'Representative substance'],
                ['phase', 'Phase'],
                ['hazard_class', 'Hazard class'],
              ].map(([key, label]) => (
                <label key={key} className={key === 'representative_substance' ? 'field field-span-2' : 'field'}>
                  <span>{label}</span>
                  <input value={stringValue(row[key])} onChange={(event) => onChange('hazardous_materials', updateArrayRow(materials, index, key, event.target.value))} />
                </label>
              ))}
              {[
                ['molecular_weight_g_mol', 'Molecular weight (g/mol)'],
                ['k_ratio', 'k ratio'],
                ['gas_constant_j_kgk', 'Gas constant (J/kgK)'],
                ['liquid_density_kg_m3', 'Liquid density (kg/m3)'],
                ['lower_heating_value_mj_kg', 'LHV (MJ/kg)'],
                ['flammable_endpoint_ppm', 'Flammable endpoint (ppm)'],
                ['toxic_endpoint_ppm', 'Toxic endpoint (ppm)'],
              ].map(([key, label]) => (
                <label key={key} className="field">
                  <span>{label}</span>
                  <input type="number" value={numberValue(row[key])} onChange={(event) => onChange('hazardous_materials', updateArrayRow(materials, index, key, Number(event.target.value)))} />
                </label>
              ))}
              <label className="field field-span-2">
                <span>Composition lines (one per line)</span>
                <textarea
                  rows={4}
                  value={asArray(row.composition_lines).map((item) => stringValue(item)).join('\n')}
                  onChange={(event) => onChange('hazardous_materials', updateArrayRow(materials, index, 'composition_lines', event.target.value.split('\n').map((item) => item.trim()).filter(Boolean)))}
                />
              </label>
              <label className="field field-span-2">
                <span>Notes</span>
                <textarea rows={2} value={stringValue(row.notes)} onChange={(event) => onChange('hazardous_materials', updateArrayRow(materials, index, 'notes', event.target.value))} />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('hazardous_materials', removeArrayRow(materials, index))}>
              Remove material
            </button>
          </div>
        )
      })}
      <button className="secondary-button" type="button" onClick={() => onChange('hazardous_materials', pushRow(materials, { material_id: `MAT-${materials.length + 1}`, name: 'New material', representative_substance: '', phase: 'gas', hazard_class: 'flammable_gas', molecular_weight_g_mol: 18.5, k_ratio: 1.28, gas_constant_j_kgk: 449, liquid_density_kg_m3: 650, lower_heating_value_mj_kg: 48, flammable_endpoint_ppm: 25000, toxic_endpoint_ppm: 1500, composition_lines: ['Methane,16.043,1.0'], notes: '' }))}>
        Add material
      </button>

      {sectionHeader('Scenario Register', 'Drafted scenarios can be reviewed, edited, rejected, or supplemented with manual rows here.') }
      {!scenarios.length ? <InfoBanner>Run the case to generate draft scenarios from the uploaded basis documents, or add manual scenarios now.</InfoBanner> : null}
      {scenarios.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`scenario-${index}`} className="panel card">
            <div className="field-grid">
              {[
                ['scenario_id', 'Scenario ID'],
                ['area_id', 'Area ID'],
                ['operating_mode_id', 'Operating mode ID'],
                ['hazard_theme', 'Hazard theme'],
                ['scenario_title', 'Scenario title'],
                ['representative_material_id', 'Material ID'],
                ['release_kind', 'Release kind'],
                ['release_rate_mode', 'Release rate mode'],
                ['weather_case_name', 'Weather case name'],
                ['stability_class', 'Stability class'],
              ].map(([key, label]) => (
                <label key={key} className={key === 'scenario_title' ? 'field field-span-2' : 'field'}>
                  <span>{label}</span>
                  <input value={stringValue(row[key])} onChange={(event) => onChange('fire_explosion_scenarios', updateArrayRow(scenarios, index, key, event.target.value))} />
                </label>
              ))}
              {[
                ['nominal_hole_mm', 'Nominal hole (mm)'],
                ['operating_pressure_barg', 'Pressure (barg)'],
                ['operating_temperature_c', 'Temperature (C)'],
                ['inventory_kg', 'Inventory (kg)'],
                ['release_duration_s', 'Release duration (s)'],
                ['release_height_m', 'Release height (m)'],
                ['manual_mass_rate_kg_s', 'Manual mass rate (kg/s)'],
                ['wind_speed_m_s', 'Wind speed (m/s)'],
                ['wind_direction_probability', 'Wind direction probability'],
                ['target_concentration_ppm', 'Target concentration (ppm)'],
                ['jet_fire_threshold_kw_m2', 'Jet fire threshold (kW/m2)'],
                ['explosion_overpressure_threshold_kpa', 'Explosion threshold (kPa)'],
                ['explosion_damage_radius_factor', 'Explosion radius factor'],
                ['pool_fire_threshold_kw_m2', 'Pool fire threshold (kW/m2)'],
                ['pool_fire_bund_area_m2', 'Pool fire bund area (m2)'],
                ['pool_fire_bund_wall_height_m', 'Pool fire bund wall height (m)'],
                ['pool_fire_unconfined_depth_m', 'Pool fire unconfined depth (m)'],
                ['draft_confidence', 'Draft confidence'],
              ].map(([key, label]) => (
                <label key={key} className="field">
                  <span>{label}</span>
                  <input type="number" value={numberValue(row[key])} onChange={(event) => onChange('fire_explosion_scenarios', updateArrayRow(scenarios, index, key, Number(event.target.value)))} />
                </label>
              ))}
              <label className="field">
                <span>Review status</span>
                <select value={stringValue(row.review_status, 'draft')} onChange={(event) => onChange('fire_explosion_scenarios', updateArrayRow(scenarios, index, 'review_status', event.target.value))}>
                  {['draft', 'accepted', 'edited', 'manual', 'rejected'].map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Provenance mode</span>
                <select value={stringValue(row.provenance_mode, 'source_draft')} onChange={(event) => onChange('fire_explosion_scenarios', updateArrayRow(scenarios, index, 'provenance_mode', event.target.value))}>
                  {['source_draft', 'manual', 'edited'].map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Pool fire confinement mode</span>
                <select value={stringValue(row.pool_fire_confinement_mode)} onChange={(event) => onChange('fire_explosion_scenarios', updateArrayRow(scenarios, index, 'pool_fire_confinement_mode', event.target.value))}>
                  <option value="">Not configured</option>
                  <option value="bunded">Bunded</option>
                  <option value="unconfined">Unconfined</option>
                </select>
              </label>
              <label className="field field-span-2">
                <span>Scenario statement</span>
                <textarea rows={2} value={stringValue(row.scenario_statement)} onChange={(event) => onChange('fire_explosion_scenarios', updateArrayRow(scenarios, index, 'scenario_statement', event.target.value))} />
              </label>
              {[
                ['consequence_modes', 'Consequence modes (comma separated)'],
                ['existing_barriers', 'Existing barriers (comma separated)'],
                ['recommendations', 'Recommendations (comma separated)'],
                ['required_follow_up_studies', 'Required follow-up studies (comma separated)'],
                ['data_gaps', 'Data gaps (comma separated)'],
                ['assumptions', 'Assumptions (comma separated)'],
                ['source_reference_ids', 'Source reference IDs (comma separated)'],
              ].map(([key, label]) => (
                <label key={key} className="field field-span-2">
                  <span>{label}</span>
                  <input value={asArray(row[key]).map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('fire_explosion_scenarios', updateArrayRow(scenarios, index, key, splitCsv(event.target.value)))} />
                </label>
              ))}
              <label className="field field-span-2">
                <span>Source evidence summary</span>
                <textarea rows={2} value={stringValue(row.source_evidence_summary)} onChange={(event) => onChange('fire_explosion_scenarios', updateArrayRow(scenarios, index, 'source_evidence_summary', event.target.value))} />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('fire_explosion_scenarios', removeArrayRow(scenarios, index))}>
              Remove scenario
            </button>
          </div>
        )
      })}
      <button className="secondary-button" type="button" onClick={() => onChange('fire_explosion_scenarios', pushRow(scenarios, { scenario_id: `FEA-${scenarios.length + 1}`, area_id: '', operating_mode_id: '', hazard_theme: 'manual_case', scenario_title: 'Manual scenario', scenario_statement: '', representative_material_id: materials[0] && typeof materials[0] === 'object' && !Array.isArray(materials[0]) ? stringValue((materials[0] as Record<string, InputValue>).material_id) : '', release_kind: 'gas', release_rate_mode: 'manual', nominal_hole_mm: 25, operating_pressure_barg: 10, operating_temperature_c: 25, inventory_kg: 1000, release_duration_s: 300, release_height_m: 3, manual_mass_rate_kg_s: 5, weather_case_name: 'Stability D / 3.5 m/s', stability_class: 'D', wind_speed_m_s: 3.5, wind_direction_probability: 1, consequence_modes: ['dispersion', 'jet_fire'], target_concentration_ppm: 25000, jet_fire_threshold_kw_m2: 12.5, explosion_overpressure_threshold_kpa: 7, explosion_damage_radius_factor: 0.45, pool_fire_threshold_kw_m2: 12.5, pool_fire_confinement_mode: '', pool_fire_bund_area_m2: 0, pool_fire_bund_wall_height_m: 0, pool_fire_unconfined_depth_m: 0, existing_barriers: [], recommendations: [], required_follow_up_studies: [], data_gaps: [], assumptions: [], source_reference_ids: [], source_evidence_summary: '', provenance_mode: 'manual', draft_confidence: 0, review_status: 'manual' }))}>
        Add manual scenario
      </button>

      {sectionHeader('Actions and Notes', 'Track recommendations and report-level assumptions for the study outputs.') }
      {actions.map((entry, index) => {
        const row = asObject(entry)
        return (
          <div key={`action-${index}`} className="panel card">
            <div className="field-grid">
              {[
                ['action_id', 'Action ID'],
                ['scenario_id', 'Scenario ID'],
                ['owner', 'Owner'],
                ['discipline', 'Discipline'],
                ['due_date', 'Due date'],
                ['status', 'Status'],
              ].map(([key, label]) => (
                <label key={key} className="field">
                  <span>{label}</span>
                  <input value={stringValue(row[key])} onChange={(event) => onChange('action_register', updateArrayRow(actions, index, key, event.target.value))} />
                </label>
              ))}
              <label className="field field-span-2">
                <span>Description</span>
                <textarea rows={2} value={stringValue(row.description)} onChange={(event) => onChange('action_register', updateArrayRow(actions, index, 'description', event.target.value))} />
              </label>
              <label className="field field-span-2">
                <span>Source reference IDs (comma separated)</span>
                <input value={asArray(row.source_reference_ids).map((item) => stringValue(item)).join(', ')} onChange={(event) => onChange('action_register', updateArrayRow(actions, index, 'source_reference_ids', splitCsv(event.target.value)))} />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('action_register', removeArrayRow(actions, index))}>
              Remove action
            </button>
          </div>
        )
      })}
      <button className="secondary-button" type="button" onClick={() => onChange('action_register', pushRow(actions, { action_id: `ACTION-${actions.length + 1}`, scenario_id: '', description: '', owner: '', discipline: '', due_date: '', status: 'open', source_reference_ids: [] }))}>
        Add manual action
      </button>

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

export function FireExplosionStudySavedInputs({ values }: { values: Record<string, InputValue> }) {
  const projectSetup = asObject(values.project_setup)
  const sources = asArray(values.uploaded_source_refs)
  const areas = asArray(values.facility_areas)
  const materials = asArray(values.hazardous_materials)
  const scenarios = asArray(values.fire_explosion_scenarios)
  const actions = asArray(values.action_register)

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
          <strong>{sources.length}</strong>
          <small>Uploaded/manual basis references</small>
        </div>
        <div className="summary-highlight-card">
          <span>Scenarios</span>
          <strong>{scenarios.length}</strong>
          <small>Editable study scenarios saved in case inputs</small>
        </div>
      </div>
      <div className="field-grid">
        <div className="readout-card">
          <span>Facility areas</span>
          <strong>{areas.length}</strong>
        </div>
        <div className="readout-card">
          <span>Materials</span>
          <strong>{materials.length}</strong>
        </div>
        <div className="readout-card">
          <span>Actions</span>
          <strong>{actions.length}</strong>
        </div>
      </div>
    </div>
  )
}
