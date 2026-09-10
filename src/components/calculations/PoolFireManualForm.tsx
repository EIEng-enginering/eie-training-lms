import { useEffect, useState } from 'react'

import type { InputValue, ModuleDetail } from './types'
import { InlineError } from './ui'

type FormValues = Record<string, InputValue>
type ExtraReceptor = { receptor_id: string; label: string; x_m: string; y_m: string; z_m: string; role: string }
type UserLevel = { name: string; level_kW_m2: string; source_note: string }

const BADGE = 'DEMONSTRATION / SCREENING ONLY - NOT FOR DESIGN USE'

const DIESEL_DEMO = {
  location: 'onshore',
  pool_shape: 'circular',
  pool_diameter_m: '10',
  pool_length_m: '',
  pool_width_m: '',
  pool_area_m2: '',
  material_id: 'diesel',
  wind_speed_m_s: '5',
  ambient_temperature_c: '25',
  relative_humidity_percent: '50',
  receptor_distance_m: '20',
  distance_reference: 'pool_centre',
  receptor_height_m: '1.5',
  receptor_bearing_deg: '0',
  people_criterion_set: 'people_hse_osd30_screening',
}

const OFFSHORE_DEMO = {
  location: 'offshore',
  pool_shape: 'circular',
  pool_diameter_m: '8',
  pool_length_m: '',
  pool_width_m: '',
  pool_area_m2: '',
  material_id: 'diesel',
  wind_speed_m_s: '10',
  ambient_temperature_c: '20',
  relative_humidity_percent: '80',
  receptor_distance_m: '15',
  distance_reference: 'pool_centre',
  receptor_height_m: '2.0',
  receptor_bearing_deg: '0',
  people_criterion_set: 'people_iogp_434_14_escape',
}

const RECT_DEMO = {
  location: 'onshore',
  pool_shape: 'rectangular',
  pool_length_m: '16',
  pool_width_m: '10',
  pool_area_m2: '',
  pool_diameter_m: '',
  material_id: 'diesel',
  wind_speed_m_s: '5',
  ambient_temperature_c: '25',
  relative_humidity_percent: '50',
  receptor_distance_m: '25',
  distance_reference: 'pool_centre',
  receptor_height_m: '1.5',
  receptor_bearing_deg: '0',
  people_criterion_set: 'people_hse_osd30_screening',
}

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

function locationWarning(location: string) {
  if (location === 'offshore') {
    return 'Offshore / FPSO screening. No shielding credit. Not an EERA, escape-route, muster, or temporary-refuge assessment.'
  }
  return 'Onshore screening. No shielding credit. Not a facility-siting or fireproofing design.'
}

export function PoolFireSavedInputs({ values }: { values: Record<string, InputValue> }) {
  return (
    <div className="gas-readout-card">
      <span>Pool fire case</span>
      <strong>{text(values.location) || 'onshore'} {text(values.pool_shape) || 'circular'} diesel</strong>
      <small>D {text(values.pool_diameter_m) || text(values.pool_length_m)} m. Wind {text(values.wind_speed_m_s)} m/s. Receptor {text(values.receptor_distance_m)} m / z {text(values.receptor_height_m)} m.</small>
    </div>
  )
}

export function PoolFireManualForm({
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
  const [cardError, setCardError] = useState<string | null>(null)
  const [extras, setExtras] = useState<ExtraReceptor[]>([])
  const [userLevels, setUserLevels] = useState<UserLevel[]>([{ name: '', level_kW_m2: '', source_note: '' }])
  const location = text(values.location) || 'onshore'
  const shape = text(values.pool_shape) || 'circular'
  const peopleSet = text(values.people_criterion_set) || 'people_hse_osd30_screening'

  function applyPreset(preset: typeof DIESEL_DEMO) {
    Object.entries(preset).forEach(([key, value]) => onChange(key, value))
    onChange('burning_rate_model', 'diesel_large_pool')
    onChange('sep_source', 'calculated')
    onChange('ambient_pressure_pa', '101325')
    onChange('equipment_criterion_set', 'none')
    onChange('material_id', 'diesel')
  }

  useEffect(() => {
    if (!text(values.location) || !text(values.pool_diameter_m) || !text(values.wind_speed_m_s)) {
      applyPreset(DIESEL_DEMO)
    }
    // Seed the diesel demonstration card once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function patchFromCard(): Record<string, InputValue> {
    return {
      location,
      pool_shape: shape,
      pool_diameter_m: text(values.pool_diameter_m),
      pool_length_m: text(values.pool_length_m),
      pool_width_m: text(values.pool_width_m),
      pool_area_m2: text(values.pool_area_m2),
      material_id: text(values.material_id) || 'diesel',
      wind_speed_m_s: text(values.wind_speed_m_s),
      ambient_temperature_c: text(values.ambient_temperature_c) || '25',
      relative_humidity_percent: text(values.relative_humidity_percent) || '50',
      ambient_pressure_pa: text(values.ambient_pressure_pa) || '101325',
      receptor_distance_m: text(values.receptor_distance_m),
      distance_reference: text(values.distance_reference) || 'pool_centre',
      receptor_height_m: text(values.receptor_height_m) || '1.5',
      receptor_bearing_deg: text(values.receptor_bearing_deg) || '0',
      people_criterion_set: peopleSet,
      people_user_levels: userLevels.filter((item) => item.level_kW_m2 && item.source_note),
      burning_rate_model: text(values.burning_rate_model) || 'diesel_large_pool',
      burning_flux_override_kg_m2_s: text(values.burning_flux_override_kg_m2_s),
      m_inf_kg_m2_s: text(values.m_inf_kg_m2_s),
      k_beta_1_per_m: text(values.k_beta_1_per_m),
      heat_of_combustion_kJ_kg: text(values.heat_of_combustion_kJ_kg),
      sep_source: text(values.sep_source) || 'calculated',
      sep_override_kW_m2: text(values.sep_override_kW_m2),
      contour_height_m: text(values.contour_height_m) || text(values.receptor_height_m) || '1.5',
      contour_angle_step_deg: text(values.contour_angle_step_deg) || '5',
      domain_max_m: text(values.domain_max_m) || '500',
      include_equipment_contour: text(values.include_equipment_contour) === 'true',
      equipment_criterion_set: text(values.equipment_criterion_set) || 'none',
      equipment_criterion_kW_m2: text(values.equipment_criterion_kW_m2),
      equipment_criterion_source: text(values.equipment_criterion_source),
      exposure_time_s: text(values.exposure_time_s),
      bund_axis_deg: text(values.bund_axis_deg) || '0',
      receptors: extras.filter((item) => item.x_m && item.y_m && item.z_m).map((item) => ({
        receptor_id: item.receptor_id,
        label: item.label,
        x_m: item.x_m,
        y_m: item.y_m,
        z_m: item.z_m,
        role: item.role || 'people',
      })),
    }
  }

  function handleRun() {
    const patch = patchFromCard()
    if (shape === 'circular' && !(Number(patch.pool_diameter_m) > 0)) {
      setCardError('Enter a pool diameter greater than 0 m.')
      return
    }
    if (shape === 'rectangular' && (!(Number(patch.pool_length_m) > 0) || !(Number(patch.pool_width_m) > 0))) {
      setCardError('Enter pool length and width greater than 0 m.')
      return
    }
    if (shape === 'equivalent_area' && !(Number(patch.pool_area_m2) > 0)) {
      setCardError('Enter a pool area greater than 0 m2.')
      return
    }
    if (!(Number(patch.wind_speed_m_s) >= 0) || text(values.wind_speed_m_s) === '') {
      setCardError('Enter wind speed before running the model.')
      return
    }
    if (!(Number(patch.receptor_distance_m) >= 0) || text(values.receptor_distance_m) === '') {
      setCardError('Enter a receptor distance before running the model.')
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
            <h3>Pool Fire &amp; Thermal Radiation</h3>
            <p>Defined established liquid pool. Immediate ignition assumed. No shielding credit. Advanced holds SEP, dose, and extra receptors.</p>
          </div>
        </div>
        <p className="methane-card-note">{BADGE}</p>
        <div className="field-grid">
          <label className="field">
            <span>Location</span>
            <select value={location} onChange={(event) => onChange('location', event.target.value)}>
              <option value="onshore">Onshore</option>
              <option value="offshore">Offshore</option>
            </select>
            <small>{locationWarning(location)} Location does not change the equations.</small>
          </label>
          <label className="field">
            <span>Pool shape</span>
            <select value={shape} onChange={(event) => onChange('pool_shape', event.target.value)}>
              <option value="circular">Circular</option>
              <option value="rectangular">Rectangular / bunded</option>
              <option value="equivalent_area">Equivalent area</option>
            </select>
          </label>
          <div className="gas-readout-card">
            <span>Fuel</span>
            <strong>Diesel</strong>
            <small>NISTIR 6546 No. 2 diesel large-pool flux 0.035 kg/m2/s. Not m_inf.</small>
          </div>
          {shape === 'circular' ? (
            <UnitInput label="Pool diameter" hint="Circular pool diameter" value={text(values.pool_diameter_m) || '10'} unit="m" onChange={(value) => onChange('pool_diameter_m', value)} />
          ) : null}
          {shape === 'rectangular' ? (
            <>
              <UnitInput label="Length" hint="Downwind side at bund axis 0" value={text(values.pool_length_m)} unit="m" onChange={(value) => onChange('pool_length_m', value)} />
              <UnitInput label="Width" hint="Crosswind side" value={text(values.pool_width_m)} unit="m" onChange={(value) => onChange('pool_width_m', value)} />
            </>
          ) : null}
          {shape === 'equivalent_area' ? (
            <UnitInput label="Pool area" hint="Already-defined area, treated as an equal-area circle" value={text(values.pool_area_m2)} unit="m2" onChange={(value) => onChange('pool_area_m2', value)} />
          ) : null}
          <UnitInput label="Wind speed" hint="Used as the tilt-correlation speed" value={text(values.wind_speed_m_s) || '5'} unit="m/s" onChange={(value) => onChange('wind_speed_m_s', value)} />
          <UnitInput label="Temperature" hint="Ambient dry-bulb" value={text(values.ambient_temperature_c) || '25'} unit="C" onChange={(value) => onChange('ambient_temperature_c', value)} />
          <UnitInput label="Relative humidity" hint="Converted to a fraction in the solver" value={text(values.relative_humidity_percent) || '50'} unit="%" onChange={(value) => onChange('relative_humidity_percent', value)} />
          <UnitInput label="Receptor distance" hint="Horizontal distance" value={text(values.receptor_distance_m) || '20'} unit="m" onChange={(value) => onChange('receptor_distance_m', value)} />
          <label className="field">
            <span>Distance reference</span>
            <select value={text(values.distance_reference) || 'pool_centre'} onChange={(event) => onChange('distance_reference', event.target.value)}>
              <option value="pool_centre">Pool centre</option>
              <option value="pool_edge">Pool edge</option>
            </select>
          </label>
          <UnitInput label="Receptor height" hint="Above the pool surface" value={text(values.receptor_height_m) || '1.5'} unit="m" onChange={(value) => onChange('receptor_height_m', value)} />
          <UnitInput label="Bearing" hint="0 is downwind (+x), 90 is +y" value={text(values.receptor_bearing_deg) || '0'} unit="deg" onChange={(value) => onChange('receptor_bearing_deg', value)} />
          <label className="field">
            <span>People criterion set</span>
            <select value={peopleSet} onChange={(event) => onChange('people_criterion_set', event.target.value)}>
              <option value="people_hse_osd30_screening">HSE OSD/30 screening (not universal)</option>
              <option value="people_iogp_434_14_escape">IOGP 434-14 escape impairment</option>
              <option value="people_hud_nist_asd">HUD / NIST ASD</option>
              <option value="people_user">User levels</option>
            </select>
            <small>Incident flux compared with a named set. 5 / 12.5 / 37.5 is not a universal people criterion.</small>
          </label>
        </div>
        <div className="button-row methane-card-actions">
          <button className="secondary-button" type="button" onClick={() => applyPreset(DIESEL_DEMO)}>Diesel demonstration</button>
          <button className="secondary-button" type="button" onClick={() => applyPreset(OFFSHORE_DEMO)}>Offshore example</button>
          <button className="secondary-button" type="button" onClick={() => applyPreset(RECT_DEMO)}>Rectangular bund example</button>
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
            <p>Pressure, burning-rate override, SEP override, equipment level, exposure time, extra receptors. No diesel m_inf or k_beta is filled in.</p>
          </div>
        </summary>
        <div className="field-grid">
          <UnitInput label="Ambient pressure" hint="Default atmosphere" value={text(values.ambient_pressure_pa) || '101325'} unit="Pa" onChange={(value) => onChange('ambient_pressure_pa', value)} />
          <UnitInput label="Bund axis" hint="Rectangle rotation from downwind" value={text(values.bund_axis_deg) || '0'} unit="deg" onChange={(value) => onChange('bund_axis_deg', value)} />
          <label className="field">
            <span>Burning-rate model</span>
            <select value={text(values.burning_rate_model) || 'diesel_large_pool'} onChange={(event) => onChange('burning_rate_model', event.target.value)}>
              <option value="diesel_large_pool">Diesel large-pool 0.035</option>
              <option value="user_flux">User flux</option>
              <option value="babrauskas_user_constants">Babrauskas, user constants only</option>
            </select>
          </label>
          <UnitInput label="Burning flux override" hint="Required for user flux. No default" value={text(values.burning_flux_override_kg_m2_s)} unit="kg/m2/s" onChange={(value) => onChange('burning_flux_override_kg_m2_s', value)} />
          <UnitInput label="m_inf" hint="Leave blank. Not a diesel default" value={text(values.m_inf_kg_m2_s)} unit="kg/m2/s" onChange={(value) => onChange('m_inf_kg_m2_s', value)} />
          <UnitInput label="k_beta" hint="Leave blank. Not a diesel default" value={text(values.k_beta_1_per_m)} unit="1/m" onChange={(value) => onChange('k_beta_1_per_m', value)} />
          <UnitInput label="Heat of combustion" hint="Diesel reference 39700 if left blank" value={text(values.heat_of_combustion_kJ_kg)} unit="kJ/kg" onChange={(value) => onChange('heat_of_combustion_kJ_kg', value)} />
          <label className="field">
            <span>SEP source</span>
            <select value={text(values.sep_source) || 'calculated'} onChange={(event) => onChange('sep_source', event.target.value)}>
              <option value="calculated">Calculated sidewall SEP</option>
              <option value="user_override">User override</option>
            </select>
          </label>
          <UnitInput label="SEP override" hint="No preset. Blank does not fall through" value={text(values.sep_override_kW_m2)} unit="kW/m2" onChange={(value) => onChange('sep_override_kW_m2', value)} />
          <UnitInput label="Contour height" hint="Defaults to receptor height" value={text(values.contour_height_m)} unit="m" onChange={(value) => onChange('contour_height_m', value)} />
          <UnitInput label="Contour angle step" hint="Ray spacing" value={text(values.contour_angle_step_deg) || '5'} unit="deg" onChange={(value) => onChange('contour_angle_step_deg', value)} />
          <UnitInput label="Domain maximum" hint="Search limit" value={text(values.domain_max_m) || '500'} unit="m" onChange={(value) => onChange('domain_max_m', value)} />
          <label className="field">
            <span>Equipment contour</span>
            <select value={text(values.include_equipment_contour) || 'false'} onChange={(event) => onChange('include_equipment_contour', event.target.value)}>
              <option value="false">Do not include</option>
              <option value="true">Include selected equipment level</option>
            </select>
          </label>
          <label className="field">
            <span>Equipment criterion</span>
            <select value={text(values.equipment_criterion_set) || 'none'} onChange={(event) => onChange('equipment_criterion_set', event.target.value)}>
              <option value="none">None</option>
              <option value="equipment_literature_process_damage">37.5 kW/m2 literature comparison, page not verified</option>
              <option value="equipment_hud_building">31.5 kW/m2 HUD building</option>
              <option value="equipment_user">User equipment level</option>
            </select>
          </label>
          <UnitInput label="Equipment level" hint="Required for user equipment set" value={text(values.equipment_criterion_kW_m2)} unit="kW/m2" onChange={(value) => onChange('equipment_criterion_kW_m2', value)} />
          <label className="field">
            <span>Equipment source note</span>
            <input value={text(values.equipment_criterion_source)} onChange={(event) => onChange('equipment_criterion_source', event.target.value)} />
          </label>
          <UnitInput label="Exposure time" hint="Optional. Dose only. Not a people-effect" value={text(values.exposure_time_s)} unit="s" onChange={(value) => onChange('exposure_time_s', value)} />
        </div>
        {peopleSet === 'people_user' ? (
          <div className="stack">
            <h4>User people levels</h4>
            {userLevels.map((row, index) => (
              <div className="field-grid" key={`level-${index}`}>
                <label className="field"><span>Name</span><input value={row.name} onChange={(event) => setUserLevels(userLevels.map((item, rowIndex) => rowIndex === index ? { ...item, name: event.target.value } : item))} /></label>
                <UnitInput label="Level" hint="Incident flux" value={row.level_kW_m2} unit="kW/m2" onChange={(value) => setUserLevels(userLevels.map((item, rowIndex) => rowIndex === index ? { ...item, level_kW_m2: value } : item))} />
                <label className="field"><span>Source note</span><input value={row.source_note} onChange={(event) => setUserLevels(userLevels.map((item, rowIndex) => rowIndex === index ? { ...item, source_note: event.target.value } : item))} /></label>
              </div>
            ))}
          </div>
        ) : null}
        <div className="stack">
          <h4>Extra receptors</h4>
          {extras.map((row, index) => (
            <div className="field-grid" key={`${row.receptor_id}-${index}`}>
              <label className="field"><span>Label</span><input value={row.label} onChange={(event) => setExtras(extras.map((item, rowIndex) => rowIndex === index ? { ...item, label: event.target.value } : item))} /></label>
              <UnitInput label="x" hint="Pool-centre, downwind +" value={row.x_m} unit="m" onChange={(value) => setExtras(extras.map((item, rowIndex) => rowIndex === index ? { ...item, x_m: value } : item))} />
              <UnitInput label="y" hint="Crosswind" value={row.y_m} unit="m" onChange={(value) => setExtras(extras.map((item, rowIndex) => rowIndex === index ? { ...item, y_m: value } : item))} />
              <UnitInput label="z" hint="Above pool surface" value={row.z_m} unit="m" onChange={(value) => setExtras(extras.map((item, rowIndex) => rowIndex === index ? { ...item, z_m: value } : item))} />
            </div>
          ))}
          <button className="secondary-button" type="button" onClick={() => setExtras([...extras, { receptor_id: `R${extras.length + 2}`, label: `Receptor ${extras.length + 2}`, x_m: '', y_m: '0', z_m: '1.5', role: 'people' }])}>
            Add receptor
          </button>
        </div>
      </details>
    </div>
  )
}