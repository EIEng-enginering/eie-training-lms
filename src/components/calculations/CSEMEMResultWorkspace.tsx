import { useMemo, useState } from 'react'

import { api } from './portal-api'
import type { CaseRecord, InputValue } from './types'
import { EmptyState, InfoBanner, MetricCard, Panel } from './ui'

type ResultTab =
  | 'summary'
  | 'inputs'
  | 'plots'
  | 'targets'
  | 'comparison'
  | 'calibration'
  | 'sensitivity'
  | 'probabilistic'
  | 'assumptions'
  | 'exports'

type ChartSeries = {
  label: string
  x_values?: number[]
  x_labels?: string[]
  y_values?: number[]
}

type TableColumn = {
  key: string
  label: string
}

type InputSectionKey =
  | 'project_setup'
  | 'module_geometry'
  | 'congested_regions'
  | 'gas_clouds'
  | 'targets'
  | 'method_selection'
  | 'calibration'
  | 'uncertainty'
  | 'scenarios'
  | 'sensitivity'
  | 'probabilistic'
  | 'datasets_used'

const SECTION_META: Record<InputSectionKey, { title: string; description: string }> = {
  project_setup: {
    title: 'Project setup',
    description: 'Administrative details that identify why this run was prepared, who prepared it, and what the assessment is for.',
  },
  module_geometry: {
    title: 'Module geometry',
    description: 'Physical size, openness, ventilation, and blockage inputs that shape the congestion and confinement basis of the explosion model.',
  },
  congested_regions: {
    title: 'Congested regions',
    description: 'Sub-zones inside the module where equipment density and confinement can intensify explosion severity.',
  },
  gas_clouds: {
    title: 'Gas cloud scenarios',
    description: 'Reactive cloud definitions used to calculate explosion energy, location, and overlap with congested regions.',
  },
  targets: {
    title: 'Target points and surfaces',
    description: 'Locations or items that receive the calculated overpressure and impulse loads.',
  },
  method_selection: {
    title: 'Method selection',
    description: 'Chosen semi-empirical method, comparison methods, warning threshold, and any TNT screening settings used in the run.',
  },
  calibration: {
    title: 'Calibration settings',
    description: 'Case-specific calibration choices that adjust the base semi-empirical results to align with the selected reference dataset.',
  },
  uncertainty: {
    title: 'Uncertainty settings',
    description: 'Transparent lower and upper factors used to show how uncertain the calculated pressure and impulse may be.',
  },
  scenarios: {
    title: 'Scenario runner inputs',
    description: 'The run combinations that link gas clouds, congested regions, targets, and selected method settings.',
  },
  sensitivity: {
    title: 'Sensitivity settings',
    description: 'Input ranges used to test how strongly the results move when cloud size, distance, severity, or calibration multipliers change.',
  },
  probabilistic: {
    title: 'Probabilistic settings',
    description: 'Basic frequency and probability inputs used for the v1 exceedance-curve placeholder calculations.',
  },
  datasets_used: {
    title: 'Datasets used',
    description: 'The exact curve and calibration datasets used by this saved result snapshot, including source names and row counts.',
  },
}

const FIELD_LABEL_OVERRIDES: Record<string, string> = {
  project_title: 'Project title',
  calculation_purpose: 'Calculation purpose',
  project_reference: 'Project reference',
  analyst: 'Analyst',
  module_name: 'Module name',
  module_type: 'Module type',
  module_length_m: 'Module length (m)',
  module_width_m: 'Module width (m)',
  module_height_m: 'Module height (m)',
  deck_elevation_m: 'Deck elevation (m)',
  number_of_open_sides: 'Number of open sides',
  wall_confinement_condition: 'Wall confinement condition',
  roof_confinement_condition: 'Roof confinement condition',
  deck_confinement_condition: 'Deck confinement condition',
  ventilation_description: 'Ventilation / opening description',
  congestion_category: 'Congestion category',
  equipment_blockage_ratio: 'Equipment blockage ratio',
  obstacle_spacing_m: 'Obstacle spacing (m)',
  pipe_rack_density: 'Pipe rack density',
  notes_and_assumptions: 'Notes and assumptions',
  region_name: 'Region name',
  x_m: 'X coordinate (m)',
  y_m: 'Y coordinate (m)',
  z_m: 'Z coordinate (m)',
  length_m: 'Length (m)',
  width_m: 'Width (m)',
  height_m: 'Height (m)',
  confinement_category: 'Confinement category',
  equipment_volume_m3: 'Equipment volume (m3)',
  blockage_ratio: 'Blockage ratio',
  region_notes: 'Region notes',
  scenario_name: 'Scenario name',
  gas_type: 'Gas type',
  lower_heating_value_mj_kg: 'Lower heating value (MJ/kg)',
  combustion_energy_mj_m3: 'Combustion energy (MJ/m3)',
  stoichiometric_cloud_volume_m3: 'Stoichiometric cloud volume (m3)',
  equivalent_reactive_cloud_volume_m3: 'Equivalent reactive cloud volume (m3)',
  cloud_length_m: 'Cloud length (m)',
  cloud_width_m: 'Cloud width (m)',
  cloud_height_m: 'Cloud height (m)',
  cloud_centre_x_m: 'Cloud centre X (m)',
  cloud_centre_y_m: 'Cloud centre Y (m)',
  cloud_centre_z_m: 'Cloud centre Z (m)',
  release_direction: 'Release direction',
  ignition_location: 'Ignition location',
  ignition_delay_s: 'Ignition delay (s)',
  cloud_region_overlap: 'Cloud / congested-region overlap',
  gas_reactivity_category: 'Gas reactivity category',
  selected_bst_severity_category: 'Selected BST severity category',
  selected_tno_strength_class: 'Selected TNO strength class',
  target_name: 'Target name',
  target_type: 'Target type',
  orientation: 'Orientation',
  side_on_pressure_required: 'Side-on pressure required',
  reflected_pressure_required: 'Reflected pressure required',
  impulse_required: 'Impulse required',
  primary_method: 'Primary method',
  include_tno_comparison: 'Include TNO comparison',
  include_tnt_screening: 'Include TNT screening',
  bst_vs_tno_warning_threshold_percent: 'BST vs TNO warning threshold (%)',
  tnt_parameters: 'TNT screening parameters',
  reflected_pressure_factor: 'Reflected pressure factor',
  equivalency_factor: 'TNT equivalency factor',
  pressure_fit_a_kpa: 'TNT pressure fit A (kPa)',
  pressure_fit_b_kpa: 'TNT pressure fit B (kPa)',
  pressure_fit_c_kpa: 'TNT pressure fit C (kPa)',
  impulse_fit_a_kpa_ms: 'TNT impulse fit A (kPa·ms)',
  impulse_fit_b_kpa_ms: 'TNT impulse fit B (kPa·ms)',
  enabled: 'Enabled',
  selected_case_names: 'Selected calibration cases',
  factor_overrides: 'Calibration factor overrides',
  quality_override: 'Calibration quality override',
  method_lower_factor: 'Method lower factor',
  method_upper_factor: 'Method upper factor',
  quality_lower_factor: 'Calibration quality lower factor',
  quality_upper_factor: 'Calibration quality upper factor',
  congestion_lower_factor: 'Congestion lower factor',
  congestion_upper_factor: 'Congestion upper factor',
  confinement_lower_factor: 'Confinement lower factor',
  confinement_upper_factor: 'Confinement upper factor',
  cloud_lower_factor: 'Cloud lower factor',
  cloud_upper_factor: 'Cloud upper factor',
  gas_cloud_name: 'Gas cloud used',
  congested_region_name: 'Congested region used',
  selected_target_names: 'Selected targets',
  use_calibration: 'Use calibration',
  calibration_profile_name: 'Calibration profile',
  bst_severity_category: 'Chosen BST severity category',
  bst_selection_reason: 'Reason for BST severity selection',
  tno_strength_class: 'Chosen TNO strength class',
  release_frequency_per_year: 'Release frequency per year',
  ignition_probability: 'Ignition probability',
  wind_direction_probability: 'Wind direction probability',
  scenario_probability_factor: 'Scenario probability factor',
  cloud_volume_factors: 'Cloud volume factors',
  target_distance_factors: 'Target distance factors',
  calibration_factor_multipliers: 'Calibration factor multipliers',
  severity_categories: 'Severity categories for sensitivity',
  target_exceedance_frequency_per_year: 'Target exceedance frequency per year',
  design_accidental_load_basis: 'Design accidental load basis',
  use_demo_datasets: 'Use bundled demonstration datasets',
  bst_curves: 'BST curve dataset',
  tno_curves: 'TNO curve dataset',
  calibration_cases: 'Calibration dataset',
  fuel_library: 'Fuel library dataset',
  module_templates: 'Module template dataset',
  source_name: 'Source name',
  row_count: 'Row count',
  notes: 'Notes',
}

const FIELD_MEANING_OVERRIDES: Record<string, string> = {
  project_setup: 'This section records the project identity, purpose, and administrative notes carried into the result and export files.',
  calculation_purpose: 'Explains why the study was run and what engineering question the result is intended to support.',
  module_name: 'The name of the offshore process module being screened.',
  module_type: 'The module classification used to compare against similar calibration cases and templates.',
  module_length_m: 'Overall deck-parallel length of the module used to judge confinement and cloud size relative to the module footprint.',
  module_width_m: 'Overall cross-module width used together with length and height to define gross module volume.',
  module_height_m: 'Overall height available for cloud confinement and flame acceleration inside the module.',
  deck_elevation_m: 'Deck level above the reference platform datum. This helps document where the module sits on the installation.',
  number_of_open_sides: 'How many major sides of the module are open to atmosphere. Fewer open sides generally means stronger confinement.',
  wall_confinement_condition: 'Qualitative description of how closed-in the module walls are.',
  roof_confinement_condition: 'Qualitative description of how enclosed the roof level is.',
  deck_confinement_condition: 'Qualitative description of confinement at deck level and below the process equipment.',
  ventilation_description: 'Free-text description of openings or ventilation that may reduce confinement and affect severity judgement.',
  congestion_category: 'Engineering classification of how obstructed the module is. Higher congestion generally supports stronger flame acceleration.',
  equipment_blockage_ratio: 'Fraction of module volume or cross-section blocked by equipment and pipework. Larger blockage usually increases congestion effects.',
  obstacle_spacing_m: 'Typical clear spacing between large equipment or obstacle groups. Smaller spacing generally supports stronger turbulence generation.',
  pipe_rack_density: 'Simple index describing how densely packed the pipe racks or pipe runs are inside the module.',
  region_name: 'Name of the congested sub-region being assessed inside the module.',
  equipment_volume_m3: 'Approximate equipment volume occupying the region. This helps explain blockage and congestion intensity.',
  blockage_ratio: 'Fraction of the region occupied by equipment or obstacles.',
  gas_type: 'Main fuel or hydrocarbon basis used for reactivity, energy, and comparison with calibration cases.',
  lower_heating_value_mj_kg: 'Lower heating value used to describe the energy release potential of the gas on a mass basis.',
  combustion_energy_mj_m3: 'Combustion energy density used to convert cloud size into equivalent reactive explosion energy.',
  stoichiometric_cloud_volume_m3: 'Cloud volume at stoichiometric composition. This helps explain the total potentially flammable region.',
  equivalent_reactive_cloud_volume_m3: 'The reactive cloud volume actually used by the explosion method. This is one of the most important drivers of load.',
  cloud_region_overlap: 'Judgement of how much the gas cloud overlaps the congested region. Greater overlap usually supports stronger explosion development.',
  gas_reactivity_category: 'Reactivity class used to help suggest a BST severity level. The engineer still has to confirm the selected severity.',
  selected_bst_severity_category: 'The BST severity category stored with this cloud definition before any scenario-specific override.',
  selected_tno_strength_class: 'The default TNO Multi-Energy strength class stored with this cloud definition.',
  target_type: 'What kind of item is receiving the load, such as equipment, a blast wall, or an escape route.',
  orientation: 'Target orientation note carried into the record for context when reviewing side-on or reflected loads.',
  side_on_pressure_required: 'Whether the run should retain side-on overpressure for this target in the result set.',
  reflected_pressure_required: 'Whether the run should also calculate a reflected-pressure load for this target.',
  impulse_required: 'Whether positive-phase impulse is required for the target result.',
  primary_method: 'The semi-empirical method treated as governing for the saved result.',
  include_tno_comparison: 'Whether a TNO Multi-Energy comparison check was calculated alongside the primary result.',
  include_tnt_screening: 'Whether a rough TNT-equivalent screening comparison was included. This is a screening check only.',
  bst_vs_tno_warning_threshold_percent: 'Difference threshold used to raise a warning when BST and TNO pressure predictions diverge strongly.',
  reflected_pressure_factor: 'Simple multiplier used to estimate reflected pressure when a target requires it.',
  equivalency_factor: 'TNT-equivalent conversion factor used for rough screening only.',
  selected_case_names: 'Named calibration or validation cases included when deriving calibration factors for this run.',
  factor_overrides: 'User-entered calibration multipliers that adjust the base semi-empirical pressure and impulse.',
  quality_override: 'Optional manual override for the calibration quality rating.',
  bst_selection_reason: 'The engineer’s recorded reason for accepting or overriding the suggested BST severity category.',
  release_frequency_per_year: 'Annual frequency used for the basic probabilistic exceedance calculations.',
  ignition_probability: 'Probability that the release ignites in the scenario definition.',
  wind_direction_probability: 'Directional weighting factor applied in the probabilistic placeholder calculations.',
  scenario_probability_factor: 'Additional scenario weighting factor for the probabilistic summary.',
  cloud_volume_factors: 'Sensitivity multipliers applied to equivalent reactive cloud volume.',
  target_distance_factors: 'Sensitivity multipliers applied to target distance from the explosion centre.',
  calibration_factor_multipliers: 'Sensitivity multipliers applied to the calibration factor set.',
  severity_categories: 'Alternative BST severity categories included in the sensitivity review.',
  target_exceedance_frequency_per_year: 'Target exceedance level used when selecting a design accidental load from the placeholder exceedance curves.',
  design_accidental_load_basis: 'Text note describing how the v1 design accidental load was selected.',
  use_demo_datasets: 'Indicates whether the case used the bundled demonstration curve and calibration datasets instead of project-specific files.',
  source_name: 'The uploaded or bundled file name used for the saved run.',
  row_count: 'Number of rows read from the dataset for this saved calculation snapshot.',
}

const ARRAY_TITLE_KEYS: Partial<Record<InputSectionKey, string>> = {
  congested_regions: 'region_name',
  gas_clouds: 'scenario_name',
  targets: 'target_name',
  scenarios: 'scenario_name',
}

function asObject(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function asArray(value: unknown) {
  return Array.isArray(value) ? value : []
}

function normalizeText(value: string) {
  return value
    .replaceAll('Â·', '·')
    .replaceAll('Ã—', '×')
    .replaceAll('â€”', '—')
    .replaceAll('â†•', '↕')
}

function humanizeKey(key: string) {
  const override = FIELD_LABEL_OVERRIDES[key]
  if (override) {
    return override
  }
  return key
    .replaceAll('.', ' ')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (match) => match.toUpperCase())
}

function fieldMeaning(path: string, value: unknown) {
  const direct = FIELD_MEANING_OVERRIDES[path]
  if (direct) {
    return direct
  }
  const leaf = path.split('.').at(-1) ?? path
  const leafMeaning = FIELD_MEANING_OVERRIDES[leaf]
  if (leafMeaning) {
    return leafMeaning
  }
  if (leaf.endsWith('_m')) {
    return 'Distance or dimension in metres used directly by the explosion geometry or target-spacing calculations.'
  }
  if (leaf.endsWith('_m2')) {
    return 'Area in square metres used for footprint, exposure, or screening summaries.'
  }
  if (leaf.endsWith('_m3')) {
    return 'Volume in cubic metres used to describe the module, equipment volume, or cloud size.'
  }
  if (leaf.endsWith('_mj_kg')) {
    return 'Energy value on a mass basis used to describe the fuel’s combustion potential.'
  }
  if (leaf.endsWith('_mj_m3')) {
    return 'Energy value on a volume basis used to convert a gas cloud into equivalent reactive explosion energy.'
  }
  if (leaf.endsWith('_per_year')) {
    return 'Annualized frequency or exceedance basis used in the probabilistic placeholder calculations.'
  }
  if (leaf.endsWith('_s')) {
    return 'Time input in seconds used for ignition delay or timing assumptions.'
  }
  if (leaf.endsWith('_factor')) {
    return 'Multiplier applied to a base result or sensitivity run to show how assumptions change the output.'
  }
  if (leaf.endsWith('_probability')) {
    return 'Probability input used to weight scenarios in the exceedance summary.'
  }
  if (leaf.includes('category')) {
    return 'Engineering classification saved with the result so the method selection and severity basis are transparent.'
  }
  if (leaf.startsWith('include_') || leaf.startsWith('use_') || typeof value === 'boolean') {
    return 'Saved on/off choice that controls whether this feature or comparison was included in the calculation.'
  }
  if (leaf.includes('notes')) {
    return 'Free-text note saved with the run to explain engineering assumptions, context, or limitations.'
  }
  if (Array.isArray(value)) {
    return 'List of values saved with the run. Each value was part of the exact input basis used to generate this result.'
  }
  return 'Saved input carried into the calculation snapshot so the engineer can trace exactly what was used in the run.'
}

function formatValue(value: unknown, maximumFractionDigits = 3): string {
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? value.toLocaleString()
      : value.toLocaleString(undefined, { maximumFractionDigits })
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (Array.isArray(value)) {
    if (!value.length) {
      return 'No items'
    }
    if (value.every((entry) => typeof entry !== 'object' || entry === null)) {
      return value.map((entry) => formatValue(entry)).join(', ')
    }
    return `${value.length} structured item${value.length === 1 ? '' : 's'}`
  }
  if (value === null || value === undefined || value === '') {
    return 'Not available'
  }
  if (typeof value === 'string') {
    return normalizeText(value)
  }
  return normalizeText(JSON.stringify(value))
}

function niceStep(range: number, targetSteps: number) {
  if (!Number.isFinite(range) || range <= 0) {
    return 1
  }
  const rough = range / Math.max(targetSteps, 1)
  const power = 10 ** Math.floor(Math.log10(rough))
  const scaled = rough / power
  const niceMultiplier = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10
  return niceMultiplier * power
}

function buildTicks(min: number, max: number, targetSteps = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return [0, 1]
  }
  if (min === max) {
    return [min, min + 1]
  }
  const step = niceStep(max - min, targetSteps)
  const start = Math.floor(min / step) * step
  const end = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let value = start; value <= end + step * 0.5; value += step) {
    ticks.push(Number(value.toFixed(6)))
  }
  return ticks
}

function groupSeriesFromTargetRows(targetRows: Record<string, unknown>[], metricKey: string): ChartSeries[] {
  const grouped = new Map<string, Array<{ x: number; y: number }>>()
  targetRows.forEach((row) => {
    const scenarioName = String(row.scenario_name ?? 'Scenario')
    const x = Number(row.distance_m ?? 0)
    const y = Number(row[metricKey] ?? 0)
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return
    }
    if (!grouped.has(scenarioName)) {
      grouped.set(scenarioName, [])
    }
    grouped.get(scenarioName)?.push({ x, y })
  })
  return Array.from(grouped.entries()).map(([label, points]) => {
    const ordered = points.sort((left, right) => left.x - right.x)
    return {
      label,
      x_values: ordered.map((point) => point.x),
      y_values: ordered.map((point) => point.y),
    }
  })
}

function asSeriesRows(value: unknown) {
  return asArray(value).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]
}

function serialisePrimitive(value: InputValue | unknown): string {
  if (Array.isArray(value)) {
    return value.map((entry) => serialisePrimitive(entry)).join(', ')
  }
  return formatValue(value)
}

function FieldRows({
  record,
  pathPrefix,
}: {
  record: Record<string, unknown>
  pathPrefix: string
}) {
  return (
    <div className="csemem-field-grid">
      {Object.entries(record).map(([key, rawValue]) => {
        const path = `${pathPrefix}.${key}`
        const nested = asObject(rawValue)
        if (nested) {
          return (
            <div key={path} className="csemem-nested-card">
              <h4>{humanizeKey(path)}</h4>
              <p>{fieldMeaning(path, rawValue)}</p>
              <FieldRows record={nested} pathPrefix={path} />
            </div>
          )
        }
        return (
          <div key={path} className="csemem-field-row">
            <div>
              <strong>{humanizeKey(path)}</strong>
              <small>{fieldMeaning(path, rawValue)}</small>
            </div>
            <span>{serialisePrimitive(rawValue)}</span>
          </div>
        )
      })}
    </div>
  )
}

function InputObjectSection({ sectionKey, value }: { sectionKey: InputSectionKey; value: Record<string, unknown> | null }) {
  const meta = SECTION_META[sectionKey]
  return (
    <Panel title={meta.title} description={meta.description}>
      {value ? (
        <FieldRows record={value} pathPrefix={sectionKey} />
      ) : (
        <EmptyState title="No data saved" description="This section did not contain structured saved inputs." />
      )}
    </Panel>
  )
}

function InputArraySection({ sectionKey, rows }: { sectionKey: InputSectionKey; rows: Record<string, unknown>[] }) {
  const meta = SECTION_META[sectionKey]
  const titleKey = ARRAY_TITLE_KEYS[sectionKey]

  return (
    <Panel title={meta.title} description={meta.description}>
      {rows.length ? (
        <div className="stack">
          {rows.map((row, index) => {
            const headingValue = titleKey ? row[titleKey] : null
            const heading = headingValue ? String(headingValue) : `${meta.title} ${index + 1}`
            return (
              <article key={`${sectionKey}-${index}`} className="csemem-record-card">
                <div className="engineering-table-header">
                  <div>
                    <h3>{heading}</h3>
                    <p>This record was part of the exact saved input snapshot used for the calculation run.</p>
                  </div>
                </div>
                <FieldRows record={row} pathPrefix={sectionKey} />
              </article>
            )
          })}
        </div>
      ) : (
        <EmptyState title="No rows saved" description="This section did not contain any saved row data for the run." />
      )}
    </Panel>
  )
}

function TableSection({
  title,
  description,
  rows,
  columns,
}: {
  title: string
  description: string
  rows: Record<string, unknown>[]
  columns: TableColumn[]
}) {
  return (
    <Panel title={title} description={description}>
      <SimpleTable rows={rows} columns={columns} />
    </Panel>
  )
}

function SimpleTable({ rows, columns }: { rows: Record<string, unknown>[]; columns: TableColumn[] }) {
  if (!rows.length) {
    return <EmptyState title="No rows available" description="The saved result did not include table rows for this section." />
  }
  return (
    <div className="engineering-table-wrap">
      <table className="engineering-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key}>{column.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${columns[0]?.key ?? 'row'}-${index}`}>
              {columns.map((column) => (
                <td key={column.key}>{formatValue(row[column.key])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function KeyValueRows({ value }: { value: Record<string, unknown> | null }) {
  if (!value) {
    return <EmptyState title="No data" description="No structured values were saved for this section." />
  }
  return (
    <div className="detail-list">
      {Object.entries(value).map(([key, entry]) => (
        <div key={key}>
          <strong>{humanizeKey(key)}</strong>
          <span>{typeof entry === 'object' && entry !== null ? normalizeText(JSON.stringify(entry)) : formatValue(entry)}</span>
        </div>
      ))}
    </div>
  )
}

function PlotNotes({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="note-card">
      <h3>{title}</h3>
      <div className="narrative-block">
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </div>
  )
}

function LinePlot({
  title,
  xLabel,
  yLabel,
  series,
}: {
  title: string
  xLabel: string
  yLabel: string
  series: ChartSeries[]
}) {
  const width = 1080
  const height = 470
  const margin = { top: 40, right: 28, bottom: 72, left: 88 }
  const innerWidth = width - margin.left - margin.right
  const innerHeight = height - margin.top - margin.bottom
  const colors = ['#123a5a', '#d97706', '#0f766e', '#b45309', '#7c3aed']

  const prepared = series
    .map((line) => {
      const xValues = line.x_values ?? line.x_labels?.map((_, index) => index + 1) ?? []
      const yValues = line.y_values ?? []
      return {
        ...line,
        points: xValues.map((xValue, index) => ({
          x: Number(xValue),
          y: Number(yValues[index] ?? 0),
          label: line.x_labels?.[index],
        })),
      }
    })
    .filter((line) => line.points.length)

  const points = prepared.flatMap((line) => line.points)
  if (!points.length) {
    return <EmptyState title="No plot data" description="The saved result did not include chart series for this plot." />
  }

  const xMin = Math.min(...points.map((point) => point.x))
  const xMax = Math.max(...points.map((point) => point.x))
  const yMax = Math.max(...points.map((point) => point.y), 1)
  const yMin = 0
  const xTicks = buildTicks(xMin, xMax, 5)
  const yTicks = buildTicks(yMin, yMax * 1.08, 5)

  const scaleX = (value: number) => margin.left + ((value - xMin) / Math.max(xMax - xMin, 1e-9)) * innerWidth
  const scaleY = (value: number) => margin.top + innerHeight - ((value - yMin) / Math.max(yTicks.at(-1)! - yMin, 1e-9)) * innerHeight

  const globalPeak = points.reduce((best, point) => (point.y > best.y ? point : best), points[0])

  return (
    <div className="engineering-plot-shell">
      <svg viewBox={`0 0 ${width} ${height}`} className="engineering-plot" role="img" aria-label={title}>
        <text x={width / 2} y={24} textAnchor="middle" className="plot-title">
          {normalizeText(title)}
        </text>

        {yTicks.map((tick) => (
          <g key={`y-${tick}`}>
            <line x1={margin.left} y1={scaleY(tick)} x2={margin.left + innerWidth} y2={scaleY(tick)} className="plot-grid-line" />
            <text x={margin.left - 12} y={scaleY(tick) + 5} textAnchor="end" className="plot-axis-tick">
              {formatValue(tick, 1)}
            </text>
          </g>
        ))}

        {xTicks.map((tick) => (
          <g key={`x-${tick}`}>
            <line x1={scaleX(tick)} y1={margin.top} x2={scaleX(tick)} y2={margin.top + innerHeight} className="plot-grid-line is-minor" />
            <text x={scaleX(tick)} y={margin.top + innerHeight + 24} textAnchor="middle" className="plot-axis-tick">
              {formatValue(tick, 1)}
            </text>
          </g>
        ))}

        <line x1={margin.left} y1={margin.top + innerHeight} x2={margin.left + innerWidth} y2={margin.top + innerHeight} className="plot-axis-line" />
        <line x1={margin.left} y1={margin.top} x2={margin.left} y2={margin.top + innerHeight} className="plot-axis-line" />

        <text x={width / 2} y={height - 16} textAnchor="middle" className="plot-axis-label">
          {normalizeText(xLabel)}
        </text>
        <text x={20} y={height / 2} textAnchor="middle" className="plot-axis-label" transform={`rotate(-90 20 ${height / 2})`}>
          {normalizeText(yLabel)}
        </text>

        {prepared.map((line, index) => {
          const path = line.points
            .map((point, pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${scaleX(point.x)} ${scaleY(point.y)}`)
            .join(' ')
          const stroke = colors[index % colors.length]
          return (
            <g key={line.label}>
              <path d={path} fill="none" stroke={stroke} strokeWidth="3.2" strokeLinejoin="round" strokeLinecap="round" />
              {line.points.map((point, pointIndex) => (
                <circle
                  key={`${line.label}-${pointIndex}`}
                  cx={scaleX(point.x)}
                  cy={scaleY(point.y)}
                  r={5}
                  fill="#ffffff"
                  stroke={stroke}
                  strokeWidth="2.3"
                />
              ))}
            </g>
          )
        })}

        <circle cx={scaleX(globalPeak.x)} cy={scaleY(globalPeak.y)} r={7} fill="#be123c" stroke="#ffffff" strokeWidth="2.4" />
        <text x={scaleX(globalPeak.x) + 10} y={scaleY(globalPeak.y) - 10} className="plot-annotation-text">
          Peak {formatValue(globalPeak.y, 1)}
        </text>

        {prepared.map((line, index) => (
          <g key={`legend-${line.label}`}>
            <rect x={margin.left + index * 208} y={height - 42} width="22" height="5" fill={colors[index % colors.length]} rx="2" />
            <text x={margin.left + 30 + index * 208} y={height - 33} className="plot-legend-text">
              {normalizeText(line.label)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}

function HorizontalBarPlot({
  title,
  labelKey,
  valueKey,
  rows,
}: {
  title: string
  labelKey: string
  valueKey: string
  rows: Record<string, unknown>[]
}) {
  if (!rows.length) {
    return <EmptyState title="No ranking data" description="This result did not contain ranking data for the requested plot." />
  }

  const sorted = [...rows].sort((left, right) => Number(right[valueKey] ?? 0) - Number(left[valueKey] ?? 0))
  const maxValue = Math.max(...sorted.map((row) => Number(row[valueKey] ?? 0)), 1)

  return (
    <div className="chart-placeholder">
      {sorted.map((row) => {
        const value = Number(row[valueKey] ?? 0)
        const width = `${(value / maxValue) * 100}%`
        return (
          <div className="chart-row" key={`${String(row[labelKey])}-${value}`}>
            <strong>{formatValue(row[labelKey])}</strong>
            <div className="chart-bar-track">
              <div className="chart-bar-fill" style={{ width }} />
            </div>
            <span>{formatValue(value, 1)}</span>
          </div>
        )
      })}
      <p className="csemem-chart-caption">{normalizeText(title)}</p>
    </div>
  )
}

function SummaryMeaningGrid({ metrics }: { metrics: Record<string, unknown> }) {
  const items = [
    {
      label: 'Maximum pressure',
      value: metrics.maximum_pressure_kpa,
      detail: 'Highest calibrated governing overpressure found anywhere in the run, across every scenario and every target.',
    },
    {
      label: 'Maximum impulse',
      value: metrics.maximum_impulse_kpa_ms,
      detail: 'Highest calibrated positive-phase impulse carried by the governing scenario-target combination.',
    },
    {
      label: 'Governing target',
      value: metrics.governing_target,
      detail: 'The target location or item that controls the maximum reported load for this case.',
    },
    {
      label: 'Governing scenario',
      value: metrics.governing_scenario,
      detail: 'The scenario that produced the governing result and therefore drives the engineering review.',
    },
    {
      label: 'Primary method',
      value: metrics.primary_method,
      detail: 'The main semi-empirical method treated as the governing result in this saved run.',
    },
    {
      label: 'Calibration status',
      value: metrics.calibration_status,
      detail: 'Shows whether project or case-specific calibration was applied to the base semi-empirical result.',
    },
  ]

  return (
    <div className="note-grid">
      {items.map((item) => (
        <div className="note-card" key={item.label}>
          <h3>{item.label}</h3>
          <strong>{formatValue(item.value)}</strong>
          <p>{item.detail}</p>
        </div>
      ))}
    </div>
  )
}

export function CSEMEMResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  const [activeTab, setActiveTab] = useState<ResultTab>('summary')
  const summary = caseRecord.result?.summary
  const metrics = useMemo(() => asObject(summary?.metrics) ?? {}, [summary?.metrics])
  const moduleResult = useMemo(() => asObject(summary?.module_result), [summary?.module_result])

  if (!summary || !moduleResult) {
    return <EmptyState title="No saved result" description="Run the case to populate the C-SEMEM result workspace." />
  }

  const summaryCards = asArray(moduleResult.summary_cards).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]
  const warnings = asArray(moduleResult.warnings).map((entry) => normalizeText(String(entry)))
  const targetResults = asArray(moduleResult.target_results).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]
  const methodComparison = asArray(moduleResult.method_comparison).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]
  const assumptionsLog = asArray(moduleResult.assumptions_log).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]
  const scenarioResults = asArray(moduleResult.scenario_results).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]
  const calibrationSummary = asObject(moduleResult.calibration_summary)
  const uncertaintySummary = asObject(moduleResult.uncertainty_summary)
  const sensitivity = asObject(moduleResult.sensitivity)
  const probabilistic = asObject(moduleResult.probabilistic)
  const charts = asObject(moduleResult.charts)
  const sensitivityChart = asObject(charts?.sensitivity)
  const limitations = asArray(moduleResult.limitations).map((entry) => normalizeText(String(entry)))
  const summaryLines = asArray(moduleResult.summary_lines).map((entry) => normalizeText(String(entry)))
  const exportData = asObject(moduleResult.export_data)
  const datasetsUsed = asObject(moduleResult.datasets_used)
  const inputsUsed = asObject(moduleResult.inputs_used)
  const methodLines = asArray(moduleResult.method_lines).map((entry) => normalizeText(String(entry)))
  const equations = asArray(moduleResult.equations).map((entry) => normalizeText(String(entry)))
  const calculationLog = asArray(moduleResult.calculation_log).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]

  const pressureSeries = useMemo(() => groupSeriesFromTargetRows(targetResults, 'calibrated_pressure_kpa'), [targetResults])
  const impulseSeries = useMemo(() => groupSeriesFromTargetRows(targetResults, 'calibrated_impulse_kpa_ms'), [targetResults])
  const scenarioRankingRows = useMemo(
    () =>
      scenarioResults.map((row) => ({
        scenario_name: row.scenario_name,
        max_pressure_kpa: row.max_pressure_kpa,
      })),
    [scenarioResults],
  )

  const tabs: Array<{ id: ResultTab; label: string }> = [
    { id: 'summary', label: 'Summary' },
    { id: 'inputs', label: 'Input Data & Meaning' },
    { id: 'plots', label: 'Plots & Explanation' },
    { id: 'targets', label: 'Target Results' },
    { id: 'comparison', label: 'Method Comparison' },
    { id: 'calibration', label: 'Calibration & Uncertainty' },
    { id: 'sensitivity', label: 'Sensitivity' },
    { id: 'probabilistic', label: 'Probabilistic' },
    { id: 'assumptions', label: 'Assumptions & Limitations' },
    { id: 'exports', label: 'Export Data' },
  ]

  return (
    <div className="stack">
      <div className="result-overview-bar">
        <div className="result-tab-strip">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              className={`result-tab ${activeTab === tab.id ? 'is-active' : ''}`.trim()}
              type="button"
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'summary' ? (
        <div className="stack">
          <div className="summary-card-grid">
            {summaryCards.length ? (
              summaryCards.map((card) => (
                <MetricCard
                  key={String(card.label)}
                  label={String(card.label ?? 'Metric')}
                  value={card.unit ? `${formatValue(card.value)} ${formatValue(card.unit)}` : formatValue(card.value)}
                />
              ))
            ) : (
              <>
                <MetricCard label="Maximum Pressure" value={formatValue(metrics.maximum_pressure_kpa)} />
                <MetricCard label="Maximum Impulse" value={formatValue(metrics.maximum_impulse_kpa_ms)} />
                <MetricCard label="Primary Method" value={formatValue(metrics.primary_method)} />
              </>
            )}
          </div>

          {warnings.length ? <InfoBanner tone="warning">{warnings[0]}</InfoBanner> : null}

          <SummaryMeaningGrid metrics={metrics} />

          <div className="two-column">
            <Panel title="What this run says" description="Narrative summary taken from the saved result snapshot.">
              <div className="narrative-block">
                {summaryLines.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            </Panel>
            <Panel title="How to review this result" description="Use these points to interpret the tables and graphs on the remaining tabs.">
              <div className="narrative-block">
                <p>The highest pressure and impulse values identify the governing scenario-target combination for preliminary design review.</p>
                <p>The Input Data & Meaning tab shows the exact saved inputs used for this run and explains what each input means in the model.</p>
                <p>The Plots & Explanation tab turns the saved target results into pressure and impulse trends so you can see how loads change with target distance.</p>
                <p>Calibration, uncertainty, and method-comparison tabs show how much confidence to place in the result and where further specialist review may be needed.</p>
              </div>
            </Panel>
          </div>

          <TableSection
            title="Scenario summary"
            description="Scenario-level maximum pressure, impulse, and governing target review."
            rows={scenarioResults}
            columns={[
              { key: 'scenario_name', label: 'Scenario' },
              { key: 'primary_method', label: 'Primary method' },
              { key: 'max_pressure_kpa', label: 'Max pressure (kPa)' },
              { key: 'max_impulse_kpa_ms', label: 'Max impulse (kPa·ms)' },
              { key: 'governing_target', label: 'Governing target' },
            ]}
          />

          {warnings.length ? (
            <Panel title="Warnings raised during the run" description="Every warning was saved with the result so review decisions remain traceable.">
              <div className="warning-stack">
                {warnings.map((warning, index) => (
                  <div className="warning-item" key={`warning-${index}`}>
                    <strong>Warning {index + 1}</strong>
                    <span>{warning}</span>
                  </div>
                ))}
              </div>
            </Panel>
          ) : null}
        </div>
      ) : null}

      {activeTab === 'inputs' ? (
        <div className="stack">
          <InfoBanner tone="default">
            Every section below is taken from the exact saved case input snapshot used to create this result. The explanation under each field tells you what that number or choice means in the C-SEMEM workflow.
          </InfoBanner>

          <div className="two-column">
            <InputObjectSection sectionKey="project_setup" value={asObject(inputsUsed?.project_setup)} />
            <InputObjectSection sectionKey="module_geometry" value={asObject(inputsUsed?.module_geometry)} />
          </div>

          <InputArraySection sectionKey="congested_regions" rows={asArray(inputsUsed?.congested_regions).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]} />
          <InputArraySection sectionKey="gas_clouds" rows={asArray(inputsUsed?.gas_clouds).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]} />
          <InputArraySection sectionKey="targets" rows={asArray(inputsUsed?.targets).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]} />
          <div className="two-column">
            <InputObjectSection sectionKey="method_selection" value={asObject(inputsUsed?.method_selection)} />
            <InputObjectSection sectionKey="calibration" value={asObject(inputsUsed?.calibration)} />
          </div>
          <div className="two-column">
            <InputObjectSection sectionKey="uncertainty" value={asObject(inputsUsed?.uncertainty)} />
            <InputObjectSection sectionKey="sensitivity" value={asObject(inputsUsed?.sensitivity)} />
          </div>
          <div className="two-column">
            <InputObjectSection sectionKey="probabilistic" value={asObject(inputsUsed?.probabilistic)} />
            <InputObjectSection sectionKey="datasets_used" value={datasetsUsed} />
          </div>
          <InputArraySection sectionKey="scenarios" rows={asArray(inputsUsed?.scenarios).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]} />
        </div>
      ) : null}

      {activeTab === 'plots' ? (
        <div className="stack">
          <div className="two-column">
            <PlotNotes
              title="How to read the pressure plot"
              lines={[
                'Each line groups targets from the same scenario and plots calibrated governing pressure against distance from the explosion centre.',
                'Points further to the right are farther from the cloud centre. Points higher on the plot are seeing larger pressure loads.',
                'The highlighted peak marker shows the worst calibrated pressure found in the saved result snapshot.',
              ]}
            />
            <PlotNotes
              title="How to read the impulse plot"
              lines={[
                'Impulse shows how much blast loading is carried over the positive phase, not just the peak pressure.',
                'Targets with similar pressure can still have different impulse if the positive phase duration differs.',
                'Use the target table alongside this plot when checking sensitive equipment or structural response inputs.',
              ]}
            />
          </div>

          <Panel title="Calibrated pressure vs distance" description="This plot is built from the saved target results, not a fresh recalculation.">
            <LinePlot title="Calibrated pressure vs target distance" xLabel="Target distance from explosion centre (m)" yLabel="Calibrated governing pressure (kPa)" series={pressureSeries} />
            <p className="csemem-chart-caption">
              Use this chart to see how pressure decays with target distance for each scenario and to spot close-in targets controlling the governing case.
            </p>
          </Panel>

          <Panel title="Calibrated impulse vs distance" description="Impulse is shown separately because structural response checks often need both peak pressure and impulse.">
            <LinePlot title="Calibrated impulse vs target distance" xLabel="Target distance from explosion centre (m)" yLabel="Calibrated impulse (kPa·ms)" series={impulseSeries} />
            <p className="csemem-chart-caption">
              Use this chart to compare how much blast energy each target receives across the positive phase, not just the highest pressure peak.
            </p>
          </Panel>

          <Panel title="Scenario ranking by maximum pressure" description="Quick visual comparison of which scenario drives the largest pressure load.">
            <HorizontalBarPlot title="Higher bars indicate scenarios that produce the highest governing pressure in this run." labelKey="scenario_name" valueKey="max_pressure_kpa" rows={scenarioRankingRows} />
          </Panel>
        </div>
      ) : null}

      {activeTab === 'targets' ? (
        <div className="stack">
          <PlotNotes
            title="How to read the target table"
            lines={[
              'Each row is one scenario-target combination from the saved run.',
              'Calibrated pressure and impulse are the main preliminary design review numbers. Uncalibrated values and comparison methods are kept so you can see how the final values were built up.',
              'Pressure band is a quick classification only. Use the actual calibrated pressure, impulse, uncertainty range, and warnings for engineering review.',
            ]}
          />
          <SimpleTable
            rows={targetResults}
            columns={[
              { key: 'scenario_name', label: 'Scenario' },
              { key: 'target_name', label: 'Target' },
              { key: 'distance_m', label: 'Distance (m)' },
              { key: 'primary_uncalibrated_pressure_kpa', label: 'Base pressure (kPa)' },
              { key: 'calibrated_pressure_kpa', label: 'Calibrated pressure (kPa)' },
              { key: 'reflected_pressure_kpa', label: 'Reflected pressure (kPa)' },
              { key: 'calibrated_impulse_kpa_ms', label: 'Calibrated impulse (kPa·ms)' },
              { key: 'pressure_low_kpa', label: 'Pressure low (kPa)' },
              { key: 'pressure_high_kpa', label: 'Pressure high (kPa)' },
              { key: 'pressure_band', label: 'Band' },
            ]}
          />
        </div>
      ) : null}

      {activeTab === 'comparison' ? (
        <div className="stack">
          <PlotNotes
            title="How to read the method comparison"
            lines={[
              'BST is the main semi-empirical method in this module. TNO Multi-Energy is retained as a comparison check, and TNT is screening-only.',
              'A negative delta means TNO predicted a lower pressure than BST for that scenario-target combination.',
              'If the absolute delta exceeds the configured warning threshold, the case should be reviewed more carefully before relying on the result.',
            ]}
          />
          <SimpleTable
            rows={methodComparison}
            columns={[
              { key: 'scenario_name', label: 'Scenario' },
              { key: 'target_name', label: 'Target' },
              { key: 'bst_pressure_kpa', label: 'BST (kPa)' },
              { key: 'tno_pressure_kpa', label: 'TNO (kPa)' },
              { key: 'tnt_pressure_kpa', label: 'TNT screening (kPa)' },
              { key: 'pressure_delta_percent', label: 'TNO vs BST delta (%)' },
              { key: 'threshold_percent', label: 'Warning threshold (%)' },
            ]}
          />
        </div>
      ) : null}

      {activeTab === 'calibration' ? (
        <div className="stack">
          <div className="two-column">
            <Panel title="Calibration summary" description="Saved calibration status, selected factors, and statistical summary from the run.">
              <KeyValueRows value={calibrationSummary} />
            </Panel>
            <Panel title="Uncertainty summary" description="Deterministic uncertainty factor breakdown saved with the result.">
              <KeyValueRows value={uncertaintySummary} />
            </Panel>
          </div>
          <PlotNotes
            title="How to interpret calibration and uncertainty"
            lines={[
              'Calibration moves the base semi-empirical pressure and impulse toward the selected reference basis. The calibrated value is the one used as the governing output in the target table.',
              'The low and high ranges show a transparent uncertainty band, not a probabilistic confidence interval.',
              'If the case falls outside the calibration range or uses quality D/E data, the saved warnings should carry more weight in the engineering review.',
            ]}
          />
        </div>
      ) : null}

      {activeTab === 'sensitivity' ? (
        <div className="stack">
          <PlotNotes
            title="How to read the sensitivity results"
            lines={[
              'Sensitivity runs show how pressure and impulse change when the chosen input multiplier or severity category changes.',
              'Parameters that move the result the most are the most important to challenge during engineering review.',
              'This is a structured comparison tool, not a substitute for a full uncertainty or probabilistic study.',
            ]}
          />
          {sensitivityChart ? (
            <Panel title="Sensitivity trend plot" description="Saved sensitivity series from the result snapshot.">
              <LinePlot
                title={String(sensitivityChart.title ?? 'Sensitivity ranking')}
                xLabel="Sensitivity variation step"
                yLabel="Pressure (kPa)"
                series={asSeriesRows(sensitivityChart.series).map((row) => ({
                  label: String(row.label ?? 'Series'),
                  x_values: Array.isArray(row.x_values) ? row.x_values.map((entry) => Number(entry)) : undefined,
                  x_labels: Array.isArray(row.x_labels) ? row.x_labels.map((entry) => String(entry)) : undefined,
                  y_values: Array.isArray(row.y_values) ? row.y_values.map((entry) => Number(entry)) : undefined,
                }))}
              />
            </Panel>
          ) : null}
          <SimpleTable
            rows={asArray(sensitivity?.rows).map((row) => asObject(row)).filter(Boolean) as Record<string, unknown>[]}
            columns={[
              { key: 'scenario_name', label: 'Scenario' },
              { key: 'parameter', label: 'Parameter changed' },
              { key: 'case_label', label: 'Variation' },
              { key: 'pressure_kpa', label: 'Pressure (kPa)' },
              { key: 'impulse_kpa_ms', label: 'Impulse (kPa·ms)' },
            ]}
          />
        </div>
      ) : null}

      {activeTab === 'probabilistic' ? (
        <div className="stack">
          <PlotNotes
            title="How to read the probabilistic tab"
            lines={[
              'This v1 probabilistic section is a placeholder extension that uses saved scenario weighting inputs and does not replace a full QRA or design accidental load study.',
              'Pressure and impulse exceedance values are only as credible as the scenario frequencies, ignition probabilities, and weighting factors entered by the user.',
            ]}
          />
          <div className="two-column">
            <Panel title="Probabilistic summary" description="Basic exceedance handling stored in the case snapshot.">
              <KeyValueRows value={probabilistic} />
            </Panel>
            <Panel title="Dataset sources" description="The result remembers which dataset sources and row counts were used for this saved run.">
              <KeyValueRows value={datasetsUsed} />
            </Panel>
          </div>
        </div>
      ) : null}

      {activeTab === 'assumptions' ? (
        <div className="stack">
          <SimpleTable
            rows={assumptionsLog}
            columns={[
              { key: 'assumption', label: 'Assumption' },
              { key: 'basis', label: 'Basis' },
              { key: 'source', label: 'Source' },
            ]}
          />

          <div className="two-column">
            <Panel title="Method notes" description="Saved method statements carried with the result snapshot.">
              <div className="warning-stack">
                {methodLines.map((line) => (
                  <div className="warning-item" key={line}>
                    <strong>Method</strong>
                    <span>{line}</span>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel title="Equations shown in the result" description="The run stores these formula statements so the calculation basis is visible in the output.">
              <div className="warning-stack">
                {equations.map((line) => (
                  <div className="warning-item" key={line}>
                    <strong>Equation</strong>
                    <span>{line}</span>
                  </div>
                ))}
              </div>
            </Panel>
          </div>

          <Panel title="Calculation log" description="Step-by-step notes captured during the saved run.">
            <SimpleTable
              rows={calculationLog}
              columns={[
                { key: 'step', label: 'Step' },
                { key: 'note', label: 'Note' },
              ]}
            />
          </Panel>

          <Panel title="Limitations" description="Mandatory limitation statement and saved applicability notes.">
            <div className="warning-stack">
              {limitations.map((line) => (
                <div className="warning-item" key={line}>
                  <strong>Limitation</strong>
                  <span>{line}</span>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      ) : null}

      {activeTab === 'exports' ? (
        <div className="stack">
          <Panel title="Export data" description="Download stored JSON and CSV export files. PDF and Excel exporters are not available in this build.">
            <div className="button-row">
              <button className="secondary-button" type="button" disabled>
                PDF unavailable
              </button>
              <button className="secondary-button" type="button" disabled>
                Excel unavailable
              </button>
              <button className="secondary-button" type="button" onClick={() => void api.downloadCaseExport(caseRecord.id, 'csv', `${caseRecord.title}.csv`)}>
                Export CSV
              </button>
              <button className="secondary-button" type="button" onClick={() => void api.downloadCaseExport(caseRecord.id, 'json', `${caseRecord.title}.json`)}>
                Export JSON
              </button>
            </div>
          </Panel>
          <Panel title="Stored export payload" description="Snapshot data prepared for export generation.">
            <KeyValueRows value={exportData} />
          </Panel>
        </div>
      ) : null}
    </div>
  )
}
