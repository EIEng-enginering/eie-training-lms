import { useMemo } from 'react'

import type { InputValue, ModuleDetail } from './types'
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

function asArray(value: InputValue | undefined) {
  return Array.isArray(value) ? value : []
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

function numberValue(value: unknown, fallback = '') {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  if (typeof value === 'string') {
    return value
  }
  return fallback
}

function readDefault(schema: ModuleDetail['inputSchema'], fieldName: string) {
  return schema.find((field) => field.name === fieldName)?.default
}

function SectionHeader({ title, description }: { title: string; description: string }) {
  return (
    <div className="gas-form-section-header">
      <div>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
    </div>
  )
}

function LabeledInput({
  label,
  value,
  onChange,
  type = 'text',
  unit,
  helpText,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'number'
  unit?: string
  helpText?: string
  placeholder?: string
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {unit ? (
        <div className="gas-input-group">
          <input type={type} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
          <div className="gas-input-suffix">{unit}</div>
        </div>
      ) : (
        <input type={type} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      )}
      {helpText ? <small>{helpText}</small> : null}
    </label>
  )
}

function TableActions({
  onAdd,
  onReset,
  summary,
}: {
  onAdd: () => void
  onReset?: () => void
  summary?: string
}) {
  return (
    <div className="gas-chip-editor-header">
      <div className="gas-table-summary">
        {summary ? <small>{summary}</small> : null}
      </div>
      <div className="button-row">
        {onReset ? (
          <button className="ghost-button" type="button" onClick={onReset}>
            Reset
          </button>
        ) : null}
        <button className="secondary-button" type="button" onClick={onAdd}>
          Add row
        </button>
      </div>
    </div>
  )
}

export function CSEMEMManualForm({ schema, values, onChange, caseId }: Props) {
  const defaults = useMemo(
    () => ({
      projectSetup: asObject(readDefault(schema, 'project_setup') as InputValue | undefined),
      moduleGeometry: asObject(readDefault(schema, 'module_geometry') as InputValue | undefined),
      congestedRegions: asArray(readDefault(schema, 'congested_regions') as InputValue | undefined),
      gasClouds: asArray(readDefault(schema, 'gas_clouds') as InputValue | undefined),
      targets: asArray(readDefault(schema, 'targets') as InputValue | undefined),
      methodSelection: asObject(readDefault(schema, 'method_selection') as InputValue | undefined),
      calibration: asObject(readDefault(schema, 'calibration') as InputValue | undefined),
      uncertainty: asObject(readDefault(schema, 'uncertainty') as InputValue | undefined),
      scenarios: asArray(readDefault(schema, 'scenarios') as InputValue | undefined),
      assumptionsLog: asArray(readDefault(schema, 'assumptions_log') as InputValue | undefined),
      datasets: asObject(readDefault(schema, 'datasets') as InputValue | undefined),
      probabilistic: asObject(readDefault(schema, 'probabilistic') as InputValue | undefined),
    }),
    [schema],
  )

  const projectSetup = asObject(values.project_setup, defaults.projectSetup)
  const moduleGeometry = asObject(values.module_geometry, defaults.moduleGeometry)
  const congestedRegions = asArray(values.congested_regions).length ? asArray(values.congested_regions) : defaults.congestedRegions
  const gasClouds = asArray(values.gas_clouds).length ? asArray(values.gas_clouds) : defaults.gasClouds
  const targets = asArray(values.targets).length ? asArray(values.targets) : defaults.targets
  const methodSelection = asObject(values.method_selection, defaults.methodSelection)
  const calibration = asObject(values.calibration, defaults.calibration)
  const uncertainty = asObject(values.uncertainty, defaults.uncertainty)
  const scenarios = asArray(values.scenarios).length ? asArray(values.scenarios) : defaults.scenarios
  const assumptionsLog = asArray(values.assumptions_log).length ? asArray(values.assumptions_log) : defaults.assumptionsLog

  function updateSection(sectionName: string, nextValue: InputValue) {
    onChange(sectionName, nextValue)
  }

  function updateObjectSection(
    sectionName: string,
    currentSection: Record<string, InputValue>,
    key: string,
    nextValue: InputValue,
  ) {
    updateSection(sectionName, { ...currentSection, [key]: nextValue })
  }

  function updateArrayRow(
    sectionName: string,
    rows: InputValue[],
    index: number,
    key: string,
    nextValue: InputValue,
  ) {
    const nextRows = rows.map((row, rowIndex) => {
      if (rowIndex !== index || !row || typeof row !== 'object' || Array.isArray(row)) {
        return row
      }
      return { ...(row as Record<string, InputValue>), [key]: nextValue }
    })
    updateSection(sectionName, nextRows)
  }

  function addArrayRow(sectionName: string, rows: InputValue[], template: Record<string, InputValue>) {
    updateSection(sectionName, [...rows, template])
  }

  function removeArrayRow(sectionName: string, rows: InputValue[], index: number) {
    updateSection(
      sectionName,
      rows.filter((_, rowIndex) => rowIndex !== index),
    )
  }

  return (
    <div className="csemem-form-stack">
      <InfoBanner tone="warning">
        {`C-SEMEM is a semi-empirical preliminary engineering tool. It is not a validated CFD replacement and not a substitute for a certified offshore fire and explosion assessment.`}
      </InfoBanner>

      <section className="gas-form-section">
        <SectionHeader
          title="Project Setup"
          description="Project metadata, purpose, and calculation framing for the C-SEMEM case."
        />
        <div className="field-grid">
          <LabeledInput
            label="Project title"
            value={stringValue(projectSetup.project_title)}
            onChange={(value) => updateObjectSection('project_setup', projectSetup, 'project_title', value)}
          />
          <LabeledInput
            label="Project reference"
            value={stringValue(projectSetup.project_reference)}
            onChange={(value) => updateObjectSection('project_setup', projectSetup, 'project_reference', value)}
          />
          <label className="field field-span">
            <span>Calculation purpose</span>
            <textarea
              rows={3}
              value={stringValue(projectSetup.calculation_purpose)}
              onChange={(event) => updateObjectSection('project_setup', projectSetup, 'calculation_purpose', event.target.value)}
            />
          </label>
          <label className="field field-span">
            <span>Notes</span>
            <textarea
              rows={3}
              value={stringValue(projectSetup.notes)}
              onChange={(event) => updateObjectSection('project_setup', projectSetup, 'notes', event.target.value)}
            />
          </label>
        </div>
      </section>

      <section className="gas-form-section">
        <SectionHeader
          title="Module Geometry"
          description="Module dimensions, confinement, ventilation, congestion, and blockage basis."
        />
        <div className="field-grid">
          <LabeledInput
            label="Module name"
            value={stringValue(moduleGeometry.module_name)}
            onChange={(value) => updateObjectSection('module_geometry', moduleGeometry, 'module_name', value)}
          />
          <LabeledInput
            label="Module type"
            value={stringValue(moduleGeometry.module_type)}
            onChange={(value) => updateObjectSection('module_geometry', moduleGeometry, 'module_type', value)}
          />
          <LabeledInput
            label="Length"
            unit="m"
            type="number"
            value={numberValue(moduleGeometry.module_length_m)}
            onChange={(value) => updateObjectSection('module_geometry', moduleGeometry, 'module_length_m', value)}
          />
          <LabeledInput
            label="Width"
            unit="m"
            type="number"
            value={numberValue(moduleGeometry.module_width_m)}
            onChange={(value) => updateObjectSection('module_geometry', moduleGeometry, 'module_width_m', value)}
          />
          <LabeledInput
            label="Height"
            unit="m"
            type="number"
            value={numberValue(moduleGeometry.module_height_m)}
            onChange={(value) => updateObjectSection('module_geometry', moduleGeometry, 'module_height_m', value)}
          />
          <LabeledInput
            label="Deck elevation"
            unit="m"
            type="number"
            value={numberValue(moduleGeometry.deck_elevation_m)}
            onChange={(value) => updateObjectSection('module_geometry', moduleGeometry, 'deck_elevation_m', value)}
          />
          <label className="field">
            <span>Open sides</span>
            <select
              value={stringValue(moduleGeometry.number_of_open_sides)}
              onChange={(event) => updateObjectSection('module_geometry', moduleGeometry, 'number_of_open_sides', Number(event.target.value))}
            >
              {[0, 1, 2, 3, 4].map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Congestion category</span>
            <select
              value={stringValue(moduleGeometry.congestion_category, 'medium')}
              onChange={(event) => updateObjectSection('module_geometry', moduleGeometry, 'congestion_category', event.target.value)}
            >
              {['low', 'medium', 'high', 'very high'].map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Wall confinement</span>
            <select
              value={stringValue(moduleGeometry.wall_confinement_condition, 'partially confined')}
              onChange={(event) =>
                updateObjectSection('module_geometry', moduleGeometry, 'wall_confinement_condition', event.target.value)
              }
            >
              {['open', 'partially confined', 'confined', 'highly confined'].map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Roof confinement</span>
            <select
              value={stringValue(moduleGeometry.roof_confinement_condition, 'partially confined')}
              onChange={(event) =>
                updateObjectSection('module_geometry', moduleGeometry, 'roof_confinement_condition', event.target.value)
              }
            >
              {['open', 'partially confined', 'confined', 'highly confined'].map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Deck confinement</span>
            <select
              value={stringValue(moduleGeometry.deck_confinement_condition, 'confined')}
              onChange={(event) =>
                updateObjectSection('module_geometry', moduleGeometry, 'deck_confinement_condition', event.target.value)
              }
            >
              {['open', 'partially confined', 'confined', 'highly confined'].map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <LabeledInput
            label="Equipment blockage ratio"
            type="number"
            value={numberValue(moduleGeometry.equipment_blockage_ratio)}
            onChange={(value) => updateObjectSection('module_geometry', moduleGeometry, 'equipment_blockage_ratio', value)}
          />
          <label className="field field-span">
            <span>Ventilation / opening description</span>
            <textarea
              rows={3}
              value={stringValue(moduleGeometry.ventilation_description)}
              onChange={(event) => updateObjectSection('module_geometry', moduleGeometry, 'ventilation_description', event.target.value)}
            />
          </label>
        </div>
      </section>

      <section className="gas-form-section">
        <SectionHeader
          title="Congested Regions"
          description="Define the congested and confined regions that shape the preliminary explosion severity basis."
        />
        <TableActions
          summary={`${congestedRegions.length} region${congestedRegions.length === 1 ? '' : 's'} configured.`}
          onAdd={() =>
            addArrayRow('congested_regions', congestedRegions, {
              region_name: 'New Region',
              x_m: 0,
              y_m: 0,
              z_m: 0,
              length_m: 1,
              width_m: 1,
              height_m: 1,
              congestion_category: 'medium',
              confinement_category: 'partially confined',
              blockage_ratio: 0.2,
            })
          }
        />
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>X</th>
                <th>Y</th>
                <th>Z</th>
                <th>L</th>
                <th>W</th>
                <th>H</th>
                <th>Congestion</th>
                <th>Confinement</th>
                <th>Delete</th>
              </tr>
            </thead>
            <tbody>
              {congestedRegions.map((row, index) => {
                const record = asObject(row as InputValue)
                return (
                  <tr key={`region-${index}`}>
                    <td><input value={stringValue(record.region_name)} onChange={(event) => updateArrayRow('congested_regions', congestedRegions, index, 'region_name', event.target.value)} /></td>
                    <td><input value={numberValue(record.x_m)} onChange={(event) => updateArrayRow('congested_regions', congestedRegions, index, 'x_m', event.target.value)} /></td>
                    <td><input value={numberValue(record.y_m)} onChange={(event) => updateArrayRow('congested_regions', congestedRegions, index, 'y_m', event.target.value)} /></td>
                    <td><input value={numberValue(record.z_m)} onChange={(event) => updateArrayRow('congested_regions', congestedRegions, index, 'z_m', event.target.value)} /></td>
                    <td><input value={numberValue(record.length_m)} onChange={(event) => updateArrayRow('congested_regions', congestedRegions, index, 'length_m', event.target.value)} /></td>
                    <td><input value={numberValue(record.width_m)} onChange={(event) => updateArrayRow('congested_regions', congestedRegions, index, 'width_m', event.target.value)} /></td>
                    <td><input value={numberValue(record.height_m)} onChange={(event) => updateArrayRow('congested_regions', congestedRegions, index, 'height_m', event.target.value)} /></td>
                    <td>
                      <select value={stringValue(record.congestion_category, 'medium')} onChange={(event) => updateArrayRow('congested_regions', congestedRegions, index, 'congestion_category', event.target.value)}>
                        {['low', 'medium', 'high', 'very high'].map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    </td>
                    <td>
                      <select value={stringValue(record.confinement_category, 'partially confined')} onChange={(event) => updateArrayRow('congested_regions', congestedRegions, index, 'confinement_category', event.target.value)}>
                        {['open', 'partially confined', 'confined', 'highly confined'].map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    </td>
                    <td><button className="ghost-button" type="button" onClick={() => removeArrayRow('congested_regions', congestedRegions, index)}>Remove</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="gas-form-section">
        <SectionHeader
          title="Gas Cloud Scenarios"
          description="Define gas clouds, reactive volume, ignition basis, and the selected BST / TNO method classes."
        />
        <TableActions
          summary={`${gasClouds.length} gas cloud${gasClouds.length === 1 ? '' : 's'} configured.`}
          onAdd={() =>
            addArrayRow('gas_clouds', gasClouds, {
              scenario_name: 'New Cloud',
              gas_type: 'Methane',
              gas_reactivity_category: 'medium',
              combustion_energy_mj_m3: 3.5,
              stoichiometric_cloud_volume_m3: 100,
              equivalent_reactive_cloud_volume_m3: 80,
              cloud_length_m: 10,
              cloud_width_m: 5,
              cloud_height_m: 3,
              cloud_centre_x_m: 0,
              cloud_centre_y_m: 0,
              cloud_centre_z_m: 1.5,
              ignition_location: 'centre',
              selected_bst_severity_category: 'S2',
              selected_tno_strength_class: 'Class 5',
            })
          }
        />
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Gas</th>
                <th>Reactivity</th>
                <th>Reactive Vol.</th>
                <th>L</th>
                <th>W</th>
                <th>H</th>
                <th>BST</th>
                <th>TNO</th>
                <th>Delete</th>
              </tr>
            </thead>
            <tbody>
              {gasClouds.map((row, index) => {
                const record = asObject(row as InputValue)
                return (
                  <tr key={`gas-cloud-${index}`}>
                    <td><input value={stringValue(record.scenario_name)} onChange={(event) => updateArrayRow('gas_clouds', gasClouds, index, 'scenario_name', event.target.value)} /></td>
                    <td><input value={stringValue(record.gas_type)} onChange={(event) => updateArrayRow('gas_clouds', gasClouds, index, 'gas_type', event.target.value)} /></td>
                    <td>
                      <select value={stringValue(record.gas_reactivity_category, 'medium')} onChange={(event) => updateArrayRow('gas_clouds', gasClouds, index, 'gas_reactivity_category', event.target.value)}>
                        {['low', 'medium', 'high', 'very high'].map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    </td>
                    <td><input value={numberValue(record.equivalent_reactive_cloud_volume_m3)} onChange={(event) => updateArrayRow('gas_clouds', gasClouds, index, 'equivalent_reactive_cloud_volume_m3', event.target.value)} /></td>
                    <td><input value={numberValue(record.cloud_length_m)} onChange={(event) => updateArrayRow('gas_clouds', gasClouds, index, 'cloud_length_m', event.target.value)} /></td>
                    <td><input value={numberValue(record.cloud_width_m)} onChange={(event) => updateArrayRow('gas_clouds', gasClouds, index, 'cloud_width_m', event.target.value)} /></td>
                    <td><input value={numberValue(record.cloud_height_m)} onChange={(event) => updateArrayRow('gas_clouds', gasClouds, index, 'cloud_height_m', event.target.value)} /></td>
                    <td><input value={stringValue(record.selected_bst_severity_category, 'S2')} onChange={(event) => updateArrayRow('gas_clouds', gasClouds, index, 'selected_bst_severity_category', event.target.value)} /></td>
                    <td><input value={stringValue(record.selected_tno_strength_class, 'Class 5')} onChange={(event) => updateArrayRow('gas_clouds', gasClouds, index, 'selected_tno_strength_class', event.target.value)} /></td>
                    <td><button className="ghost-button" type="button" onClick={() => removeArrayRow('gas_clouds', gasClouds, index)}>Remove</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="gas-form-section">
        <SectionHeader
          title="Target Points"
          description="Define target points and surfaces for side-on pressure, reflected pressure, and impulse review."
        />
        <TableActions
          summary={`${targets.length} target${targets.length === 1 ? '' : 's'} configured.`}
          onAdd={() =>
            addArrayRow('targets', targets, {
              target_name: 'New Target',
              target_type: 'equipment',
              x_m: 10,
              y_m: 0,
              z_m: 1.5,
              orientation: 'normal',
              side_on_pressure_required: true,
              reflected_pressure_required: false,
              impulse_required: true,
            })
          }
        />
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>X</th>
                <th>Y</th>
                <th>Z</th>
                <th>Orientation</th>
                <th>Reflected?</th>
                <th>Impulse?</th>
                <th>Delete</th>
              </tr>
            </thead>
            <tbody>
              {targets.map((row, index) => {
                const record = asObject(row as InputValue)
                return (
                  <tr key={`target-${index}`}>
                    <td><input value={stringValue(record.target_name)} onChange={(event) => updateArrayRow('targets', targets, index, 'target_name', event.target.value)} /></td>
                    <td>
                      <select value={stringValue(record.target_type, 'equipment')} onChange={(event) => updateArrayRow('targets', targets, index, 'target_type', event.target.value)}>
                        {['wall', 'deck', 'equipment', 'escape route', 'blast wall', 'structural member', 'other'].map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    </td>
                    <td><input value={numberValue(record.x_m)} onChange={(event) => updateArrayRow('targets', targets, index, 'x_m', event.target.value)} /></td>
                    <td><input value={numberValue(record.y_m)} onChange={(event) => updateArrayRow('targets', targets, index, 'y_m', event.target.value)} /></td>
                    <td><input value={numberValue(record.z_m)} onChange={(event) => updateArrayRow('targets', targets, index, 'z_m', event.target.value)} /></td>
                    <td><input value={stringValue(record.orientation, 'normal')} onChange={(event) => updateArrayRow('targets', targets, index, 'orientation', event.target.value)} /></td>
                    <td><input type="checkbox" checked={booleanValue(record.reflected_pressure_required)} onChange={(event) => updateArrayRow('targets', targets, index, 'reflected_pressure_required', event.target.checked)} /></td>
                    <td><input type="checkbox" checked={booleanValue(record.impulse_required, true)} onChange={(event) => updateArrayRow('targets', targets, index, 'impulse_required', event.target.checked)} /></td>
                    <td><button className="ghost-button" type="button" onClick={() => removeArrayRow('targets', targets, index)}>Remove</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="gas-form-section">
        <SectionHeader
          title="Method Selection"
          description="Choose the primary method, comparison methods, and method warning thresholds. TNT remains screening-only."
        />
        <div className="field-grid">
          <label className="field">
            <span>Primary method</span>
            <select
              value={stringValue(methodSelection.primary_method, 'BST')}
              onChange={(event) => updateObjectSection('method_selection', methodSelection, 'primary_method', event.target.value)}
            >
              {['BST', 'TNO Multi-Energy', 'TNT Equivalent'].map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <LabeledInput
            label="BST/TNO warning threshold"
            unit="%"
            type="number"
            value={numberValue(methodSelection.bst_vs_tno_warning_threshold_percent, '50')}
            onChange={(value) =>
              updateObjectSection('method_selection', methodSelection, 'bst_vs_tno_warning_threshold_percent', value)
            }
          />
          <label className="checkbox-group">
            <span>Enable TNO comparison</span>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={booleanValue(methodSelection.include_tno_comparison, true)}
                onChange={(event) => updateObjectSection('method_selection', methodSelection, 'include_tno_comparison', event.target.checked)}
              />
              <span>Compare every scenario against TNO Multi-Energy</span>
            </label>
          </label>
          <label className="checkbox-group">
            <span>Enable TNT screening</span>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={booleanValue(methodSelection.include_tnt_screening, true)}
                onChange={(event) => updateObjectSection('method_selection', methodSelection, 'include_tnt_screening', event.target.checked)}
              />
              <span>Retain TNT equivalent as rough screening only</span>
            </label>
          </label>
        </div>
      </section>

      <section className="gas-form-section">
        <SectionHeader
          title="Calibration and Uncertainty"
          description="Calibration factors and deterministic uncertainty multipliers remain transparent and fully reportable."
        />
        <div className="field-grid">
          <label className="checkbox-group">
            <span>Enable calibration</span>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={booleanValue(calibration.enabled, true)}
                onChange={(event) => updateObjectSection('calibration', calibration, 'enabled', event.target.checked)}
              />
              <span>Apply calibration factors where available</span>
            </label>
          </label>
          <label className="field">
            <span>Quality override</span>
            <select
              value={stringValue(calibration.quality_override)}
              onChange={(event) => updateObjectSection('calibration', calibration, 'quality_override', event.target.value || null)}
            >
              <option value="">Use dataset quality</option>
              {['A', 'B', 'C', 'D', 'E'].map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <LabeledInput
            label="Lower uncertainty factor"
            type="number"
            value={numberValue(uncertainty.method_lower_factor, '0.85')}
            onChange={(value) => updateObjectSection('uncertainty', uncertainty, 'method_lower_factor', value)}
          />
          <LabeledInput
            label="Upper uncertainty factor"
            type="number"
            value={numberValue(uncertainty.method_upper_factor, '1.15')}
            onChange={(value) => updateObjectSection('uncertainty', uncertainty, 'method_upper_factor', value)}
          />
        </div>
      </section>

      <section className="gas-form-section">
        <SectionHeader
          title="Scenario Runner"
          description="Each portal case can hold multiple scenarios and run them together against the shared module, cloud, and target data."
        />
        <TableActions
          summary={`${scenarios.length} scenario${scenarios.length === 1 ? '' : 's'} configured.`}
          onAdd={() =>
            addArrayRow('scenarios', scenarios, {
              scenario_name: 'New Scenario',
              gas_cloud_name: stringValue(asObject(gasClouds[0] as InputValue).scenario_name, 'Methane Cloud A'),
              congested_region_name: stringValue(asObject(congestedRegions[0] as InputValue).region_name, 'Primary Compressor Bay'),
              primary_method: 'BST',
              include_tno_comparison: true,
              include_tnt_screening: true,
              selected_target_names: [],
              bst_severity_category: 'S2',
              bst_selection_reason: 'Engineer-reviewed portal scenario selection.',
              tno_strength_class: 'Class 5',
              use_calibration: true,
              calibration_profile_name: 'Default',
              release_frequency_per_year: 0.001,
              ignition_probability: 0.1,
              wind_direction_probability: 1.0,
              scenario_probability_factor: 1.0,
            })
          }
        />
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Scenario</th>
                <th>Gas Cloud</th>
                <th>Region</th>
                <th>Primary</th>
                <th>BST</th>
                <th>TNO</th>
                <th>Targets (comma separated)</th>
                <th>Delete</th>
              </tr>
            </thead>
            <tbody>
              {scenarios.map((row, index) => {
                const record = asObject(row as InputValue)
                const selectedTargetsCsv = Array.isArray(record.selected_target_names)
                  ? (record.selected_target_names as InputValue[]).map((entry) => String(entry)).join(', ')
                  : ''
                return (
                  <tr key={`scenario-${index}`}>
                    <td><input value={stringValue(record.scenario_name)} onChange={(event) => updateArrayRow('scenarios', scenarios, index, 'scenario_name', event.target.value)} /></td>
                    <td><input value={stringValue(record.gas_cloud_name)} onChange={(event) => updateArrayRow('scenarios', scenarios, index, 'gas_cloud_name', event.target.value)} /></td>
                    <td><input value={stringValue(record.congested_region_name)} onChange={(event) => updateArrayRow('scenarios', scenarios, index, 'congested_region_name', event.target.value)} /></td>
                    <td>
                      <select value={stringValue(record.primary_method, 'BST')} onChange={(event) => updateArrayRow('scenarios', scenarios, index, 'primary_method', event.target.value)}>
                        {['BST', 'TNO Multi-Energy', 'TNT Equivalent'].map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    </td>
                    <td><input value={stringValue(record.bst_severity_category, 'S2')} onChange={(event) => updateArrayRow('scenarios', scenarios, index, 'bst_severity_category', event.target.value)} /></td>
                    <td><input value={stringValue(record.tno_strength_class, 'Class 5')} onChange={(event) => updateArrayRow('scenarios', scenarios, index, 'tno_strength_class', event.target.value)} /></td>
                    <td>
                      <input
                        value={selectedTargetsCsv}
                        onChange={(event) =>
                          updateArrayRow(
                            'scenarios',
                            scenarios,
                            index,
                            'selected_target_names',
                            event.target.value
                              .split(',')
                              .map((entry) => entry.trim())
                              .filter(Boolean),
                          )
                        }
                      />
                    </td>
                    <td><button className="ghost-button" type="button" onClick={() => removeArrayRow('scenarios', scenarios, index)}>Remove</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="gas-form-section">
        <SectionHeader
          title="Curve and Calibration Datasets"
          description="Dataset import is not available in this training-site build; enter values manually."
        />
        <InfoBanner tone="warning">
          Dataset import is not available in this training-site build; enter values manually or use the bundled demonstration dataset settings saved in the input payload.
        </InfoBanner>
        <div className="field-grid">
          <label className="field">
            <span>Dataset kind</span>
            <select disabled value="bst_curves">
              <option value="bst_curves">BST curves</option>
            </select>
          </label>
          <label className="field">
            <span>Select file</span>
            <input type="file" accept=".csv,.xlsx,.xls" disabled />
          </label>
        </div>
        <div className="button-row">
          <button className="secondary-button" type="button" disabled>
            Dataset import unavailable
          </button>
        </div>
      </section>

      <section className="gas-form-section">
        <SectionHeader
          title="Assumptions and Limitations"
          description="No major engineering assumption should be hidden. Review the assumptions log and the mandatory limitation statement."
        />
        <TableActions
          summary={`${assumptionsLog.length} assumption log entr${assumptionsLog.length === 1 ? 'y' : 'ies'}.`}
          onAdd={() => addArrayRow('assumptions_log', assumptionsLog, { assumption: '', basis: '', source: 'C-SEMEM v1.0.0' })}
        />
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Assumption</th>
                <th>Basis</th>
                <th>Source</th>
                <th>Delete</th>
              </tr>
            </thead>
            <tbody>
              {assumptionsLog.map((row, index) => {
                const record = asObject(row as InputValue)
                return (
                  <tr key={`assumption-${index}`}>
                    <td><input value={stringValue(record.assumption)} onChange={(event) => updateArrayRow('assumptions_log', assumptionsLog, index, 'assumption', event.target.value)} /></td>
                    <td><input value={stringValue(record.basis)} onChange={(event) => updateArrayRow('assumptions_log', assumptionsLog, index, 'basis', event.target.value)} /></td>
                    <td><input value={stringValue(record.source)} onChange={(event) => updateArrayRow('assumptions_log', assumptionsLog, index, 'source', event.target.value)} /></td>
                    <td><button className="ghost-button" type="button" onClick={() => removeArrayRow('assumptions_log', assumptionsLog, index)}>Remove</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <InfoBanner tone="warning">
          {`This calculation uses semi-empirical vapour-cloud explosion methods. It does not solve combustion, turbulence, dispersion, or three-dimensional blast propagation directly. Results are sensitive to gas cloud volume, congestion, confinement, ignition location, selected severity category, and calibration data. Calibration factors are only valid within the range of the calibration dataset. This tool is not a substitute for validated CFD or specialist explosion assessment where required by the project, regulator, duty holder, certifier, or competent engineer.`}
        </InfoBanner>
      </section>

      <section className="gas-form-section">
        <SectionHeader
          title="Run-Calculation Readiness"
          description="Quick check before you save and run the scenario bundle through the portal workflow."
        />
        <div className="summary-card-grid">
          <div className="summary-highlight-card">
            <span>Congested regions</span>
            <strong>{congestedRegions.length}</strong>
            <small>Structured regions configured for the module.</small>
          </div>
          <div className="summary-highlight-card">
            <span>Gas clouds</span>
            <strong>{gasClouds.length}</strong>
            <small>Cloud definitions available to the scenario runner.</small>
          </div>
          <div className="summary-highlight-card">
            <span>Targets</span>
            <strong>{targets.length}</strong>
            <small>Target points and surfaces included in the case.</small>
          </div>
          <div className="summary-highlight-card">
            <span>Scenarios</span>
            <strong>{scenarios.length}</strong>
            <small>Scenarios executed from the saved case snapshot.</small>
          </div>
        </div>
      </section>
    </div>
  )
}

export function CSEMEMSavedInputs({ values }: { values: Record<string, InputValue> }) {
  const projectSetup = asObject(values.project_setup)
  const moduleGeometry = asObject(values.module_geometry)
  const congestedRegions = asArray(values.congested_regions)
  const gasClouds = asArray(values.gas_clouds)
  const targets = asArray(values.targets)
  const scenarios = asArray(values.scenarios)
  const datasets = asObject(values.datasets)

  return (
    <div className="stack">
      <div className="summary-card-grid">
        <div className="summary-highlight-card">
          <span>Project</span>
          <strong>{stringValue(projectSetup.project_title, 'Not recorded')}</strong>
          <small>{stringValue(projectSetup.project_reference, 'No reference')}</small>
        </div>
        <div className="summary-highlight-card">
          <span>Module</span>
          <strong>{stringValue(moduleGeometry.module_name, 'Not recorded')}</strong>
          <small>{stringValue(moduleGeometry.module_type, 'No type')}</small>
        </div>
        <div className="summary-highlight-card">
          <span>Datasets</span>
          <strong>{booleanValue(datasets.use_demo_datasets, false) ? 'Demo defaults enabled' : 'Uploaded datasets in use'}</strong>
          <small>BST, TNO, calibration, fuel, and module template sources are saved with the input payload.</small>
        </div>
      </div>
      <div className="field-grid">
        <div className="readout-card">
          <span>Congested regions</span>
          <strong>{congestedRegions.length}</strong>
        </div>
        <div className="readout-card">
          <span>Gas clouds</span>
          <strong>{gasClouds.length}</strong>
        </div>
        <div className="readout-card">
          <span>Targets</span>
          <strong>{targets.length}</strong>
        </div>
        <div className="readout-card">
          <span>Scenarios</span>
          <strong>{scenarios.length}</strong>
        </div>
      </div>
    </div>
  )
}
