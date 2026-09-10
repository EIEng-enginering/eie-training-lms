import { useMemo } from 'react'
import type { ReactNode } from 'react'

import type { InputValue, ModuleDetail } from './types'
import { ShorelineMapEditor } from './ShorelineMapEditor'

type SchemaField = ModuleDetail['inputSchema'][number]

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
  if (typeof field.default === 'object') {
    return JSON.stringify(field.default, null, 2)
  }
  return String(field.default)
}

function formatSavedValue(value: InputValue | undefined) {
  if (value === undefined || value === null || value === '') {
    return 'Not recorded'
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (typeof value === 'object') {
    return JSON.stringify(value)
  }
  return String(value)
}

function helperText(field?: SchemaField) {
  return field?.helpText ?? field?.help_text ?? ''
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="gas-form-section">
      <div className="gas-form-section-header">
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </div>
      <div className="field-grid">{children}</div>
    </section>
  )
}

function UnitInput({
  field,
  value,
  onChange,
  type = 'number',
}: {
  field?: SchemaField
  value: string
  onChange: (value: string) => void
  type?: 'number' | 'text'
}) {
  return (
    <label className="field">
      <span>
        {field?.label ?? 'Input'}
        {field?.required ? ' *' : ''}
      </span>
      <div className="gas-input-group">
        <input type={type} value={value} onChange={(event) => onChange(event.target.value)} />
        {field?.unit ? <div className="gas-input-suffix">{field.unit}</div> : null}
      </div>
      {helperText(field) ? <small>{helperText(field)}</small> : null}
    </label>
  )
}

function SelectInput({ field, value, onChange }: { field?: SchemaField; value: string; onChange: (value: string) => void }) {
  return (
    <label className="field">
      <span>
        {field?.label ?? 'Selection'}
        {field?.required ? ' *' : ''}
      </span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {(field?.options ?? []).map((option) => (
          <option key={option} value={option}>
            {option.replace(/_/g, ' ')}
          </option>
        ))}
      </select>
      {helperText(field) ? <small>{helperText(field)}</small> : null}
    </label>
  )
}

function CheckboxInput({ field, checked, onChange }: { field?: SchemaField; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="field">
      <span>{field?.label ?? 'Enabled'}</span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {helperText(field) ? <small>{helperText(field)}</small> : null}
    </label>
  )
}

function TextAreaInput({ field, value, onChange }: { field?: SchemaField; value: string; onChange: (value: string) => void }) {
  return (
    <label className="field field-span">
      <span>
        {field?.label ?? 'Text'}
        {field?.required ? ' *' : ''}
      </span>
      <textarea rows={7} value={value} onChange={(event) => onChange(event.target.value)} />
      {helperText(field) ? <small>{helperText(field)}</small> : null}
    </label>
  )
}

export function OilSpillManualForm({
  schema,
  values,
  onChange,
}: {
  schema: ModuleDetail['inputSchema']
  values: Record<string, InputValue>
  onChange: (name: string, value: InputValue) => void
}) {
  const fieldMap = useMemo(() => Object.fromEntries(schema.map((field) => [field.name, field])), [schema])

  function readText(name: string) {
    const value = values[name]
    if (value !== undefined && value !== null) {
      if (typeof value === 'object') {
        return JSON.stringify(value, null, 2)
      }
      return String(value)
    }
    return defaultFieldValue(fieldMap[name])
  }

  function readBool(name: string) {
    const value = values[name]
    if (typeof value === 'boolean') {
      return value
    }
    if (typeof value === 'string') {
      return value.toLowerCase() === 'true'
    }
    return defaultFieldValue(fieldMap[name]).toLowerCase() === 'true'
  }

  return (
    <div className="release-form-stack">
      <Section title="Scenario" description="Project, scenario, and screening basis.">
        <UnitInput field={fieldMap.project_name} value={readText('project_name')} onChange={(value) => onChange('project_name', value)} type="text" />
        <UnitInput field={fieldMap.scenario_name} value={readText('scenario_name')} onChange={(value) => onChange('scenario_name', value)} type="text" />
        <SelectInput field={fieldMap.calculation_purpose} value={readText('calculation_purpose')} onChange={(value) => onChange('calculation_purpose', value)} />
        <UnitInput field={fieldMap.region_name} value={readText('region_name')} onChange={(value) => onChange('region_name', value)} type="text" />
        <UnitInput field={fieldMap.facility_name} value={readText('facility_name')} onChange={(value) => onChange('facility_name', value)} type="text" />
        <UnitInput field={fieldMap.facility_latitude} value={readText('facility_latitude')} onChange={(value) => onChange('facility_latitude', value)} />
        <UnitInput field={fieldMap.facility_longitude} value={readText('facility_longitude')} onChange={(value) => onChange('facility_longitude', value)} />
        <CheckboxInput field={fieldMap.disclaimer_accepted} checked={readBool('disclaimer_accepted')} onChange={(value) => onChange('disclaimer_accepted', value)} />
      </Section>

      <Section title="Location And Release" description="Spill coordinates, water depth, and release inventory.">
        {['spill_latitude', 'spill_longitude', 'water_depth_m'].map((name) => (
          <UnitInput key={name} field={fieldMap[name]} value={readText(name)} onChange={(value) => onChange(name, value)} />
        ))}
        <SelectInput field={fieldMap.release_type} value={readText('release_type')} onChange={(value) => onChange('release_type', value)} />
        <UnitInput field={fieldMap.release_start_time} value={readText('release_start_time')} onChange={(value) => onChange('release_start_time', value)} type="text" />
        {['release_duration_h', 'released_volume_m3', 'released_mass_kg', 'release_rate_volume_m3_h', 'release_rate_mass_kg_h'].map((name) => (
          <UnitInput key={name} field={fieldMap[name]} value={readText(name)} onChange={(value) => onChange(name, value)} />
        ))}
        {['release_temperature_c', 'initial_slick_radius_m'].map((name) => (
          <UnitInput key={name} field={fieldMap[name]} value={readText(name)} onChange={(value) => onChange(name, value)} />
        ))}
      </Section>

      <Section title="Oil Properties" description="Oil identity, density, weathering, and emulsion assumptions.">
        <UnitInput field={fieldMap.oil_name} value={readText('oil_name')} onChange={(value) => onChange('oil_name', value)} type="text" />
        <SelectInput field={fieldMap.oil_category} value={readText('oil_category')} onChange={(value) => onChange('oil_category', value)} />
        <UnitInput field={fieldMap.oil_data_source} value={readText('oil_data_source')} onChange={(value) => onChange('oil_data_source', value)} type="text" />
        <SelectInput field={fieldMap.oil_quality_rating} value={readText('oil_quality_rating')} onChange={(value) => onChange('oil_quality_rating', value)} />
        {['oil_density_kg_m3', 'api_gravity', 'kinematic_viscosity_cst', 'dynamic_viscosity_pa_s', 'viscosity_temperature_c', 'pour_point_c', 'volatile_fraction', 'evaporation_rate_per_h', 'natural_dispersion_rate_per_h', 'max_water_fraction', 'emulsification_rate_per_h'].map((name) => (
          <UnitInput key={name} field={fieldMap[name]} value={readText(name)} onChange={(value) => onChange(name, value)} />
        ))}
        <TextAreaInput field={fieldMap.evaporation_curve} value={readText('evaporation_curve')} onChange={(value) => onChange('evaporation_curve', value)} />
      </Section>

      <Section title="Metocean" description="Deterministic constant wind/current and optional screening tide. Probability mode can also use matched wind-current records.">
        {['wind_speed_m_s', 'wind_direction_deg'].map((name) => (
          <UnitInput key={name} field={fieldMap[name]} value={readText(name)} onChange={(value) => onChange(name, value)} />
        ))}
        <SelectInput field={fieldMap.wind_direction_convention} value={readText('wind_direction_convention')} onChange={(value) => onChange('wind_direction_convention', value)} />
        {['surface_current_speed_m_s', 'surface_current_direction_deg'].map((name) => (
          <UnitInput key={name} field={fieldMap[name]} value={readText(name)} onChange={(value) => onChange(name, value)} />
        ))}
        <SelectInput field={fieldMap.current_direction_convention} value={readText('current_direction_convention')} onChange={(value) => onChange('current_direction_convention', value)} />
        <CheckboxInput field={fieldMap.tidal_current_enabled} checked={readBool('tidal_current_enabled')} onChange={(value) => onChange('tidal_current_enabled', value)} />
        {['tidal_amplitude_m_s', 'tidal_period_h', 'tidal_phase_deg', 'tidal_axis_direction_deg', 'sea_temperature_c', 'air_temperature_c', 'significant_wave_height_m'].map((name) => (
          <UnitInput key={name} field={fieldMap[name]} value={readText(name)} onChange={(value) => onChange(name, value)} />
        ))}
        <UnitInput field={fieldMap.sea_state} value={readText('sea_state')} onChange={(value) => onChange('sea_state', value)} type="text" />
      </Section>

      <Section title="Metocean Probability" description="Optional local wind-only or matched wind-current records for conditional probability screening. Matched records keep wind and current from the same UTC row.">
        <TextAreaInput field={fieldMap.probability_analysis} value={readText('probability_analysis')} onChange={(value) => onChange('probability_analysis', value)} />
      </Section>

      <Section title="Simulation" description="Time stepping, diffusion, wind drift, and slick thickness controls.">
        {['simulation_duration_h', 'time_step_s', 'output_interval_s', 'particle_count', 'random_seed'].map((name) => (
          <UnitInput key={name} field={fieldMap[name]} value={readText(name)} onChange={(value) => onChange(name, value)} />
        ))}
        <CheckboxInput field={fieldMap.diffusion_enabled} checked={readBool('diffusion_enabled')} onChange={(value) => onChange('diffusion_enabled', value)} />
        <UnitInput field={fieldMap.model_mode} value={readText('model_mode')} onChange={(value) => onChange('model_mode', value)} type="text" />
        <SelectInput field={fieldMap.projection_mode} value={readText('projection_mode')} onChange={(value) => onChange('projection_mode', value)} />
        <UnitInput field={fieldMap.spreading_model} value={readText('spreading_model')} onChange={(value) => onChange('spreading_model', value)} type="text" />
        {['horizontal_diffusivity_m2_s', 'wind_drift_factor', 'assumed_slick_thickness_m', 'mass_balance_tolerance_percent'].map((name) => (
          <UnitInput key={name} field={fieldMap[name]} value={readText(name)} onChange={(value) => onChange(name, value)} />
        ))}
      </Section>

      <Section title="Shoreline And Receptors" description="Screening GeoJSON and receptor buffers.">
        <CheckboxInput field={fieldMap.shoreline_enabled} checked={readBool('shoreline_enabled')} onChange={(value) => onChange('shoreline_enabled', value)} />
        <CheckboxInput field={fieldMap.shoreline_beaching_enabled} checked={readBool('shoreline_beaching_enabled')} onChange={(value) => onChange('shoreline_beaching_enabled', value)} />
        <UnitInput field={fieldMap.shoreline_beaching_rate_per_h} value={readText('shoreline_beaching_rate_per_h')} onChange={(value) => onChange('shoreline_beaching_rate_per_h', value)} />
        <UnitInput field={fieldMap.shoreline_beaching_factor_per_step} value={readText('shoreline_beaching_factor_per_step')} onChange={(value) => onChange('shoreline_beaching_factor_per_step', value)} />
        <CheckboxInput field={fieldMap.receptors_enabled} checked={readBool('receptors_enabled')} onChange={(value) => onChange('receptors_enabled', value)} />
        <UnitInput field={fieldMap.response_mobilisation_time_h} value={readText('response_mobilisation_time_h')} onChange={(value) => onChange('response_mobilisation_time_h', value)} />
        <ShorelineMapEditor
          value={readText('shoreline_geojson')}
          onApply={(value) => onChange('shoreline_geojson', value)}
          spillLatitude={readText('spill_latitude')}
          spillLongitude={readText('spill_longitude')}
          facilityLatitude={readText('facility_latitude')}
          facilityLongitude={readText('facility_longitude')}
        />
        <TextAreaInput field={fieldMap.shoreline_geojson} value={readText('shoreline_geojson')} onChange={(value) => onChange('shoreline_geojson', value)} />
        <TextAreaInput field={fieldMap.receptor_features} value={readText('receptor_features')} onChange={(value) => onChange('receptor_features', value)} />
        <TextAreaInput field={fieldMap.assumptions_statement} value={readText('assumptions_statement')} onChange={(value) => onChange('assumptions_statement', value)} />
        <TextAreaInput field={fieldMap.wind_drift_basis} value={readText('wind_drift_basis')} onChange={(value) => onChange('wind_drift_basis', value)} />
        <TextAreaInput field={fieldMap.evaporation_basis} value={readText('evaporation_basis')} onChange={(value) => onChange('evaporation_basis', value)} />
        <TextAreaInput field={fieldMap.natural_dispersion_basis} value={readText('natural_dispersion_basis')} onChange={(value) => onChange('natural_dispersion_basis', value)} />
        <TextAreaInput field={fieldMap.emulsification_basis} value={readText('emulsification_basis')} onChange={(value) => onChange('emulsification_basis', value)} />
      </Section>
    </div>
  )
}

export function OilSpillSavedInputs({ values }: { values: Record<string, InputValue> }) {
  const keys = [
    'scenario_name',
    'facility_name',
    'facility_latitude',
    'facility_longitude',
    'spill_latitude',
    'spill_longitude',
    'release_type',
    'released_volume_m3',
    'released_mass_kg',
    'oil_name',
    'wind_speed_m_s',
    'surface_current_speed_m_s',
    'simulation_duration_h',
    'wind_drift_factor',
    'assumed_slick_thickness_m',
    'projection_mode',
    'shoreline_beaching_rate_per_h',
  ]
  return (
    <div className="field-grid">
      {keys.map((key) => (
        <div key={key} className="readout-card">
          <span>{key.replace(/_/g, ' ')}</span>
          <strong>{formatSavedValue(values[key])}</strong>
        </div>
      ))}
    </div>
  )
}
