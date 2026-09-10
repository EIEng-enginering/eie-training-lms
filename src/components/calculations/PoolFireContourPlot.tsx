import { useMemo } from 'react'

type Point = [number, number]

type Contour = {
  level_kW_m2?: number
  label?: string
  contour_status?: string
  polyline_xy_m?: Point[]
  key_note?: string
}

type Receptor = {
  receptor_id?: string
  label?: string
  x_m?: number
  y_m?: number
  z_m?: number
  status?: string
}

type PlotPayload = {
  contour_height_m?: number
  pool?: { polygon_xy_m?: Point[]; diameter_used_m?: number; radiation_geometry?: string }
  flame?: {
    axis?: number[][]
    elevation_outline_xz?: Point[]
    length_m?: number
    tilt_from_vertical_deg?: number
    base_radius_m?: number
    top_centre_m?: number[]
    radiation_geometry?: string
  }
  receptors?: Receptor[]
  contours?: Contour[]
  wind?: { speed_m_s?: number }
}

const FILLS = [
  'rgba(220, 38, 38, 0.50)',
  'rgba(249, 115, 22, 0.40)',
  'rgba(250, 204, 21, 0.32)',
  'rgba(59, 130, 246, 0.24)',
  'rgba(148, 163, 184, 0.28)',
]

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

function zoneColor(indexFromHigh: number) {
  return FILLS[Math.min(indexFromHigh, FILLS.length - 1)]
}

export function PoolFirePlanPlot({ plot }: { plot: PlotPayload }) {
  const contours = [...(plot.contours ?? [])].sort((a, b) => finite(a.level_kW_m2) - finite(b.level_kW_m2))
  const pool = plot.pool?.polygon_xy_m ?? []
  const receptors = plot.receptors ?? []
  const top = plot.flame?.top_centre_m
  const radius = finite(plot.flame?.base_radius_m, finite(plot.pool?.diameter_used_m, 0) / 2)

  const view = useMemo(() => {
    const xs = [0, ...(top ? [top[0]] : []), ...pool.map((pt) => pt[0])]
    const ys = [0, ...pool.map((pt) => pt[1])]
    contours.forEach((contour) => (contour.polyline_xy_m ?? []).forEach((pt) => {
      xs.push(pt[0])
      ys.push(pt[1])
    }))
    receptors.forEach((item) => {
      xs.push(finite(item.x_m))
      ys.push(finite(item.y_m))
    })
    let xMin = Math.min(...xs, -radius)
    let xMax = Math.max(...xs, radius, 12)
    let yMin = Math.min(...ys, -radius)
    let yMax = Math.max(...ys, radius)
    const span = Math.max(xMax - xMin, yMax - yMin, 16)
    const pad = Math.max(2, span * 0.08)
    xMin -= pad
    xMax += pad
    const half = Math.max(Math.abs(yMin), Math.abs(yMax), 4) + pad
    yMin = -half
    yMax = half
    const xRange = xMax - xMin
    const yRange = yMax - yMin
    const square = Math.max(xRange, yRange)
    const xMid = 0.5 * (xMin + xMax)
    const yMid = 0
    return { xMin: xMid - square / 2, xMax: xMid + square / 2, yMin: yMid - square / 2, yMax: yMid + square / 2 }
  }, [contours, pool, radius, receptors, top])

  const width = 1000
  const margin = { top: 32, right: 28, bottom: 78, left: 88 }
  const plotWidth = width - margin.left - margin.right
  const plotHeight = plotWidth
  const height = margin.top + plotHeight + margin.bottom
  const xRange = Math.max(view.xMax - view.xMin, 1)
  const yRange = Math.max(view.yMax - view.yMin, 1)
  const xScale = (value: number) => margin.left + ((value - view.xMin) / xRange) * plotWidth
  const yScale = (value: number) => margin.top + plotHeight - ((value - view.yMin) / yRange) * plotHeight
  const xTicks = ticksFor(view.xMin, view.xMax)
  const yTicks = ticksFor(view.yMin, view.yMax)

  function pathOf(points: Point[]) {
    return points.map((pt) => `${xScale(pt[0])},${yScale(pt[1])}`).join(' ')
  }

  const windY = margin.top + 18
  const windX = margin.left + 36

  return (
    <section className="jet-fire-plot-panel">
      <div className="engineering-plot-shell">
        <svg className="engineering-plot" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Pool fire plan radiation plot">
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
          <text x={margin.left + plotWidth / 2} y={margin.top + plotHeight + 46} textAnchor="middle" className="plot-axis-label">Downwind x (m)</text>
          <text x={18} y={margin.top + plotHeight / 2} transform={`rotate(-90 18 ${margin.top + plotHeight / 2})`} textAnchor="middle" className="plot-axis-label">Crosswind y (m)</text>
          {contours.map((contour, index) => {
            const points = contour.polyline_xy_m ?? []
            if (points.length < 3) return null
            return <polygon key={`zone-${contour.level_kW_m2}-${index}`} points={pathOf(points)} fill={zoneColor(contours.length - 1 - index)} stroke="none" />
          })}
          {pool.length > 2 ? <polygon points={pathOf(pool)} fill="rgba(15, 23, 42, 0.18)" stroke="#111827" strokeWidth="1.6" /> : null}
          {top && radius > 0 ? (
            <circle cx={xScale(top[0])} cy={yScale(top[1])} r={Math.max((radius / xRange) * plotWidth, 1)} fill="none" stroke="#9a3412" strokeDasharray="5 4" />
          ) : null}
          <line x1={xScale(0)} x2={xScale(finite(top?.[0]))} y1={yScale(0)} y2={yScale(0)} stroke="#9a3412" strokeWidth="1.4" />
          {receptors.map((item, index) => (
            <circle key={item.receptor_id ?? index} cx={xScale(finite(item.x_m))} cy={yScale(finite(item.y_m))} r="4.5" fill={item.status === 'ENGULFED' ? '#991b1b' : '#1d4ed8'} />
          ))}
          <g>
            <line x1={windX} x2={windX + 54} y1={windY} y2={windY} stroke="#0f172a" strokeWidth="1.6" />
            <polygon points={`${windX + 54},${windY} ${windX + 44},${windY - 5} ${windX + 44},${windY + 5}`} fill="#0f172a" />
            <text x={windX} y={windY - 8} className="plot-axis-tick">Wind {finite(plot.wind?.speed_m_s)} m/s</text>
          </g>
        </svg>
      </div>
      <div className="jet-fire-heat-key" aria-label="Radiation zone key">
        {contours.map((contour, index) => (
          <span key={`key-${contour.level_kW_m2}-${index}`}>
            <i style={{ background: zoneColor(contours.length - 1 - index) }} />
            {finite(contour.level_kW_m2)} kW/m2
            {contour.contour_status && contour.contour_status !== 'closed' ? ` (${contour.key_note || contour.contour_status})` : ''}
          </span>
        ))}
        <span><i style={{ background: '#111827' }} />pool</span>
        <span><i style={{ background: '#1d4ed8' }} />receptor</span>
      </div>
      <p className="jet-fire-view-note">{contours.length ? "Plan, 1:1 metres. Pool around the origin, downwind to the right. Nested zones use the same incident-flux function as the receptors. Not CFD. No labels are drawn on the contours." : "Plan, 1:1 metres. Radiation contours are not stored on this result. Run the model again."}</p>
    </section>
  )
}

export function PoolFireElevationPlot({ plot }: { plot: PlotPayload }) {
  const outline = plot.flame?.elevation_outline_xz ?? []
  const axis = plot.flame?.axis ?? []
  const receptors = plot.receptors ?? []
  const heightLine = finite(plot.contour_height_m, 1.5)
  const xs = [0, ...outline.map((pt) => pt[0]), ...axis.map((pt) => pt[0])]
  const zs = [0, ...outline.map((pt) => pt[1]), ...axis.map((pt) => pt[2] ?? 0)]
  receptors.forEach((item) => {
    xs.push(finite(item.x_m))
    zs.push(finite(item.z_m))
  })
  let xMin = Math.min(...xs, -4) - 3
  let xMax = Math.max(...xs, 12) + 6
  let zMax = Math.max(...zs, heightLine, 6) + 2
  const span = Math.max(xMax - xMin, zMax, 12)
  const pad = Math.max(2, span * 0.06)
  xMin -= pad
  xMax += pad
  const zMin = 0
  zMax += pad
  const xRange = xMax - xMin
  const zRange = zMax - zMin
  const width = 1000
  const margin = { top: 32, right: 28, bottom: 78, left: 88 }
  const plotWidth = width - margin.left - margin.right
  const plotHeight = plotWidth * (zRange / xRange)
  const height = margin.top + plotHeight + margin.bottom
  const xScale = (value: number) => margin.left + ((value - xMin) / xRange) * plotWidth
  const zScale = (value: number) => margin.top + plotHeight - ((value - zMin) / zRange) * plotHeight
  const xTicks = ticksFor(xMin, xMax)
  const zTicks = ticksFor(zMin, zMax)
  const outlinePath = outline.map((pt) => `${xScale(pt[0])},${zScale(pt[1])}`).join(' ')
  const axisPath = axis.map((pt) => `${xScale(pt[0])},${zScale(pt[2] ?? 0)}`).join(' ')

  return (
    <section className="jet-fire-plot-panel">
      <div className="engineering-plot-shell">
        <svg className="engineering-plot" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Pool fire elevation plot">
          <rect width={width} height={height} fill="#f8fafc" rx="18" />
          {xTicks.map((tick) => (
            <g key={`x-${tick}`}>
              <line x1={xScale(tick)} x2={xScale(tick)} y1={margin.top} y2={margin.top + plotHeight} className="plot-grid-line" />
              <text x={xScale(tick)} y={margin.top + plotHeight + 22} textAnchor="middle" className="plot-axis-tick">{Number(tick.toFixed(1)).toString()}</text>
            </g>
          ))}
          {zTicks.map((tick) => (
            <g key={`z-${tick}`}>
              <line x1={margin.left} x2={margin.left + plotWidth} y1={zScale(tick)} y2={zScale(tick)} className="plot-grid-line" />
              <text x={margin.left - 10} y={zScale(tick) + 4} textAnchor="end" className="plot-axis-tick">{Number(tick.toFixed(1)).toString()}</text>
            </g>
          ))}
          <line x1={margin.left} x2={margin.left + plotWidth} y1={zScale(0)} y2={zScale(0)} className="plot-axis-line" />
          <line x1={margin.left} x2={margin.left} y1={margin.top} y2={margin.top + plotHeight} className="plot-axis-line" />
          <text x={margin.left + plotWidth / 2} y={margin.top + plotHeight + 46} textAnchor="middle" className="plot-axis-label">Downwind x (m)</text>
          <text x={18} y={margin.top + plotHeight / 2} transform={`rotate(-90 18 ${margin.top + plotHeight / 2})`} textAnchor="middle" className="plot-axis-label">Height above pool surface (m)</text>
          {outline.length > 2 ? <polygon points={outlinePath} fill="rgba(249, 115, 22, 0.28)" stroke="#c2410c" strokeWidth="1.4" /> : null}
          {axis.length > 1 ? <polyline points={axisPath} fill="none" stroke="#111827" strokeWidth="1.6" /> : null}
          <line x1={xScale(xMin)} x2={xScale(xMax)} y1={zScale(heightLine)} y2={zScale(heightLine)} stroke="#1d4ed8" strokeDasharray="6 4" />
          {receptors.map((item, index) => (
            <circle key={item.receptor_id ?? index} cx={xScale(finite(item.x_m))} cy={zScale(finite(item.z_m))} r="4.5" fill={item.status === 'ENGULFED' ? '#991b1b' : '#1d4ed8'} />
          ))}
        </svg>
      </div>
      <div className="jet-fire-heat-key" aria-label="Elevation key">
        <span><i style={{ background: '#f97316' }} />idealised flame, y = 0</span>
        <span><i style={{ background: '#111827' }} />flame axis</span>
        <span><i style={{ background: '#1d4ed8' }} />receptor / contour height</span>
      </div>
      <p className="jet-fire-view-note">{outline.length ? `Elevation, 1:1 metres. Pool surface at z = 0. Flame axis length ${finite(plot.flame?.length_m).toFixed(2)} m, tilt ${finite(plot.flame?.tilt_from_vertical_deg).toFixed(1)} deg from vertical. Not CFD. Scale uses the data span so the flame and receptor stay on the drawing.` : "Elevation, 1:1 metres. Flame geometry is not stored on this result. Run the model again."}</p>
    </section>
  )
}
