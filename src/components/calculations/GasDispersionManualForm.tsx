import { useEffect, useMemo, useState } from 'react'

import type { InputValue, ModuleDetail } from './types'

type SchemaField = ModuleDetail['inputSchema'][number]
type FormValues = Record<string, InputValue>

type CompositionRow = {
  component: string
  mw_g_mol: string
  mole_fraction: string
}

type PoiRow = {
  name: string
  x: string
  y: string
  z: string
  comments: string
}

type WeatherPreset = {
  label: string
  stabilityClass: string
  windSpeed: string
}

const FIELD_HINTS: Record<string, string> = {
  unit_system: 'Choose how values are displayed in the portal',
  weather_case_name: 'Pick the screening weather case used for the main result',
  use_default_weather_cases: 'Turn this off only when you need to enter a custom case',
  wind_speed_m_s: 'Mean wind speed at release height',
  stability_class: 'Atmosphere class used for plume spread correlations',
  roughness: 'Surface type used for traceability and warning checks',
  mass_rate_kg_s: 'Continuous release rate sent to the screening solver',
  release_height_m: 'Effective release height in the plume equation',
  ambient_temp_c: 'Ambient temperature used in ppm conversion',
  ambient_pressure_kpa: 'Ambient pressure used in ppm conversion',
  target_concentration_ppm: 'Primary threshold reported in the summary and plots',
  x_min_m: 'Lower downwind bound for profile generation',
  x_max_m: 'Upper downwind bound for profile generation',
  n_points: 'Profile resolution for the downwind curves',
  concentrations_of_interest: 'Optional extra ppm thresholds to track',
  distances_of_interest: 'Downwind locations for concentration readout',
  weather_cases_json: 'Optional advanced weather-case list for manual comparisons',
}

const WEATHER_NOTES: Record<string, string> = {
  'Stability C / 5.0 m/s': 'Unstable daytime screening case',
  'Stability D / 3.5 m/s': 'Neutral baseline screening case',
  'Stability F / 2.0 m/s': 'Stable low-wind screening case',
}

function parseBool(value: string) {
  return value.trim().toLowerCase() === 'true'
}

function normaliseNumber(value: string) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed.toString() : value.trim()
}

function parseWeatherPreset(label: string): WeatherPreset | null {
  const match = label.match(/Stability\s+([A-F])\s*\/\s*([0-9.]+)\s*m\/s/i)
  if (!match) {
    return null
  }
  return {
    label,
    stabilityClass: match[1].toUpperCase(),
    windSpeed: normaliseNumber(match[2]),
  }
}

function parseNumberList(raw: string) {
  return raw
    .split(/[;,]/)
    .map((value) => value.trim())
    .filter(Boolean)
}

function serialiseNumberList(values: string[]) {
  return values
    .map((value) => value.trim())
    .filter(Boolean)
    .join(',')
}

function parseCompositionRows(raw: string) {
  const rows = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [component = '', mw_g_mol = '', mole_fraction = ''] = line.split(',').map((part) => part.trim())
      return { component, mw_g_mol, mole_fraction }
    })
  return rows.length ? rows : [{ component: '', mw_g_mol: '', mole_fraction: '' }]
}

function serialiseCompositionRows(rows: CompositionRow[]) {
  return rows
    .map((row) => [row.component.trim(), row.mw_g_mol.trim(), row.mole_fraction.trim()].join(','))
    .filter((row) => row !== ',,')
    .join('\n')
}

function parsePoiRows(raw: string) {
  const rows = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', x = '', y = '', z = '', comments = ''] = line.split(',').map((part) => part.trim())
      return { name, x, y, z, comments }
    })
  return rows.length ? rows : [{ name: '', x: '', y: '', z: '1.5', comments: '' }]
}

function serialisePoiRows(rows: PoiRow[]) {
  return rows
    .map((row) => [row.name.trim(), row.x.trim(), row.y.trim(), row.z.trim(), row.comments.trim()].join(','))
    .filter((row) => row !== ',,,,')
    .join('\n')
}

function sumMoleFractions(rows: CompositionRow[]) {
  return rows.reduce((total, row) => {
    const value = Number(row.mole_fraction)
    return Number.isFinite(value) ? total + value : total
  }, 0)
}

function helperText(field?: SchemaField) {
  if (!field) {
    return ''
  }
  return field.helpText ?? field.help_text ?? FIELD_HINTS[field.name] ?? ''
}

function UnitInput({
  label,
  hint,
  value,
  unit,
  onChange,
  type = 'number',
  disabled = false,
  required = false,
}: {
  label: string
  hint?: string
  value: string
  unit?: string | null
  onChange: (value: string) => void
  type?: 'number' | 'text'
  disabled?: boolean
  required?: boolean
}) {
  return (
    <label className="field">
      <span>
        {label}
        {required ? ' *' : ''}
      </span>
      <div className={`gas-input-group ${disabled ? 'is-disabled' : ''}`.trim()}>
        <input type={type} value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} />
        {unit ? <div className="gas-input-suffix">{unit}</div> : null}
      </div>
      {hint ? <small>{hint}</small> : null}
    </label>
  )
}

function RadioGroup({
  label,
  hint,
  name,
  options,
  value,
  onChange,
  columns = 'wide',
}: {
  label: string
  hint?: string
  name: string
  options: string[]
  value: string
  onChange: (value: string) => void
  columns?: 'wide' | 'compact'
}) {
  return (
    <fieldset className="gas-form-section-fieldset field-span">
      <legend>{label}</legend>
      {hint ? <small className="gas-helper-text">{hint}</small> : null}
      <div className={`gas-radio-grid ${columns === 'compact' ? 'is-compact' : ''}`.trim()}>
        {options.map((option) => (
          <label key={option} className={`gas-radio-card ${value === option ? 'is-selected' : ''}`.trim()}>
            <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} />
            <span>{option}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function ChipListField({
  label,
  hint,
  unit,
  values,
  onAdd,
  onRemove,
}: {
  label: string
  hint?: string
  unit?: string | null
  values: string[]
  onAdd: (value: string) => void
  onRemove: (value: string) => void
}) {
  const [draft, setDraft] = useState('')

  return (
    <div className="gas-chip-editor">
      <div className="gas-chip-editor-header">
        <div>
          <strong>{label}</strong>
          {hint ? <small>{hint}</small> : null}
        </div>
        {unit ? <span className="chip">{unit}</span> : null}
      </div>
      <div className="chip-row">
        {values.length ? (
          values.map((value) => (
            <button key={value} type="button" className="gas-chip-button" onClick={() => onRemove(value)}>
              {value}
              {unit ? ` ${unit}` : ''}
              <span aria-hidden="true">×</span>
            </button>
          ))
        ) : (
          <span className="gas-muted-text">No extra values added</span>
        )}
      </div>
      <div className="gas-inline-entry">
        <input
          type="number"
          value={draft}
          placeholder={unit ? `Enter value in ${unit}` : 'Enter value'}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          type="button"
          className="secondary-button"
          onClick={() => {
            if (!draft.trim()) {
              return
            }
            onAdd(draft)
            setDraft('')
          }}
        >
          Add value
        </button>
      </div>
    </div>
  )
}

export function GasDispersionManualForm({
  schema,
  values,
  onChange,
}: {
  schema: ModuleDetail['inputSchema']
  values: FormValues
  onChange: (name: string, value: string) => void
}) {
  const fieldMap = useMemo(() => Object.fromEntries(schema.map((field) => [field.name, field])), [schema])

  function readValue(name: string) {
    const value = values[name]
    if (value !== undefined && value !== null) {
      return String(value)
    }
    const field = fieldMap[name]
    if (field?.default !== undefined && field.default !== null) {
      return typeof field.default === 'boolean' ? (field.default ? 'true' : 'false') : String(field.default)
    }
    return field?.type === 'checkbox' ? 'false' : ''
  }

  const weatherOptions = fieldMap.weather_case_name?.options ?? []
  const selectedWeatherName = readValue('weather_case_name') || weatherOptions[0] || ''
  const useDefaultWeatherCases = parseBool(readValue('use_default_weather_cases'))
  const selectedWeatherPreset = parseWeatherPreset(selectedWeatherName)
  const stabilityValue = readValue('stability_class')
  const windSpeedValue = readValue('wind_speed_m_s')
  const compositionRowsRaw = readValue('composition_rows')
  const poiRowsRaw = readValue('poi_points')
  const concentrationListRaw = readValue('concentrations_of_interest')
  const distanceListRaw = readValue('distances_of_interest')

  const [compositionRowsState, setCompositionRowsState] = useState<CompositionRow[]>(() => parseCompositionRows(compositionRowsRaw))
  const [poiRowsState, setPoiRowsState] = useState<PoiRow[]>(() => parsePoiRows(poiRowsRaw))
  const [customConcentrationsState, setCustomConcentrationsState] = useState<string[]>(() => parseNumberList(concentrationListRaw))
  const [distancesOfInterestState, setDistancesOfInterestState] = useState<string[]>(() => parseNumberList(distanceListRaw))

  useEffect(() => {
    if (!useDefaultWeatherCases || !selectedWeatherPreset) {
      return
    }
    if (stabilityValue !== selectedWeatherPreset.stabilityClass) {
      onChange('stability_class', selectedWeatherPreset.stabilityClass)
    }
    if (normaliseNumber(windSpeedValue) !== selectedWeatherPreset.windSpeed) {
      onChange('wind_speed_m_s', selectedWeatherPreset.windSpeed)
    }
  }, [selectedWeatherPreset, selectedWeatherName, stabilityValue, useDefaultWeatherCases, windSpeedValue])

  useEffect(() => {
    setCompositionRowsState(parseCompositionRows(compositionRowsRaw))
  }, [compositionRowsRaw])

  useEffect(() => {
    setPoiRowsState(parsePoiRows(poiRowsRaw))
  }, [poiRowsRaw])

  useEffect(() => {
    setCustomConcentrationsState(parseNumberList(concentrationListRaw))
  }, [concentrationListRaw])

  useEffect(() => {
    setDistancesOfInterestState(parseNumberList(distanceListRaw))
  }, [distanceListRaw])

  const compositionTotal = sumMoleFractions(compositionRowsState)

  function updateCompositionRow(index: number, key: keyof CompositionRow, nextValue: string) {
    const nextRows = compositionRowsState.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: nextValue } : row))
    setCompositionRowsState(nextRows)
    onChange('composition_rows', serialiseCompositionRows(nextRows))
  }

  function addCompositionRow() {
    const nextRows = [
      ...compositionRowsState,
      { component: `Component ${compositionRowsState.length + 1}`, mw_g_mol: '', mole_fraction: '' },
    ]
    setCompositionRowsState(nextRows)
    onChange(
      'composition_rows',
      serialiseCompositionRows(nextRows),
    )
  }

  function removeCompositionRow(index: number) {
    const nextRows = compositionRowsState.filter((_, rowIndex) => rowIndex !== index)
    setCompositionRowsState(nextRows)
    onChange('composition_rows', serialiseCompositionRows(nextRows))
  }

  function updatePoiRow(index: number, key: keyof PoiRow, nextValue: string) {
    const nextRows = poiRowsState.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: nextValue } : row))
    setPoiRowsState(nextRows)
    onChange('poi_points', serialisePoiRows(nextRows))
  }

  function addPoiRow() {
    const nextRows = [...poiRowsState, { name: '', x: '', y: '', z: '1.5', comments: '' }]
    setPoiRowsState(nextRows)
    onChange('poi_points', serialisePoiRows(nextRows))
  }

  function removePoiRow(index: number) {
    const nextRows = poiRowsState.filter((_, rowIndex) => rowIndex !== index)
    setPoiRowsState(nextRows)
    onChange('poi_points', serialisePoiRows(nextRows))
  }

  function addNumericListValue(fieldName: 'concentrations_of_interest' | 'distances_of_interest', value: string) {
    const existing = fieldName === 'concentrations_of_interest' ? customConcentrationsState : distancesOfInterestState
    const nextValue = normaliseNumber(value)
    if (!nextValue) {
      return
    }
    const next = Array.from(new Set([...existing, nextValue])).sort((left, right) => Number(left) - Number(right))
    if (fieldName === 'concentrations_of_interest') {
      setCustomConcentrationsState(next)
    } else {
      setDistancesOfInterestState(next)
    }
    onChange(fieldName, serialiseNumberList(next))
  }

  function removeNumericListValue(fieldName: 'concentrations_of_interest' | 'distances_of_interest', value: string) {
    const existing = fieldName === 'concentrations_of_interest' ? customConcentrationsState : distancesOfInterestState
    const next = existing.filter((item) => item !== value)
    if (fieldName === 'concentrations_of_interest') {
      setCustomConcentrationsState(next)
    } else {
      setDistancesOfInterestState(next)
    }
    onChange(fieldName, serialiseNumberList(next))
  }

  return (
    <div className="gas-form-stack">
      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Scenario</h3>
            <p>Main run settings that define the case and reporting basis.</p>
          </div>
        </div>
        <div className="field-grid">
          <div className="gas-readout-card">
            <span>Calculation mode</span>
            <strong>{readValue('mode') || 'Neutral Continuous Plume'}</strong>
            <small>Only the working web-enabled mode is shown here.</small>
          </div>
          <div className="gas-readout-card">
            <span>Scenario name in reports</span>
            <strong>Uses the case title above</strong>
            <small>Change the case title in Case Setup to rename the report scenario.</small>
          </div>
          <RadioGroup
            label={fieldMap.unit_system?.label ?? 'Unit system'}
            hint={helperText(fieldMap.unit_system)}
            name="unit_system"
            options={fieldMap.unit_system?.options ?? ['SI', 'US Customary (Display Only)']}
            value={readValue('unit_system')}
            onChange={(value) => onChange('unit_system', value)}
            columns="compact"
          />
        </div>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Weather</h3>
            <p>Pick a standard screening weather case or switch to manual weather entry.</p>
          </div>
        </div>
        <div className="gas-toggle-row">
          <label className={`gas-toggle-card ${useDefaultWeatherCases ? 'is-selected' : ''}`.trim()}>
            <input
              type="checkbox"
              checked={useDefaultWeatherCases}
              onChange={(event) => onChange('use_default_weather_cases', event.target.checked ? 'true' : 'false')}
            />
            <div>
              <strong>{fieldMap.use_default_weather_cases?.label ?? 'Use default weather cases'}</strong>
              <small>{helperText(fieldMap.use_default_weather_cases)}</small>
            </div>
          </label>
        </div>
        <div className="field-grid">
          {useDefaultWeatherCases ? (
            <>
              <RadioGroup
                label={fieldMap.weather_case_name?.label ?? 'Selected weather case'}
                hint={helperText(fieldMap.weather_case_name)}
                name="weather_case_name"
                options={weatherOptions}
                value={selectedWeatherName}
                onChange={(value) => onChange('weather_case_name', value)}
              />
              <div className="gas-readout-card">
                <span>Selected weather summary</span>
                <strong>{selectedWeatherName}</strong>
                <small>{WEATHER_NOTES[selectedWeatherName] ?? 'Preset screening weather case.'}</small>
              </div>
              <UnitInput
                label={fieldMap.wind_speed_m_s?.label ?? 'Wind speed'}
                hint="Auto-filled from the selected weather case"
                value={windSpeedValue}
                unit={fieldMap.wind_speed_m_s?.unit}
                onChange={(value) => onChange('wind_speed_m_s', value)}
                disabled
                required
              />
              <RadioGroup
                label={fieldMap.stability_class?.label ?? 'Stability class'}
                hint="Auto-filled from the selected weather case"
                name="stability_class"
                options={fieldMap.stability_class?.options ?? ['A', 'B', 'C', 'D', 'E', 'F']}
                value={stabilityValue}
                onChange={(value) => onChange('stability_class', value)}
                columns="compact"
              />
            </>
          ) : (
            <>
              <div className="gas-readout-card field-span">
                <span>Manual weather entry</span>
                <strong>Custom weather mode is active</strong>
                <small>Enter stability and wind speed directly below. Advanced JSON weather cases are optional.</small>
              </div>
              <UnitInput
                label={fieldMap.wind_speed_m_s?.label ?? 'Wind speed'}
                hint={helperText(fieldMap.wind_speed_m_s)}
                value={windSpeedValue}
                unit={fieldMap.wind_speed_m_s?.unit}
                onChange={(value) => onChange('wind_speed_m_s', value)}
                required
              />
              <RadioGroup
                label={fieldMap.stability_class?.label ?? 'Stability class'}
                hint={helperText(fieldMap.stability_class)}
                name="stability_class"
                options={fieldMap.stability_class?.options ?? ['A', 'B', 'C', 'D', 'E', 'F']}
                value={stabilityValue}
                onChange={(value) => onChange('stability_class', value)}
                columns="compact"
              />
              <label className="field">
                <span>Manual weather case label</span>
                <input value={readValue('weather_case_name')} onChange={(event) => onChange('weather_case_name', event.target.value)} />
                <small>Name used when a custom case is reported.</small>
              </label>
            </>
          )}
          <RadioGroup
            label={fieldMap.roughness?.label ?? 'Surface roughness'}
            hint={helperText(fieldMap.roughness)}
            name="roughness"
            options={fieldMap.roughness?.options ?? ['Open Country', 'Industrial', 'Offshore Open Sea', 'Offshore Platform']}
            value={readValue('roughness')}
            onChange={(value) => onChange('roughness', value)}
          />
        </div>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Release</h3>
            <p>Enter the source term and ambient conditions used by the plume solver.</p>
          </div>
        </div>
        <div className="field-grid">
          <UnitInput
            label={fieldMap.mass_rate_kg_s?.label ?? 'Mass rate'}
            hint={helperText(fieldMap.mass_rate_kg_s)}
            value={readValue('mass_rate_kg_s')}
            unit={fieldMap.mass_rate_kg_s?.unit}
            onChange={(value) => onChange('mass_rate_kg_s', value)}
            required
          />
          <UnitInput
            label={fieldMap.release_height_m?.label ?? 'Release height'}
            hint={helperText(fieldMap.release_height_m)}
            value={readValue('release_height_m')}
            unit={fieldMap.release_height_m?.unit}
            onChange={(value) => onChange('release_height_m', value)}
            required
          />
          <UnitInput
            label={fieldMap.ambient_temp_c?.label ?? 'Ambient temperature'}
            hint={helperText(fieldMap.ambient_temp_c)}
            value={readValue('ambient_temp_c')}
            unit={fieldMap.ambient_temp_c?.unit}
            onChange={(value) => onChange('ambient_temp_c', value)}
            required
          />
          <UnitInput
            label={fieldMap.ambient_pressure_kpa?.label ?? 'Ambient pressure'}
            hint={helperText(fieldMap.ambient_pressure_kpa)}
            value={readValue('ambient_pressure_kpa')}
            unit={fieldMap.ambient_pressure_kpa?.unit}
            onChange={(value) => onChange('ambient_pressure_kpa', value)}
            required
          />
        </div>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Gas Composition</h3>
            <p>Build the released gas mixture as editable rows instead of comma-separated text.</p>
          </div>
          <button type="button" className="secondary-button" onClick={addCompositionRow}>
            Add component
          </button>
        </div>
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Component</th>
                <th>Molecular weight</th>
                <th>Mole fraction</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {compositionRowsState.map((row, index) => (
                <tr key={`composition-${index}`}>
                  <td>
                    <input value={row.component} onChange={(event) => updateCompositionRow(index, 'component', event.target.value)} />
                  </td>
                  <td>
                    <div className="gas-table-input">
                      <input
                        type="number"
                        value={row.mw_g_mol}
                        onChange={(event) => updateCompositionRow(index, 'mw_g_mol', event.target.value)}
                      />
                      <span>g/mol</span>
                    </div>
                  </td>
                  <td>
                    <input
                      type="number"
                      value={row.mole_fraction}
                      onChange={(event) => updateCompositionRow(index, 'mole_fraction', event.target.value)}
                    />
                  </td>
                  <td>
                    <button type="button" className="ghost-button" onClick={() => removeCompositionRow(index)} disabled={compositionRowsState.length <= 1}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="gas-table-summary">
          <span>Total mole fraction</span>
          <strong className={Math.abs(compositionTotal - 1) <= 0.001 ? 'is-valid' : 'is-warning'}>{compositionTotal.toFixed(3)}</strong>
          <small>The calculator expects the total to equal 1.000</small>
        </div>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Reporting Targets</h3>
            <p>Choose the main endpoint and add any extra thresholds or reporting distances you want tracked.</p>
          </div>
        </div>
        <div className="field-grid">
          <UnitInput
            label={fieldMap.target_concentration_ppm?.label ?? 'Primary threshold'}
            hint={helperText(fieldMap.target_concentration_ppm)}
            value={readValue('target_concentration_ppm')}
            unit={fieldMap.target_concentration_ppm?.unit}
            onChange={(value) => onChange('target_concentration_ppm', value)}
            required
          />
          <ChipListField
            label={fieldMap.concentrations_of_interest?.label ?? 'Custom concentrations of interest'}
            hint={helperText(fieldMap.concentrations_of_interest)}
            unit={fieldMap.concentrations_of_interest?.unit}
            values={customConcentrationsState}
            onAdd={(value) => addNumericListValue('concentrations_of_interest', value)}
            onRemove={(value) => removeNumericListValue('concentrations_of_interest', value)}
          />
          <ChipListField
            label={fieldMap.distances_of_interest?.label ?? 'Distances of interest'}
            hint={helperText(fieldMap.distances_of_interest)}
            unit={fieldMap.distances_of_interest?.unit}
            values={distancesOfInterestState}
            onAdd={(value) => addNumericListValue('distances_of_interest', value)}
            onRemove={(value) => removeNumericListValue('distances_of_interest', value)}
          />
        </div>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Points of Interest</h3>
            <p>Add receptors and occupied locations using row entry instead of CSV text.</p>
          </div>
          <button type="button" className="secondary-button" onClick={addPoiRow}>
            Add POI
          </button>
        </div>
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>X</th>
                <th>Y</th>
                <th>Z</th>
                <th>Comments</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {poiRowsState.map((row, index) => (
                <tr key={`poi-${index}`}>
                  <td>
                    <input value={row.name} onChange={(event) => updatePoiRow(index, 'name', event.target.value)} />
                  </td>
                  <td>
                    <div className="gas-table-input">
                      <input type="number" value={row.x} onChange={(event) => updatePoiRow(index, 'x', event.target.value)} />
                      <span>m</span>
                    </div>
                  </td>
                  <td>
                    <div className="gas-table-input">
                      <input type="number" value={row.y} onChange={(event) => updatePoiRow(index, 'y', event.target.value)} />
                      <span>m</span>
                    </div>
                  </td>
                  <td>
                    <div className="gas-table-input">
                      <input type="number" value={row.z} onChange={(event) => updatePoiRow(index, 'z', event.target.value)} />
                      <span>m</span>
                    </div>
                  </td>
                  <td>
                    <input value={row.comments} onChange={(event) => updatePoiRow(index, 'comments', event.target.value)} />
                  </td>
                  <td>
                    <button type="button" className="ghost-button" onClick={() => removePoiRow(index)} disabled={poiRowsState.length <= 1}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <details className="gas-details">
        <summary>Advanced calculation controls</summary>
        <div className="field-grid">
          <UnitInput
            label={fieldMap.x_min_m?.label ?? 'Downwind minimum'}
            hint={helperText(fieldMap.x_min_m)}
            value={readValue('x_min_m')}
            unit={fieldMap.x_min_m?.unit}
            onChange={(value) => onChange('x_min_m', value)}
            required
          />
          <UnitInput
            label={fieldMap.x_max_m?.label ?? 'Downwind maximum'}
            hint={helperText(fieldMap.x_max_m)}
            value={readValue('x_max_m')}
            unit={fieldMap.x_max_m?.unit}
            onChange={(value) => onChange('x_max_m', value)}
            required
          />
          <UnitInput
            label={fieldMap.n_points?.label ?? 'Profile points'}
            hint={helperText(fieldMap.n_points)}
            value={readValue('n_points')}
            onChange={(value) => onChange('n_points', value)}
            required
          />
          {!useDefaultWeatherCases ? (
            <label className="field field-span">
              <span>{fieldMap.weather_cases_json?.label ?? 'Manual weather cases JSON'}</span>
              <textarea
                rows={6}
                value={readValue('weather_cases_json')}
                onChange={(event) => onChange('weather_cases_json', event.target.value)}
              />
              <small>{helperText(fieldMap.weather_cases_json)}</small>
            </label>
          ) : null}
        </div>
      </details>
    </div>
  )
}
