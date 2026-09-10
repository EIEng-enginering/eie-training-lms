import { useMemo, useState } from 'react'

import type { CaseRecord } from './types'
import { ChartPlaceholder, EmptyState, InfoBanner, Panel, StatusPill } from './ui'

type ReleaseTab = 'results' | 'methodology' | 'plots'

type ReleaseSeries = {
  blowdown_rate_kg_s_gas_leak?: number[]
  blowdown_rate_kg_s_liquid_leak?: number[]
  leak_rate_kg_s_gas_leak?: number[]
  leak_rate_kg_s_liquid_leak?: number[]
  pressure_bar_a_gas_leak?: number[]
  pressure_bar_a_liquid_leak?: number[]
  temperature_c_gas_leak?: number[]
  temperature_c_liquid_leak?: number[]
  time_s_gas_leak?: number[]
  time_s_liquid_leak?: number[]
}

type ReleaseResult = {
  equations?: string[]
  inputs_used?: Record<string, unknown>
  limitations?: string[]
  method_lines?: string[]
  method_overview?: string
  mode?: string
  outputs?: Record<string, unknown>
  separator_composition?: Array<{ component?: string; mole_fraction?: number }>
  series?: ReleaseSeries
  summary_lines?: string[]
  title?: string
  warnings?: string[]
}

type PlotLine = {
  color: string
  dash?: string
  label: string
  width?: number
  x: number[]
  y: number[]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function asNumberArray(value: unknown) {
  if (!Array.isArray(value)) {
    return [] as number[]
  }
  return value
    .map((entry) => Number(entry))
    .filter((entry) => Number.isFinite(entry))
}

function formatDate(value?: string | null) {
  if (!value) {
    return 'Not yet recorded'
  }
  return new Date(value).toLocaleString()
}

function formatValue(value: unknown) {
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? value.toLocaleString()
      : value.toLocaleString(undefined, { maximumFractionDigits: 6 })
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (value === null || value === undefined || value === '') {
    return 'Not available'
  }
  return String(value)
}

function prettyLabel(key: string) {
  return key.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}

function unitForOutput(key: string) {
  if (key.includes('pressure') && key.includes('bar')) {
    return 'bar(a)'
  }
  if (key.includes('temperature')) {
    return 'C'
  }
  if (key.includes('mass_flow') || key.includes('rate')) {
    return 'kg/s'
  }
  if (key.includes('vented_kg') || key.endsWith('_kg')) {
    return 'kg'
  }
  if (key.includes('vol_flow')) {
    return 'm^3/s'
  }
  if (key.includes('area_m2')) {
    return 'm^2'
  }
  if (key.includes('pressure_pa')) {
    return 'Pa'
  }
  return null
}

function unitForInput(key: string) {
  const units: Record<string, string> = {
    P1_bar_a: 'bar(a)',
    T1_C: 'C',
    P2_bar_a: 'bar(a)',
    d_mm: 'mm',
    D_mm: 'mm',
    Cd: '-',
    C_iso: '-',
    vessel_volume_m3: 'm^3',
    initial_liquid_fill_fraction: '-',
    bd_diameter_mm: 'mm',
    bd_downstream_bar_a: 'bar(a)',
    heat_input_kw: 'kW',
    sim_time_s: 's',
    blowdown_delay_s: 's',
    dt_s: 's',
    target_pressure_bar_a: 'bar(a)',
    k_ratio: '-',
    phase_screen: '-',
    inlet_phase: '-',
    initial_phase: '-',
    gas_case: '-',
  }
  return units[key] ?? null
}

function inputLabelForKey(key: string) {
  const labels: Record<string, string> = {
    mode: 'Calculation Mode',
    P1_bar_a: 'Upstream / Vessel Pressure',
    T1_C: 'Upstream / Vessel Temperature',
    P2_bar_a: 'Leak Downstream Pressure',
    d_mm: 'Leak / Orifice Diameter',
    D_mm: 'Pipe ID for ISO 5167',
    Cd: 'Discharge Coefficient C_d',
    C_iso: 'ISO 5167 C',
    vessel_volume_m3: 'Vessel Volume',
    initial_liquid_fill_fraction: 'Initial Liquid Fill Fraction',
    bd_diameter_mm: 'Blowdown Diameter',
    bd_downstream_bar_a: 'Blowdown Downstream Pressure',
    heat_input_kw: 'Heat Input',
    sim_time_s: 'Calculation Time Limit',
    blowdown_delay_s: 'Blowdown Activation Delay',
    dt_s: 'Time Step',
    target_pressure_bar_a: 'Blowdown Target Pressure',
    phase_screen: 'Phase Screen',
    inlet_phase: 'Inlet Phase',
    initial_phase: 'Initial Phase',
    k_ratio: 'Specific Heat Ratio k',
    gas_case: 'Gas-Case ISO Flag',
  }
  return labels[key] ?? prettyLabel(key)
}

function isRelevantInputForMode(mode: string, key: string) {
  const shared = ['mode', 'P1_bar_a', 'T1_C', 'P2_bar_a', 'd_mm', 'Cd']
  const perMode: Record<string, string[]> = {
    'Liquid Leak / Restriction': ['phase_screen'],
    'Gas Leak / Restriction': ['k_ratio'],
    'Two-Phase / Flashing Restriction': ['inlet_phase'],
    'ISO 5167 Metering Orifice': ['D_mm', 'C_iso', 'gas_case'],
    'Vessel Blowdown': [
      'vessel_volume_m3',
      'initial_liquid_fill_fraction',
      'bd_diameter_mm',
      'bd_downstream_bar_a',
      'heat_input_kw',
      'sim_time_s',
      'blowdown_delay_s',
      'dt_s',
      'target_pressure_bar_a',
      'initial_phase',
    ],
  }
  return [...shared, ...(perMode[mode] ?? [])].includes(key)
}

function inputOrderIndex(key: string) {
  const order = [
    'mode',
    'P1_bar_a',
    'T1_C',
    'P2_bar_a',
    'd_mm',
    'D_mm',
    'Cd',
    'C_iso',
    'vessel_volume_m3',
    'initial_liquid_fill_fraction',
    'bd_diameter_mm',
    'bd_downstream_bar_a',
    'heat_input_kw',
    'sim_time_s',
    'blowdown_delay_s',
    'dt_s',
    'target_pressure_bar_a',
    'phase_screen',
    'inlet_phase',
    'initial_phase',
    'k_ratio',
    'gas_case',
  ]
  const index = order.indexOf(key)
  return index >= 0 ? index : order.length + 1
}

function tabButton(label: string, id: ReleaseTab, selected: ReleaseTab, onClick: (next: ReleaseTab) => void) {
  return (
    <button
      className={`result-tab ${selected === id ? 'is-active' : ''}`.trim()}
      type="button"
      onClick={() => onClick(id)}
    >
      {label}
    </button>
  )
}

function LineChart({
  lines,
  title,
  xLabel,
  yLabel,
}: {
  lines: PlotLine[]
  title: string
  xLabel: string
  yLabel: string
}) {
  const width = 980
  const height = 460
  const margin = { bottom: 60, left: 90, right: 24, top: 38 }
  const innerWidth = width - margin.left - margin.right
  const innerHeight = height - margin.top - margin.bottom

  const points = lines.flatMap((line) =>
    line.x.map((x, index) => ({
      x,
      y: line.y[index],
    })),
  )
  const validPoints = points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))

  if (!validPoints.length) {
    return <EmptyState title="No series data" description="Run a case with valid time-series output to render this plot." />
  }

  let xMin = Math.min(...validPoints.map((point) => point.x))
  let xMax = Math.max(...validPoints.map((point) => point.x))
  let yMin = Math.min(...validPoints.map((point) => point.y))
  let yMax = Math.max(...validPoints.map((point) => point.y))

  if (xMin === xMax) {
    xMin -= 1
    xMax += 1
  }
  if (yMin === yMax) {
    yMin -= 1
    yMax += 1
  }
  const yPad = Math.max((yMax - yMin) * 0.08, 0.01)
  yMin -= yPad
  yMax += yPad

  const xScale = (value: number) => margin.left + ((value - xMin) / (xMax - xMin)) * innerWidth
  const yScale = (value: number) => margin.top + innerHeight - ((value - yMin) / (yMax - yMin)) * innerHeight

  const xTicks = Array.from({ length: 6 }).map((_, index) => xMin + ((xMax - xMin) * index) / 5)
  const yTicks = Array.from({ length: 6 }).map((_, index) => yMin + ((yMax - yMin) * index) / 5)

  return (
    <div className="release-plot-shell">
      <svg className="engineering-plot release-plot" viewBox={`0 0 ${width} ${height}`}>
        <rect x="0" y="0" width={width} height={height} fill="#ffffff" rx="24" />
        <text x={margin.left} y={24} className="plot-title">
          {title}
        </text>
        {xTicks.map((tick) => (
          <g key={`x-tick-${tick}`}>
            <line
              x1={xScale(tick)}
              y1={margin.top}
              x2={xScale(tick)}
              y2={margin.top + innerHeight}
              className="plot-grid-line"
            />
            <text x={xScale(tick)} y={height - 24} textAnchor="middle" className="plot-axis-tick">
              {tick.toFixed(1)}
            </text>
          </g>
        ))}
        {yTicks.map((tick) => (
          <g key={`y-tick-${tick}`}>
            <line
              x1={margin.left}
              y1={yScale(tick)}
              x2={margin.left + innerWidth}
              y2={yScale(tick)}
              className="plot-grid-line"
            />
            <text x={margin.left - 12} y={yScale(tick) + 4} textAnchor="end" className="plot-axis-tick">
              {tick.toFixed(2)}
            </text>
          </g>
        ))}
        {lines.map((line) => {
          const path = line.x
            .map((xValue, index) => {
              const yValue = line.y[index]
              if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
                return null
              }
              return `${index === 0 ? 'M' : 'L'} ${xScale(xValue).toFixed(2)} ${yScale(yValue).toFixed(2)}`
            })
            .filter((segment): segment is string => Boolean(segment))
            .join(' ')
          return (
            <path
              key={line.label}
              d={path}
              fill="none"
              stroke={line.color}
              strokeWidth={line.width ?? 3}
              strokeDasharray={line.dash}
            />
          )
        })}
        <line
          x1={margin.left}
          y1={margin.top + innerHeight}
          x2={margin.left + innerWidth}
          y2={margin.top + innerHeight}
          className="plot-axis-line"
        />
        <line x1={margin.left} y1={margin.top} x2={margin.left} y2={margin.top + innerHeight} className="plot-axis-line" />
        <text x={margin.left + innerWidth / 2} y={height - 6} textAnchor="middle" className="plot-axis-label">
          {xLabel}
        </text>
        <text
          x={20}
          y={margin.top + innerHeight / 2}
          textAnchor="middle"
          className="plot-axis-label"
          transform={`rotate(-90 20 ${margin.top + innerHeight / 2})`}
        >
          {yLabel}
        </text>
      </svg>
      <div className="release-plot-legend">
        {lines.map((line) => (
          <div key={line.label} className="legend-row">
            <span
              className="legend-swatch"
              style={{
                background: line.color,
                borderStyle: line.dash ? 'dashed' : 'solid',
              }}
            />
            <span>{line.label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function getReleaseModuleResult(caseRecord: CaseRecord): ReleaseResult | null {
  const summary = caseRecord.result?.summary
  const moduleResult = asRecord(summary?.module_result)
  if (!moduleResult) {
    return null
  }
  return moduleResult as unknown as ReleaseResult
}

export function ReleaseFlowResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  if (!caseRecord.result) {
    return (
      <EmptyState
        title="No result snapshot yet"
        description="Save and run the case to populate release-flow results, methodology, plots, and exports."
      />
    )
  }

  const summary = caseRecord.result.summary
  const moduleResult = getReleaseModuleResult(caseRecord)
  if (!moduleResult) {
    return (
      <EmptyState
        title="Module result payload missing"
        description="The saved result does not contain the expected release-flow module payload."
      />
    )
  }

  const [activeTab, setActiveTab] = useState<ReleaseTab>('results')
  const [textZoom, setTextZoom] = useState(1)
  const mode = moduleResult.mode ?? String(summary.metrics.mode ?? 'Release Flow')
  const outputs = moduleResult.outputs ?? {}
  const summaryLines = moduleResult.summary_lines ?? []
  const methodLines = moduleResult.method_lines ?? []
  const warnings = moduleResult.warnings ?? []
  const equations = moduleResult.equations ?? []
  const limitations = moduleResult.limitations ?? []
  const composition = moduleResult.separator_composition ?? []
  const series = moduleResult.series ?? {}
  const inputsUsed = moduleResult.inputs_used ?? caseRecord.inputs ?? {}

  const pressureTemperatureLines = useMemo<PlotLine[]>(
    () => [
      {
        label: 'Pressure - Case 1 (Liquid leak)',
        color: '#001219',
        width: 3.2,
        x: asNumberArray(series.time_s_liquid_leak),
        y: asNumberArray(series.pressure_bar_a_liquid_leak),
      },
      {
        label: 'Temperature - Case 1 (Liquid leak)',
        color: '#EE6C4D',
        dash: '8 4',
        width: 3.2,
        x: asNumberArray(series.time_s_liquid_leak),
        y: asNumberArray(series.temperature_c_liquid_leak),
      },
      {
        label: 'Pressure - Case 2 (Gas leak)',
        color: '#0077B6',
        dash: '10 6 2 6',
        width: 3.2,
        x: asNumberArray(series.time_s_gas_leak),
        y: asNumberArray(series.pressure_bar_a_gas_leak),
      },
      {
        label: 'Temperature - Case 2 (Gas leak)',
        color: '#8A1C7C',
        dash: '6 5',
        width: 3.2,
        x: asNumberArray(series.time_s_gas_leak),
        y: asNumberArray(series.temperature_c_gas_leak),
      },
    ],
    [series.pressure_bar_a_gas_leak, series.pressure_bar_a_liquid_leak, series.temperature_c_gas_leak, series.temperature_c_liquid_leak, series.time_s_gas_leak, series.time_s_liquid_leak],
  )

  const massFlowLines = useMemo<PlotLine[]>(
    () => [
      {
        label: 'Leak flow - Case 1 [kg/s]',
        color: '#D00000',
        width: 3.3,
        x: asNumberArray(series.time_s_liquid_leak),
        y: asNumberArray(series.leak_rate_kg_s_liquid_leak),
      },
      {
        label: 'Relief flow - Case 1 [kg/s]',
        color: '#3A86FF',
        width: 3.3,
        x: asNumberArray(series.time_s_liquid_leak),
        y: asNumberArray(series.blowdown_rate_kg_s_liquid_leak),
      },
      {
        label: 'Leak flow - Case 2 [kg/s]',
        color: '#FFBA08',
        dash: '8 5',
        width: 3.3,
        x: asNumberArray(series.time_s_gas_leak),
        y: asNumberArray(series.leak_rate_kg_s_gas_leak),
      },
      {
        label: 'Relief flow - Case 2 [kg/s]',
        color: '#06D6A0',
        dash: '8 5',
        width: 3.3,
        x: asNumberArray(series.time_s_gas_leak),
        y: asNumberArray(series.blowdown_rate_kg_s_gas_leak),
      },
    ],
    [series.blowdown_rate_kg_s_gas_leak, series.blowdown_rate_kg_s_liquid_leak, series.leak_rate_kg_s_gas_leak, series.leak_rate_kg_s_liquid_leak, series.time_s_gas_leak, series.time_s_liquid_leak],
  )

  const outputRows = Object.entries(outputs).map(([key, value]) => ({
    key,
    label: prettyLabel(key),
    value: formatValue(value),
    unit: unitForOutput(key),
  }))
  const inputRows = Object.entries(inputsUsed)
    .filter(([key, value]) => {
      if (Array.isArray(value) || (typeof value === 'object' && value !== null)) {
        return false
      }
      return isRelevantInputForMode(mode, key)
    })
    .sort(([leftKey], [rightKey]) => {
      const leftIndex = inputOrderIndex(leftKey)
      const rightIndex = inputOrderIndex(rightKey)
      if (leftIndex !== rightIndex) {
        return leftIndex - rightIndex
      }
      return leftKey.localeCompare(rightKey)
    })
    .map(([key, value]) => ({
      key,
      label: inputLabelForKey(key),
      value: formatValue(value),
      unit: unitForInput(key),
    }))

  const isBlowdown = mode === 'Vessel Blowdown'

  return (
    <div className="stack">
      <InfoBanner tone="warning">{summary.warning}</InfoBanner>
      <div className="result-overview-bar">
        <StatusPill value={mode} />
        <div className="chip-row">
          <span className="chip">{summary.module_version}</span>
          <span className="chip">{formatDate(summary.calculation_timestamp)}</span>
          <span className="chip">{summary.run_by}</span>
        </div>
      </div>

      <div className="result-tab-strip">
        {tabButton('Results', 'results', activeTab, setActiveTab)}
        {tabButton('Methodology', 'methodology', activeTab, setActiveTab)}
        {tabButton('Plots', 'plots', activeTab, setActiveTab)}
      </div>

      {activeTab === 'results' ? (
        <div className="stack">
          <div className="methodology-toolbar">
            <div className="button-row">
              <button className="secondary-button" type="button" onClick={() => setTextZoom((current) => Math.max(current - 0.1, 0.7))}>
                A-
              </button>
              <button className="secondary-button" type="button" onClick={() => setTextZoom((current) => Math.min(current + 0.1, 1.8))}>
                A+
              </button>
              <button className="ghost-button" type="button" onClick={() => setTextZoom(1)}>
                Reset
              </button>
            </div>
            <span className="chip">Text zoom</span>
          </div>
          <div className="two-column">
            <Panel title={moduleResult.title ?? 'Result Summary'} description="Summary statements from the engineering method output.">
              <div className="narrative-block" style={{ fontSize: `${textZoom}rem` }}>
                {summaryLines.map((line, index) => (
                  <p key={`summary-line-${index}`}>{line}</p>
                ))}
              </div>
            </Panel>
            <Panel title="Warnings" description="Model warnings and caveats returned by the calculation engine.">
              {warnings.length ? (
                <div className="warning-stack" style={{ fontSize: `${textZoom}rem` }}>
                  {warnings.map((warning, index) => (
                    <div className="warning-item" key={`warning-${index}`}>
                      <strong>Warning {index + 1}</strong>
                      <span>{warning}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title="No additional warnings" description="No module-specific warnings were returned for this run." />
              )}
            </Panel>
          </div>
          <Panel title="Calculated Outputs" description="Key output variables for the selected release-flow mode.">
            <div className="engineering-table-wrap">
              <table className="engineering-table">
                <thead>
                  <tr>
                    <th>Output</th>
                    <th>Value</th>
                    <th>Unit</th>
                  </tr>
                </thead>
                <tbody>
                  {outputRows.map((row) => (
                    <tr key={row.key}>
                      <td>{row.label}</td>
                      <td>{row.value}</td>
                      <td>{row.unit ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Input Data Used" description="Resolved scalar inputs used for this run so results can be checked directly against the entered case basis.">
            <div className="engineering-table-wrap">
              <table className="engineering-table">
                <thead>
                  <tr>
                    <th>Input</th>
                    <th>Value</th>
                    <th>Unit</th>
                  </tr>
                </thead>
                <tbody>
                  {inputRows.map((row) => (
                    <tr key={row.key}>
                      <td>{row.label}</td>
                      <td>{row.value}</td>
                      <td>{row.unit ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Separator Composition" description="Composition snapshot used by the run.">
            <div className="engineering-table-wrap">
              <table className="engineering-table">
                <thead>
                  <tr>
                    <th>Component</th>
                    <th>Mole Fraction</th>
                  </tr>
                </thead>
                <tbody>
                  {composition.map((row, index) => (
                    <tr key={`${row.component ?? 'component'}-${index}`}>
                      <td>{row.component ?? 'Unknown'}</td>
                      <td>{formatValue(row.mole_fraction)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      ) : null}

      {activeTab === 'methodology' ? (
        <div className="stack">
          <div className="methodology-toolbar">
            <div className="button-row">
              <button className="secondary-button" type="button" onClick={() => setTextZoom((current) => Math.max(current - 0.1, 0.7))}>
                A-
              </button>
              <button className="secondary-button" type="button" onClick={() => setTextZoom((current) => Math.min(current + 0.1, 1.8))}>
                A+
              </button>
              <button className="ghost-button" type="button" onClick={() => setTextZoom(1)}>
                Reset
              </button>
            </div>
            <span className="chip">Text zoom</span>
          </div>
          <Panel title="Method Overview" description="Engineering method narrative and equations carried from the source app.">
            <div className="methodology-body" style={{ fontSize: `${textZoom}rem` }}>
              {moduleResult.method_overview ? (
                <section className="methodology-section">
                  <h3>Mode Overview</h3>
                  <div className="narrative-block">
                    <p>{moduleResult.method_overview}</p>
                  </div>
                </section>
              ) : null}
              {methodLines.length ? (
                <section className="methodology-section">
                  <h3>Method Trace</h3>
                  <div className="narrative-block">
                    {methodLines.map((line, index) => (
                      <p key={`method-line-${index}`}>{line}</p>
                    ))}
                  </div>
                </section>
              ) : null}
              {equations.length ? (
                <section className="methodology-section">
                  <h3>Equations</h3>
                  <div className="narrative-block">
                    {equations.map((line, index) => (
                      <p key={`equation-${index}`}>{line}</p>
                    ))}
                  </div>
                </section>
              ) : null}
              {limitations.length ? (
                <section className="methodology-section">
                  <h3>Limitations</h3>
                  <div className="narrative-block">
                    {limitations.map((line, index) => (
                      <p key={`limitation-${index}`}>{line}</p>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          </Panel>
        </div>
      ) : null}

      {activeTab === 'plots' ? (
        <div className="stack">
          {isBlowdown ? (
            <>
              <Panel title="Blowdown Pressure and Temperature" description="Case 1 and Case 2 traces are displayed with distinct bold styles.">
                <LineChart
                  lines={pressureTemperatureLines}
                  title="Pressure and Temperature vs Time"
                  xLabel="Time [s]"
                  yLabel="Value"
                />
              </Panel>
              <Panel title="Leak and Relief Mass Flow Rates" description="Additional leak and relief mass-flow plot in kg/s for both blowdown cases.">
                <LineChart
                  lines={massFlowLines}
                  title="Leak and Relief Flowrate vs Time"
                  xLabel="Time [s]"
                  yLabel="Mass flow [kg/s]"
                />
              </Panel>
            </>
          ) : (
            <Panel title="Output Plot" description="For non-blowdown modes, output bars are shown from the result payload.">
              <ChartPlaceholder chart={caseRecord.result.chart} />
            </Panel>
          )}
        </div>
      ) : null}
    </div>
  )
}
