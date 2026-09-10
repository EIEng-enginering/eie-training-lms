import { useMemo } from 'react'

import type { InputValue, ModuleDetail } from './types'
import { InfoBanner } from './ui'

type Props = {
  schema: ModuleDetail['inputSchema']
  values: Record<string, InputValue>
  onChange: (name: string, value: InputValue) => void
  caseId?: string
}

const BASIS_DEFAULT = 'IOGP-434-01-2006-2015-demo'
const EQUIPMENT_OPTIONS = [
  ['steel_process_pipes', 'Steel process pipes'],
  ['flanged_joints', 'Flanged joints'],
  ['manual_valves', 'Manual valves'],
  ['actuated_valves', 'Actuated valves'],
  ['instrument_connections', 'Instrument connections'],
  ['process_pressure_vessels', 'Process pressure vessels'],
  ['centrifugal_pumps', 'Centrifugal pumps'],
] as const

const REFERENCE_OPTIONS = [
  'REF-IOGP-434-01',
  'REF-IOGP-434-02',
  'REF-IOGP-434-03',
  'REF-IOGP-434-04',
  'REF-PLOFAM-2',
  'REF-HSE-FRED',
  'REF-PGS3',
  'REF-FLANDERS-HANDBOEK-2025',
  'REF-RIVM-BEVB-2022-0169',
  'REF-DNV-PIPELINES-2025',
  'REF-PARLOC-2012',
  'REF-EGIG-12',
  'REF-CONCAWE-8-25',
  'REF-BLOWOUT-LOWC',
  'REF-HCR-2016-2021-XLSX',
]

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

function booleanValue(value: unknown, fallback = false) {
  return typeof value === 'boolean' ? value : fallback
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

export function LeakFrequencyManualForm({ schema, values, onChange, caseId }: Props) {
  const defaults = useMemo(
    () => ({
      projectSetup: asObject(readDefault(schema, 'project_setup') as InputValue | undefined),
      systems: asArray(readDefault(schema, 'systems') as InputValue | undefined),
      partCountRows: asArray(readDefault(schema, 'part_count_rows') as InputValue | undefined),
      adjustmentFactors: asArray(readDefault(schema, 'adjustment_factors') as InputValue | undefined),
      scenarioFactors: asArray(readDefault(schema, 'scenario_factors') as InputValue | undefined),
      runSettings: asObject(readDefault(schema, 'run_settings') as InputValue | undefined),
      datasets: asObject(readDefault(schema, 'datasets') as InputValue | undefined),
      selectedReferences: asArray(readDefault(schema, 'selected_references') as InputValue | undefined),
      notes: asArray(readDefault(schema, 'notes_and_assumptions') as InputValue | undefined),
    }),
    [schema],
  )

  const projectSetup = asObject(values.project_setup, defaults.projectSetup)
  const systems = asArray(values.systems).length ? asArray(values.systems) : defaults.systems
  const partCountRows = asArray(values.part_count_rows).length ? asArray(values.part_count_rows) : defaults.partCountRows
  const adjustmentFactors = asArray(values.adjustment_factors).length ? asArray(values.adjustment_factors) : defaults.adjustmentFactors
  const scenarioFactors = asArray(values.scenario_factors).length ? asArray(values.scenario_factors) : defaults.scenarioFactors
  const runSettings = asObject(values.run_settings, defaults.runSettings)
  const selectedReferences = asArray(values.selected_references).length ? asArray(values.selected_references) : defaults.selectedReferences
  const notes = asArray(values.notes_and_assumptions).length ? asArray(values.notes_and_assumptions) : defaults.notes

  const basisOptions = useMemo(() => {
    return [BASIS_DEFAULT]
  }, [])

  function updateSection(name: string, value: InputValue) {
    onChange(name, value)
  }

  return (
    <div className="stack">
      {sectionHeader(
        'Project Setup',
        'Define the facility scope, default source basis, and system boundary before counting equipment from the P&IDs.',
      )}
      <div className="field-grid">
        <label className="field">
          <span>Project ID</span>
          <input
            value={stringValue(projectSetup.project_id)}
            onChange={(event) => updateSection('project_setup', { ...projectSetup, project_id: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Facility type</span>
          <select
            value={stringValue(projectSetup.facility_type)}
            onChange={(event) => updateSection('project_setup', { ...projectSetup, facility_type: event.target.value })}
          >
            {['offshore topsides', 'onshore chemical', 'onshore petrochemical', 'onshore oil and gas', 'pipeline', 'storage terminal', 'well facility'].map(
              (option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ),
            )}
          </select>
        </label>
        <label className="field">
          <span>Region</span>
          <input
            value={stringValue(projectSetup.region)}
            onChange={(event) => updateSection('project_setup', { ...projectSetup, region: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Jurisdiction</span>
          <input
            value={stringValue(projectSetup.jurisdiction)}
            onChange={(event) => updateSection('project_setup', { ...projectSetup, jurisdiction: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Default frequency basis</span>
          <select
            value={stringValue(projectSetup.default_frequency_basis, BASIS_DEFAULT)}
            onChange={(event) => updateSection('project_setup', { ...projectSetup, default_frequency_basis: event.target.value })}
          >
            {basisOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <small>The bundled demonstration basis is a curated 434-01 starter set.</small>
        </label>
        <label className="field field-span-2">
          <span>Description</span>
          <textarea
            rows={3}
            value={stringValue(projectSetup.description)}
            onChange={(event) => updateSection('project_setup', { ...projectSetup, description: event.target.value })}
          />
        </label>
      </div>

      {sectionHeader(
        'Systems / Isolatable Sections',
        'Set the process-system boundaries and selected basis so pipework, equipment, and storage items are not mixed across incompatible source definitions.',
      )}
      <div className="gas-chip-editor-header">
        <small>Each system carries its own basis and boundary notes for traceability.</small>
        <button
          className="secondary-button"
          type="button"
          onClick={() =>
            updateSection('systems', [
              ...systems,
              {
                system_name: `System ${systems.length + 1}`,
                pid_number: '',
                pid_revision: '',
                fluid: '',
                phase: '',
                operating_pressure_barg: '',
                operating_temperature_c: '',
                inventory_kg: '',
                isolation_philosophy: '',
                segment_kind: 'process_unit',
                selected_basis: BASIS_DEFAULT,
                basis_reason: '',
              },
            ])
          }
        >
          Add system
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>System</th>
              <th>P&amp;ID</th>
              <th>Fluid</th>
              <th>Phase</th>
              <th>Segment kind</th>
              <th>Basis</th>
              <th>Reason</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {systems.map((system, index) => {
              const row = asObject(system as InputValue)
              return (
                <tr key={`system-${index}`}>
                  <td><input value={stringValue(row.system_name)} onChange={(event) => updateSection('systems', updateArrayRow(systems, index, 'system_name', event.target.value))} /></td>
                  <td><input value={stringValue(row.pid_number)} onChange={(event) => updateSection('systems', updateArrayRow(systems, index, 'pid_number', event.target.value))} /></td>
                  <td><input value={stringValue(row.fluid)} onChange={(event) => updateSection('systems', updateArrayRow(systems, index, 'fluid', event.target.value))} /></td>
                  <td><input value={stringValue(row.phase)} onChange={(event) => updateSection('systems', updateArrayRow(systems, index, 'phase', event.target.value))} /></td>
                  <td>
                    <select value={stringValue(row.segment_kind, 'process_unit')} onChange={(event) => updateSection('systems', updateArrayRow(systems, index, 'segment_kind', event.target.value))}>
                      {['process_unit', 'topsides', 'inter-unit', 'cross-country pipeline', 'riser', 'subsea equipment', 'storage_associated'].map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select value={stringValue(row.selected_basis, BASIS_DEFAULT)} onChange={(event) => updateSection('systems', updateArrayRow(systems, index, 'selected_basis', event.target.value))}>
                      {basisOptions.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td><input value={stringValue(row.basis_reason)} onChange={(event) => updateSection('systems', updateArrayRow(systems, index, 'basis_reason', event.target.value))} /></td>
                  <td>
                    <button className="ghost-button" type="button" onClick={() => updateSection('systems', systems.filter((_, rowIndex) => rowIndex !== index))}>
                      Remove
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {sectionHeader(
        'P&ID Parts Count',
        'Count items by canonical equipment type. Instrument connections should stay bundled and not be double-counted as separate flanges or small-bore valves.',
      )}
      <div className="gas-chip-editor-header">
        <small>Use canonical types for the calculation. The notes field can capture the original P&amp;ID label and counting boundary.</small>
        <button
          className="secondary-button"
          type="button"
          onClick={() =>
            updateSection('part_count_rows', [
              ...partCountRows,
              {
                system_name: stringValue(asObject(systems[0] as InputValue).system_name, 'System 1'),
                pid_reference: '',
                tag_number: '',
                user_equipment_label: '',
                canonical_equipment_type: 'manual_valves',
                count: 1,
                length_m: '',
                nominal_diameter_mm: '',
                connection_diameter_mm: '',
                largest_connection_mm: '',
                source_basis: BASIS_DEFAULT,
                notes: '',
                disabled: false,
              },
            ])
          }
        >
          Add row
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>System</th>
              <th>Tag</th>
              <th>Label</th>
              <th>Type</th>
              <th>Count</th>
              <th>Length (m)</th>
              <th>Nominal dia (mm)</th>
              <th>Conn. dia (mm)</th>
              <th>Largest conn. (mm)</th>
              <th>Basis</th>
              <th>Disabled</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {partCountRows.map((partRow, index) => {
              const row = asObject(partRow as InputValue)
              return (
                <tr key={`part-${index}`}>
                  <td>
                    <select value={stringValue(row.system_name)} onChange={(event) => updateSection('part_count_rows', updateArrayRow(partCountRows, index, 'system_name', event.target.value))}>
                      {systems.map((system, systemIndex) => {
                        const systemRow = asObject(system as InputValue)
                        return (
                          <option key={`system-option-${systemIndex}`} value={stringValue(systemRow.system_name)}>
                            {stringValue(systemRow.system_name)}
                          </option>
                        )
                      })}
                    </select>
                  </td>
                  <td><input value={stringValue(row.tag_number)} onChange={(event) => updateSection('part_count_rows', updateArrayRow(partCountRows, index, 'tag_number', event.target.value))} /></td>
                  <td><input value={stringValue(row.user_equipment_label)} onChange={(event) => updateSection('part_count_rows', updateArrayRow(partCountRows, index, 'user_equipment_label', event.target.value))} /></td>
                  <td>
                    <select value={stringValue(row.canonical_equipment_type, 'manual_valves')} onChange={(event) => updateSection('part_count_rows', updateArrayRow(partCountRows, index, 'canonical_equipment_type', event.target.value))}>
                      {EQUIPMENT_OPTIONS.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td><input type="number" value={stringValue(row.count, '1')} onChange={(event) => updateSection('part_count_rows', updateArrayRow(partCountRows, index, 'count', event.target.value === '' ? '' : Number(event.target.value)))} /></td>
                  <td><input type="number" value={stringValue(row.length_m)} onChange={(event) => updateSection('part_count_rows', updateArrayRow(partCountRows, index, 'length_m', event.target.value === '' ? '' : Number(event.target.value)))} /></td>
                  <td><input type="number" value={stringValue(row.nominal_diameter_mm)} onChange={(event) => updateSection('part_count_rows', updateArrayRow(partCountRows, index, 'nominal_diameter_mm', event.target.value === '' ? '' : Number(event.target.value)))} /></td>
                  <td><input type="number" value={stringValue(row.connection_diameter_mm)} onChange={(event) => updateSection('part_count_rows', updateArrayRow(partCountRows, index, 'connection_diameter_mm', event.target.value === '' ? '' : Number(event.target.value)))} /></td>
                  <td><input type="number" value={stringValue(row.largest_connection_mm)} onChange={(event) => updateSection('part_count_rows', updateArrayRow(partCountRows, index, 'largest_connection_mm', event.target.value === '' ? '' : Number(event.target.value)))} /></td>
                  <td>
                    <select value={stringValue(row.source_basis, BASIS_DEFAULT)} onChange={(event) => updateSection('part_count_rows', updateArrayRow(partCountRows, index, 'source_basis', event.target.value))}>
                      {basisOptions.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input type="checkbox" checked={booleanValue(row.disabled)} onChange={(event) => updateSection('part_count_rows', updateArrayRow(partCountRows, index, 'disabled', event.target.checked))} />
                  </td>
                  <td>
                    <button className="ghost-button" type="button" onClick={() => updateSection('part_count_rows', partCountRows.filter((_, rowIndex) => rowIndex !== index))}>
                      Remove
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {sectionHeader('Adjustment Factors', 'Apply factors explicitly and keep the justification visible in the saved case and exported result.')}
      <div className="gas-chip-editor-header">
        <small>Factors never overwrite the source basis. They multiply the base row frequency and remain auditable.</small>
        <button
          className="secondary-button"
          type="button"
          onClick={() =>
            updateSection('adjustment_factors', [
              ...adjustmentFactors,
              { name: `factor_${adjustmentFactors.length + 1}`, value: 1, justification: '', applies_to_system: '', applies_to_equipment_type: '', applies_to_basis: '' },
            ])
          }
        >
          Add factor
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Value</th>
              <th>System</th>
              <th>Equipment type</th>
              <th>Basis</th>
              <th>Justification</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {adjustmentFactors.map((factorRow, index) => {
              const row = asObject(factorRow as InputValue)
              return (
                <tr key={`factor-${index}`}>
                  <td><input value={stringValue(row.name)} onChange={(event) => updateSection('adjustment_factors', updateArrayRow(adjustmentFactors, index, 'name', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.value, '1')} onChange={(event) => updateSection('adjustment_factors', updateArrayRow(adjustmentFactors, index, 'value', event.target.value === '' ? '' : Number(event.target.value)))} /></td>
                  <td><input value={stringValue(row.applies_to_system)} onChange={(event) => updateSection('adjustment_factors', updateArrayRow(adjustmentFactors, index, 'applies_to_system', event.target.value))} /></td>
                  <td><input value={stringValue(row.applies_to_equipment_type)} onChange={(event) => updateSection('adjustment_factors', updateArrayRow(adjustmentFactors, index, 'applies_to_equipment_type', event.target.value))} /></td>
                  <td><input value={stringValue(row.applies_to_basis)} onChange={(event) => updateSection('adjustment_factors', updateArrayRow(adjustmentFactors, index, 'applies_to_basis', event.target.value))} /></td>
                  <td><input value={stringValue(row.justification)} onChange={(event) => updateSection('adjustment_factors', updateArrayRow(adjustmentFactors, index, 'justification', event.target.value))} /></td>
                  <td>
                    <button className="ghost-button" type="button" onClick={() => updateSection('adjustment_factors', adjustmentFactors.filter((_, rowIndex) => rowIndex !== index))}>
                      Remove
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {sectionHeader('Scenario / Event Tree Factors', 'Optional scenario rows multiply leak frequencies by explicit branch probabilities when you want scenario-frequency outputs.')}
      <div className="gas-chip-editor-header">
        <small>Keep disabled unless you want event-tree style scenario frequencies in addition to pure leak-frequency outputs.</small>
        <button
          className="secondary-button"
          type="button"
          onClick={() =>
            updateSection('scenario_factors', [
              ...scenarioFactors,
              { scenario_name: `Scenario ${scenarioFactors.length + 1}`, applies_to_system: '', applies_to_hole_size_class: '', branch_probability: 0.1, notes: '' },
            ])
          }
        >
          Add scenario factor
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>System</th>
              <th>Hole-size class</th>
              <th>Probability</th>
              <th>Notes</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {scenarioFactors.map((factorRow, index) => {
              const row = asObject(factorRow as InputValue)
              return (
                <tr key={`scenario-${index}`}>
                  <td><input value={stringValue(row.scenario_name)} onChange={(event) => updateSection('scenario_factors', updateArrayRow(scenarioFactors, index, 'scenario_name', event.target.value))} /></td>
                  <td><input value={stringValue(row.applies_to_system)} onChange={(event) => updateSection('scenario_factors', updateArrayRow(scenarioFactors, index, 'applies_to_system', event.target.value))} /></td>
                  <td>
                    <select value={stringValue(row.applies_to_hole_size_class)} onChange={(event) => updateSection('scenario_factors', updateArrayRow(scenarioFactors, index, 'applies_to_hole_size_class', event.target.value))}>
                      <option value="">All bins</option>
                      {['1-3', '3-10', '10-50', '50-150', 'gt150'].map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td><input type="number" step="0.0001" value={stringValue(row.branch_probability, '0.1')} onChange={(event) => updateSection('scenario_factors', updateArrayRow(scenarioFactors, index, 'branch_probability', event.target.value === '' ? '' : Number(event.target.value)))} /></td>
                  <td><input value={stringValue(row.notes)} onChange={(event) => updateSection('scenario_factors', updateArrayRow(scenarioFactors, index, 'notes', event.target.value))} /></td>
                  <td>
                    <button className="ghost-button" type="button" onClick={() => updateSection('scenario_factors', scenarioFactors.filter((_, rowIndex) => rowIndex !== index))}>
                      Remove
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {sectionHeader('Run Settings and Reference Register', 'Choose the representative-hole method, decide whether to include scenario factors, and select the references you want to highlight in the report.')}
      <div className="field-grid">
        <label className="field">
          <span>Representative hole method</span>
          <select
            value={stringValue(runSettings.representative_hole_method, 'geometric_mean')}
            onChange={(event) => updateSection('run_settings', { ...runSettings, representative_hole_method: event.target.value })}
          >
            <option value="geometric_mean">Geometric mean</option>
            <option value="upper_bound">Upper bound</option>
            <option value="arithmetic_mean">Arithmetic mean</option>
            <option value="area_equivalent">Area-equivalent mean</option>
            <option value="user_defined">User defined</option>
          </select>
        </label>
        <label className="field">
          <span>User-defined hole (mm)</span>
          <input
            type="number"
            value={stringValue(runSettings.user_defined_rep_hole_mm)}
            onChange={(event) => updateSection('run_settings', { ...runSettings, user_defined_rep_hole_mm: event.target.value === '' ? '' : Number(event.target.value) })}
          />
        </label>
        <label className="field">
          <span>Include event tree / scenario factors</span>
          <input
            type="checkbox"
            checked={booleanValue(runSettings.include_event_tree)}
            onChange={(event) => updateSection('run_settings', { ...runSettings, include_event_tree: event.target.checked })}
          />
        </label>
      </div>

      <InfoBanner tone="warning">
        The bundled dataset is explicitly demonstration-only. Import a curated CSV/XLSX basis before using this module for project work.
      </InfoBanner>

      {sectionHeader('Curated Dataset Import', 'Dataset import is not available in this training-site build; enter values manually.')}
      <div className="stack">
        <InfoBanner tone="warning">
          Dataset import is not available in this training-site build. Use the bundled demonstration basis or enter reviewed frequency values manually.
        </InfoBanner>
        <div className="button-row">
          <input type="file" accept=".csv,.xlsx,.xls" disabled />
          <button className="secondary-button" type="button" disabled>
            Dataset import unavailable
          </button>
          <button className="ghost-button" type="button" disabled>
            Remove imported dataset unavailable
          </button>
        </div>
      </div>

      {sectionHeader('Selected References and Assumptions', 'The selected references are listed in the report and help the Q&A tab explain why a source is recommended.')}
      <div className="field-grid">
        {REFERENCE_OPTIONS.map((referenceCode) => {
          const isChecked = selectedReferences.some((value) => String(value) === referenceCode)
          return (
            <label key={referenceCode} className="field checkbox-field">
              <span>{referenceCode}</span>
              <input
                type="checkbox"
                checked={isChecked}
                onChange={(event) => {
                  const next = event.target.checked
                    ? [...selectedReferences, referenceCode]
                    : selectedReferences.filter((value) => String(value) !== referenceCode)
                  updateSection('selected_references', next)
                }}
              />
            </label>
          )
        })}
      </div>
      <div className="gas-chip-editor-header">
        <small>Capture assumptions that affect counting boundaries, basis selection, and any adjustment factors.</small>
        <button className="secondary-button" type="button" onClick={() => updateSection('notes_and_assumptions', [...notes, ''])}>
          Add note
        </button>
      </div>
      <div className="stack">
        {notes.map((note, index) => (
          <div key={`note-${index}`} className="button-row">
            <input
              value={stringValue(note)}
              onChange={(event) =>
                updateSection(
                  'notes_and_assumptions',
                  notes.map((entry, noteIndex) => (noteIndex === index ? event.target.value : entry)),
                )
              }
            />
            <button className="ghost-button" type="button" onClick={() => updateSection('notes_and_assumptions', notes.filter((_, noteIndex) => noteIndex !== index))}>
              Remove
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

function SummaryTable({
  title,
  rows,
  columns,
}: {
  title: string
  rows: Array<Record<string, InputValue>>
  columns: string[]
}) {
  if (!rows.length) {
    return null
  }
  return (
    <div className="stack">
      <div className="gas-form-section-header">
        <div>
          <h3>{title}</h3>
        </div>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column}>{column.replace(/_/g, ' ')}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${title}-${index}`}>
                {columns.map((column) => (
                  <td key={column}>{stringValue(row[column])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function LeakFrequencySavedInputs({ values }: { values: Record<string, InputValue> }) {
  const projectSetup = asObject(values.project_setup)
  const runSettings = asObject(values.run_settings)
  const systems = asArray(values.systems)
    .map((entry) => asObject(entry))
    .filter((entry): entry is Record<string, InputValue> => Boolean(entry))
  const partCountRows = asArray(values.part_count_rows)
    .map((entry) => asObject(entry))
    .filter((entry): entry is Record<string, InputValue> => Boolean(entry))
  const adjustmentFactors = asArray(values.adjustment_factors)
    .map((entry) => asObject(entry))
    .filter((entry): entry is Record<string, InputValue> => Boolean(entry))
  const scenarioFactors = asArray(values.scenario_factors)
    .map((entry) => asObject(entry))
    .filter((entry): entry is Record<string, InputValue> => Boolean(entry))
  const selectedReferences = asArray(values.selected_references)
  const notes = asArray(values.notes_and_assumptions)

  return (
    <div className="stack">
      <div className="field-grid">
        {Object.entries(projectSetup).map(([key, value]) => (
          <div key={key} className="readout-card">
            <span>{key.replace(/_/g, ' ')}</span>
            <strong>{stringValue(value)}</strong>
          </div>
        ))}
        {Object.entries(runSettings).map(([key, value]) => (
          <div key={key} className="readout-card">
            <span>{key.replace(/_/g, ' ')}</span>
            <strong>{stringValue(value)}</strong>
          </div>
        ))}
      </div>

      <SummaryTable
        title="Systems"
        rows={systems}
        columns={['system_name', 'pid_number', 'fluid', 'phase', 'segment_kind', 'selected_basis', 'basis_reason']}
      />
      <SummaryTable
        title="Part Count Rows"
        rows={partCountRows}
        columns={[
          'system_name',
          'pid_reference',
          'tag_number',
          'user_equipment_label',
          'canonical_equipment_type',
          'count',
          'length_m',
          'nominal_diameter_mm',
          'connection_diameter_mm',
          'largest_connection_mm',
          'source_basis',
          'disabled',
        ]}
      />
      <SummaryTable
        title="Adjustment Factors"
        rows={adjustmentFactors}
        columns={['name', 'value', 'applies_to_system', 'applies_to_equipment_type', 'applies_to_basis', 'justification']}
      />
      <SummaryTable
        title="Scenario Factors"
        rows={scenarioFactors}
        columns={['scenario_name', 'applies_to_system', 'applies_to_hole_size_class', 'branch_probability', 'notes']}
      />

      {selectedReferences.length ? (
        <div className="stack">
          <div className="gas-form-section-header">
            <div>
              <h3>Selected references</h3>
            </div>
          </div>
          <div className="chip-row">
            {selectedReferences.map((referenceCode) => (
              <span key={String(referenceCode)} className="chip">
                {stringValue(referenceCode)}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {notes.length ? (
        <div className="stack">
          <div className="gas-form-section-header">
            <div>
              <h3>Notes and assumptions</h3>
            </div>
          </div>
          <div className="list-stack">
            {notes.map((note, index) => (
              <div key={`saved-note-${index}`} className="list-row">
                <div>
                  <strong>Note {index + 1}</strong>
                  <span>{stringValue(note)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
