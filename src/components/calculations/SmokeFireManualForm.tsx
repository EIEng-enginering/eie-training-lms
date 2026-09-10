import { useEffect, useMemo, useState } from 'react'

import type { InputValue, ModuleDetail } from './types'
import { InlineError } from './ui'

type FormValues = Record<string, InputValue>
type ReceptorRow = { name: string; distance_m: string; height_m: string; angle_deg: string }

const DEMOS = {
  'onshore|pool': {
    pool_diameter_m: '5', hole_diameter_mm: '', upstream_pressure_barg: '', release_height_m: '0',
    release_direction_deg: '0', wind_speed_m_s: '3', wind_to_receptor_angle_deg: '0', receptor_distance_m: '50',
    receptor_height_m: '2', jet_flame_length_m: '', extra: { name: 'Elevated platform (demo)', distance_m: '50', height_m: '40', angle_deg: '0' },
  },
  'offshore|pool': {
    pool_diameter_m: '3', hole_diameter_mm: '', upstream_pressure_barg: '', release_height_m: '0',
    release_direction_deg: '0', wind_speed_m_s: '7', wind_to_receptor_angle_deg: '0', receptor_distance_m: '60',
    receptor_height_m: '2', jet_flame_length_m: '', extra: { name: 'Nearby elevated deck (demo)', distance_m: '20', height_m: '5', angle_deg: '0' },
  },
  'onshore|jet': {
    pool_diameter_m: '', hole_diameter_mm: '8', upstream_pressure_barg: '5', release_height_m: '1',
    release_direction_deg: '0', wind_speed_m_s: '3', wind_to_receptor_angle_deg: '0', receptor_distance_m: '100',
    receptor_height_m: '2', jet_flame_length_m: '8', extra: { name: 'Elevated structure (demo)', distance_m: '50', height_m: '40', angle_deg: '0' },
  },
  'offshore|jet': {
    pool_diameter_m: '', hole_diameter_mm: '6', upstream_pressure_barg: '10', release_height_m: '1',
    release_direction_deg: '0', wind_speed_m_s: '7', wind_to_receptor_angle_deg: '0', receptor_distance_m: '60',
    receptor_height_m: '2', jet_flame_length_m: '6', extra: { name: 'Elevated deck (demo)', distance_m: '40', height_m: '15', angle_deg: '0' },
  },
} as const

function text(value: InputValue) {
  return value === null || value === undefined ? '' : String(value)
}

function UnitInput({ label, hint, value, unit, onChange }: { label: string; hint: string; value: string; unit: string; onChange: (value: string) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} />
      <small>{hint} ({unit})</small>
    </label>
  )
}

export function SmokeFireManualForm({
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
  const location = text(values.location_type) || 'onshore'
  const fireType = text(values.fire_type) || 'pool'
  const [cardError, setCardError] = useState<string | null>(null)
  const [extras, setExtras] = useState<ReceptorRow[]>([])

  function applyDemo(nextLocation: string, nextFire: string) {
    const demo = DEMOS[`${nextLocation}|${nextFire}` as keyof typeof DEMOS]
    onChange('location_type', nextLocation)
    onChange('fire_type', nextFire)
    onChange('fuel_preset', 'diesel')
    onChange('pool_diameter_m', demo.pool_diameter_m)
    onChange('hole_diameter_mm', demo.hole_diameter_mm)
    onChange('upstream_pressure_barg', demo.upstream_pressure_barg)
    onChange('release_height_m', demo.release_height_m)
    onChange('release_direction_deg', demo.release_direction_deg)
    onChange('wind_speed_m_s', demo.wind_speed_m_s)
    onChange('wind_to_receptor_angle_deg', demo.wind_to_receptor_angle_deg)
    onChange('receptor_distance_m', demo.receptor_distance_m)
    onChange('receptor_height_m', demo.receptor_height_m)
    onChange('jet_flame_length_m', demo.jet_flame_length_m)
    onChange('stability_class', 'D')
    onChange('criterion_set', nextLocation === 'offshore' ? 'generic_5_10m_offshore_proxy' : 'generic_5_10m')
    const extra = [{ ...demo.extra }]
    setExtras(extra)
    onChange('multiple_receptors', extra)
  }

  useEffect(() => {
    const loc = text(values.location_type) || 'onshore'
    const fire = text(values.fire_type) || 'pool'
    if (!text(values.location_type) || !text(values.wind_speed_m_s) || !text(values.receptor_distance_m)) {
      applyDemo(loc, fire)
      return
    }
    if (!extras.length) {
      const demo = DEMOS[`${loc}|${fire}` as keyof typeof DEMOS]
      const extra = [{ ...demo.extra }]
      setExtras(extra)
      onChange('multiple_receptors', extra)
    }
    // Seed the matching demonstration card, including the elevated receptor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const readout = useMemo(() => {
    if (fireType === 'pool') return `${text(values.pool_diameter_m) || '5'} m diesel pool`
    return `${text(values.hole_diameter_mm) || '-'} mm / ${text(values.upstream_pressure_barg) || '-'} barg diesel jet`
  }, [fireType, values.hole_diameter_mm, values.pool_diameter_m, values.upstream_pressure_barg])

  function patchFromCard(): Record<string, InputValue> {
    return {
      location_type: location,
      fire_type: fireType,
      fuel_preset: 'diesel',
      pool_diameter_m: text(values.pool_diameter_m),
      hole_diameter_mm: text(values.hole_diameter_mm),
      upstream_pressure_barg: text(values.upstream_pressure_barg),
      release_height_m: text(values.release_height_m),
      release_direction_deg: text(values.release_direction_deg) || '0',
      wind_speed_m_s: text(values.wind_speed_m_s),
      wind_to_receptor_angle_deg: text(values.wind_to_receptor_angle_deg) || '0',
      receptor_distance_m: text(values.receptor_distance_m),
      receptor_height_m: text(values.receptor_height_m),
      stability_class: text(values.stability_class) || 'D',
      soot_yield_kg_kg: text(values.soot_yield_kg_kg) || '0.046',
      burn_fraction: text(values.burn_fraction) || '1',
      radiative_fraction: text(values.radiative_fraction) || '0.40',
      visibility_factor: text(values.visibility_factor) || '3',
      mass_extinction_coefficient_m2_kg: text(values.mass_extinction_coefficient_m2_kg) || '8700',
      inventory_kg: text(values.inventory_kg),
      jet_flame_length_m: text(values.jet_flame_length_m),
      criterion_set: text(values.criterion_set) || (location === 'offshore' ? 'generic_5_10m_offshore_proxy' : 'generic_5_10m'),
      multiple_receptors: extras.filter((item) => item.distance_m && item.height_m),
    }
  }

  function handleRun() {
    const patch = patchFromCard()
    if (fireType === 'pool' && !(Number(patch.pool_diameter_m) > 0)) {
      setCardError('Enter a pool diameter greater than 0 m.')
      return
    }
    if (fireType === 'jet' && (!(Number(patch.hole_diameter_mm) > 0) || !(Number(patch.upstream_pressure_barg) > 0))) {
      setCardError('Enter a hole size and upstream pressure before running the model.')
      return
    }
    if (!(Number(patch.wind_speed_m_s) > 0) || !(Number(patch.receptor_distance_m) > 0)) {
      setCardError('Enter wind speed and receptor distance before running the model.')
      return
    }
    if (!onRunModel) {
      setCardError('Run model is not available on this page.')
      return
    }
    setCardError(null)
    void onRunModel(patch)
  }

  return (
    <div className="gas-form-stack">
      <section className="gas-form-section methane-jet-card">
        <div className="gas-form-section-header">
          <div>
            <h3>Smoke from Pool or Jet Fire</h3>
            <p>Location, fire type, diesel preset, geometry, wind, and one receptor. Stability and overrides stay under Advanced.</p>
          </div>
        </div>
        <div className="field-grid">
          <label className="field">
            <span>Location</span>
            <select value={location} onChange={(event) => applyDemo(event.target.value, fireType)}>
              <option value="onshore">Onshore</option>
              <option value="offshore">Offshore</option>
            </select>
          </label>
          <label className="field">
            <span>Fire type</span>
            <select value={fireType} onChange={(event) => applyDemo(location, event.target.value)}>
              <option value="pool">Pool</option>
              <option value="jet">Jet</option>
            </select>
          </label>
          <div className="gas-readout-card">
            <span>Fuel</span>
            <strong>Diesel</strong>
            <small>Preset selected. {readout}</small>
          </div>
          {fireType === 'pool' ? (
            <UnitInput label="Pool diameter" hint="Equivalent circular diameter" value={text(values.pool_diameter_m) || '5'} unit="m" onChange={(value) => onChange('pool_diameter_m', value)} />
          ) : (
            <>
              <UnitInput label="Hole diameter" hint="Sharp-edged liquid orifice" value={text(values.hole_diameter_mm)} unit="mm" onChange={(value) => onChange('hole_diameter_mm', value)} />
              <UnitInput label="Pressure" hint="Gauge pressure to atmosphere" value={text(values.upstream_pressure_barg)} unit="bar(g)" onChange={(value) => onChange('upstream_pressure_barg', value)} />
              <UnitInput label="Direction" hint="Above horizontal" value={text(values.release_direction_deg) || '0'} unit="deg" onChange={(value) => onChange('release_direction_deg', value)} />
            </>
          )}
          <UnitInput label="Release height" hint="Above local datum" value={text(values.release_height_m) || '0'} unit="m" onChange={(value) => onChange('release_height_m', value)} />
          <UnitInput label="Wind speed" hint="Toward the receptor line at 0 degrees" value={text(values.wind_speed_m_s) || '3'} unit="m/s" onChange={(value) => onChange('wind_speed_m_s', value)} />
          <UnitInput label="Receptor distance" hint="Horizontal source-to-receptor distance" value={text(values.receptor_distance_m) || '50'} unit="m" onChange={(value) => onChange('receptor_distance_m', value)} />
          <UnitInput label="Receptor height" hint="Eye, intake, or platform height" value={text(values.receptor_height_m) || '2'} unit="m" onChange={(value) => onChange('receptor_height_m', value)} />
        </div>
        <p className="methane-card-note">Screening example. DEMONSTRATION / SCREENING ONLY - NOT FOR DESIGN USE</p>
        <div className="button-row methane-card-actions">
          <button className="primary-button" type="button" onClick={handleRun} disabled={running}>
            {running ? 'Running...' : 'Run model'}
          </button>
        </div>
        <InlineError message={cardError || runError} />
      </section>

      <details className="gas-form-section">
        <summary className="gas-form-section-header">
          <div>
            <h3>Advanced</h3>
            <p>Stability, soot yield, combustion/burning fraction, radiative fraction, optical factor, inventory, multiple receptors, and criterion set.</p>
          </div>
        </summary>
        <div className="field-grid">
          <label className="field"><span>Stability</span><select value={text(values.stability_class) || 'D'} onChange={(event) => onChange('stability_class', event.target.value)}>{'ABCDEF'.split('').map((item) => <option key={item}>{item}</option>)}</select></label>
          <UnitInput label="Soot yield override" hint="Diesel preset 0.046 kg/kg" value={text(values.soot_yield_kg_kg) || '0.046'} unit="kg/kg" onChange={(value) => onChange('soot_yield_kg_kg', value)} />
          {fireType === 'jet' ? <UnitInput label="Combustion / burning fraction" hint="Fraction of released diesel assigned to the burning jet" value={text(values.burn_fraction) || '1'} unit="-" onChange={(value) => onChange('burn_fraction', value)} /> : null}
          <UnitInput label="Radiative fraction" hint="Buoyancy only. Heavy-hydrocarbon analogue" value={text(values.radiative_fraction) || '0.40'} unit="-" onChange={(value) => onChange('radiative_fraction', value)} />
          <UnitInput label="Optical factor" hint="3 reflecting object, 8 light-emitting sign" value={text(values.visibility_factor) || '3'} unit="-" onChange={(value) => onChange('visibility_factor', value)} />
          <UnitInput label="Inventory" hint="Optional constant-rate duration" value={text(values.inventory_kg)} unit="kg" onChange={(value) => onChange('inventory_kg', value)} />
          {fireType === 'jet' ? <UnitInput label="Linked flame length" hint="Optional. Demo placeholder if left as the screening value" value={text(values.jet_flame_length_m)} unit="m" onChange={(value) => onChange('jet_flame_length_m', value)} /> : null}
          <label className="field">
            <span>Criterion set</span>
            <select value={text(values.criterion_set) || 'generic_5_10m'} onChange={(event) => onChange('criterion_set', event.target.value)}>
              <option value="generic_5_10m">generic 5/10 m</option>
              <option value="generic_5_10m_offshore_proxy">offshore proxy 5/10 m</option>
            </select>
          </label>
        </div>
        <div className="stack">
          <h4>Multiple receptors</h4>
          {extras.map((row, index) => (
            <div className="field-grid" key={`${row.name}-${index}`}>
              <label className="field"><span>Name</span><input value={row.name} onChange={(event) => {
                const next = extras.map((item, rowIndex) => rowIndex === index ? { ...item, name: event.target.value } : item)
                setExtras(next); onChange('multiple_receptors', next)
              }} /></label>
              <UnitInput label="Distance" hint="Horizontal" value={row.distance_m} unit="m" onChange={(value) => {
                const next = extras.map((item, rowIndex) => rowIndex === index ? { ...item, distance_m: value } : item)
                setExtras(next); onChange('multiple_receptors', next)
              }} />
              <UnitInput label="Height" hint="Above datum" value={row.height_m} unit="m" onChange={(value) => {
                const next = extras.map((item, rowIndex) => rowIndex === index ? { ...item, height_m: value } : item)
                setExtras(next); onChange('multiple_receptors', next)
              }} />
            </div>
          ))}
        </div>
      </details>
    </div>
  )
}

export function SmokeFireSavedInputs({ values }: { values: Record<string, InputValue> }) {
  return (
    <div className="gas-readout-card">
      <span>Smoke case</span>
      <strong>{text(values.location_type)} {text(values.fire_type)} diesel</strong>
      <small>Wind {text(values.wind_speed_m_s)} m/s. Receptor {text(values.receptor_distance_m)} m / z {text(values.receptor_height_m)} m.</small>
    </div>
  )
}
