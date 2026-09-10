import { useMemo } from 'react'

type Receptor = {
  name?: string
  x_m?: number
  y_m?: number
  z_m?: number
}

type Point = { x_m?: number; y_m?: number; z_m?: number }

type Contour = {
  visibility_m?: number
  label?: string
  polygons?: Point[][]
}

type PlotPayload = {
  location_type?: string
  wander_note?: string
  breathing_height_m?: number
  plan?: {
    z_slice_m?: number
    slice_reason?: string
    contours?: Contour[]
    could_reach?: Point[][]
    centreline?: Point[]
    extent_m?: { x_min?: number; x_max?: number; y_min?: number; y_max?: number }
  }
  elevation?: {
    contours?: Contour[]
    could_reach?: Point[][]
    centreline?: Point[]
    release_height_m?: number
    deck_line?: boolean
  }
}

const ZONES = [
  { visibility_m: 10, fill: 'rgba(250, 204, 21, 0.34)', stroke: '#ca8a04' },
  { visibility_m: 5, fill: 'rgba(249, 115, 22, 0.46)', stroke: '#c2410c' },
  { visibility_m: 3, fill: 'rgba(220, 38, 38, 0.58)', stroke: '#991b1b' },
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

function polygonsOf(contours: Contour[] | undefined, visibility: number) {
  return (contours ?? []).find((item) => Number(item.visibility_m) === visibility)?.polygons ?? []
}

function collectPoints(polygons: Point[][], axis: 'y' | 'z') {
  const points: Array<{ x: number; y: number }> = []
  polygons.forEach((polygon) => {
    polygon.forEach((point) => {
      points.push({ x: finite(point.x_m), y: finite(axis === 'y' ? point.y_m : point.z_m) })
    })
  })
  return points
}

export function SmokeVisibilityKey({ offshore = false }: { offshore?: boolean }) {
  return (
    <div className="jet-fire-heat-key" aria-label="Visibility key">
      <span><i style={{ background: '#facc15' }} />10 m</span>
      <span><i style={{ background: '#f97316' }} />5 m</span>
      <span><i style={{ background: '#dc2626' }} />3 m</span>
      <span><i className="is-could-reach" />could reach</span>
      {offshore ? <span><i style={{ background: '#64748b' }} />deck</span> : null}
    </div>
  )
}

function SmokeSlicePlot({
  title,
  axisLabel,
  axis,
  contours,
  couldReach,
  centreline,
  release,
  receptors,
  offshore,
  note,
  emptyNote,
}: {
  title: string
  axisLabel: string
  axis: 'y' | 'z'
  contours: Contour[]
  couldReach: Point[][]
  centreline: Point[]
  release: { x: number; y: number }
  receptors: Receptor[]
  offshore: boolean
  note: string
  emptyNote: string
}) {
  const view = useMemo(() => {
    const outer = collectPoints([...polygonsOf(contours, 10), ...couldReach], axis)
    const xs = [0, release.x, ...outer.map((point) => point.x)]
    const ys = [release.y, axis === 'z' ? 0 : 0, ...outer.map((point) => point.y)]
    let xMin = Math.min(...xs)
    let xMax = Math.max(...xs)
    let yMin = Math.min(...ys)
    let yMax = Math.max(...ys)
    if (!outer.length) {
      xMin = -4
      xMax = Math.max(36, release.x + 8)
      yMin = axis === 'z' ? 0 : -10
      yMax = axis === 'z' ? Math.max(16, release.y + 8) : 10
    }
    const span = Math.max(xMax - xMin, yMax - yMin, 8)
    const pad = Math.max(2, span * 0.08)
    xMin = Math.min(xMin, 0) - pad
    xMax = Math.max(xMax, 0) + pad
    if (axis === 'y') {
      const half = Math.max(Math.abs(yMin), Math.abs(yMax), 1) + pad
      yMin = -half
      yMax = half
    } else {
      yMin = 0
      yMax = Math.max(yMax, release.y, 0) + pad
    }
    return { xMin, xMax, yMin, yMax, hasContour: outer.length > 0 }
  }, [axis, contours, couldReach, release.x, release.y])

  const width = 1000
  const margin = { top: 32, right: 28, bottom: 78, left: 88 }
  const innerWidth = width - margin.left - margin.right
  const xRange = Math.max(view.xMax - view.xMin, 1)
  const yRange = Math.max(view.yMax - view.yMin, 1)
  const plotWidth = innerWidth
  const plotHeight = innerWidth * (yRange / xRange)
  const height = margin.top + plotHeight + margin.bottom
  const plotLeft = margin.left
  const plotTop = margin.top
  const plotBottom = plotTop + plotHeight
  const xScale = (value: number) => plotLeft + ((value - view.xMin) / xRange) * plotWidth
  const yScale = (value: number) => plotBottom - ((value - view.yMin) / yRange) * plotHeight
  const xTicks = ticksFor(view.xMin, view.xMax)
  const yTicks = ticksFor(view.yMin, view.yMax)
  const clipId = `smoke-clip-${axis}`

  function pathOf(points: Point[]) {
    if (points.length < 2) return ''
    return points
      .map((point) => `${xScale(finite(point.x_m))},${yScale(finite(axis === 'y' ? point.y_m : point.z_m))}`)
      .join(' ')
  }

  return (
    <section className="jet-fire-plot-panel">
      <div className="engineering-plot-shell">
        <svg className="engineering-plot" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={title}>
          <defs>
            <clipPath id={clipId}>
              <rect x={plotLeft} y={plotTop} width={plotWidth} height={plotHeight} />
            </clipPath>
          </defs>
          <rect width={width} height={height} fill="#f8fafc" rx="18" />
          {xTicks.map((tick) => (
            <g key={`x-${tick}`}>
              <line x1={xScale(tick)} x2={xScale(tick)} y1={plotTop} y2={plotBottom} className="plot-grid-line" />
              <text x={xScale(tick)} y={plotBottom + 22} textAnchor="middle" className="plot-axis-tick">{Number(tick.toFixed(1)).toString()}</text>
            </g>
          ))}
          {yTicks.map((tick) => (
            <g key={`y-${tick}`}>
              <line x1={plotLeft} x2={plotLeft + plotWidth} y1={yScale(tick)} y2={yScale(tick)} className="plot-grid-line" />
              <text x={plotLeft - 10} y={yScale(tick) + 4} textAnchor="end" className="plot-axis-tick">{Number(tick.toFixed(1)).toString()}</text>
            </g>
          ))}
          <line x1={plotLeft} x2={plotLeft + plotWidth} y1={plotBottom} y2={plotBottom} className="plot-axis-line" />
          <line x1={plotLeft} x2={plotLeft} y1={plotTop} y2={plotBottom} className="plot-axis-line" />
          <text x={plotLeft + plotWidth / 2} y={plotBottom + 46} textAnchor="middle" className="plot-axis-label">Downwind x (m)</text>
          <text
            x={18}
            y={plotTop + plotHeight / 2}
            transform={`rotate(-90 18 ${plotTop + plotHeight / 2})`}
            textAnchor="middle"
            className="plot-axis-label"
          >
            {axisLabel}
          </text>
          <g clipPath={`url(#${clipId})`}>
            {ZONES.map((zone) => polygonsOf(contours, zone.visibility_m).map((polygon, index) => (
              <polygon
                key={`${zone.visibility_m}-${index}`}
                points={pathOf(polygon)}
                fill={zone.fill}
                stroke={zone.stroke}
                strokeWidth="1.2"
              />
            )))}
            {couldReach.map((polygon, index) => (
              <polygon
                key={`reach-${index}`}
                points={pathOf(polygon)}
                fill="none"
                stroke="#334155"
                strokeWidth="1.7"
                strokeDasharray="7 5"
              />
            ))}
            {centreline.length > 1 ? (
              <polyline
                points={centreline.map((point) => `${xScale(finite(point.x_m))},${yScale(finite(axis === 'y' ? point.y_m ?? 0 : point.z_m))}`).join(' ')}
                fill="none"
                stroke="#334155"
                strokeWidth="1.4"
              />
            ) : null}
            {axis === 'z' && offshore ? (
              <line
                x1={xScale(view.xMin)}
                x2={xScale(view.xMax)}
                y1={yScale(release.y)}
                y2={yScale(release.y)}
                stroke="#64748b"
                strokeWidth="1.6"
                strokeDasharray="8 4"
              />
            ) : null}
            <circle cx={xScale(release.x)} cy={yScale(release.y)} r="5.5" fill="#111827" />
            {receptors.map((item, index) => {
              const xValue = finite(item.x_m)
              const yValue = finite(axis === 'y' ? item.y_m : item.z_m)
              if (xValue < view.xMin || xValue > view.xMax || yValue < view.yMin || yValue > view.yMax) return null
              return <circle key={`${item.name ?? 'r'}-${index}`} cx={xScale(xValue)} cy={yScale(yValue)} r="4" fill="#1d4ed8" />
            })}
          </g>
        </svg>
      </div>
      <SmokeVisibilityKey offshore={offshore && axis === 'z'} />
      <p className="jet-fire-view-note">{view.hasContour ? note : emptyNote}</p>
    </section>
  )
}

export function SmokePlanElevationPlots({
  plot,
  receptors,
  locationType,
}: {
  plot: PlotPayload
  receptors: Receptor[]
  fireType?: string
  locationType?: string
}) {
  const offshore = (locationType || plot.location_type) === 'offshore'
  const releaseHeight = finite(plot.elevation?.release_height_m)
  const wander = plot.wander_note || 'Screening wind-wander: dashed line is the 10 m contour offset by 0.25 of local plume width. Not a validated uncertainty model.'
  const planContours = plot.plan?.contours ?? []
  const elevContours = plot.elevation?.contours ?? []

  const missingGeometry = !planContours.length && !elevContours.length

  return (
    <div className="stack">
      <SmokeSlicePlot
        title="Smoke plan screening plot"
        axisLabel="Crosswind y (m)"
        axis="y"
        contours={planContours}
        couldReach={plot.plan?.could_reach ?? []}
        centreline={plot.plan?.centreline ?? []}
        release={{ x: 0, y: 0 }}
        receptors={receptors}
        offshore={offshore}
        note={`Plan, 1:1 metres. Source at zero, downwind to the right. Filled zones are visibility at ${finite(plot.plan?.z_slice_m, 2).toFixed(0)} m breathing height. ${plot.plan?.slice_reason ?? ''} ${wander}`}
        emptyNote={missingGeometry ? "Plan, 1:1 metres. Visibility geometry is not stored on this result. Run the model again." : `Plan, 1:1 metres. No 10 m visibility contour reaches 2 m breathing height under this screen. The plume may be aloft; see elevation. ${wander}`}
      />
      <SmokeSlicePlot
        title="Smoke elevation screening plot"
        axisLabel="Height z (m)"
        axis="z"
        contours={elevContours}
        couldReach={plot.elevation?.could_reach ?? []}
        centreline={plot.elevation?.centreline ?? []}
        release={{ x: 0, y: releaseHeight }}
        receptors={receptors}
        offshore={offshore}
        note={`Elevation, 1:1 metres. Side slice through the plume centreline. Nested 10 / 5 / 3 m visibility envelopes.${offshore ? ' Dashed deck line is at the release height. No platform model.' : ''} ${wander}`}
        emptyNote={missingGeometry ? "Elevation, 1:1 metres. Visibility geometry is not stored on this result. Run the model again." : `Elevation, 1:1 metres. No 10 m visibility envelope was found on the centreline slice for this screen. ${wander}`}
      />
    </div>
  )
}
