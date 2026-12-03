import { useMemo } from 'react'

/**
 * QRA risk-contour plan plot. Renders the individual-risk contour line
 * segments qra_module.py's marching-squares algorithm already computes
 * and stores on every run (risk_grid.contour_segments) -- no new
 * backend/physics work, purely a visualization of already-verified
 * stored data. Modelled directly on the existing PoolFireContourPlot.tsx/
 * JetFireContourPlot.tsx pattern (margin/scale/ticks conventions, shared
 * .engineering-plot/.plot-axis-* CSS already used by those plots) so the
 * QRA result page's first real risk map reads consistently with every
 * other consequence plot in this app.
 *
 * Deliberately a flat XY plan plot, not a georeferenced map: no basemap,
 * no plot-plan calibration, no layer toggles (the full geospatial
 * subsystem GEOSPATIAL_RISK_MAPPING_SPEC.md describes remains deferred --
 * see docs/consequence/INTEGRATED_QRA_PROGRAMME.md's Phase 5 decision
 * record). This is the numeric contour data made visible, nothing more.
 */

type Segment = { level?: number; x1?: number; y1?: number; x2?: number; y2?: number }
type SystemMarker = { system_name?: string; source_x_m?: number; source_y_m?: number }
type PopulationPoint = { name?: string; x_m?: number; y_m?: number; population?: number }
type PopulationSet = { name?: string; points?: PopulationPoint[] }
type PeakRiskPoint = { location?: { xM?: number; yM?: number }; totalIndividualRiskPerYear?: number }

type RiskGrid = {
  x_grid_m?: number[]
  y_grid_m?: number[]
  contour_levels_per_year?: number[]
  max_individual_risk_per_year?: number
  risk_point_breakdown_at_max_individual_risk?: PeakRiskPoint | null
}

// Highest risk (1E-3/yr, the level closest to typical individual-risk
// acceptance criteria) drawn in red, down through a cool ramp to the
// lowest, faintest level. Mapped by sorted-descending order rather than
// hardcoded level values, since GEOSPATIAL_RISK_MAPPING_SPEC.md's
// standard set is 1E-3..1E-7 but a project may configure others.
const LEVEL_COLORS = ['#b91c1c', '#ea580c', '#d97706', '#2563eb', '#0891b2', '#64748b']

function finite(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function tickStep(span: number) {
  const rough = Math.max(span, 1e-6) / 5
  const power = 10 ** Math.floor(Math.log10(rough))
  const fraction = rough / power
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10
  return nice * power
}

function ticksFor(min: number, max: number) {
  const step = tickStep(max - min)
  const start = Math.ceil((min - step * 1e-6) / step) * step
  const values: number[] = []
  for (let value = start; value <= max + step * 1e-6; value += step) {
    const rounded = Number(value.toFixed(6))
    if (rounded >= min - step * 0.05 && rounded <= max + step * 0.05) values.push(rounded)
  }
  if (min <= 0 && max >= 0 && !values.some((value) => Math.abs(value) < 1e-6)) values.push(0)
  return values.sort((left, right) => left - right)
}

function formatLevel(level: number) {
  return `${level.toExponential(0).replace('e-0', 'e-').replace('e+0', 'e+')}/yr`
}

export function QRARiskContourPlot({
  riskGrid,
  contourSegments,
  systems,
  populationSets,
}: {
  riskGrid: RiskGrid
  contourSegments: Segment[]
  systems: SystemMarker[]
  populationSets: PopulationSet[]
}) {
  const xGridM = riskGrid.x_grid_m
  const yGridM = riskGrid.y_grid_m
  const levels = [...(riskGrid.contour_levels_per_year ?? [])].sort((a, b) => b - a)
  const colorByLevel = useMemo(() => {
    const map = new Map<number, string>()
    levels.forEach((level, index) => map.set(level, LEVEL_COLORS[Math.min(index, LEVEL_COLORS.length - 1)]))
    return map
  }, [levels])

  const populationPoints = useMemo(
    () => populationSets.flatMap((set) => set.points ?? []),
    [populationSets],
  )
  const peak = riskGrid.risk_point_breakdown_at_max_individual_risk

  const view = useMemo(() => {
    const xs = xGridM?.length ? xGridM : [0, 1]
    const ys = yGridM?.length ? yGridM : [0, 1]
    let xMin = Math.min(...xs)
    let xMax = Math.max(...xs)
    let yMin = Math.min(...ys)
    let yMax = Math.max(...ys)
    const span = Math.max(xMax - xMin, yMax - yMin, 10)
    const pad = Math.max(1, span * 0.04)
    xMin -= pad
    xMax += pad
    yMin -= pad
    yMax += pad
    return { xMin, xMax, yMin, yMax }
  }, [xGridM, yGridM])

  const width = 1000
  const margin = { top: 32, right: 28, bottom: 78, left: 88 }
  const plotWidth = width - margin.left - margin.right
  const xRangeSpan = Math.max(view.xMax - view.xMin, 1)
  const yRangeSpan = Math.max(view.yMax - view.yMin, 1)
  const plotHeight = plotWidth * (yRangeSpan / xRangeSpan)
  const height = margin.top + plotHeight + margin.bottom
  const xScale = (value: number) => margin.left + ((value - view.xMin) / xRangeSpan) * plotWidth
  const yScale = (value: number) => margin.top + plotHeight - ((value - view.yMin) / yRangeSpan) * plotHeight
  const xTicks = ticksFor(view.xMin, view.xMax)
  const yTicks = ticksFor(view.yMin, view.yMax)

  return (
    <section className="jet-fire-plot-panel">
      <div className="engineering-plot-shell">
        <svg className="engineering-plot" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="QRA individual-risk contour plan plot">
          <rect width={width} height={height} fill="#f8fafc" rx="18" />
          {xTicks.map((tick) => (
            <g key={`x-${tick}`}>
              <line x1={xScale(tick)} x2={xScale(tick)} y1={margin.top} y2={margin.top + plotHeight} className="plot-grid-line" />
              <text x={xScale(tick)} y={margin.top + plotHeight + 22} textAnchor="middle" className="plot-axis-tick">{Number(tick.toFixed(1)).toString()}</text>
            </g>
          ))}
          {yTicks.map((tick) => (
            <g key={`y-${tick}`}>
              <line x1={margin.left} x2={margin.left + plotWidth} y1={yScale(tick)} y2={yScale(tick)} className="plot-grid-line" />
              <text x={margin.left - 10} y={yScale(tick) + 4} textAnchor="end" className="plot-axis-tick">{Number(tick.toFixed(1)).toString()}</text>
            </g>
          ))}
          <line x1={margin.left} x2={margin.left + plotWidth} y1={margin.top + plotHeight} y2={margin.top + plotHeight} className="plot-axis-line" />
          <line x1={margin.left} x2={margin.left} y1={margin.top} y2={margin.top + plotHeight} className="plot-axis-line" />
          <text x={margin.left + plotWidth / 2} y={margin.top + plotHeight + 46} textAnchor="middle" className="plot-axis-label">X (m)</text>
          <text x={18} y={margin.top + plotHeight / 2} transform={`rotate(-90 18 ${margin.top + plotHeight / 2})`} textAnchor="middle" className="plot-axis-label">Y (m)</text>

          {contourSegments.map((segment, index) => {
            const level = finite(segment.level)
            const color = colorByLevel.get(level) ?? '#334155'
            return (
              <line
                key={`seg-${index}`}
                x1={xScale(finite(segment.x1))}
                y1={yScale(finite(segment.y1))}
                x2={xScale(finite(segment.x2))}
                y2={yScale(finite(segment.y2))}
                stroke={color}
                strokeWidth="2"
                strokeLinecap="round"
              />
            )
          })}

          {systems.map((system, index) => (
            <g key={`sys-${index}`}>
              <rect
                x={xScale(finite(system.source_x_m)) - 5}
                y={yScale(finite(system.source_y_m)) - 5}
                width="10"
                height="10"
                fill="#0f172a"
              />
              <text x={xScale(finite(system.source_x_m)) + 8} y={yScale(finite(system.source_y_m)) - 8} className="plot-axis-tick">
                {system.system_name ?? ''}
              </text>
            </g>
          ))}

          {populationPoints.map((point, index) => (
            <circle
              key={`pop-${index}`}
              cx={xScale(finite(point.x_m))}
              cy={yScale(finite(point.y_m))}
              r="5"
              fill="#1d4ed8"
              stroke="#f8fafc"
              strokeWidth="1.2"
            />
          ))}

          {peak?.location ? (
            <g>
              <path
                d={`M ${xScale(finite(peak.location.xM))} ${yScale(finite(peak.location.yM)) - 9} l 3 6 6 1 -4.5 4.5 1 6.5 -6 -3 -6 3 1 -6.5 -4.5 -4.5 6 -1 z`}
                fill="#facc15"
                stroke="#78350f"
                strokeWidth="0.8"
              />
            </g>
          ) : null}
        </svg>
      </div>
      <div className="jet-fire-heat-key" aria-label="Risk contour level key">
        {levels.map((level) => (
          <span key={level}>
            <i style={{ background: colorByLevel.get(level) }} />
            {formatLevel(level)}
          </span>
        ))}
        <span><i style={{ background: '#0f172a' }} />equipment / source</span>
        <span><i style={{ background: '#1d4ed8' }} />population point</span>
        {peak?.location ? <span><i style={{ background: '#facc15' }} />peak individual risk</span> : null}
      </div>
      <p className="jet-fire-view-note">
        {contourSegments.length
          ? `Plan view, 1:1 metres. Individual-risk contours from the engineering XY grid (${xGridM?.length ?? 0}x${yGridM?.length ?? 0} points). Maximum individual risk ${finite(riskGrid.max_individual_risk_per_year).toExponential(2)}/yr${peak ? ` at (${finite(peak.location?.xM).toFixed(1)}, ${finite(peak.location?.yM).toFixed(1)}) m` : ''}. Screening-level, not a georeferenced map -- no basemap or plot-plan calibration.`
          : 'No contour segments are stored on this result -- the maximum individual risk did not reach the lowest configured contour level anywhere on the grid.'}
      </p>
    </section>
  )
}
