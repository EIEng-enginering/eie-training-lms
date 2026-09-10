import { useEffect, useMemo, useState } from 'react'

import type { InputValue, ModuleDetail } from './types'

type SchemaField = ModuleDetail['inputSchema'][number]

type CompositionRow = {
  component: string
  mole_fraction: string
}

const MODE_OPTIONS = [
  'Liquid Leak / Restriction',
  'Gas Leak / Restriction',
  'Two-Phase / Flashing Restriction',
  'ISO 5167 Metering Orifice',
  'Vessel Blowdown',
]

function parseRows(value: InputValue | undefined, fallback: InputValue | undefined) {
  const source = Array.isArray(value) ? value : Array.isArray(fallback) ? fallback : []
  const rows: CompositionRow[] = source
    .map((row) => {
      if (!row || typeof row !== 'object') {
        return null
      }
      const record = row as Record<string, unknown>
      const component = String(record.component ?? '').trim()
      const moleFraction = String(record.mole_fraction ?? '').trim()
      if (!component) {
        return null
      }
      return { component, mole_fraction: moleFraction }
    })
    .filter((row): row is CompositionRow => row !== null)
  return rows.length ? rows : [{ component: 'Methane', mole_fraction: '0.620' }]
}

function defaultFieldValue(field?: SchemaField) {
  if (!field) {
    return ''
  }
  if (field.default === undefined || field.default === null) {
    return field.type === 'checkbox' ? 'false' : ''
  }
  if (typeof field.default === 'boolean') {
    return field.default ? 'true' : 'false'
  }
  return String(field.default)
}

function UnitInput({
  label,
  value,
  unit,
  required = false,
  onChange,
  helpText,
}: {
  label: string
  value: string
  unit?: string | null
  required?: boolean
  onChange: (value: string) => void
  helpText?: string
}) {
  return (
    <label className="field">
      <span>
        {label}
        {required ? ' *' : ''}
      </span>
      <div className="gas-input-group">
        <input type="number" value={value} onChange={(event) => onChange(event.target.value)} />
        {unit ? <div className="gas-input-suffix">{unit}</div> : null}
      </div>
      {helpText ? <small>{helpText}</small> : null}
    </label>
  )
}

function helperText(field?: SchemaField) {
  return field?.helpText ?? field?.help_text ?? ''
}

export function ReleaseFlowManualForm({
  schema,
  values,
  onChange,
}: {
  schema: ModuleDetail['inputSchema']
  values: Record<string, InputValue>
  onChange: (name: string, value: InputValue) => void
}) {
  const fieldMap = useMemo(() => Object.fromEntries(schema.map((field) => [field.name, field])), [schema])

  function readValue(name: string) {
    const value = values[name]
    if (value !== undefined && value !== null) {
      return String(value)
    }
    return defaultFieldValue(fieldMap[name])
  }

  const selectedMode = readValue('mode') || 'Vessel Blowdown'
  const [compositionRows, setCompositionRows] = useState<CompositionRow[]>(
    () => parseRows(values.separator_composition, fieldMap.separator_composition?.default),
  )

  useEffect(() => {
    setCompositionRows(parseRows(values.separator_composition, fieldMap.separator_composition?.default))
  }, [fieldMap.separator_composition?.default, values.separator_composition])

  function pushComposition(nextRows: CompositionRow[]) {
    setCompositionRows(nextRows)
    onChange(
      'separator_composition',
      nextRows
        .map((row) => ({
          component: row.component,
          mole_fraction: Number(row.mole_fraction),
        }))
        .filter((row) => row.component.trim()),
    )
  }

  function updateCompositionRow(index: number, key: keyof CompositionRow, nextValue: string) {
    const nextRows = compositionRows.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: nextValue } : row))
    pushComposition(nextRows)
  }

  function addCompositionRow() {
    pushComposition([...compositionRows, { component: '', mole_fraction: '' }])
  }

  function removeCompositionRow(index: number) {
    const nextRows = compositionRows.filter((_, rowIndex) => rowIndex !== index)
    pushComposition(nextRows.length ? nextRows : [{ component: 'Methane', mole_fraction: '1.0000' }])
  }

  function resetComposition() {
    const rows = parseRows(fieldMap.separator_composition?.default, fieldMap.separator_composition?.default)
    pushComposition(rows)
  }

  const moleFractionTotal = compositionRows.reduce((sum, row) => {
    const value = Number(row.mole_fraction)
    return Number.isFinite(value) ? sum + value : sum
  }, 0)

  return (
    <div className="release-form-stack">
      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Calculation Mode</h3>
            <p>Select the same release-flow method path used in the original desktop tool.</p>
          </div>
        </div>
        <fieldset className="gas-form-section-fieldset field-span">
          <legend>{fieldMap.mode?.label ?? 'Calculation Mode'}</legend>
          <div className="gas-radio-grid">
            {(fieldMap.mode?.options ?? MODE_OPTIONS).map((mode) => (
              <label key={mode} className={`gas-radio-card ${selectedMode === mode ? 'is-selected' : ''}`.trim()}>
                <input
                  type="radio"
                  name="release-flow-mode"
                  value={mode}
                  checked={selectedMode === mode}
                  onChange={() => onChange('mode', mode)}
                />
                <span>{mode}</span>
              </label>
            ))}
          </div>
          {fieldMap.mode ? <small className="gas-helper-text">{helperText(fieldMap.mode)}</small> : null}
        </fieldset>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Primary Inputs</h3>
            <p>Core thermodynamic state and leak restriction inputs used by all modes.</p>
          </div>
        </div>
        <div className="field-grid">
          <UnitInput
            label={fieldMap.P1_bar_a?.label ?? 'Upstream / Vessel Pressure'}
            value={readValue('P1_bar_a')}
            unit={fieldMap.P1_bar_a?.unit}
            required
            helpText={helperText(fieldMap.P1_bar_a)}
            onChange={(value) => onChange('P1_bar_a', value)}
          />
          <UnitInput
            label={fieldMap.T1_C?.label ?? 'Upstream / Vessel Temperature'}
            value={readValue('T1_C')}
            unit={fieldMap.T1_C?.unit}
            required
            helpText={helperText(fieldMap.T1_C)}
            onChange={(value) => onChange('T1_C', value)}
          />
          <UnitInput
            label={fieldMap.P2_bar_a?.label ?? 'Leak Downstream Pressure'}
            value={readValue('P2_bar_a')}
            unit={fieldMap.P2_bar_a?.unit}
            required
            helpText={helperText(fieldMap.P2_bar_a)}
            onChange={(value) => onChange('P2_bar_a', value)}
          />
          <UnitInput
            label={fieldMap.d_mm?.label ?? 'Leak / Orifice Diameter'}
            value={readValue('d_mm')}
            unit={fieldMap.d_mm?.unit}
            required
            helpText={helperText(fieldMap.d_mm)}
            onChange={(value) => onChange('d_mm', value)}
          />
          <UnitInput
            label={fieldMap.Cd?.label ?? 'Discharge Coefficient C_d'}
            value={readValue('Cd')}
            unit={fieldMap.Cd?.unit}
            required
            helpText={helperText(fieldMap.Cd)}
            onChange={(value) => onChange('Cd', value)}
          />
        </div>
      </section>

      {selectedMode === 'ISO 5167 Metering Orifice' ? (
        <section className="gas-form-section">
          <div className="gas-form-section-header">
            <div>
              <h3>ISO 5167 Inputs</h3>
              <p>Additional metering-orifice inputs required for ISO 5167 mode.</p>
            </div>
          </div>
          <div className="field-grid">
            <UnitInput
              label={fieldMap.D_mm?.label ?? 'Pipe ID for ISO 5167'}
              value={readValue('D_mm')}
              unit={fieldMap.D_mm?.unit}
              required
              helpText={helperText(fieldMap.D_mm)}
              onChange={(value) => onChange('D_mm', value)}
            />
            <UnitInput
              label={fieldMap.C_iso?.label ?? 'ISO 5167 C'}
              value={readValue('C_iso')}
              unit={fieldMap.C_iso?.unit}
              required
              helpText={helperText(fieldMap.C_iso)}
              onChange={(value) => onChange('C_iso', value)}
            />
          </div>
        </section>
      ) : null}

      {selectedMode === 'Vessel Blowdown' ? (
        <section className="gas-form-section">
          <div className="gas-form-section-header">
            <div>
              <h3>Blowdown Inputs</h3>
              <p>Transient blowdown controls including time limit and blowdown activation delay.</p>
            </div>
          </div>
          <div className="field-grid">
            <UnitInput
              label={fieldMap.vessel_volume_m3?.label ?? 'Vessel Volume'}
              value={readValue('vessel_volume_m3')}
              unit={fieldMap.vessel_volume_m3?.unit}
              required
              helpText={helperText(fieldMap.vessel_volume_m3)}
              onChange={(value) => onChange('vessel_volume_m3', value)}
            />
            <UnitInput
              label={fieldMap.initial_liquid_fill_fraction?.label ?? 'Initial Liquid Fill Fraction'}
              value={readValue('initial_liquid_fill_fraction')}
              unit={fieldMap.initial_liquid_fill_fraction?.unit}
              required
              helpText={helperText(fieldMap.initial_liquid_fill_fraction)}
              onChange={(value) => onChange('initial_liquid_fill_fraction', value)}
            />
            <UnitInput
              label={fieldMap.bd_diameter_mm?.label ?? 'Blowdown Diameter'}
              value={readValue('bd_diameter_mm')}
              unit={fieldMap.bd_diameter_mm?.unit}
              required
              helpText={helperText(fieldMap.bd_diameter_mm)}
              onChange={(value) => onChange('bd_diameter_mm', value)}
            />
            <UnitInput
              label={fieldMap.bd_downstream_bar_a?.label ?? 'Blowdown Downstream Pressure'}
              value={readValue('bd_downstream_bar_a')}
              unit={fieldMap.bd_downstream_bar_a?.unit}
              required
              helpText={helperText(fieldMap.bd_downstream_bar_a)}
              onChange={(value) => onChange('bd_downstream_bar_a', value)}
            />
            <UnitInput
              label={fieldMap.heat_input_kw?.label ?? 'Heat Input'}
              value={readValue('heat_input_kw')}
              unit={fieldMap.heat_input_kw?.unit}
              required
              helpText={helperText(fieldMap.heat_input_kw)}
              onChange={(value) => onChange('heat_input_kw', value)}
            />
            <UnitInput
              label={fieldMap.sim_time_s?.label ?? 'Calculation Time Limit'}
              value={readValue('sim_time_s')}
              unit={fieldMap.sim_time_s?.unit}
              required
              helpText={helperText(fieldMap.sim_time_s)}
              onChange={(value) => onChange('sim_time_s', value)}
            />
            <UnitInput
              label={fieldMap.blowdown_delay_s?.label ?? 'Blowdown Activation Delay'}
              value={readValue('blowdown_delay_s')}
              unit={fieldMap.blowdown_delay_s?.unit}
              required
              helpText={helperText(fieldMap.blowdown_delay_s)}
              onChange={(value) => onChange('blowdown_delay_s', value)}
            />
            <UnitInput
              label={fieldMap.dt_s?.label ?? 'Time Step'}
              value={readValue('dt_s')}
              unit={fieldMap.dt_s?.unit}
              required
              helpText={helperText(fieldMap.dt_s)}
              onChange={(value) => onChange('dt_s', value)}
            />
            <UnitInput
              label={fieldMap.target_pressure_bar_a?.label ?? 'Blowdown Target Pressure'}
              value={readValue('target_pressure_bar_a')}
              unit={fieldMap.target_pressure_bar_a?.unit}
              required
              helpText={helperText(fieldMap.target_pressure_bar_a)}
              onChange={(value) => onChange('target_pressure_bar_a', value)}
            />
          </div>
          <div className="gas-readout-card">
            <span>Two named blowdown cases are always solved</span>
            <strong>Case 1: Leak in Liquid Layer | Case 2: Leak in Gas Layer</strong>
            <small>Both case traces are stored and exported in PDF/XLSX output.</small>
          </div>
        </section>
      ) : null}

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Separator Composition</h3>
            <p>Mixture mole fractions used by the screening thermodynamic model.</p>
          </div>
          <div className="button-row">
            <button className="secondary-button" type="button" onClick={resetComposition}>
              Load Default Composition
            </button>
            <button className="secondary-button" type="button" onClick={addCompositionRow}>
              Add Component
            </button>
          </div>
        </div>
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Component</th>
                <th>Mole Fraction</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {compositionRows.map((row, index) => (
                <tr key={`${row.component}-${index}`}>
                  <td>
                    <input
                      value={row.component}
                      onChange={(event) => updateCompositionRow(index, 'component', event.target.value)}
                    />
                  </td>
                  <td>
                    <div className="gas-table-input">
                      <input
                        type="number"
                        step="0.0001"
                        value={row.mole_fraction}
                        onChange={(event) => updateCompositionRow(index, 'mole_fraction', event.target.value)}
                      />
                      <span>-</span>
                    </div>
                  </td>
                  <td>
                    <button className="ghost-button" type="button" onClick={() => removeCompositionRow(index)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="gas-table-summary">
          <strong className={Math.abs(moleFractionTotal - 1) <= 0.02 ? 'is-valid' : 'is-warning'}>
            Total mole fraction: {moleFractionTotal.toFixed(6)}
          </strong>
          <small>Target total is 1.000000. The backend normalizes non-zero totals before calculation.</small>
        </div>
      </section>
    </div>
  )
}
