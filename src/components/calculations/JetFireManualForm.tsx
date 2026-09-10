import { useEffect, useMemo, useState } from 'react'

import type { InputValue, ModuleDetail } from './types'
import { InlineError } from './ui'

type SchemaField = ModuleDetail['inputSchema'][number]
type FormValues = Record<string, InputValue>

type GasComponentRow = {
  component: string
  molecular_weight_kg_kmol: string
  mole_fraction: string
  lhv_mj_kg: string
}

type LiquidComponentRow = {
  component: string
  mass_fraction: string
  lhv_mj_kg: string
  molecular_weight_kg_kmol: string
}

type ReceptorRow = {
  label: string
  x_distance_m: string
  crosswind_distance_m: string
  receptor_height_m: string
  orientation: string
  notes: string
}

type ThresholdRow = {
  description: string
  threshold_kw_m2: string
}

type SensitivityRow = {
  fraction: string
}

const MODE_OPTIONS = [
  { value: 'screening_point_source', label: 'Screening point source' },
  { value: 'engineering_solid_flame', label: 'Engineering solid flame' },
]

const FUEL_PHASE_OPTIONS = [
  { value: 'gas', label: 'Gas' },
  { value: 'liquid', label: 'Liquid' },
  { value: 'two_phase', label: 'Two phase (preliminary)' },
]

const FUEL_PRESET_OPTIONS: Record<string, Array<{ value: string; label: string }>> = {
  gas: [
    { value: 'methane', label: 'Methane preset' },
    { value: 'custom_gas', label: 'Custom gas mixture' },
  ],
  liquid: [
    { value: 'diesel', label: 'Diesel preset' },
    { value: 'custom_liquid', label: 'Custom liquid pseudo-components' },
  ],
  two_phase: [
    { value: 'methane', label: 'Methane preset' },
    { value: 'diesel', label: 'Diesel preset' },
    { value: 'custom_gas', label: 'Custom gas mixture' },
    { value: 'custom_liquid', label: 'Custom liquid pseudo-components' },
  ],
}

const FLOW_BASIS_OPTIONS = [
  { value: 'burning_mass_flow', label: 'Burning mass flow entered' },
  { value: 'total_release_mass_flow', label: 'Total release mass flow entered' },
]

const LHV_BASIS_OPTIONS = [
  { value: 'preset_default', label: 'Use preset / mixture LHV' },
  { value: 'user_lhv', label: 'Use approved user LHV override' },
]

const RADIATIVE_FRACTION_OPTIONS = [
  { value: 'default_by_fuel', label: 'Default by fuel' },
  { value: 'user_defined', label: 'User defined' },
  { value: 'cook_velocity_correlation', label: 'Cook velocity correlation' },
  { value: 'sensitivity_set', label: 'Sensitivity set' },
]

const TRANSMISSIVITY_OPTIONS = [
  { value: 'conservative_1_0', label: 'Conservative 1.0' },
  { value: 'user_defined', label: 'User override' },
]

const FLAME_WIDTH_OPTIONS = [
  { value: 'width_ratio', label: 'Use width / length ratio' },
  { value: 'manual_width', label: 'Enter manual width' },
]

const ORIENTATION_OPTIONS = ['Facing flame', 'Omnidirectional point']

const DEFAULT_METHANE_COMPONENT: GasComponentRow = {
  component: 'Methane',
  molecular_weight_kg_kmol: '16.0425',
  mole_fraction: '1.0',
  lhv_mj_kg: '50.0',
}

const DEFAULT_DIESEL_COMPONENT: LiquidComponentRow = {
  component: 'Diesel pseudo-component',
  mass_fraction: '1.0',
  lhv_mj_kg: '42.8',
  molecular_weight_kg_kmol: '',
}

const DEFAULT_RECEPTORS: ReceptorRow[] = [
  {
    label: 'Near-field equipment',
    x_distance_m: '15',
    crosswind_distance_m: '0',
    receptor_height_m: '1.5',
    orientation: 'Facing flame',
    notes: 'Near-field check',
  },
  {
    label: 'Access walkway',
    x_distance_m: '25',
    crosswind_distance_m: '0',
    receptor_height_m: '1.5',
    orientation: 'Facing flame',
    notes: 'Occupied route',
  },
  {
    label: 'Muster point',
    x_distance_m: '50',
    crosswind_distance_m: '0',
    receptor_height_m: '1.5',
    orientation: 'Omnidirectional point',
    notes: 'Reference occupied location',
  },
]

const DEFAULT_THRESHOLDS: ThresholdRow[] = [
  { description: 'Pain within 60 seconds', threshold_kw_m2: '2' },
  { description: 'Injury', threshold_kw_m2: '5' },
  { description: 'Potentially lethal exposure', threshold_kw_m2: '10' },
  { description: 'Escalation', threshold_kw_m2: '12.5' },
  { description: 'Equipment', threshold_kw_m2: '37.5' },
]

const JET_DIRECTION_OPTIONS = [
  { value: 'horizontal_downwind', label: 'Horizontal jet, pointing downwind' },
  { value: 'horizontal_upwind', label: 'Horizontal jet, pointing upwind' },
  { value: 'vertical_up', label: 'Vertical, upward' },
  { value: 'custom_release_angle', label: 'Use release angle from Advanced' },
]

const MASS_FLOW_SOURCE_OPTIONS = [
  { value: 'screening_orifice', label: 'Screening orifice from hole and pressure' },
  { value: 'entered_mass_flow', label: 'Entered mass flow' },
]

function screeningOrificeMassFlow(holeDiameterMm: number, pressureBarG: number) {
  const dischargeCoefficient = 0.62
  const heatCapacityRatio = 1.31
  const molecularWeight = 16.0425
  const temperatureK = 288.15
  const atmosphericPressurePa = 101325
  const gasConstant = 8314.462618
  const diameterM = Math.max(holeDiameterMm, 0) / 1000
  const areaM2 = Math.PI * (diameterM / 2) ** 2
  const pressureAbsPa = (Math.max(pressureBarG, 0) + 1.01325) * 1e5
  if (areaM2 <= 0 || pressureAbsPa <= 0) {
    return 0
  }
  const specificGasConstant = gasConstant / molecularWeight
  const criticalRatio = (2 / (heatCapacityRatio + 1)) ** (heatCapacityRatio / (heatCapacityRatio - 1))
  const choked = atmosphericPressurePa / pressureAbsPa <= criticalRatio
  if (!choked) {
    return 0
  }
  return (
    dischargeCoefficient
    * areaM2
    * pressureAbsPa
    * Math.sqrt(heatCapacityRatio / (specificGasConstant * temperatureK))
    * (2 / (heatCapacityRatio + 1)) ** ((heatCapacityRatio + 1) / (2 * (heatCapacityRatio - 1)))
  )
}

function directionLabel(value: string) {
  return JET_DIRECTION_OPTIONS.find((option) => option.value === value)?.label ?? value
}

const SENSITIVITY_DEFAULTS: Record<string, SensitivityRow[]> = {
  methane: [{ fraction: '0.10' }, { fraction: '0.20' }, { fraction: '0.30' }],
  diesel: [{ fraction: '0.20' }, { fraction: '0.30' }, { fraction: '0.40' }],
  custom_gas: [{ fraction: '0.10' }, { fraction: '0.20' }, { fraction: '0.30' }],
  custom_liquid: [{ fraction: '0.20' }, { fraction: '0.30' }, { fraction: '0.40' }],
  two_phase: [{ fraction: '0.15' }, { fraction: '0.25' }, { fraction: '0.35' }],
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function fieldDefault(field?: SchemaField) {
  if (!field) {
    return ''
  }
  if (field.default === undefined || field.default === null) {
    return field.type === 'checkbox' ? false : ''
  }
  return deepClone(field.default)
}

function normaliseText(value: InputValue) {
  if (value === null || value === undefined) {
    return ''
  }
  return String(value)
}

function helperText(field?: SchemaField) {
  return field?.helpText ?? field?.help_text ?? ''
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
  options: Array<{ value: string; label: string }>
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
          <label key={option.value} className={`gas-radio-card ${value === option.value ? 'is-selected' : ''}`.trim()}>
            <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function UnitInput({
  label,
  hint,
  value,
  unit,
  onChange,
  required = false,
  disabled = false,
}: {
  label: string
  hint?: string
  value: string
  unit?: string | null
  onChange: (value: string) => void
  required?: boolean
  disabled?: boolean
}) {
  return (
    <label className="field">
      <span>
        {label}
        {required ? ' *' : ''}
      </span>
      <div className={`gas-input-group ${disabled ? 'is-disabled' : ''}`.trim()}>
        <input type="number" value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} />
        {unit ? <div className="gas-input-suffix">{unit}</div> : null}
      </div>
      {hint ? <small>{hint}</small> : null}
    </label>
  )
}

function SelectField({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string
  hint?: string
  value: string
  options: Array<{ value: string; label: string }>
  onChange: (value: string) => void
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint ? <small>{hint}</small> : null}
    </label>
  )
}

function DetailsSummary({ title, description }: { title: string; description: string }) {
  return (
    <summary className="gas-form-section-header">
      <span className="gas-summary-copy">
        <span className="gas-summary-title">{title}</span>
        <span className="gas-summary-description">{description}</span>
      </span>
    </summary>
  )
}

function parseGasRows(value: InputValue) {
  if (Array.isArray(value)) {
    return value.map((row) => ({
      component: normaliseText((row as Record<string, InputValue>).component),
      molecular_weight_kg_kmol: normaliseText((row as Record<string, InputValue>).molecular_weight_kg_kmol),
      mole_fraction: normaliseText((row as Record<string, InputValue>).mole_fraction),
      lhv_mj_kg: normaliseText((row as Record<string, InputValue>).lhv_mj_kg),
    }))
  }
  return [deepClone(DEFAULT_METHANE_COMPONENT)]
}

function parseLiquidRows(value: InputValue) {
  if (Array.isArray(value)) {
    return value.map((row) => ({
      component: normaliseText((row as Record<string, InputValue>).component),
      mass_fraction: normaliseText((row as Record<string, InputValue>).mass_fraction),
      lhv_mj_kg: normaliseText((row as Record<string, InputValue>).lhv_mj_kg),
      molecular_weight_kg_kmol: normaliseText((row as Record<string, InputValue>).molecular_weight_kg_kmol),
    }))
  }
  return [deepClone(DEFAULT_DIESEL_COMPONENT)]
}

function parseReceptorRows(value: InputValue) {
  if (Array.isArray(value)) {
    return value.map((row) => ({
      label: normaliseText((row as Record<string, InputValue>).label),
      x_distance_m: normaliseText((row as Record<string, InputValue>).x_distance_m),
      crosswind_distance_m: normaliseText((row as Record<string, InputValue>).crosswind_distance_m),
      receptor_height_m: normaliseText((row as Record<string, InputValue>).receptor_height_m),
      orientation: normaliseText((row as Record<string, InputValue>).orientation) || 'Facing flame',
      notes: normaliseText((row as Record<string, InputValue>).notes),
    }))
  }
  return deepClone(DEFAULT_RECEPTORS)
}

function parseThresholdRows(value: InputValue) {
  if (Array.isArray(value)) {
    return value.map((row) => ({
      description: normaliseText((row as Record<string, InputValue>).description),
      threshold_kw_m2: normaliseText((row as Record<string, InputValue>).threshold_kw_m2),
    }))
  }
  return deepClone(DEFAULT_THRESHOLDS)
}

function parseSensitivityRows(value: InputValue, presetKey: string) {
  if (Array.isArray(value) && value.length) {
    return value.map((row) => ({
      fraction: normaliseText((row as Record<string, InputValue>).fraction),
    }))
  }
  return deepClone(SENSITIVITY_DEFAULTS[presetKey] ?? SENSITIVITY_DEFAULTS.methane)
}

function formatModeLabel(value: string) {
  return MODE_OPTIONS.find((option) => option.value === value)?.label ?? value
}

function formatFuelLabel(value: string) {
  return (FUEL_PRESET_OPTIONS.gas.concat(FUEL_PRESET_OPTIONS.liquid, FUEL_PRESET_OPTIONS.two_phase)).find((option) => option.value === value)?.label ?? value
}

function formatFractionTotal(rows: Array<{ mole_fraction?: string; mass_fraction?: string }>, key: 'mole_fraction' | 'mass_fraction') {
  const total = rows.reduce((sum, row) => {
    const value = Number(row[key] ?? '')
    return Number.isFinite(value) ? sum + value : sum
  }, 0)
  return total.toFixed(3)
}

export function JetFireManualForm({
  schema,
  values,
  onChange,
  onRunModel,
  running = false,
  runError = null,
}: {
  schema: ModuleDetail['inputSchema']
  values: FormValues
  onChange: (name: string, value: InputValue) => void
  onRunModel?: (patch: Record<string, InputValue>) => void | Promise<void>
  running?: boolean
  runError?: string | null
}) {
  const safeSchema = useMemo(() => (Array.isArray(schema) ? schema : []), [schema])
  const fieldMap = useMemo(() => Object.fromEntries(safeSchema.map((field) => [field.name, field])), [safeSchema])

  function readValue(name: string) {
    if (name in values) {
      return values[name]
    }
    return fieldDefault(fieldMap[name])
  }

  function readText(name: string) {
    return normaliseText(readValue(name))
  }

  const calculationMode = readText('calculation_mode') || 'screening_point_source'
  const fuelPhase = readText('fuel_phase') || 'gas'
  const fuelPreset = readText('fuel_preset') || 'methane'
  const flowBasis = readText('flow_basis') || 'burning_mass_flow'
  const lhvBasis = readText('lhv_basis') || 'preset_default'
  const radiativeFractionBasis = readText('radiative_fraction_basis') || 'default_by_fuel'
  const transmissivityBasis = readText('atmospheric_transmissivity_basis') || 'conservative_1_0'
  const flameWidthBasis = readText('flame_width_basis') || 'width_ratio'
  const burningFractionValue = readText('burning_fraction')
  const atmosphericTransmissivityValue = readText('atmospheric_transmissivity')
  const userLhvValue = readText('user_lhv_mj_kg')
  const radiativeFractionUserValue = readText('radiative_fraction_user')

  const [gasRows, setGasRows] = useState<GasComponentRow[]>(() => parseGasRows(readValue('gas_components')))
  const [liquidRows, setLiquidRows] = useState<LiquidComponentRow[]>(() => parseLiquidRows(readValue('liquid_components')))
  const [receptorRows, setReceptorRows] = useState<ReceptorRow[]>(() => parseReceptorRows(readValue('receptors')))
  const [thresholdRows, setThresholdRows] = useState<ThresholdRow[]>(() => parseThresholdRows(readValue('thresholds')))
  const [sensitivityRows, setSensitivityRows] = useState<SensitivityRow[]>(() => parseSensitivityRows(readValue('sensitivity_radiative_fractions'), fuelPhase === 'liquid' ? 'diesel' : fuelPreset))
  const [cardError, setCardError] = useState<string | null>(null)

  useEffect(() => {
    setGasRows(parseGasRows(readValue('gas_components')))
  }, [values.gas_components])

  useEffect(() => {
    setLiquidRows(parseLiquidRows(readValue('liquid_components')))
  }, [values.liquid_components])

  useEffect(() => {
    setReceptorRows(parseReceptorRows(readValue('receptors')))
  }, [values.receptors])

  useEffect(() => {
    setThresholdRows(parseThresholdRows(readValue('thresholds')))
  }, [values.thresholds])

  useEffect(() => {
    setSensitivityRows(parseSensitivityRows(readValue('sensitivity_radiative_fractions'), fuelPhase === 'liquid' ? 'diesel' : fuelPreset))
  }, [values.sensitivity_radiative_fractions, fuelPhase, fuelPreset])

  useEffect(() => {
    const allowed = FUEL_PRESET_OPTIONS[fuelPhase] ?? FUEL_PRESET_OPTIONS.gas
    if (!allowed.some((option) => option.value === fuelPreset)) {
      onChange('fuel_preset', allowed[0].value)
    }
  }, [fuelPhase, fuelPreset, onChange])

  useEffect(() => {
    if (flowBasis === 'burning_mass_flow' && burningFractionValue !== '1') {
      onChange('burning_fraction', '1')
    }
  }, [burningFractionValue, flowBasis, onChange])

  useEffect(() => {
    if (transmissivityBasis === 'conservative_1_0' && atmosphericTransmissivityValue !== '1') {
      onChange('atmospheric_transmissivity', '1')
    }
  }, [atmosphericTransmissivityValue, transmissivityBasis, onChange])

  useEffect(() => {
    if (fuelPreset === 'methane') {
      const nextRows = [deepClone(DEFAULT_METHANE_COMPONENT)]
      if (JSON.stringify(gasRows) !== JSON.stringify(nextRows)) {
        setGasRows(nextRows)
        onChange('gas_components', nextRows)
      }
      if (lhvBasis === 'preset_default' && userLhvValue !== '50') {
        onChange('user_lhv_mj_kg', '50')
      }
      if (radiativeFractionBasis === 'default_by_fuel' && radiativeFractionUserValue !== '0.2') {
        onChange('radiative_fraction_user', '0.2')
      }
    }
    if (fuelPreset === 'diesel') {
      const nextRows = [deepClone(DEFAULT_DIESEL_COMPONENT)]
      if (JSON.stringify(liquidRows) !== JSON.stringify(nextRows)) {
        setLiquidRows(nextRows)
        onChange('liquid_components', nextRows)
      }
      if (lhvBasis === 'preset_default' && userLhvValue !== '42.8') {
        onChange('user_lhv_mj_kg', '42.8')
      }
      if (radiativeFractionBasis === 'default_by_fuel' && radiativeFractionUserValue !== '0.3') {
        onChange('radiative_fraction_user', '0.3')
      }
    }
  }, [fuelPreset, lhvBasis, onChange, gasRows, liquidRows, userLhvValue, radiativeFractionBasis, radiativeFractionUserValue])

  useEffect(() => {
    if (radiativeFractionBasis === 'sensitivity_set' && (!Array.isArray(values.sensitivity_radiative_fractions) || !values.sensitivity_radiative_fractions.length)) {
      const presetKey = fuelPhase === 'liquid' ? 'diesel' : fuelPhase === 'two_phase' ? 'two_phase' : fuelPreset
      onChange('sensitivity_radiative_fractions', deepClone(SENSITIVITY_DEFAULTS[presetKey] ?? SENSITIVITY_DEFAULTS.methane))
    }
  }, [radiativeFractionBasis, fuelPhase, fuelPreset, values.sensitivity_radiative_fractions, onChange])

  const showGasTable = fuelPreset === 'custom_gas'
  const showLiquidTable = fuelPreset === 'custom_liquid'
  const showPresetMethaneCard = fuelPreset === 'methane'
  const showPresetDieselCard = fuelPreset === 'diesel'
  const massFlowSource = readText('mass_flow_source') || 'screening_orifice'
  const holeDiameterText = readText('hole_diameter_mm') || '10'
  const pressureBarText = readText('upstream_pressure_bar') || '10'
  const windSpeedText = readText('wind_speed_m_s') || '5'
  const jetDirection = readText('jet_direction') || 'horizontal_downwind'
  const screeningMassFlow = screeningOrificeMassFlow(Number(holeDiameterText), Number(pressureBarText))
  const screeningMassFlowText = Number.isFinite(screeningMassFlow) ? screeningMassFlow.toFixed(4) : ''

  useEffect(() => {
    if (fuelPreset !== 'methane' || fuelPhase !== 'gas' || massFlowSource !== 'screening_orifice') {
      return
    }
    if (!readText('hole_diameter_mm')) {
      onChange('hole_diameter_mm', '10')
    }
    if (!readText('upstream_pressure_bar')) {
      onChange('upstream_pressure_bar', '10')
    }
    if (!readText('wind_speed_m_s')) {
      onChange('wind_speed_m_s', '5')
    }
    if (!readText('jet_direction')) {
      onChange('jet_direction', 'horizontal_downwind')
    }
    if (!readText('release_height_m')) {
      onChange('release_height_m', '2')
    }
    if (!readText('mass_flow_source')) {
      onChange('mass_flow_source', 'screening_orifice')
    }
    if (screeningMassFlowText && readText('mass_flow_kg_s') !== screeningMassFlowText) {
      onChange('mass_flow_kg_s', screeningMassFlowText)
    }
    if (jetDirection === 'horizontal_downwind' && readText('release_angle_deg') !== '0') {
      onChange('release_angle_deg', '0')
    }
  }, [fuelPhase, fuelPreset, jetDirection, massFlowSource, onChange, screeningMassFlowText])

  function applyJetDirection(value: string) {
    onChange('jet_direction', value)
    if (value === 'horizontal_downwind') {
      onChange('release_angle_deg', '0')
    } else if (value === 'horizontal_upwind') {
      onChange('release_angle_deg', '180')
    } else if (value === 'vertical_up') {
      onChange('release_angle_deg', '90')
    }
  }

  function updateGasRow(index: number, key: keyof GasComponentRow, nextValue: string) {
    const nextRows = gasRows.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: nextValue } : row))
    setGasRows(nextRows)
    onChange('gas_components', nextRows)
  }

  function updateLiquidRow(index: number, key: keyof LiquidComponentRow, nextValue: string) {
    const nextRows = liquidRows.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: nextValue } : row))
    setLiquidRows(nextRows)
    onChange('liquid_components', nextRows)
  }

  function updateReceptorRow(index: number, key: keyof ReceptorRow, nextValue: string) {
    const nextRows = receptorRows.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: nextValue } : row))
    setReceptorRows(nextRows)
    onChange('receptors', nextRows)
  }

  function updateThresholdRow(index: number, key: keyof ThresholdRow, nextValue: string) {
    const nextRows = thresholdRows.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: nextValue } : row))
    setThresholdRows(nextRows)
    onChange('thresholds', nextRows)
  }

  function updateSensitivityRow(index: number, nextValue: string) {
    const nextRows = sensitivityRows.map((row, rowIndex) => (rowIndex === index ? { fraction: nextValue } : row))
    setSensitivityRows(nextRows)
    onChange('sensitivity_radiative_fractions', nextRows)
  }

  function validateShortCard(): string | null {
    const hole = Number(holeDiameterText)
    const pressure = Number(pressureBarText)
    const height = Number(readText('release_height_m') || '2')
    const wind = Number(windSpeedText)
    if (!Number.isFinite(hole) || hole <= 0) {
      return 'Enter a hole size greater than 0 mm before running the model.'
    }
    if (!Number.isFinite(pressure) || pressure < 0) {
      return 'Enter a pressure of 0 bar g or more before running the model.'
    }
    if (!Number.isFinite(height) || height < 0) {
      return 'Enter a release height of 0 m or more before running the model.'
    }
    if (!Number.isFinite(wind) || wind < 0) {
      return 'Enter a wind speed of 0 m/s or more before running the model.'
    }
    if (!JET_DIRECTION_OPTIONS.some((option) => option.value === jetDirection)) {
      return 'Choose a jet direction before running the model.'
    }
    if (!(screeningMassFlow > 0) || !screeningMassFlowText) {
      return 'Hole size and pressure must produce a screening mass flow before the model can run.'
    }
    return null
  }

  function shortCardRunPatch(): Record<string, InputValue> {
    const height = readText('release_height_m') || '2'
    const angle =
      jetDirection === 'horizontal_downwind'
        ? '0'
        : jetDirection === 'horizontal_upwind'
          ? '180'
          : jetDirection === 'vertical_up'
            ? '90'
            : readText('release_angle_deg') || '0'
    return {
      fuel_phase: fuelPhase || 'gas',
      fuel_preset: fuelPreset || 'methane',
      hole_diameter_mm: holeDiameterText,
      upstream_pressure_bar: pressureBarText,
      release_height_m: height,
      wind_speed_m_s: windSpeedText,
      jet_direction: jetDirection,
      mass_flow_source: 'screening_orifice',
      mass_flow_kg_s: screeningMassFlowText,
      release_angle_deg: angle,
    }
  }

  function handleRunModelClick() {
    const message = validateShortCard()
    if (message) {
      setCardError(message)
      return
    }
    if (!onRunModel) {
      setCardError('Run model is not available on this page.')
      return
    }
    setCardError(null)
    const patch = shortCardRunPatch()
    onChange('hole_diameter_mm', patch.hole_diameter_mm)
    onChange('upstream_pressure_bar', patch.upstream_pressure_bar)
    onChange('release_height_m', patch.release_height_m)
    onChange('wind_speed_m_s', patch.wind_speed_m_s)
    onChange('jet_direction', patch.jet_direction)
    onChange('mass_flow_source', patch.mass_flow_source)
    onChange('mass_flow_kg_s', patch.mass_flow_kg_s)
    onChange('release_angle_deg', patch.release_angle_deg)
    void onRunModel(patch)
  }

  return (
    <div className="gas-form-stack">
      <section className="gas-form-section methane-jet-card">
        <div className="gas-form-section-header">
          <div>
            <h3>Methane jet fire</h3>
            <p>Hole, pressure, height, wind, and direction are enough to run. Composition, receptors, and method settings stay under Advanced.</p>
          </div>
        </div>
        <div className="field-grid">
          <div className="gas-readout-card">
            <span>Fuel</span>
            <strong>Methane (gas)</strong>
            <small>Preset applied. Change the fuel only in Advanced.</small>
          </div>
          <UnitInput
            label="Hole size"
            hint="Leak hole diameter for the screening estimate."
            value={holeDiameterText}
            unit="mm"
            onChange={(value) => {
              onChange('hole_diameter_mm', value)
              onChange('mass_flow_source', 'screening_orifice')
            }}
            required
          />
          <UnitInput
            label="Pressure"
            hint="Gauge pressure. Screening adds 1.013 bar to get absolute pressure."
            value={pressureBarText}
            unit="bar g"
            onChange={(value) => {
              onChange('upstream_pressure_bar', value)
              onChange('mass_flow_source', 'screening_orifice')
            }}
            required
          />
          <UnitInput
            label="Height"
            hint="Release height above grade."
            value={readText('release_height_m') || '2'}
            unit="m"
            onChange={(value) => onChange('release_height_m', value)}
            required
          />
          <UnitInput
            label="Wind"
            hint="Used for the screening flame tilt. Not a certified trajectory."
            value={windSpeedText}
            unit="m/s"
            onChange={(value) => onChange('wind_speed_m_s', value)}
            required
          />
          <SelectField
            label="Direction"
            hint="Default is a horizontal jet pointing downwind."
            value={jetDirection}
            options={JET_DIRECTION_OPTIONS}
            onChange={applyJetDirection}
          />
          <div className="gas-readout-card">
            <span>Screening mass flow</span>
            <strong>{screeningMassFlowText || '—'} kg/s</strong>
            <small>Derived from hole and pressure for methane. Shown here so the existing calculation can use it. Not a certified discharge model.</small>
          </div>
        </div>
        <p className="methane-card-note">Screening only. Sharp-edged orifice, Cd = 0.62, methane k = 1.31, 15 °C, Z = 1. Heat bands on the result picture are injury 5, escalation 12.5, and equipment 37.5 kW/m².</p>
        <div className="button-row methane-card-actions">
          <button className="primary-button" type="button" onClick={handleRunModelClick} disabled={running}>
            {running ? 'Running...' : 'Run model'}
          </button>
        </div>
        <InlineError message={cardError || runError} />
      </section>

      <details className="gas-form-section">
        <DetailsSummary title="Advanced" description="Composition, receptors, thresholds, and method settings. Collapsed by default." />
      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Case details</h3>
            <p>Use the portal case setup for the case title and assumptions, and capture only the module-specific reference here.</p>
          </div>
        </div>
        <div className="field-grid">
          <div className="gas-readout-card">
            <span>Case title in reports</span>
            <strong>Uses the Case Setup title</strong>
            <small>Rename the case in the Case Setup panel above.</small>
          </div>
          <div className="gas-readout-card">
            <span>Calculation basis in reports</span>
            <strong>Uses the Case Setup assumptions</strong>
            <small>Keep assumptions in the Case Setup panel so workflow notes stay aligned.</small>
          </div>
          <label className="field">
            <span>{fieldMap.case_reference?.label ?? 'Case reference'}</span>
            <input value={readText('case_reference')} onChange={(event) => onChange('case_reference', event.target.value)} />
            {helperText(fieldMap.case_reference) ? <small>{helperText(fieldMap.case_reference)}</small> : null}
          </label>
          <RadioGroup
            label="Calculation mode"
            hint="Screening mode requires mass flow, fuel, and receptor distances. Engineering mode requires additional geometry and should be used for near-field equipment radiation."
            name="calculation_mode"
            options={MODE_OPTIONS}
            value={calculationMode}
            onChange={(value) => onChange('calculation_mode', value)}
            columns="compact"
          />
        </div>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Fuel and release</h3>
            <p>Define the jet mass flow basis, fuel preset, and any approved LHV override used in the heat release calculation.</p>
          </div>
        </div>
        <div className="field-grid">
          <RadioGroup
            label="Fuel phase"
            hint={helperText(fieldMap.fuel_phase)}
            name="fuel_phase"
            options={FUEL_PHASE_OPTIONS}
            value={fuelPhase}
            onChange={(value) => onChange('fuel_phase', value)}
            columns="compact"
          />
          <SelectField
            label="Fuel preset"
            hint={helperText(fieldMap.fuel_preset)}
            value={fuelPreset}
            options={FUEL_PRESET_OPTIONS[fuelPhase] ?? FUEL_PRESET_OPTIONS.gas}
            onChange={(value) => onChange('fuel_preset', value)}
          />
          <RadioGroup
            label="Mass flow source"
            hint="The short card uses the screening orifice estimate. Switch here only when a mass flow is already known."
            name="mass_flow_source"
            options={MASS_FLOW_SOURCE_OPTIONS}
            value={massFlowSource}
            onChange={(value) => onChange('mass_flow_source', value)}
            columns="compact"
          />
          <UnitInput
            label={fieldMap.mass_flow_kg_s?.label ?? 'Mass flow'}
            hint={massFlowSource === 'screening_orifice' ? 'Locked to the screening orifice estimate shown on the methane card.' : helperText(fieldMap.mass_flow_kg_s)}
            value={readText('mass_flow_kg_s')}
            unit={fieldMap.mass_flow_kg_s?.unit}
            onChange={(value) => {
              onChange('mass_flow_source', 'entered_mass_flow')
              onChange('mass_flow_kg_s', value)
            }}
            disabled={massFlowSource === 'screening_orifice'}
            required
          />
          <RadioGroup
            label="Flow basis"
            hint={helperText(fieldMap.flow_basis)}
            name="flow_basis"
            options={FLOW_BASIS_OPTIONS}
            value={flowBasis}
            onChange={(value) => onChange('flow_basis', value)}
            columns="compact"
          />
          {flowBasis === 'total_release_mass_flow' ? (
            <UnitInput
              label={fieldMap.burning_fraction?.label ?? 'Burning fraction'}
              hint={helperText(fieldMap.burning_fraction)}
              value={readText('burning_fraction')}
              unit={fieldMap.burning_fraction?.unit}
              onChange={(value) => onChange('burning_fraction', value)}
              required
            />
          ) : (
            <div className="gas-readout-card">
              <span>Burning fraction</span>
              <strong>1.0</strong>
              <small>Locked because the entered mass flow already represents burning mass flow.</small>
            </div>
          )}
          <RadioGroup
            label="Lower heating value basis"
            hint={helperText(fieldMap.lhv_basis)}
            name="lhv_basis"
            options={LHV_BASIS_OPTIONS}
            value={lhvBasis}
            onChange={(value) => onChange('lhv_basis', value)}
            columns="compact"
          />
          {lhvBasis === 'user_lhv' ? (
            <UnitInput
              label={fieldMap.user_lhv_mj_kg?.label ?? 'User lower heating value'}
              hint={helperText(fieldMap.user_lhv_mj_kg)}
              value={readText('user_lhv_mj_kg')}
              unit={fieldMap.user_lhv_mj_kg?.unit}
              onChange={(value) => onChange('user_lhv_mj_kg', value)}
              required
            />
          ) : (
            <div className="gas-readout-card">
              <span>Resolved default LHV</span>
              <strong>{fuelPreset === 'diesel' || fuelPreset === 'custom_liquid' ? '42.8 MJ/kg (liquid basis)' : '50.0 MJ/kg / mixture derived'}</strong>
              <small>Unlock the field only when an approved engineering override is required.</small>
            </div>
          )}
        </div>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Composition</h3>
            <p>Use a locked preset summary for methane or diesel, or switch to structured component tables for custom fuels.</p>
          </div>
          {showGasTable ? (
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                const nextRows = [...gasRows, { component: '', molecular_weight_kg_kmol: '', mole_fraction: '', lhv_mj_kg: '' }]
                setGasRows(nextRows)
                onChange('gas_components', nextRows)
              }}
            >
              Add gas component
            </button>
          ) : null}
          {showLiquidTable ? (
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                const nextRows = [...liquidRows, { component: '', mass_fraction: '', lhv_mj_kg: '', molecular_weight_kg_kmol: '' }]
                setLiquidRows(nextRows)
                onChange('liquid_components', nextRows)
              }}
            >
              Add liquid component
            </button>
          ) : null}
        </div>
        {showPresetMethaneCard ? (
          <div className="field-grid">
            <div className="gas-readout-card">
              <span>Preset component</span>
              <strong>Methane</strong>
              <small>100 mol%, MW 16.0425 kg/kmol, LHV 50.0 MJ/kg.</small>
            </div>
            <div className="gas-readout-card">
              <span>Default radiative fraction</span>
              <strong>0.20</strong>
              <small>API-style natural gas default noted in the methodology section.</small>
            </div>
          </div>
        ) : null}
        {showPresetDieselCard ? (
          <div className="field-grid">
            <div className="gas-readout-card">
              <span>Preset component</span>
              <strong>Diesel pseudo-component</strong>
              <small>LHV 42.8 MJ/kg, radiative fraction default 0.30.</small>
            </div>
            <div className="gas-readout-card">
              <span>Important note</span>
              <strong>Full-burning spray assumption</strong>
              <small>Liquid density is not required when mass flow is entered directly.</small>
            </div>
          </div>
        ) : null}
        {showGasTable ? (
          <>
            <div className="gas-table-shell">
              <table className="gas-entry-table">
                <thead>
                  <tr>
                    <th>Component</th>
                    <th>MW</th>
                    <th>Mole fraction</th>
                    <th>LHV</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {gasRows.map((row, index) => (
                    <tr key={`gas-component-${index}`}>
                      <td><input value={row.component} onChange={(event) => updateGasRow(index, 'component', event.target.value)} /></td>
                      <td><div className="gas-table-input"><input type="number" value={row.molecular_weight_kg_kmol} onChange={(event) => updateGasRow(index, 'molecular_weight_kg_kmol', event.target.value)} /><span>kg/kmol</span></div></td>
                      <td><input type="number" value={row.mole_fraction} onChange={(event) => updateGasRow(index, 'mole_fraction', event.target.value)} /></td>
                      <td><div className="gas-table-input"><input type="number" value={row.lhv_mj_kg} onChange={(event) => updateGasRow(index, 'lhv_mj_kg', event.target.value)} /><span>MJ/kg</span></div></td>
                      <td>
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => {
                            const nextRows = gasRows.filter((_, rowIndex) => rowIndex !== index)
                            setGasRows(nextRows)
                            onChange('gas_components', nextRows)
                          }}
                          disabled={gasRows.length <= 1}
                        >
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
              <strong className={Math.abs(Number(formatFractionTotal(gasRows, 'mole_fraction')) - 1) <= 0.001 ? 'is-valid' : 'is-warning'}>
                {formatFractionTotal(gasRows, 'mole_fraction')}
              </strong>
              <small>Custom gas mole fractions must sum to 1.000 ± 0.001.</small>
            </div>
          </>
        ) : null}
        {showLiquidTable ? (
          <>
            <div className="gas-table-shell">
              <table className="gas-entry-table">
                <thead>
                  <tr>
                    <th>Component</th>
                    <th>Mass fraction</th>
                    <th>LHV</th>
                    <th>MW (optional)</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {liquidRows.map((row, index) => (
                    <tr key={`liquid-component-${index}`}>
                      <td><input value={row.component} onChange={(event) => updateLiquidRow(index, 'component', event.target.value)} /></td>
                      <td><input type="number" value={row.mass_fraction} onChange={(event) => updateLiquidRow(index, 'mass_fraction', event.target.value)} /></td>
                      <td><div className="gas-table-input"><input type="number" value={row.lhv_mj_kg} onChange={(event) => updateLiquidRow(index, 'lhv_mj_kg', event.target.value)} /><span>MJ/kg</span></div></td>
                      <td><div className="gas-table-input"><input type="number" value={row.molecular_weight_kg_kmol} onChange={(event) => updateLiquidRow(index, 'molecular_weight_kg_kmol', event.target.value)} /><span>kg/kmol</span></div></td>
                      <td>
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => {
                            const nextRows = liquidRows.filter((_, rowIndex) => rowIndex !== index)
                            setLiquidRows(nextRows)
                            onChange('liquid_components', nextRows)
                          }}
                          disabled={liquidRows.length <= 1}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="gas-table-summary">
              <span>Total mass fraction</span>
              <strong className={Math.abs(Number(formatFractionTotal(liquidRows, 'mass_fraction')) - 1) <= 0.001 ? 'is-valid' : 'is-warning'}>
                {formatFractionTotal(liquidRows, 'mass_fraction')}
              </strong>
              <small>Custom liquid mass fractions must sum to 1.000 ± 0.001.</small>
            </div>
          </>
        ) : null}
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Radiation model</h3>
            <p>Set the radiative-fraction basis, transmissivity assumption, and any optional sensitivity screening values.</p>
          </div>
        </div>
        <div className="field-grid">
          <RadioGroup
            label="Radiative fraction basis"
            hint={helperText(fieldMap.radiative_fraction_basis)}
            name="radiative_fraction_basis"
            options={RADIATIVE_FRACTION_OPTIONS}
            value={radiativeFractionBasis}
            onChange={(value) => onChange('radiative_fraction_basis', value)}
          />
          {radiativeFractionBasis === 'user_defined' ? (
            <UnitInput
              label={fieldMap.radiative_fraction_user?.label ?? 'User radiative fraction'}
              hint={helperText(fieldMap.radiative_fraction_user)}
              value={readText('radiative_fraction_user')}
              unit={fieldMap.radiative_fraction_user?.unit}
              onChange={(value) => onChange('radiative_fraction_user', value)}
              required
            />
          ) : (
            <div className="gas-readout-card">
              <span>Resolved radiative fraction basis</span>
              <strong>
                {radiativeFractionBasis === 'default_by_fuel'
                  ? 'Default by fuel'
                  : radiativeFractionBasis === 'cook_velocity_correlation'
                    ? 'Velocity correlation'
                    : radiativeFractionBasis === 'sensitivity_set'
                      ? 'Sensitivity set'
                      : 'User defined'}
              </strong>
              <small>{radiativeFractionBasis === 'sensitivity_set' ? 'Multiple result series will be produced for sensitivity review.' : 'The resolved value is shown in the result summary after the calculation runs.'}</small>
            </div>
          )}
          {radiativeFractionBasis === 'cook_velocity_correlation' ? (
            <UnitInput
              label={fieldMap.jet_velocity_m_s?.label ?? 'Jet velocity'}
              hint={helperText(fieldMap.jet_velocity_m_s)}
              value={readText('jet_velocity_m_s')}
              unit={fieldMap.jet_velocity_m_s?.unit}
              onChange={(value) => onChange('jet_velocity_m_s', value)}
              required
            />
          ) : null}
          {radiativeFractionBasis === 'sensitivity_set' ? (
            <div className="field field-span">
              <span>Sensitivity radiative fractions</span>
              <div className="gas-table-shell">
                <table className="gas-entry-table">
                  <thead>
                    <tr>
                      <th>Fraction</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sensitivityRows.map((row, index) => (
                      <tr key={`sensitivity-${index}`}>
                        <td><input type="number" value={row.fraction} onChange={(event) => updateSensitivityRow(index, event.target.value)} /></td>
                        <td>
                          <button
                            type="button"
                            className="ghost-button"
                            onClick={() => {
                              const nextRows = sensitivityRows.filter((_, rowIndex) => rowIndex !== index)
                              setSensitivityRows(nextRows)
                              onChange('sensitivity_radiative_fractions', nextRows)
                            }}
                            disabled={sensitivityRows.length <= 1}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="button-row">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    const nextRows = [...sensitivityRows, { fraction: '' }]
                    setSensitivityRows(nextRows)
                    onChange('sensitivity_radiative_fractions', nextRows)
                  }}
                >
                  Add fraction
                </button>
              </div>
              <small>Default methane sensitivity fractions are 0.10, 0.20, and 0.30. Diesel defaults are 0.20, 0.30, and 0.40.</small>
            </div>
          ) : null}
          <RadioGroup
            label="Atmospheric transmissivity basis"
            hint={helperText(fieldMap.atmospheric_transmissivity_basis)}
            name="atmospheric_transmissivity_basis"
            options={TRANSMISSIVITY_OPTIONS}
            value={transmissivityBasis}
            onChange={(value) => onChange('atmospheric_transmissivity_basis', value)}
            columns="compact"
          />
          <UnitInput
            label={fieldMap.atmospheric_transmissivity?.label ?? 'Atmospheric transmissivity'}
            hint={transmissivityBasis === 'conservative_1_0' ? 'Locked at 1.0 while the conservative basis is selected.' : helperText(fieldMap.atmospheric_transmissivity)}
            value={readText('atmospheric_transmissivity')}
            unit={fieldMap.atmospheric_transmissivity?.unit}
            onChange={(value) => onChange('atmospheric_transmissivity', value)}
            disabled={transmissivityBasis === 'conservative_1_0'}
            required
          />
        </div>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Geometry</h3>
            <p>Release geometry is always required. Additional solid-flame width inputs appear only when engineering mode is selected.</p>
          </div>
        </div>
        <div className="field-grid">
          <UnitInput
            label={fieldMap.release_height_m?.label ?? 'Release height'}
            hint={helperText(fieldMap.release_height_m)}
            value={readText('release_height_m')}
            unit={fieldMap.release_height_m?.unit}
            onChange={(value) => onChange('release_height_m', value)}
            required
          />
          <UnitInput
            label={fieldMap.release_angle_deg?.label ?? 'Release angle'}
            hint={helperText(fieldMap.release_angle_deg)}
            value={readText('release_angle_deg')}
            unit={fieldMap.release_angle_deg?.unit}
            onChange={(value) => onChange('release_angle_deg', value)}
            required
          />
          {calculationMode === 'engineering_solid_flame' ? (
            <>
              <div className="gas-readout-card">
                <span>Solid-flame geometry</span>
                <strong>Tilted cylinder</strong>
                <small>Version 1.0.0 supports a tilted-cylinder engineering representation only.</small>
              </div>
              <RadioGroup
                label="Flame width basis"
                hint="Cook flame length provides length only. Flame width is required for solid-flame surface area and view-factor calculations."
                name="flame_width_basis"
                options={FLAME_WIDTH_OPTIONS}
                value={flameWidthBasis}
                onChange={(value) => onChange('flame_width_basis', value)}
                columns="compact"
              />
              {flameWidthBasis === 'manual_width' ? (
                <UnitInput
                  label={fieldMap.flame_width_m?.label ?? 'Manual flame width'}
                  hint={helperText(fieldMap.flame_width_m)}
                  value={readText('flame_width_m')}
                  unit={fieldMap.flame_width_m?.unit}
                  onChange={(value) => onChange('flame_width_m', value)}
                  required
                />
              ) : (
                <UnitInput
                  label={fieldMap.flame_width_ratio?.label ?? 'Flame width ratio'}
                  hint={helperText(fieldMap.flame_width_ratio)}
                  value={readText('flame_width_ratio')}
                  unit={fieldMap.flame_width_ratio?.unit}
                  onChange={(value) => onChange('flame_width_ratio', value)}
                  required
                />
              )}
            </>
          ) : (
            <div className="gas-readout-card field-span">
              <span>Engineering geometry</span>
              <strong>Hidden while screening mode is selected</strong>
              <small>Switch to engineering solid flame to enter flame width geometry for near-field review.</small>
            </div>
          )}
        </div>
      </section>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Receptors and thresholds</h3>
            <p>Define the equipment or occupied locations to evaluate and keep the thermal consequence thresholds configurable.</p>
          </div>
        </div>
        <div className="gas-form-section-header">
          <div>
            <strong>Receptors</strong>
            <p>Preserve row order for reporting, but results can still be sorted by radiation on the result page.</p>
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              const nextRows = [...receptorRows, { label: '', x_distance_m: '', crosswind_distance_m: '0', receptor_height_m: '1.5', orientation: 'Facing flame', notes: '' }]
              setReceptorRows(nextRows)
              onChange('receptors', nextRows)
            }}
          >
            Add receptor
          </button>
        </div>
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Label</th>
                <th>X distance</th>
                <th>Crosswind</th>
                <th>Height</th>
                <th>Orientation</th>
                <th>Notes</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {receptorRows.map((row, index) => (
                <tr key={`receptor-${index}`}>
                  <td><input value={row.label} onChange={(event) => updateReceptorRow(index, 'label', event.target.value)} /></td>
                  <td><div className="gas-table-input"><input type="number" value={row.x_distance_m} onChange={(event) => updateReceptorRow(index, 'x_distance_m', event.target.value)} /><span>m</span></div></td>
                  <td><div className="gas-table-input"><input type="number" value={row.crosswind_distance_m} onChange={(event) => updateReceptorRow(index, 'crosswind_distance_m', event.target.value)} /><span>m</span></div></td>
                  <td><div className="gas-table-input"><input type="number" value={row.receptor_height_m} onChange={(event) => updateReceptorRow(index, 'receptor_height_m', event.target.value)} /><span>m</span></div></td>
                  <td>
                    <select value={row.orientation} onChange={(event) => updateReceptorRow(index, 'orientation', event.target.value)}>
                      {ORIENTATION_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td><input value={row.notes} onChange={(event) => updateReceptorRow(index, 'notes', event.target.value)} /></td>
                  <td>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => {
                        const nextRows = receptorRows.filter((_, rowIndex) => rowIndex !== index)
                        setReceptorRows(nextRows)
                        onChange('receptors', nextRows)
                      }}
                      disabled={receptorRows.length <= 1}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="gas-form-section-header">
          <div>
            <strong>Thresholds</strong>
            <p>2, 5, and 10 kW/m² align with ALOHA interpretation markers. 12.5 and 37.5 kW/m² remain configurable escalation markers.</p>
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              const nextRows = [...thresholdRows, { description: '', threshold_kw_m2: '' }]
              setThresholdRows(nextRows)
              onChange('thresholds', nextRows)
            }}
          >
            Add threshold
          </button>
        </div>
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Description</th>
                <th>Threshold</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {thresholdRows.map((row, index) => (
                <tr key={`threshold-${index}`}>
                  <td><input value={row.description} onChange={(event) => updateThresholdRow(index, 'description', event.target.value)} /></td>
                  <td><div className="gas-table-input"><input type="number" value={row.threshold_kw_m2} onChange={(event) => updateThresholdRow(index, 'threshold_kw_m2', event.target.value)} /><span>kW/m²</span></div></td>
                  <td>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => {
                        const nextRows = thresholdRows.filter((_, rowIndex) => rowIndex !== index)
                        setThresholdRows(nextRows)
                        onChange('thresholds', nextRows)
                      }}
                      disabled={thresholdRows.length <= 1}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <details className="gas-form-section">
        <DetailsSummary title="Advanced assumptions" description="Collapsed by default so the main entry path stays focused on the core release and receptor inputs." />
        <div className="field-grid">
          <UnitInput
            label={fieldMap.combustion_efficiency?.label ?? 'Combustion efficiency'}
            hint={helperText(fieldMap.combustion_efficiency)}
            value={readText('combustion_efficiency')}
            unit={fieldMap.combustion_efficiency?.unit}
            onChange={(value) => onChange('combustion_efficiency', value)}
            required
          />
          {radiativeFractionBasis !== 'cook_velocity_correlation' ? (
            <UnitInput
              label={fieldMap.jet_velocity_m_s?.label ?? 'Jet velocity'}
              hint="Record a velocity here only when you intend to switch to the optional Cook velocity correlation."
              value={readText('jet_velocity_m_s')}
              unit={fieldMap.jet_velocity_m_s?.unit}
              onChange={(value) => onChange('jet_velocity_m_s', value)}
            />
          ) : null}
          <label className="field field-span">
            <span>{fieldMap.calculation_notes?.label ?? 'Calculation notes'}</span>
            <textarea rows={4} value={readText('calculation_notes')} onChange={(event) => onChange('calculation_notes', event.target.value)} />
            {helperText(fieldMap.calculation_notes) ? <small>{helperText(fieldMap.calculation_notes)}</small> : null}
          </label>
        </div>
      </details>

      <section className="gas-form-section">
        <div className="gas-form-section-header">
          <div>
            <h3>Method notes and warnings preview</h3>
            <p>These notes are preserved in results and exports so the engineering basis stays visible with the calculation output.</p>
          </div>
        </div>
        <div className="field-grid">
          <div className="gas-readout-card">
            <span>Cook correlation note</span>
            <strong>Quasi-steady jet fire only</strong>
            <small>Cook flame length is intended after any initial fireball has dissipated.</small>
          </div>
          <div className="gas-readout-card">
            <span>Point-source limitation</span>
            <strong>Near-field screening only</strong>
            <small>Point-source radiation is not reliable for close-range equipment exposure without engineering review.</small>
          </div>
          {(fuelPreset === 'diesel' || fuelPhase === 'liquid') ? (
            <div className="gas-readout-card">
              <span>Liquid jet note</span>
              <strong>Spray / rainout review required</strong>
              <small>Liquid jet fires may involve atomisation, rainout, pool formation, or two-phase behaviour not fully represented by the default screening model.</small>
            </div>
          ) : null}
          {fuelPhase === 'two_phase' ? (
            <div className="gas-readout-card">
              <span>Two-phase note</span>
              <strong>Preliminary handling only</strong>
              <small>Version 1.0.0 does not implement a detailed two-phase release model.</small>
            </div>
          ) : null}
        </div>
      </section>
      </details>
    </div>
  )
}

export function JetFireSavedInputs({ values }: { values: Record<string, InputValue> }) {
  const gasRows = parseGasRows(values.gas_components)
  const liquidRows = parseLiquidRows(values.liquid_components)
  const receptors = parseReceptorRows(values.receptors)
  const thresholds = parseThresholdRows(values.thresholds)
  const sensitivityRows = parseSensitivityRows(values.sensitivity_radiative_fractions, normaliseText(values.fuel_preset) || 'methane')
  const fuelPreset = normaliseText(values.fuel_preset)
  const fuelPhase = normaliseText(values.fuel_phase)

  return (
    <div className="stack">
      <div className="field-grid">
        <div className="readout-card">
          <span>Calculation mode</span>
          <strong>{formatModeLabel(normaliseText(values.calculation_mode))}</strong>
        </div>
        <div className="readout-card">
          <span>Case reference</span>
          <strong>{normaliseText(values.case_reference) || 'Not recorded'}</strong>
        </div>
        <div className="readout-card">
          <span>Fuel preset</span>
          <strong>{formatFuelLabel(fuelPreset)}</strong>
        </div>
        <div className="readout-card">
          <span>Fuel phase</span>
          <strong>{fuelPhase || 'Not recorded'}</strong>
        </div>
        <div className="readout-card">
          <span>Hole size</span>
          <strong>{normaliseText(values.hole_diameter_mm) || 'Not recorded'} mm</strong>
        </div>
        <div className="readout-card">
          <span>Pressure</span>
          <strong>{normaliseText(values.upstream_pressure_bar) || 'Not recorded'} bar g</strong>
        </div>
        <div className="readout-card">
          <span>Wind</span>
          <strong>{normaliseText(values.wind_speed_m_s) || 'Not recorded'} m/s</strong>
        </div>
        <div className="readout-card">
          <span>Direction</span>
          <strong>{directionLabel(normaliseText(values.jet_direction) || 'horizontal_downwind')}</strong>
        </div>
      </div>
      <div className="field-grid">
        {Object.entries({
          mass_flow_kg_s: 'Mass flow (kg/s)',
          flow_basis: 'Flow basis',
          burning_fraction: 'Burning fraction',
          combustion_efficiency: 'Combustion efficiency',
          lhv_basis: 'LHV basis',
          user_lhv_mj_kg: 'User LHV (MJ/kg)',
          radiative_fraction_basis: 'Radiative fraction basis',
          radiative_fraction_user: 'User radiative fraction',
          atmospheric_transmissivity_basis: 'Transmissivity basis',
          atmospheric_transmissivity: 'Atmospheric transmissivity',
          release_height_m: 'Release height (m)',
          release_angle_deg: 'Release angle (deg)',
          flame_width_basis: 'Flame width basis',
          flame_width_m: 'Flame width (m)',
          flame_width_ratio: 'Flame width ratio',
        }).map(([key, label]) => (
          <div key={key} className="readout-card">
            <span>{label}</span>
            <strong>{normaliseText(values[key]) || 'Not recorded'}</strong>
          </div>
        ))}
      </div>
      {(fuelPreset === 'custom_gas' || fuelPreset === 'methane') ? (
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Gas component</th>
                <th>MW</th>
                <th>Mole fraction</th>
                <th>LHV</th>
              </tr>
            </thead>
            <tbody>
              {gasRows.map((row, index) => (
                <tr key={`saved-gas-${index}`}>
                  <td>{row.component}</td>
                  <td>{row.molecular_weight_kg_kmol}</td>
                  <td>{row.mole_fraction}</td>
                  <td>{row.lhv_mj_kg}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {(fuelPreset === 'custom_liquid' || fuelPreset === 'diesel') ? (
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Liquid component</th>
                <th>Mass fraction</th>
                <th>LHV</th>
                <th>MW</th>
              </tr>
            </thead>
            <tbody>
              {liquidRows.map((row, index) => (
                <tr key={`saved-liquid-${index}`}>
                  <td>{row.component}</td>
                  <td>{row.mass_fraction}</td>
                  <td>{row.lhv_mj_kg}</td>
                  <td>{row.molecular_weight_kg_kmol || 'Optional / not recorded'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="gas-table-shell">
        <table className="gas-entry-table">
          <thead>
            <tr>
              <th>Receptor</th>
              <th>X distance</th>
              <th>Crosswind</th>
              <th>Height</th>
              <th>Orientation</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {receptors.map((row, index) => (
              <tr key={`saved-receptor-${index}`}>
                <td>{row.label}</td>
                <td>{row.x_distance_m}</td>
                <td>{row.crosswind_distance_m}</td>
                <td>{row.receptor_height_m}</td>
                <td>{row.orientation}</td>
                <td>{row.notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="gas-table-shell">
        <table className="gas-entry-table">
          <thead>
            <tr>
              <th>Threshold description</th>
              <th>Threshold</th>
            </tr>
          </thead>
          <tbody>
            {thresholds.map((row, index) => (
              <tr key={`saved-threshold-${index}`}>
                <td>{row.description}</td>
                <td>{row.threshold_kw_m2}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {normaliseText(values.radiative_fraction_basis) === 'sensitivity_set' ? (
        <div className="gas-table-shell">
          <table className="gas-entry-table">
            <thead>
              <tr>
                <th>Sensitivity fraction</th>
              </tr>
            </thead>
            <tbody>
              {sensitivityRows.map((row, index) => (
                <tr key={`saved-sensitivity-${index}`}>
                  <td>{row.fraction}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {normaliseText(values.calculation_notes) ? (
        <div className="readout-card">
          <span>Calculation notes</span>
          <strong>{normaliseText(values.calculation_notes)}</strong>
        </div>
      ) : null}
    </div>
  )
}
