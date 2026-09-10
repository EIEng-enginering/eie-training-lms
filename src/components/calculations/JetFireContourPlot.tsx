import { useMemo } from 'react'
import type { MouseEvent as ReactMouseEvent, RefObject } from 'react'

export type ContourHoverPoint = {
  x: number
  y: number
  z: number
  radiation_kw_m2: number | null
  threshold_band: string | null
  distance_to_source_m: number | null
  near_field: boolean
}

type DisplayScale = 'linear' | 'log10'

export type ThresholdEntry = {
  value_kw_m2: number
  label: string
  severity: string
  color: string
  description?: string
  plain_label?: string
  featured?: boolean
}

type ContourSegment = { x1_m: number; y1_m: number; x2_m: number; y2_m: number }

type ContourLine = {
  threshold_kw_m2: number
  label: string
  severity: string
  color: string
  segments: ContourSegment[]
  contour_available?: boolean
  touches_extent?: boolean
  plain_label?: string
  featured?: boolean
}

type SliceView = {
  id: string
  label: string
  plane: string
  fixed_z_m?: number
  fixed_y_m?: number
  x_values_m: number[]
  y_values_m?: number[]
  z_values_m?: number[]
  flux_grid_kw_m2: number[][]
  contour_lines: ContourLine[]
  contour_bands?: Array<Record<string, unknown>>
  receptors?: Array<Record<string, unknown>>
  receptors_projected?: Array<Record<string, unknown>>
  near_field_region?: Record<string, unknown>
  extent: Record<string, number>
  warnings?: string[]
}

function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function asNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function numberArray(value: unknown) {
  return asArray(value).map((item) => Number(item)).filter((item) => Number.isFinite(item))
}

function formatMetricValue(value: number, maximumFractionDigits = 3) {
  return Number.isInteger(value)
    ? value.toLocaleString()
    : value.toLocaleString(undefined, { maximumFractionDigits })
}

function bandDescriptor(valueKwM2: number) {
  if (valueKwM2 >= 37.5) {
    return { label: '>=37.5 kW/m²', severity: 'critical', color: '#7f1d1d', order: 5 }
  }
  if (valueKwM2 >= 12.5) {
    return { label: '12.5-37.5 kW/m²', severity: 'severe', color: '#b91c1c', order: 4 }
  }
  if (valueKwM2 >= 10.0) {
    return { label: '10-12.5 kW/m²', severity: 'high', color: '#ea580c', order: 3 }
  }
  if (valueKwM2 >= 5.0) {
    return { label: '5-10 kW/m²', severity: 'medium', color: '#f59e0b', order: 2 }
  }
  if (valueKwM2 >= 2.0) {
    return { label: '2-5 kW/m²', severity: 'low', color: '#eab308', order: 1 }
  }
  return { label: '<2 kW/m²', severity: 'background', color: '#dbeafe', order: 0 }
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value))
}

function hexToRgba(hex: string, alpha: number) {
  const normalised = hex.replace('#', '')
  const expanded = normalised.length === 3
    ? normalised.split('').map((char) => `${char}${char}`).join('')
    : normalised
  const numeric = Number.parseInt(expanded, 16)
  const red = (numeric >> 16) & 255
  const green = (numeric >> 8) & 255
  const blue = numeric & 255
  return `rgba(${red}, ${green}, ${blue}, ${clamp(alpha, 0, 1)})`
}

function axisValuesForSlice(activeSlice: SliceView, axisKey: 'plan' | 'elevation') {
  return axisKey === 'plan' ? numberArray(activeSlice.y_values_m) : numberArray(activeSlice.z_values_m)
}

function sliceReceptorRows(activeSlice: SliceView, axisKey: 'plan' | 'elevation') {
  return axisKey === 'plan'
    ? asArray<Record<string, unknown>>(activeSlice.receptors)
    : asArray<Record<string, unknown>>(activeSlice.receptors_projected)
}

function nearestIndex(values: number[], target: number) {
  if (!values.length) {
    return -1
  }
  let bestIndex = 0
  let bestDistance = Number.POSITIVE_INFINITY
  values.forEach((value, index) => {
    const distance = Math.abs(value - target)
    if (distance < bestDistance) {
      bestDistance = distance
      bestIndex = index
    }
  })
  return bestIndex
}

function sampleSliceFlux(activeSlice: SliceView, axisKey: 'plan' | 'elevation', xValue: number, axisValue: number) {
  const xValues = numberArray(activeSlice.x_values_m)
  const yValues = axisValuesForSlice(activeSlice, axisKey)
  if (!xValues.length || !yValues.length || !activeSlice.flux_grid_kw_m2.length) {
    return null
  }
  const xIndex = nearestIndex(xValues, xValue)
  const yIndex = nearestIndex(yValues, axisValue)
  if (xIndex < 0 || yIndex < 0) {
    return null
  }
  const row = activeSlice.flux_grid_kw_m2[yIndex]
  const value = row ? Number(row[xIndex]) : Number.NaN
  return Number.isFinite(value) ? value : null
}

function pointDistanceToSource(
  activeSlice: SliceView,
  axisKey: 'plan' | 'elevation',
  flameGeometry: Record<string, unknown>,
  xValue: number,
  axisValue: number,
) {
  const sourcePoint = asRecord(flameGeometry.source_point)
  if (!sourcePoint) {
    return null
  }
  const dx = xValue - Number(sourcePoint.x_m ?? 0)
  if (axisKey === 'plan') {
    const dy = axisValue - Number(sourcePoint.y_m ?? 0)
    const dz = Number(activeSlice.fixed_z_m ?? 0) - Number(sourcePoint.z_m ?? 0)
    return Math.sqrt(dx * dx + dy * dy + dz * dz)
  }
  const dy = Number(activeSlice.fixed_y_m ?? 0) - Number(sourcePoint.y_m ?? 0)
  const dz = axisValue - Number(sourcePoint.z_m ?? 0)
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

function pointInsideNearField(activeSlice: SliceView, axisKey: 'plan' | 'elevation', xValue: number, axisValue: number) {
  const nearField = asRecord(activeSlice.near_field_region)
  const radius = asNumber(nearField?.radius_m)
  if (!nearField || radius === null) {
    return false
  }
  const centerX = Number(nearField.center_x_m ?? 0)
  const centerAxis = Number(axisKey === 'plan' ? nearField.center_y_m ?? 0 : nearField.center_z_m ?? 0)
  return Math.sqrt((xValue - centerX) ** 2 + (axisValue - centerAxis) ** 2) <= radius
}

function polygonPath(points: Array<Record<string, unknown>>, axisKey: 'plan' | 'elevation', xScale: (value: number) => number, yScale: (value: number) => number) {
  if (!points.length) {
    return ''
  }
  return (
    points
      .map((point, index) => {
        const xValue = Number(point.x_m ?? 0)
        const yValue = Number(axisKey === 'plan' ? point.y_m ?? 0 : point.z_m ?? 0)
        return `${index === 0 ? 'M' : 'L'} ${xScale(xValue)} ${yScale(yValue)}`
      })
      .join(' ') + ' Z'
  )
}

function heatFillColor(valueKwM2: number, _scale: DisplayScale) {
  if (valueKwM2 >= 37.5) {
    return 'rgba(127, 29, 29, 0.58)'
  }
  if (valueKwM2 >= 12.5) {
    return 'rgba(185, 28, 28, 0.40)'
  }
  if (valueKwM2 >= 5) {
    return 'rgba(217, 119, 6, 0.34)'
  }
  return 'rgba(248, 250, 252, 0)'
}

export function HeatLevelKey() {
  return (
    <div className="jet-fire-heat-key" aria-label="Heat level key">
      <span><i className="is-injury" /> Injury 5</span>
      <span><i className="is-escalation" /> Escalation 12.5</span>
      <span><i className="is-equipment" /> Equipment 37.5</span>
      <span><i className="is-flame" /> Flame</span>
      <span className="jet-fire-heat-key-unit">kW/m2</span>
    </div>
  )
}

function pointOnAxis(point: Record<string, unknown> | null, axisKey: 'plan' | 'elevation') {
  if (!point) {
    return null
  }
  const xValue = Number(point.x_m)
  const axisValue = Number(axisKey === 'plan' ? point.y_m : point.z_m)
  if (!Number.isFinite(xValue) || !Number.isFinite(axisValue)) {
    return null
  }
  return { x: xValue, y: axisValue }
}

function niceStep(span: number, target = 6) {
  const rough = Math.max(span, 1e-6) / target
  const power = 10 ** Math.floor(Math.log10(rough))
  const error = rough / power
  if (error >= 7.5) return 10 * power
  if (error >= 3.5) return 5 * power
  if (error >= 1.5) return 2 * power
  return power
}

function niceTicks(min: number, max: number, target = 6) {
  const step = niceStep(max - min, target)
  const start = Math.ceil((min - step * 1e-6) / step) * step
  const ticks: number[] = []
  for (let value = start; value <= max + step * 1e-6 && ticks.length < 12; value += step) {
    const snapped = Math.abs(value) < step * 1e-6 ? 0 : Number(value.toFixed(6))
    ticks.push(snapped)
  }
  if (min <= 0 && max >= 0 && !ticks.some((tick) => Math.abs(tick) < 1e-6)) {
    ticks.push(0)
    ticks.sort((left, right) => left - right)
  }
  return ticks
}

function formatAxisTick(value: number) {
  const abs = Math.abs(value)
  if (abs >= 100 || Number.isInteger(value)) return value.toFixed(0)
  return Number(value.toFixed(1)).toString()
}

function meetingViewWindow(
  axisKey: 'plan' | 'elevation',
  activeSlice: SliceView,
  flameGeometry: Record<string, unknown>,
  xValues: number[],
  axisValues: number[],
) {
  const xs: number[] = [0]
  const ys: number[] = [0]
  const push = (xValue: number, axisValue: number) => {
    if (Number.isFinite(xValue) && Number.isFinite(axisValue)) {
      xs.push(xValue)
      ys.push(axisValue)
    }
  }
  asArray<Record<string, unknown>>(flameGeometry[axisKey === 'plan' ? 'plan_polygon' : 'elevation_polygon']).forEach((point) => {
    const mapped = pointOnAxis(point, axisKey)
    if (mapped) {
      push(mapped.x, mapped.y)
    }
  })
  ;[asRecord(flameGeometry.release_point), asRecord(flameGeometry.flame_root), asRecord(flameGeometry.flame_tip)].forEach((point) => {
    const mapped = pointOnAxis(point, axisKey)
    if (mapped) {
      push(mapped.x, mapped.y)
    }
  })
  const step = Math.max(1, Math.floor(Math.min(xValues.length, axisValues.length) / 80))
  for (let rowIndex = 0; rowIndex < axisValues.length; rowIndex += step) {
    const row = activeSlice.flux_grid_kw_m2[rowIndex]
    if (!row) {
      continue
    }
    for (let columnIndex = 0; columnIndex < xValues.length; columnIndex += step) {
      if (Number(row[columnIndex] ?? 0) >= 5) {
        push(xValues[columnIndex], axisValues[rowIndex])
      }
    }
  }
  if (!xs.length) {
    xs.push(0, 12)
    ys.push(axisKey === 'elevation' ? 0 : -6, axisKey === 'elevation' ? 8 : 6)
  }
  let xMin = Math.min(...xs)
  let xMax = Math.max(...xs)
  let axisMin = Math.min(...ys)
  let axisMax = Math.max(...ys)
  const span = Math.max(xMax - xMin, axisMax - axisMin, 4)
  const pad = Math.max(1.5, span * 0.12)
  xMin -= pad
  xMax += pad
  axisMin -= pad
  axisMax += pad
  if (axisKey === 'elevation' && axisMin > 0 && axisMin < pad * 2) {
    axisMin = 0
  }
  if (xMax - xMin < 1) {
    xMax = xMin + 1
  }
  if (axisMax - axisMin < 1) {
    axisMax = axisMin + 1
  }
  return { xMin, xMax, axisMin, axisMax }
}

export function downloadSvgFigure(svgElement: SVGSVGElement, filename: string) {
  const serializer = new XMLSerializer()
  const source = serializer.serializeToString(svgElement)
  const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' })
  const url = window.URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${filename}.svg`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.URL.revokeObjectURL(url)
}

export function EngineeringContourPlot({
  title,
  axisKey,
  activeSlice,
  flameGeometry,
  selectedThreshold,
  selectedReceptorLabel,
  showFilledContours,
  showContourLines: _showContourLines,
  showReceptors,
  showFlameEnvelope,
  showNearField: _showNearField,
  showGrid,
  showLabels: _showLabels,
  displayScale,
  compact = false,
  interactive = true,
  svgRef,
  onHoverChange,
  onInspectionPoint,
  onSelectReceptor,
}: {
  title: string
  axisKey: 'plan' | 'elevation'
  activeSlice: SliceView
  flameGeometry: Record<string, unknown>
  selectedThreshold: number
  selectedReceptorLabel: string | null
  showFilledContours: boolean
  showContourLines: boolean
  showReceptors: boolean
  showFlameEnvelope: boolean
  showNearField: boolean
  showGrid: boolean
  showLabels: boolean
  displayScale: DisplayScale
  compact?: boolean
  interactive?: boolean
  svgRef?: RefObject<SVGSVGElement | null>
  onHoverChange?: (point: ContourHoverPoint | null) => void
  onInspectionPoint?: (point: { x: number; y: number; z: number }) => void
  onSelectReceptor?: (label: string) => void
}) {
  const xValues = numberArray(activeSlice.x_values_m)
  const axisValues = axisValuesForSlice(activeSlice, axisKey)
  const receptorRows = sliceReceptorRows(activeSlice, axisKey)
  const polygonPoints = asArray<Record<string, unknown>>(flameGeometry[axisKey === 'plan' ? 'plan_polygon' : 'elevation_polygon'])
  const centrelinePoints = asArray<Record<string, unknown>>(asRecord(flameGeometry.centreline)?.[axisKey] ?? [])
  const releasePoint = asRecord(flameGeometry.release_point)
  const sourcePoint = asRecord(flameGeometry.source_point)
  const tipPoint = asRecord(flameGeometry.flame_tip)
  const nearField = asRecord(activeSlice.near_field_region)
  const width = compact ? 980 : 1120
  const height = compact ? 520 : 760
  const margin = compact
    ? { top: 28, right: 36, bottom: 72, left: 84 }
    : { top: 36, right: 44, bottom: 84, left: 96 }

  if (!xValues.length || !axisValues.length || !activeSlice.flux_grid_kw_m2.length) {
    return (
      <div className="plot-empty-state">
        <strong>{title} unavailable</strong>
        <p>Run the model again so the flame and heat-band geometry is stored.</p>
      </div>
    )
  }

  const viewWindow = meetingViewWindow(axisKey, activeSlice, flameGeometry, xValues, axisValues)
  const xMin = viewWindow.xMin
  const xMax = viewWindow.xMax
  const axisMin = viewWindow.axisMin
  const axisMax = viewWindow.axisMax
  const innerWidth = width - margin.left - margin.right
  const innerHeight = height - margin.top - margin.bottom
  const xRange = Math.max(xMax - xMin, 1e-6)
  const axisRange = Math.max(axisMax - axisMin, 1e-6)
  const unitsPerPixel = Math.max(xRange / innerWidth, axisRange / innerHeight)
  const plotWidth = xRange / unitsPerPixel
  const plotHeight = axisRange / unitsPerPixel
  const plotLeft = margin.left + (innerWidth - plotWidth) / 2
  const plotTop = margin.top + (innerHeight - plotHeight) / 2
  const plotRight = plotLeft + plotWidth
  const plotBottom = plotTop + plotHeight
  const xScale = (value: number) => plotLeft + ((value - xMin) / xRange) * plotWidth
  const yScale = (value: number) => plotBottom - ((value - axisMin) / axisRange) * plotHeight
  const invertX = (value: number) => xMin + ((value - plotLeft) / plotWidth) * xRange
  const invertY = (value: number) => axisMin + ((plotBottom - value) / plotHeight) * axisRange
  const xTicks = niceTicks(xMin, xMax)
  const yTicks = niceTicks(axisMin, axisMax)
  const gridStepX = Math.max(Math.floor(xValues.length / (compact ? 24 : 38)), 1)
  const gridStepY = Math.max(Math.floor(axisValues.length / (compact ? 24 : 38)), 1)
  const markerId = `jet-fire-arrow-${axisKey}-${activeSlice.id}-${compact ? 'compact' : 'full'}`

  const heatCells = useMemo(() => {
    if (!showFilledContours) {
      return []
    }
    const cells: Array<{ x: number; y: number; width: number; height: number; fill: string }> = []
    for (let rowIndex = 0; rowIndex < axisValues.length; rowIndex += gridStepY) {
      const nextRowIndex = Math.min(rowIndex + gridStepY, axisValues.length - 1)
      const currentAxis = axisValues[rowIndex]
      const nextAxis = axisValues[nextRowIndex]
      const prevAxis = axisValues[Math.max(rowIndex - gridStepY, 0)]
      const topAxis = rowIndex === 0 ? currentAxis + (currentAxis - nextAxis) / 2 : (currentAxis + prevAxis) / 2
      const bottomAxis =
        rowIndex === axisValues.length - 1 ? currentAxis - (prevAxis - currentAxis) / 2 : (currentAxis + nextAxis) / 2
      for (let columnIndex = 0; columnIndex < xValues.length; columnIndex += gridStepX) {
        const nextColumnIndex = Math.min(columnIndex + gridStepX, xValues.length - 1)
        const currentX = xValues[columnIndex]
        const nextX = xValues[nextColumnIndex]
        const previousX = xValues[Math.max(columnIndex - gridStepX, 0)]
        const leftX = columnIndex === 0 ? currentX - (nextX - currentX) / 2 : (currentX + previousX) / 2
        const rightX =
          columnIndex === xValues.length - 1 ? currentX + (currentX - previousX) / 2 : (currentX + nextX) / 2
        const value = Number(activeSlice.flux_grid_kw_m2[rowIndex]?.[columnIndex] ?? 0)
        const fill = heatFillColor(value, displayScale)
        if (!fill.endsWith(', 0)')) {
          cells.push({
            x: Math.min(xScale(leftX), xScale(rightX)),
            y: Math.min(yScale(topAxis), yScale(bottomAxis)),
            width: Math.abs(xScale(rightX) - xScale(leftX)),
            height: Math.abs(yScale(bottomAxis) - yScale(topAxis)),
            fill,
          })
        }
      }
    }
    return cells
  }, [activeSlice.flux_grid_kw_m2, axisValues, displayScale, gridStepX, gridStepY, showFilledContours, xValues])

  function readPlotPoint(event: ReactMouseEvent<SVGRectElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    const relativeX = clamp(event.clientX - bounds.left, 0, bounds.width)
    const relativeY = clamp(event.clientY - bounds.top, 0, bounds.height)
    const xValue = invertX(plotLeft + (relativeX / Math.max(bounds.width, 1e-9)) * plotWidth)
    const axisValue = invertY(plotTop + (relativeY / Math.max(bounds.height, 1e-9)) * plotHeight)
    const radiation = sampleSliceFlux(activeSlice, axisKey, xValue, axisValue)
    const thresholdBand = radiation === null ? null : bandDescriptor(radiation).label
    const distanceToSource = pointDistanceToSource(activeSlice, axisKey, flameGeometry, xValue, axisValue)
    const nearFieldFlag = pointInsideNearField(activeSlice, axisKey, xValue, axisValue)
    return {
      x: xValue,
      y: axisKey === 'plan' ? axisValue : Number(activeSlice.fixed_y_m ?? 0),
      z: axisKey === 'plan' ? Number(activeSlice.fixed_z_m ?? 0) : axisValue,
      radiation_kw_m2: radiation,
      threshold_band: thresholdBand,
      distance_to_source_m: distanceToSource,
      near_field: nearFieldFlag,
    }
  }

  const clipId = `jet-fire-clip-${axisKey}-${activeSlice.id}-${compact ? 'compact' : 'full'}`
  const flameLength = asNumber(flameGeometry.flame_length_m)
  const releaseX = releasePoint ? Number(releasePoint.x_m ?? 0) : null
  const releaseAxis = releasePoint ? Number(axisKey === 'plan' ? releasePoint.y_m ?? 0 : releasePoint.z_m ?? 0) : null
  const tipX = tipPoint ? Number(tipPoint.x_m ?? 0) : null
  const tipAxis = tipPoint ? Number(axisKey === 'plan' ? tipPoint.y_m ?? 0 : tipPoint.z_m ?? 0) : null
  const lengthLabelX = releaseX !== null && tipX !== null ? releaseX + (tipX - releaseX) * 0.42 : null
  const lengthLabelAxis = releaseAxis !== null && tipAxis !== null ? releaseAxis + (tipAxis - releaseAxis) * 0.42 : null

  return (
    <div className="engineering-plot-shell">
      <svg ref={svgRef} className="engineering-plot" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={title}>
        <defs>
          <marker id={markerId} markerWidth="10" markerHeight="10" refX="8" refY="4" orient="auto" markerUnits="strokeWidth">
            <path d="M 0 0 L 8 4 L 0 8 z" fill="#9a3412" />
          </marker>
          <clipPath id={clipId}>
            <rect x={plotLeft} y={plotTop} width={plotWidth} height={plotHeight} />
          </clipPath>
        </defs>
        <rect x="0" y="0" width={width} height={height} fill="#f8fafc" rx="24" />
        {xTicks.map((tick) => (
          <g key={`x-grid-${tick}`}>
            <line x1={xScale(tick)} x2={xScale(tick)} y1={plotTop} y2={plotBottom} className={showGrid ? "plot-grid-line" : "plot-grid-line is-minor"} />
            <line x1={xScale(tick)} x2={xScale(tick)} y1={plotBottom} y2={plotBottom + 6} className="plot-axis-line" />
            <text x={xScale(tick)} y={plotBottom + 22} textAnchor="middle" className="plot-axis-tick">
              {formatAxisTick(tick)}
            </text>
          </g>
        ))}
        {yTicks.map((tick) => (
          <g key={`y-grid-${tick}`}>
            <line x1={plotLeft} x2={plotRight} y1={yScale(tick)} y2={yScale(tick)} className={showGrid ? "plot-grid-line" : "plot-grid-line is-minor"} />
            <line x1={plotLeft - 6} x2={plotLeft} y1={yScale(tick)} y2={yScale(tick)} className="plot-axis-line" />
            <text x={plotLeft - 12} y={yScale(tick) + 4} textAnchor="end" className="plot-axis-tick">
              {formatAxisTick(tick)}
            </text>
          </g>
        ))}
        <line x1={plotLeft} x2={plotRight} y1={plotBottom} y2={plotBottom} className="plot-axis-line" />
        <line x1={plotLeft} x2={plotLeft} y1={plotTop} y2={plotBottom} className="plot-axis-line" />
        <text x={(plotLeft + plotRight) / 2} y={plotBottom + 46} textAnchor="middle" className="plot-axis-label">
          Downwind x (m)
        </text>
        <text
          x={20}
          y={(plotTop + plotBottom) / 2}
          transform={`rotate(-90 20 ${(plotTop + plotBottom) / 2})`}
          textAnchor="middle"
          className="plot-axis-label"
        >
          {axisKey === 'plan' ? 'Crosswind y (m)' : 'Height z (m)'}
        </text>
        <g clipPath={`url(#${clipId})`}>
          {heatCells.map((cell, index) => (
            <rect key={`heat-${index}`} x={cell.x} y={cell.y} width={cell.width} height={cell.height} fill={cell.fill} stroke="none" />
          ))}
          {axisKey === 'elevation' && axisMin <= 0 && axisMax >= 0 ? (
            <line x1={plotLeft} x2={plotRight} y1={yScale(0)} y2={yScale(0)} stroke="#d6e4d4" strokeWidth="8" />
          ) : null}
          {showFlameEnvelope && polygonPoints.length ? (
            <path d={polygonPath(polygonPoints, axisKey, xScale, yScale)} fill="rgba(249, 115, 22, 0.82)" stroke="#c2410c" strokeWidth="2.2" />
          ) : null}
          {centrelinePoints.length >= 2 ? (
            <polyline
              points={centrelinePoints.map((point) => `${xScale(Number(point.x_m ?? 0))},${yScale(Number(axisKey === 'plan' ? point.y_m ?? 0 : point.z_m ?? 0))}`).join(' ')}
              fill="none"
              stroke="#7c2d12"
              strokeWidth="2.4"
              markerEnd={`url(#${markerId})`}
            />
          ) : null}
        </g>
        {lengthLabelX !== null && lengthLabelAxis !== null && flameLength !== null ? (
          <text
            x={xScale(lengthLabelX)}
            y={yScale(lengthLabelAxis) - 12}
            textAnchor="middle"
            className="plot-shout-label"
          >
            {`Flame ${formatMetricValue(flameLength, 1)} m`}
          </text>
        ) : null}
        {releasePoint && releaseX !== null && releaseAxis !== null ? (
          <g>
            <circle cx={xScale(releaseX)} cy={yScale(releaseAxis)} r="7" fill="#0f172a" />
            <text x={xScale(releaseX) + 10} y={yScale(releaseAxis) - 10} className="plot-annotation-text">
              Release
            </text>
          </g>
        ) : null}
        {interactive ? (
          <rect
            x={plotLeft}
            y={plotTop}
            width={plotWidth}
            height={plotHeight}
            fill="transparent"
            style={{ cursor: 'crosshair' }}
            onMouseMove={(event) => onHoverChange?.(readPlotPoint(event))}
            onMouseLeave={() => onHoverChange?.(null)}
            onClick={(event) => {
              const point = readPlotPoint(event)
              onInspectionPoint?.({ x: point.x, y: point.y, z: point.z })
            }}
          />
        ) : null}
        {showReceptors
          ? receptorRows.map((row) => {
              const label = String(row.label ?? 'Receptor')
              const xValue = Number(row.x_m ?? 0)
              const axisValue = Number(axisKey === 'plan' ? row.y_m ?? 0 : row.z_m ?? 0)
              const radiation = Number(row.radiation_kw_m2 ?? 0)
              const band = bandDescriptor(radiation)
              const isSelected = label === selectedReceptorLabel
              const isProjected = axisKey === 'elevation' && !Boolean(row.on_slice)
              const markerRadius = isSelected ? 8 : 5.5
              return (
                <g
                  key={`receptor-${label}`}
                  style={{ cursor: interactive ? 'pointer' : 'default' }}
                  onClick={(event) => {
                    event.stopPropagation()
                    onSelectReceptor?.(label)
                  }}
                >
                  <circle
                    cx={xScale(xValue)}
                    cy={yScale(axisValue)}
                    r={markerRadius}
                    fill={isProjected ? hexToRgba(band.color, 0.28) : band.color}
                    stroke="#ffffff"
                    strokeWidth={isSelected ? 3 : 1.4}
                    strokeDasharray={isProjected ? '5 3' : undefined}
                  />
                </g>
              )
            })
          : null}
      </svg>
      <HeatLevelKey />
    </div>
  )
}
