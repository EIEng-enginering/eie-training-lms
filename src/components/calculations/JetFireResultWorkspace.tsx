import { Component, lazy, Suspense, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { EngineeringContourPlot, downloadSvgFigure } from './JetFireContourPlot'

const JetFireScene3D = lazy(() => import('./JetFireScene3D').then((module) => ({ default: module.JetFireScene3D })))
import { EmptyState, InfoBanner, MetricCard, Panel, StatusPill } from './ui'
import type { CaseRecord } from './types'

export type JetFireProbePoint = {
  x: number
  y: number
  z: number
}

type PlotHoverPoint = JetFireProbePoint & {
  radiation_kw_m2: number | null
  threshold_band: string | null
  distance_to_source_m: number | null
  near_field: boolean
}

type Primitive = boolean | number | string | null | undefined
type TabId = 'summary' | 'plan' | 'elevation' | 'scene' | 'distance' | 'receptors' | 'thresholds' | 'assumptions' | 'export'
type DisplayScale = 'linear' | 'log10'
type PlotWarning = { severity?: string; code?: string; message?: string }
type ThresholdEntry = {
  value_kw_m2: number
  label: string
  severity: string
  color: string
  description?: string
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
type JetVisualisation = {
  coordinate_system?: Record<string, unknown>
  display_thresholds?: ThresholdEntry[]
  flame_geometry?: Record<string, unknown>
  plan_view?: SliceView
  plan_slices?: SliceView[]
  default_plan_slice_id?: string
  elevation_view?: SliceView
  elevation_slices?: SliceView[]
  default_elevation_slice_id?: string
  contour_summary?: Array<Record<string, unknown>>
  display_warnings?: PlotWarning[]
  plot_metadata?: Record<string, unknown>
}

const TAB_ORDER: Array<{ id: TabId; label: string }> = [
  { id: 'summary', label: 'Summary' },
  { id: 'plan', label: 'Plan View' },
  { id: 'elevation', label: 'Elevation View' },
  { id: 'scene', label: '3D View' },
  { id: 'distance', label: 'Radiation vs Distance' },
  { id: 'receptors', label: 'Receptor Results' },
  { id: 'thresholds', label: 'Threshold Contours' },
  { id: 'assumptions', label: 'Assumptions & Warnings' },
  { id: 'export', label: 'Export Data' },
]

const LEGEND_ORDER = ['critical', 'severe', 'high', 'medium', 'low', 'background']

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

function asNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : null
}

function numberArray(value: unknown) {
  return asArray(value).map((item) => Number(item)).filter((item) => Number.isFinite(item))
}

function prettyLabel(label: string) {
  return label.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}

function formatMetricValue(value: Primitive, maximumFractionDigits = 3) {
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? value.toLocaleString()
      : value.toLocaleString(undefined, { maximumFractionDigits })
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (value === null || value === undefined || value === '') {
    return 'Not available'
  }
  return String(value)
}

function formatUnitValue(value: Primitive, unit?: string | null, maximumFractionDigits = 3) {
  const base = formatMetricValue(value, maximumFractionDigits)
  return unit && base !== 'Not available' ? `${base} ${unit}` : base
}

function formatDate(value?: string | null) {
  if (!value) {
    return 'Not yet recorded'
  }
  return new Date(value).toLocaleString()
}

function severityTone(severity?: string | null) {
  if (severity === 'critical' || severity === 'severe') {
    return 'is-high'
  }
  if (severity === 'high' || severity === 'warning') {
    return 'is-medium'
  }
  if (severity === 'medium' || severity === 'caution') {
    return 'is-checked'
  }
  return 'is-low'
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

function normaliseThresholds(entries: ThresholdEntry[]) {
  return [...entries]
    .filter((entry) => entry.value_kw_m2 > 0)
    .sort((left, right) => right.value_kw_m2 - left.value_kw_m2)
}

function contourTrace(line: ContourLine, selectedThreshold: number) {
  const x: Array<number | null> = []
  const y: Array<number | null> = []
  for (const segment of line.segments) {
    x.push(segment.x1_m, segment.x2_m, null)
    y.push(segment.y1_m, segment.y2_m, null)
  }
  return {
    type: 'scatter',
    mode: 'lines',
    name: `${formatMetricValue(line.threshold_kw_m2)} kW/m²`,
    x,
    y,
    hoverinfo: 'skip',
    line: {
      color: line.color,
      width: Math.abs(line.threshold_kw_m2 - selectedThreshold) < 1e-9 ? 3.6 : 2.1,
      dash: Math.abs(line.threshold_kw_m2 - selectedThreshold) < 1e-9 ? 'solid' : 'dot',
    },
  }
}

function circleTrace(centerX: number, centerY: number, radius: number, label: string, color: string) {
  const x: number[] = []
  const y: number[] = []
  for (let index = 0; index <= 80; index += 1) {
    const theta = (Math.PI * 2 * index) / 80
    x.push(centerX + radius * Math.cos(theta))
    y.push(centerY + radius * Math.sin(theta))
  }
  return {
    type: 'scatter',
    mode: 'lines',
    name: label,
    x,
    y,
    hoverinfo: 'skip',
    line: { color, width: 1.6, dash: 'dash' },
  }
}

function bandGrid(grid: number[][]) {
  return grid.map((row) => row.map((value) => bandDescriptor(Number(value)).order))
}

function bandLabelGrid(grid: number[][]) {
  return grid.map((row) => row.map((value) => [Number(value).toFixed(3), bandDescriptor(Number(value)).label]))
}

function transformedGrid(grid: number[][], scale: DisplayScale) {
  if (scale === 'linear') {
    return grid
  }
  return grid.map((row) => row.map((value) => Math.log10(Math.max(Number(value), 0.05))))
}

function discreteColorscale() {
  return [
    [0, '#dbeafe'],
    [0.16, '#dbeafe'],
    [0.16, '#eab308'],
    [0.32, '#eab308'],
    [0.32, '#f59e0b'],
    [0.48, '#f59e0b'],
    [0.48, '#ea580c'],
    [0.64, '#ea580c'],
    [0.64, '#b91c1c'],
    [0.8, '#b91c1c'],
    [0.8, '#7f1d1d'],
    [1, '#7f1d1d'],
  ]
}

export function buildPlanOrElevationPlot({
  activeSlice,
  axisKey,
  selectedThreshold,
  selectedReceptorLabel,
  showFilledContours,
  showContourLines,
  showReceptors,
  showFlameEnvelope,
  showNearField,
  showGrid,
  showLabels,
  displayScale,
  flameGeometry,
}: {
  activeSlice: SliceView
  axisKey: 'plan' | 'elevation'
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
  flameGeometry: Record<string, unknown>
}) {
  const heatTrace =
    showFilledContours
      ? {
          type: 'heatmap',
          x: activeSlice.x_values_m,
          y: axisKey === 'plan' ? activeSlice.y_values_m : activeSlice.z_values_m,
          z: displayScale === 'linear' ? bandGrid(activeSlice.flux_grid_kw_m2) : transformedGrid(activeSlice.flux_grid_kw_m2, displayScale),
          customdata: bandLabelGrid(activeSlice.flux_grid_kw_m2),
          colorscale: discreteColorscale(),
          showscale: false,
          zmin: displayScale === 'linear' ? 0 : -1.3,
          zmax: displayScale === 'linear' ? 5 : 1.8,
          hovertemplate:
            axisKey === 'plan'
              ? 'x = %{x:.2f} m<br>y = %{y:.2f} m<br>Radiation = %{customdata[0]} kW/m²<br>Band = %{customdata[1]}<extra></extra>'
              : 'x = %{x:.2f} m<br>z = %{y:.2f} m<br>Radiation = %{customdata[0]} kW/m²<br>Band = %{customdata[1]}<extra></extra>',
        }
      : null

  const contourTraces = showContourLines
    ? activeSlice.contour_lines.map((line) => contourTrace(line, selectedThreshold))
    : []

  const receptorRows = axisKey === 'plan' ? asArray<Record<string, unknown>>(activeSlice.receptors) : asArray<Record<string, unknown>>(activeSlice.receptors_projected)
  const receptorTrace =
    showReceptors && receptorRows.length
      ? {
          type: 'scatter',
          mode: showLabels ? 'markers+text' : 'markers',
          name: 'Receptors',
          x: receptorRows.map((row) => Number(row.x_m)),
          y: receptorRows.map((row) => Number(axisKey === 'plan' ? row.y_m : row.z_m)),
          text: receptorRows.map((row) => String(row.label ?? 'Receptor')),
          textposition: 'top right',
          customdata: receptorRows.map((row) => ({
            label: String(row.label ?? 'Receptor'),
            radiation: Number(row.radiation_kw_m2 ?? 0),
            band: String(row.threshold_band ?? ''),
          })),
          marker: {
            size: receptorRows.map((row) => (String(row.label ?? '') === selectedReceptorLabel ? 16 : 11)),
            color: receptorRows.map((row) => bandDescriptor(Number(row.radiation_kw_m2 ?? 0)).color),
            line: {
              color: receptorRows.map((row) => (Boolean(row.near_field_flag) ? '#111827' : '#ffffff')),
              width: receptorRows.map((row) => (Boolean(row.near_field_flag) ? 2.5 : 1.2)),
            },
            symbol: receptorRows.map((row) =>
              axisKey === 'elevation' && !Boolean(row.on_slice) ? 'diamond-open' : 'circle',
            ),
          },
          hovertemplate:
            axisKey === 'plan'
              ? '%{text}<br>x = %{x:.2f} m<br>y = %{y:.2f} m<br>Radiation = %{customdata.radiation:.3f} kW/m²<br>Band = %{customdata.band}<extra></extra>'
              : '%{text}<br>x = %{x:.2f} m<br>z = %{y:.2f} m<br>Radiation = %{customdata.radiation:.3f} kW/m²<br>Band = %{customdata.band}<extra></extra>',
        }
      : null

  const planPolygon = asArray<Record<string, unknown>>(flameGeometry[axisKey === 'plan' ? 'plan_polygon' : 'elevation_polygon'])
  const flameTrace =
    showFlameEnvelope && planPolygon.length
      ? {
          type: 'scatter',
          mode: 'lines',
          name: axisKey === 'plan' ? 'Flame footprint' : 'Flame envelope',
          x: [...planPolygon.map((point) => Number(point.x_m)), Number(planPolygon[0]?.x_m ?? 0)],
          y: [
            ...planPolygon.map((point) => Number(axisKey === 'plan' ? point.y_m : point.z_m)),
            Number(axisKey === 'plan' ? planPolygon[0]?.y_m ?? 0 : planPolygon[0]?.z_m ?? 0),
          ],
          fill: 'toself',
          fillcolor: 'rgba(245, 158, 11, 0.16)',
          line: { color: '#d97706', width: 2.2 },
          hoverinfo: 'skip',
        }
      : null

  const centrelinePoints = asArray<Record<string, unknown>>(asRecord(flameGeometry.centreline)?.[axisKey] ?? [])
  const centrelineTrace =
    centrelinePoints.length >= 2
      ? {
          type: 'scatter',
          mode: 'lines',
          name: 'Jet centreline',
          x: centrelinePoints.map((point) => Number(point.x_m)),
          y: centrelinePoints.map((point) => Number(axisKey === 'plan' ? point.y_m : point.z_m)),
          hoverinfo: 'skip',
          line: { color: '#123a5a', width: 2.6 },
        }
      : null

  const releasePoint = asRecord(flameGeometry.release_point)
  const sourcePoint = asRecord(flameGeometry.source_point)
  const tipPoint = asRecord(flameGeometry.flame_tip)
  const geometryTrace =
    releasePoint && sourcePoint && tipPoint
      ? {
          type: 'scatter',
          mode: 'markers+text',
          name: 'Geometry markers',
          x: [Number(releasePoint.x_m), Number(sourcePoint.x_m), Number(tipPoint.x_m)],
          y: [
            Number(axisKey === 'plan' ? releasePoint.y_m ?? 0 : releasePoint.z_m),
            Number(axisKey === 'plan' ? sourcePoint.y_m ?? 0 : sourcePoint.z_m),
            Number(axisKey === 'plan' ? tipPoint.y_m ?? 0 : tipPoint.z_m),
          ],
          text: ['Release', 'Source', 'Flame tip'],
          textposition: 'top center',
          marker: {
            size: [12, 12, 11],
            color: ['#0f172a', '#1d4ed8', '#d97706'],
          },
          hoverinfo: 'skip',
        }
      : null

  const nearField = asRecord(activeSlice.near_field_region)
  const nearFieldTrace =
    showNearField && nearField && asNumber(nearField.radius_m)
      ? circleTrace(
          Number(nearField[axisKey === 'plan' ? 'center_x_m' : 'center_x_m']),
          Number(nearField[axisKey === 'plan' ? 'center_y_m' : 'center_z_m']),
          Number(nearField.radius_m),
          'Near-field region',
          '#7c2d12',
        )
      : null

  const data = [heatTrace, ...contourTraces, flameTrace, centrelineTrace, nearFieldTrace, geometryTrace, receptorTrace].filter(Boolean)
  const layout: Record<string, unknown> = {
    paper_bgcolor: '#ffffff',
    plot_bgcolor: '#ffffff',
    margin: { l: 64, r: 12, t: 46, b: 56 },
    showlegend: true,
    legend: { orientation: 'v', x: 1.02, y: 1, bordercolor: 'rgba(18,58,90,0.18)', borderwidth: 1 },
    xaxis: {
      title: 'x (m)',
      showgrid: showGrid,
      zeroline: false,
      gridcolor: 'rgba(18,58,90,0.12)',
      range: [activeSlice.extent.x_min, activeSlice.extent.x_max],
      scaleanchor: 'y',
      scaleratio: 1,
    },
    yaxis: {
      title: axisKey === 'plan' ? 'y (m)' : 'z (m)',
      showgrid: showGrid,
      zeroline: false,
      gridcolor: 'rgba(18,58,90,0.12)',
      range:
        axisKey === 'plan'
          ? [activeSlice.extent.y_min, activeSlice.extent.y_max]
          : [activeSlice.extent.z_min, activeSlice.extent.z_max],
    },
    hoverlabel: { bgcolor: '#ffffff', font: { color: '#0f172a' } },
  }
  return { data, layout }
}

function CompactLegend({ thresholds }: { thresholds: ThresholdEntry[] }) {
  const ordered = [...thresholds].sort((left, right) => LEGEND_ORDER.indexOf(left.severity) - LEGEND_ORDER.indexOf(right.severity))
  return (
    <div className="legend-stack">
      {ordered.map((threshold) => (
        <div key={`${threshold.value_kw_m2}-${threshold.label}`} className="legend-row">
          <span className="legend-swatch" style={{ backgroundColor: threshold.color }} />
          <span>{threshold.label}</span>
          <small>{`${formatMetricValue(threshold.value_kw_m2)} kW/m2`}</small>
        </div>
      ))}
    </div>
  )
}

function chartPath(points: Array<{ x: number; y: number }>, xScale: (value: number) => number, yScale: (value: number) => number) {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${xScale(point.x)} ${yScale(point.y)}`).join(' ')
}

function EngineeringLineChart({
  title,
  lines,
  thresholds,
  receptorMarkers,
}: {
  title: string
  lines: Array<{ label: string; color: string; dashArray?: string; points: Array<{ x: number; y: number }> }>
  thresholds: ThresholdEntry[]
  receptorMarkers: Array<{ label: string; x: number; y: number; color: string }>
}) {
  const activeLines = lines.filter((line) => line.points.length >= 2)
  if (!activeLines.length) {
    return <EmptyState title={title} description="No saved radiation-profile data is available for this result." />
  }
  const width = 960
  const height = 520
  const margin = { top: 44, right: 32, bottom: 62, left: 82 }
  const allX = activeLines.flatMap((line) => line.points.map((point) => point.x))
  const allY = activeLines.flatMap((line) => line.points.map((point) => point.y))
  const maxThreshold = Math.max(...thresholds.map((row) => row.value_kw_m2), 0)
  const xMin = Math.min(...allX)
  const xMax = Math.max(...allX)
  const yMax = Math.max(...allY, maxThreshold, 1)
  const xScale = (value: number) => margin.left + ((value - xMin) / Math.max(xMax - xMin, 1e-9)) * (width - margin.left - margin.right)
  const yScale = (value: number) => margin.top + (height - margin.top - margin.bottom) - (value / yMax) * (height - margin.top - margin.bottom)
  const xTicks = Array.from({ length: 6 }, (_, index) => xMin + ((xMax - xMin) * index) / 5)
  const yTicks = Array.from({ length: 6 }, (_, index) => (yMax * index) / 5)
  return (
    <div className="engineering-plot-shell">
      <svg className="engineering-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
        <rect x="0" y="0" width={width} height={height} fill="#ffffff" rx="24" />
        <text x={margin.left} y="28" className="plot-title">
          {title}
        </text>
        {xTicks.map((tick) => (
          <g key={`x-${tick}`}>
            <line x1={xScale(tick)} x2={xScale(tick)} y1={margin.top} y2={height - margin.bottom} className="plot-grid-line" />
            <text x={xScale(tick)} y={height - 18} textAnchor="middle" className="plot-axis-tick">
              {tick.toFixed(0)}
            </text>
          </g>
        ))}
        {yTicks.map((tick) => (
          <g key={`y-${tick}`}>
            <line x1={margin.left} x2={width - margin.right} y1={yScale(tick)} y2={yScale(tick)} className="plot-grid-line" />
            <text x={margin.left - 16} y={yScale(tick) + 4} textAnchor="end" className="plot-axis-tick">
              {tick.toFixed(1)}
            </text>
          </g>
        ))}
        {thresholds.map((threshold) => (
          <g key={threshold.value_kw_m2}>
            <line
              x1={margin.left}
              x2={width - margin.right}
              y1={yScale(threshold.value_kw_m2)}
              y2={yScale(threshold.value_kw_m2)}
              className="plot-threshold-line"
              stroke={threshold.color}
            />
            <text x={width - margin.right - 6} y={yScale(threshold.value_kw_m2) - 6} textAnchor="end" className="plot-threshold-label">
              {formatMetricValue(threshold.value_kw_m2)} kW/m²
            </text>
          </g>
        ))}
        {activeLines.map((line) => (
          <path
            key={line.label}
            d={chartPath(line.points, xScale, yScale)}
            fill="none"
            stroke={line.color}
            strokeWidth="3"
            strokeDasharray={line.dashArray}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {receptorMarkers.map((marker) => (
          <g key={marker.label}>
            <circle cx={xScale(marker.x)} cy={yScale(marker.y)} r="6" fill={marker.color} stroke="#ffffff" strokeWidth="1.8" />
            <text x={xScale(marker.x) + 8} y={yScale(marker.y) - 8} className="plot-axis-tick">
              {marker.label}
            </text>
          </g>
        ))}
        <line x1={margin.left} x2={width - margin.right} y1={height - margin.bottom} y2={height - margin.bottom} className="plot-axis-line" />
        <line x1={margin.left} x2={margin.left} y1={margin.top} y2={height - margin.bottom} className="plot-axis-line" />
        <text x={(margin.left + width - margin.right) / 2} y={height - 4} textAnchor="middle" className="plot-axis-label">
          Distance from release point (m)
        </text>
        <text
          x="18"
          y={(margin.top + height - margin.bottom) / 2}
          textAnchor="middle"
          className="plot-axis-label"
          transform={`rotate(-90 18 ${(margin.top + height - margin.bottom) / 2})`}
        >
          Incident radiation (kW/m²)
        </text>
      </svg>
    </div>
  )
}

function EngineeringBarChart({
  title,
  rows,
}: {
  title: string
  rows: Array<{ label: string; value: number; color: string }>
}) {
  if (!rows.length) {
    return <EmptyState title={title} description="No saved threshold-distance data is available for this result." />
  }
  const width = 960
  const height = 520
  const margin = { top: 44, right: 24, bottom: 110, left: 82 }
  const maxValue = Math.max(...rows.map((row) => row.value), 1)
  const plotWidth = width - margin.left - margin.right
  const plotHeight = height - margin.top - margin.bottom
  const barWidth = plotWidth / Math.max(rows.length * 1.5, 1)
  const yScale = (value: number) => margin.top + plotHeight - (value / maxValue) * plotHeight
  return (
    <div className="engineering-plot-shell">
      <svg className="engineering-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
        <rect x="0" y="0" width={width} height={height} fill="#ffffff" rx="24" />
        <text x={margin.left} y="28" className="plot-title">
          {title}
        </text>
        {Array.from({ length: 6 }, (_, index) => (maxValue * index) / 5).map((tick) => (
          <g key={tick}>
            <line x1={margin.left} x2={width - margin.right} y1={yScale(tick)} y2={yScale(tick)} className="plot-grid-line" />
            <text x={margin.left - 16} y={yScale(tick) + 4} textAnchor="end" className="plot-axis-tick">
              {tick.toFixed(1)}
            </text>
          </g>
        ))}
        {rows.map((row, index) => {
          const x = margin.left + index * barWidth * 1.35 + barWidth * 0.18
          const y = yScale(row.value)
          return (
            <g key={row.label}>
              <rect x={x} y={y} width={barWidth} height={margin.top + plotHeight - y} rx="10" fill={row.color} opacity="0.9" />
              <text x={x + barWidth / 2} y={y - 8} textAnchor="middle" className="plot-axis-tick">
                {row.value.toFixed(1)}
              </text>
              <text x={x + barWidth / 2} y={height - 18} textAnchor="end" className="plot-axis-tick" transform={`rotate(-30 ${x + barWidth / 2} ${height - 18})`}>
                {row.label}
              </text>
            </g>
          )
        })}
        <line x1={margin.left} x2={width - margin.right} y1={height - margin.bottom} y2={height - margin.bottom} className="plot-axis-line" />
        <line x1={margin.left} x2={margin.left} y1={margin.top} y2={height - margin.bottom} className="plot-axis-line" />
      </svg>
    </div>
  )
}

function DataTable({
  title,
  description,
  columns,
  rows,
  clickableKey,
  selectedKey,
  onSelect,
}: {
  title: string
  description: string
  columns: Array<{ key: string; label: string; align?: 'left' | 'right'; render?: (row: Record<string, unknown>) => ReactNode }>
  rows: Record<string, unknown>[]
  clickableKey?: string
  selectedKey?: string | null
  onSelect?: (value: string) => void
}) {
  if (!rows.length) {
    return <EmptyState title={title} description={`No rows are available for ${description.toLowerCase()}.`} />
  }
  return (
    <section className="engineering-table-card">
      <div className="engineering-table-header">
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} className={column.align === 'right' ? 'is-right' : ''}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const rowKey = clickableKey ? String(row[clickableKey] ?? index) : String(index)
              const isSelected = selectedKey !== undefined && rowKey === selectedKey
              return (
                <tr key={`${title}-${rowKey}`} className={isSelected ? 'is-selected-row' : ''}>
                  {columns.map((column) => (
                    <td key={`${rowKey}-${column.key}`} className={column.align === 'right' ? 'is-right' : ''}>
                      {column.render ? (
                        column.render(row)
                      ) : clickableKey && column.key === clickableKey ? (
                        <button className="table-link-button" type="button" onClick={() => onSelect?.(rowKey)}>
                          {formatMetricValue(row[column.key] as Primitive)}
                        </button>
                      ) : (
                        formatMetricValue(row[column.key] as Primitive)
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function SmallBandBar({ value }: { value: number }) {
  const band = bandDescriptor(value)
  const width = Math.min(Math.max((value / 37.5) * 100, 8), 100)
  return (
    <div className="mini-band-bar">
      <div className="mini-band-bar-fill" style={{ width: `${width}%`, backgroundColor: band.color }} />
      <span>{band.label}</span>
    </div>
  )
}

function MetadataList({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return (
    <div className="detail-list">
      {rows.map((row) => (
        <div key={row.label}>
          <strong>{row.label}</strong>
          <span>{row.value}</span>
        </div>
      ))}
    </div>
  )
}


function receptorNameList(rows: Array<Record<string, unknown>>) {
  return rows.map((row) => String(row.label ?? '')).filter(Boolean)
}

function JetFireContextCard({
  flameGeometry,
  receptorRows,
  extra,
  note,
}: {
  flameGeometry: Record<string, unknown>
  receptorRows: Array<Record<string, unknown>>
  extra?: Array<{ label: string; value: string }>
  note: string
}) {
  const names = receptorNameList(receptorRows)
  const rows = [
    { label: 'Wind', value: formatUnitValue(asNumber(flameGeometry.wind_speed_m_s), 'm/s', 1) },
    { label: 'Tilt', value: formatUnitValue(asNumber(flameGeometry.tilt_angle_deg), 'deg', 1) },
    { label: 'Flame length', value: formatUnitValue(asNumber(flameGeometry.flame_length_m), 'm', 1) },
    { label: 'Release height', value: formatUnitValue(asNumber(flameGeometry.release_height_m), 'm', 2) },
    { label: 'Jet direction', value: formatMetricValue(asString(flameGeometry.jet_direction)) },
    ...(extra ?? []),
  ]
  return (
    <aside className="jet-fire-view-card">
      <h3>Scene</h3>
      <dl>
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      <h3>Receptors</h3>
      {names.length ? (
        <ul>
          {names.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      ) : (
        <p>No receptors on this result.</p>
      )}
      <p className="jet-fire-view-note">{note}</p>
    </aside>
  )
}


class ScenePanelErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null }

  static getDerivedStateFromError(error: unknown) {
    const message = error instanceof Error && error.message.trim() ? error.message.trim() : 'The 3D view failed to render.'
    return { message }
  }

  render() {
    if (this.state.message) {
      return (
        <div className="plot-empty-state">
          <strong>3D view could not be drawn</strong>
          <p>{this.state.message}</p>
        </div>
      )
    }
    return this.props.children
  }
}

function hasStoredFlameGeometry(flameGeometry: Record<string, unknown>) {
  if (!flameGeometry || Object.keys(flameGeometry).length === 0) {
    return false
  }
  const cone = flameGeometry.cone && typeof flameGeometry.cone === 'object' ? (flameGeometry.cone as Record<string, unknown>) : null
  const length = Number(cone?.length_m ?? flameGeometry.flame_length_m)
  const tip = cone?.tip ?? flameGeometry.flame_tip
  return (Number.isFinite(length) && length >= 0.05) || Boolean(tip)
}

function JetFireScene3DGate({
  flameGeometry,
  planSlice,
  elevationSlice,
}: {
  flameGeometry: Record<string, unknown>
  planSlice: SliceView | null | undefined
  elevationSlice: SliceView | null | undefined
}) {
  const [open, setOpen] = useState(false)

  if (!hasStoredFlameGeometry(flameGeometry)) {
    return (
      <div className="plot-empty-state">
        <strong>3D view unavailable</strong>
        <p>Flame geometry is not stored on this result. Run the model again.</p>
        <button className="primary-button" type="button" disabled>
          Run the model again
        </button>
      </div>
    )
  }

  if (!open) {
    return (
      <div className="plot-empty-state">
        <strong>3D view</strong>
        <p>The rotatable flame cone stays unloaded until you open it.</p>
        <button className="primary-button" type="button" onClick={() => setOpen(true)}>
          Show 3D plot
        </button>
      </div>
    )
  }

  return (
    <ScenePanelErrorBoundary>
      <Suspense fallback={<div className="plot-empty-state"><strong>Loading 3D view</strong><p>Preparing the rotatable flame cone.</p></div>}>
        <JetFireScene3D flameGeometry={flameGeometry} planSlice={planSlice ?? null} elevationSlice={elevationSlice ?? null} />
      </Suspense>
    </ScenePanelErrorBoundary>
  )
}
export function JetFireResultWorkspace({
  caseRecord,
  onAddJetFireReceptor,
}: {
  caseRecord: CaseRecord
  onAddJetFireReceptor?: (probePoint: JetFireProbePoint) => Promise<void>
}) {
  if (!caseRecord.result) {
    return <EmptyState title="No result snapshot yet" description="Run the case to generate jet-fire engineering results." />
  }

  const summary = caseRecord.result.summary
  const moduleResult = asRecord(summary.module_result) ?? {}
  const visualisation = ((asRecord(summary.visualisation) ?? asRecord(moduleResult.visualisation) ?? {}) as JetVisualisation)
  const metrics = (asRecord(summary.metrics) ?? {}) as Record<string, Primitive>
  const warningItems = asArray<PlotWarning>(moduleResult.warning_items)
  const displayWarnings = asArray<PlotWarning>(visualisation.display_warnings)
  const assumptions = asArray<string>(moduleResult.assumptions)
  const methodLines = asArray<string>(moduleResult.method_lines)
  const interpretationLines = asArray<string>(moduleResult.interpretation_lines)
  const applicabilityNotes = asArray<string>(moduleResult.applicability_notes)
  const references = asArray<string>(moduleResult.references)
  const receptorRows = asArray<Record<string, unknown>>(moduleResult.receptor_rows)
  const contourSummary = asArray<Record<string, unknown>>(visualisation.contour_summary)
  const displayThresholds = normaliseThresholds(asArray<ThresholdEntry>(visualisation.display_thresholds))
  const flameGeometry = asRecord(visualisation.flame_geometry) ?? {}
  const plotMetadata = asRecord(visualisation.plot_metadata) ?? {}
  const planSlices = asArray<SliceView>(visualisation.plan_slices)
  const elevationSlices = asArray<SliceView>(visualisation.elevation_slices)
  const defaultPlanSliceId = asString(visualisation.default_plan_slice_id) ?? asString(visualisation.plan_view?.id) ?? asString(planSlices[0]?.id)
  const defaultElevationSliceId =
    asString(visualisation.default_elevation_slice_id) ?? asString(visualisation.elevation_view?.id) ?? asString(elevationSlices[0]?.id)
  const defaultThreshold =
    displayThresholds.find((row) => Math.abs(row.value_kw_m2 - 5.0) < 1e-9)?.value_kw_m2 ??
    displayThresholds[0]?.value_kw_m2 ??
    5.0

  const [activeTab, setActiveTab] = useState<TabId>('summary')
  const [planSliceId, setPlanSliceId] = useState(defaultPlanSliceId ?? '')
  const [elevationSliceId, setElevationSliceId] = useState(defaultElevationSliceId ?? '')
  const [selectedThreshold, setSelectedThreshold] = useState(defaultThreshold)
  const [showFilledContours, setShowFilledContours] = useState(true)
  const [showContourLines, setShowContourLines] = useState(false)
  const [showReceptors, setShowReceptors] = useState(true)
  const [showFlameEnvelope, setShowFlameEnvelope] = useState(true)
  const [showNearField, setShowNearField] = useState(false)
  const [showGrid, setShowGrid] = useState(false)
  const [showLabels, setShowLabels] = useState(false)
  const [displayScale, setDisplayScale] = useState<DisplayScale>('linear')
  const [selectedReceptorLabel, setSelectedReceptorLabel] = useState<string | null>(null)
  const [planHover, setPlanHover] = useState<PlotHoverPoint | null>(null)
  const [elevationHover, setElevationHover] = useState<PlotHoverPoint | null>(null)
  const [inspectionPoint, setInspectionPoint] = useState<JetFireProbePoint | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const planFigureRef = useRef<SVGSVGElement | null>(null)
  const elevationFigureRef = useRef<SVGSVGElement | null>(null)

  const activePlanSlice = planSlices.find((row) => row.id === planSliceId) ?? visualisation.plan_view ?? planSlices[0]
  const activeElevationSlice = elevationSlices.find((row) => row.id === elevationSliceId) ?? visualisation.elevation_view ?? elevationSlices[0]

  const summaryCards = [
    { label: 'Heat release rate', value: formatUnitValue(metrics.heat_release_rate_mw, 'MW', 2) },
    { label: 'Flame length', value: formatUnitValue(metrics.flame_length_m, 'm', 2) },
    { label: 'Maximum receptor radiation', value: formatUnitValue(metrics.max_receptor_radiation_kw_m2, 'kW/m²', 2) },
    { label: 'Highest threshold exceeded', value: formatMetricValue(metrics.highest_threshold_exceeded_kw_m2) },
    {
      label: 'Largest 5 kW/m² contour distance',
      value: (() => {
        const fiveKw = contourSummary.find((row) => Math.abs(Number(row.threshold_kw_m2 ?? 0) - 5.0) < 1e-9)
        const plan = asRecord(fiveKw?.plan)
        return formatUnitValue(asNumber(plan?.max_downflame_distance_m), 'm', 2)
      })(),
    },
    { label: 'Model display status', value: formatMetricValue(metrics.model_status) },
  ]

  const radiationProfile = asRecord(asRecord(caseRecord.result.chart)?.radiation_vs_distance) ?? asRecord(asRecord(moduleResult.series)?.radiation_profile) ?? {}
  const thresholdDistanceProfile = (() => {
    const fromChart = asArray<Record<string, unknown>>(asRecord(caseRecord.result.chart)?.threshold_bars)
    return fromChart.length ? fromChart : asArray<Record<string, unknown>>(asRecord(moduleResult.series)?.threshold_distance_profile)
  })()
  const sensitivityProfiles = (() => {
    const fromChart = asArray<Record<string, unknown>>(asRecord(caseRecord.result.chart)?.sensitivity)
    return fromChart.length ? fromChart : asArray<Record<string, unknown>>(asRecord(moduleResult.series)?.sensitivity_profiles)
  })()

  const distanceLines = useMemo(
    () =>
      [
        {
          label: 'Point-source screening',
          color: '#1e5a83',
          points: numberArray(radiationProfile.x_m).map((xValue, index) => ({ x: xValue, y: numberArray(radiationProfile.point_source_kw_m2)[index] ?? 0 })),
        },
        numberArray(radiationProfile.solid_flame_kw_m2).length
          ? {
              label: 'Solid-flame engineering',
              color: '#d97706',
              dashArray: '8 5',
              points: numberArray(radiationProfile.x_m).map((xValue, index) => ({ x: xValue, y: numberArray(radiationProfile.solid_flame_kw_m2)[index] ?? 0 })),
            }
          : null,
        ...sensitivityProfiles.map((profile, index) => ({
          label: String(profile.label ?? `Sensitivity ${index + 1}`),
          color: ['#0f766e', '#7c3aed', '#c2410c'][index % 3],
          dashArray: '4 4',
          points: numberArray(profile.x_m).map((xValue, pointIndex) => ({
            x: xValue,
            y: numberArray(profile.radiation_kw_m2)[pointIndex] ?? 0,
          })),
        })),
      ].filter(Boolean) as Array<{ label: string; color: string; dashArray?: string; points: Array<{ x: number; y: number }> }>,
    [radiationProfile, sensitivityProfiles],
  )

  const receptorMarkers = receptorRows.map((row) => ({
    label: String(row.label ?? 'Receptor'),
    x: Number(row.x_distance_m ?? 0),
    y: Number(row.selected_radiation_kw_m2 ?? 0),
    color: bandDescriptor(Number(row.selected_radiation_kw_m2 ?? 0)).color,
  }))

  const thresholdBars = thresholdDistanceProfile
    .map((row) => ({
      label: `${formatMetricValue(Number(row.threshold_kw_m2 ?? 0))} kW/m²`,
      value: Number(row.release_centreline_distance_m ?? row.source_radius_m ?? 0),
      color: bandDescriptor(Number(row.threshold_kw_m2 ?? 0)).color,
    }))
    .filter((row) => Number.isFinite(row.value))

  const sliceThresholdSummary = contourSummary.find((row) => Math.abs(Number(row.threshold_kw_m2 ?? 0) - selectedThreshold) < 1e-9)
  const sliceThresholdPlan = asRecord(sliceThresholdSummary?.plan)
  const sliceThresholdElevation = asRecord(sliceThresholdSummary?.elevation)
  const metadataRows = Object.entries(plotMetadata)
    .filter(([, value]) => !Array.isArray(value) && (typeof value !== 'object' || value === null))
    .map(([key, value]) => ({ label: prettyLabel(key), value: formatMetricValue(value as Primitive) }))

  async function handlePlotExport(target: SVGSVGElement | null, filename: string) {
    if (!target) {
      setActionMessage('This figure is not ready to export yet.')
      return
    }
    try {
      downloadSvgFigure(target, filename)
      setActionMessage(`Saved ${filename}.svg from the stored result snapshot.`)
    } catch {
      setActionMessage('Figure export was not available for this plot.')
    }
  }

  async function handleAddReceptor() {
    if (!inspectionPoint || !onAddJetFireReceptor || !caseRecord.canEdit) {
      return
    }
    setActionMessage('Saving receptor into the editable case inputs...')
    await onAddJetFireReceptor(inspectionPoint)
  }

  function planHoverText() {
    if (!planHover) {
      return 'Hover the plot to inspect x, y, z, and radiation.'
    }
    return `${formatUnitValue(planHover.x, 'm', 2)}, ${formatUnitValue(planHover.y, 'm', 2)}, ${formatUnitValue(planHover.z, 'm', 2)} | ${formatUnitValue(planHover.radiation_kw_m2, 'kW/m²', 3)} | ${planHover.threshold_band ?? 'No threshold band'}${planHover.near_field ? ' | Near-field' : ''}`
  }

  function elevationHoverText() {
    if (!elevationHover) {
      return 'Hover the plot to inspect x, y, z, and radiation.'
    }
    return `${formatUnitValue(elevationHover.x, 'm', 2)}, ${formatUnitValue(elevationHover.y, 'm', 2)}, ${formatUnitValue(elevationHover.z, 'm', 2)} | ${formatUnitValue(elevationHover.radiation_kw_m2, 'kW/m²', 3)} | ${elevationHover.threshold_band ?? 'No threshold band'}${elevationHover.near_field ? ' | Near-field' : ''}`
  }

  const selectedPlanWarningText = activePlanSlice?.warnings?.join(' ') ?? ''
  const selectedElevationWarningText = activeElevationSlice?.warnings?.join(' ') ?? ''
  const displayWarningRows = displayWarnings.length ? displayWarnings : warningItems

  const missingPlan = !activePlanSlice
  const missingElevation = !activeElevationSlice
  const emptySlice = {
    id: "missing",
    label: "Not stored",
    plane: "missing",
    x_values_m: [] as number[],
    flux_grid_kw_m2: [] as number[][],
    contour_lines: [],
    extent: {},
  } as SliceView
  const planSliceForPlot = activePlanSlice ?? emptySlice
  const elevationSliceForPlot = activeElevationSlice ?? emptySlice

  return (
    <div className="stack">
      <InfoBanner tone="warning">{summary.warning}</InfoBanner>
      {actionMessage ? <InfoBanner>{actionMessage}</InfoBanner> : null}
      <div className="result-overview-bar">
        <StatusPill value={formatMetricValue(metrics.model_status)} />
        <div className="chip-row">
          <span className="chip">{caseRecord.result.summary.module_version}</span>
          <span className="chip">{formatDate(caseRecord.result.summary.calculation_timestamp)}</span>
          <span className="chip">{caseRecord.result.summary.run_by}</span>
        </div>
      </div>
      <div className="result-tab-strip" role="tablist" aria-label="Jet fire result sections">
        {TAB_ORDER.map((tab) => (
          <button
            key={tab.id}
            className={`result-tab ${activeTab === tab.id ? 'is-active' : ''}`.trim()}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'summary' ? (
        <div className="stack fire-plot-stack">
          <Panel title="Plan view" description="Bird's-eye view. Source at zero, downwind to the right. Heat bands around the flame." className="jet-fire-plot-panel">
            <EngineeringContourPlot
              title="Plan view"
              axisKey="plan"
              activeSlice={planSliceForPlot}
              flameGeometry={flameGeometry}
              selectedThreshold={selectedThreshold}
              selectedReceptorLabel={selectedReceptorLabel}
              showFilledContours
              showContourLines={false}
              showReceptors={false}
              showFlameEnvelope
              showNearField={false}
              showGrid={true}
              showLabels={false}
              displayScale="linear"
            />
            {missingPlan ? <p className="jet-fire-view-note">Plan geometry is not stored on this result. Run the model again so the flame and heat bands can be drawn.</p> : null}
          </Panel>
          <Panel title="Elevation view" description="Side view of the same free-field jet fire. Scale is 1:1 metres." className="jet-fire-plot-panel">
            <EngineeringContourPlot
              title="Elevation view"
              axisKey="elevation"
              activeSlice={elevationSliceForPlot}
              flameGeometry={flameGeometry}
              selectedThreshold={selectedThreshold}
              selectedReceptorLabel={selectedReceptorLabel}
              showFilledContours
              showContourLines={false}
              showReceptors={false}
              showFlameEnvelope
              showNearField={false}
              showGrid={true}
              showLabels={false}
              displayScale="linear"
            />
            {missingElevation ? <p className="jet-fire-view-note">Elevation geometry is not stored on this result. Run the model again so the flame and heat bands can be drawn.</p> : null}
          </Panel>
          <Panel title="3D view" description="Flame plus heat bands. The 3D plot stays unloaded until you ask for it." className="jet-fire-plot-panel">
            <JetFireScene3DGate flameGeometry={flameGeometry} planSlice={planSliceForPlot} elevationSlice={elevationSliceForPlot} />
          </Panel>
          <div className="metric-grid">

            {summaryCards.map((card) => (
              <MetricCard key={card.label} label={card.label} value={card.value} />
            ))}
          </div>
          <Panel title="Engineer notes" description="Flame length, tilt, distances, and flux stay available after the picture.">
            <div className="narrative-block">
              {asArray<string>(moduleResult.summary_lines).map((line, index) => (
                <p key={`summary-${index}`}>{line}</p>
              ))}
              {interpretationLines.map((line, index) => (
                <p key={`interpretation-${index}`}>{line}</p>
              ))}
            </div>
          </Panel>
        </div>
      ) : null}

      {activeTab === 'plan' ? (
        <div className="jet-fire-view-row">
          <Panel title="Plan view" description="Top-down jet direction and the same injury, escalation, and equipment bands." className="jet-fire-plot-panel">
            <EngineeringContourPlot
              title="Plan view"
              axisKey="plan"
              activeSlice={planSliceForPlot}
              flameGeometry={flameGeometry}
              selectedThreshold={selectedThreshold}
              selectedReceptorLabel={selectedReceptorLabel}
              showFilledContours={showFilledContours}
              showContourLines={showContourLines}
              showReceptors={showReceptors}
              showFlameEnvelope={showFlameEnvelope}
              showNearField={showNearField}
              showGrid={showGrid}
              showLabels={showLabels}
              displayScale={displayScale}
              svgRef={planFigureRef}
              onHoverChange={(point) => setPlanHover(point)}
              onInspectionPoint={(point) => setInspectionPoint(point)}
              onSelectReceptor={(label) => setSelectedReceptorLabel(label)}
            />
          </Panel>
          <Panel title="Plan controls" description="Stored-slice controls and engineering readout for the plan-view plot.">
            <div className="graph-toolbar jet-fire-control-stack">
              <label className="field">
                <span>Display height</span>
                <select value={planSliceId} onChange={(event) => setPlanSliceId(event.target.value)}>
                  {planSlices.map((sliceRow) => (
                    <option key={sliceRow.id} value={sliceRow.id}>
                      {sliceRow.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Selected height</span>
                <input value={formatUnitValue(planSliceForPlot.fixed_z_m, 'm', 2)} readOnly />
              </label>
              <label className="field">
                <span>Threshold set</span>
                <select value={selectedThreshold} onChange={(event) => setSelectedThreshold(Number(event.target.value))}>
                  {displayThresholds.map((threshold) => (
                    <option key={threshold.value_kw_m2} value={threshold.value_kw_m2}>
                      {formatMetricValue(threshold.value_kw_m2)} kW/m²
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Display scale</span>
                <select value={displayScale} onChange={(event) => setDisplayScale(event.target.value as DisplayScale)}>
                  <option value="linear">Linear</option>
                  <option value="log10">Log₁₀ shading</option>
                </select>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={showFilledContours} onChange={(event) => setShowFilledContours(event.target.checked)} />
                <span>Show filled contours</span>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={showContourLines} onChange={(event) => setShowContourLines(event.target.checked)} />
                <span>Show contour lines</span>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={showReceptors} onChange={(event) => setShowReceptors(event.target.checked)} />
                <span>Show receptors</span>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={showFlameEnvelope} onChange={(event) => setShowFlameEnvelope(event.target.checked)} />
                <span>Show flame envelope</span>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={showNearField} onChange={(event) => setShowNearField(event.target.checked)} />
                <span>Show near-field zone</span>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={showGrid} onChange={(event) => setShowGrid(event.target.checked)} />
                <span>Show grid</span>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={showLabels} onChange={(event) => setShowLabels(event.target.checked)} />
                <span>Show receptor labels</span>
              </label>
              <div className="button-row">
                <button className="secondary-button" type="button" onClick={() => void handlePlotExport(planFigureRef.current, `${caseRecord.title}-plan-view`)}>
                  Export figure
                </button>
                <button className="ghost-button" type="button" onClick={() => setActionMessage(selectedPlanWarningText || 'No additional slice-specific warnings were recorded.')}>
                  Slice warnings
                </button>
              </div>
            </div>
            <MetadataList
              rows={[
                { label: 'Fuel', value: formatMetricValue(plotMetadata.fuel as Primitive) },
                { label: 'Heat release rate', value: formatUnitValue(plotMetadata.heat_release_kw as Primitive, 'kW', 1) },
                { label: 'Flame length', value: formatUnitValue(plotMetadata.flame_length_m as Primitive, 'm', 2) },
                { label: 'Wind', value: formatUnitValue(asNumber(flameGeometry.wind_speed_m_s), 'm/s', 1) },
                { label: 'Tilt', value: formatUnitValue(asNumber(flameGeometry.tilt_angle_deg), 'deg', 1) },
                { label: 'Receptors', value: receptorNameList(receptorRows).join(', ') || 'None' },
                { label: 'Source point', value: JSON.stringify(plotMetadata.source_point_coordinates ?? {}) },
                { label: 'Hovered point', value: planHoverText() },
                {
                  label: 'Inspection point',
                  value: inspectionPoint
                    ? `${formatUnitValue(inspectionPoint.x, 'm', 2)}, ${formatUnitValue(inspectionPoint.y, 'm', 2)}, ${formatUnitValue(inspectionPoint.z, 'm', 2)}`
                    : 'Click the plot to place a temporary probe point.',
                },
              ]}
            />
            {selectedPlanWarningText ? <InfoBanner>{selectedPlanWarningText}</InfoBanner> : null}
            <Panel title="Legend" description="Consequence bands remain labeled for black-and-white report clarity.">
              <CompactLegend thresholds={displayThresholds} />
            </Panel>
            <div className="button-column">
              <button className="primary-button" type="button" disabled={!inspectionPoint || !caseRecord.canEdit || !onAddJetFireReceptor} onClick={() => void handleAddReceptor()}>
                Add as receptor
              </button>
              {!caseRecord.canEdit ? (
                <InfoBanner tone="warning">Issued cases are read-only. Clone the case before adding receptors from the plan view.</InfoBanner>
              ) : null}
            </div>
          </Panel>
        </div>
      ) : null}

      {activeTab === 'elevation' ? (
        <div className="jet-fire-view-row">
          <Panel title="Elevation view" description="Ground, leak, and the wind-tilted jet, with heat bands around the flame." className="jet-fire-plot-panel">
            <EngineeringContourPlot
              title="Elevation view"
              axisKey="elevation"
              activeSlice={elevationSliceForPlot}
              flameGeometry={flameGeometry}
              selectedThreshold={selectedThreshold}
              selectedReceptorLabel={selectedReceptorLabel}
              showFilledContours={showFilledContours}
              showContourLines={showContourLines}
              showReceptors={showReceptors}
              showFlameEnvelope={showFlameEnvelope}
              showNearField={showNearField}
              showGrid={showGrid}
              showLabels={showLabels}
              displayScale={displayScale}
              svgRef={elevationFigureRef}
              onHoverChange={(point) => setElevationHover(point)}
              onInspectionPoint={(point) => setInspectionPoint(point)}
              onSelectReceptor={(label) => setSelectedReceptorLabel(label)}
            />
          </Panel>
          <Panel title="Elevation controls" description="Stored vertical slices and projected receptor overlays.">
            <div className="graph-toolbar jet-fire-control-stack">
              <label className="field">
                <span>Slice plane</span>
                <select value={elevationSliceId} onChange={(event) => setElevationSliceId(event.target.value)}>
                  {elevationSlices.map((sliceRow) => (
                    <option key={sliceRow.id} value={sliceRow.id}>
                      {sliceRow.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Selected receptor slice</span>
                <select
                  value=""
                  onChange={(event) => {
                    const target = elevationSlices.find((sliceRow) => sliceRow.id === event.target.value)
                    if (target) {
                      setElevationSliceId(target.id)
                    }
                  }}
                >
                  <option value="">Select saved receptor-aligned slice</option>
                  {elevationSlices
                    .filter((sliceRow) => sliceRow.fixed_y_m !== undefined && Math.abs(sliceRow.fixed_y_m ?? 0) > 1e-9)
                    .map((sliceRow) => (
                      <option key={sliceRow.id} value={sliceRow.id}>
                        {sliceRow.label}
                      </option>
                    ))}
                </select>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={showFlameEnvelope} onChange={(event) => setShowFlameEnvelope(event.target.checked)} />
                <span>Show flame envelope</span>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={showReceptors} onChange={(event) => setShowReceptors(event.target.checked)} />
                <span>Show projected receptors</span>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={showGrid} onChange={(event) => setShowGrid(event.target.checked)} />
                <span>Show ground/grid lines</span>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={showLabels} onChange={(event) => setShowLabels(event.target.checked)} />
                <span>Show contour labels</span>
              </label>
              <div className="button-row">
                <button className="secondary-button" type="button" onClick={() => void handlePlotExport(elevationFigureRef.current, `${caseRecord.title}-elevation-view`)}>
                  Export figure
                </button>
                <button className="ghost-button" type="button" onClick={() => setActionMessage(selectedElevationWarningText || 'No additional slice-specific warnings were recorded.')}>
                  Slice warnings
                </button>
              </div>
            </div>
            <MetadataList
              rows={[
                { label: 'Selected y slice', value: formatUnitValue(elevationSliceForPlot.fixed_y_m, 'm', 2) },
                { label: 'Wind', value: formatUnitValue(asNumber(flameGeometry.wind_speed_m_s), 'm/s', 1) },
                { label: 'Tilt', value: formatUnitValue(asNumber(flameGeometry.tilt_angle_deg), 'deg', 1) },
                { label: 'Receptors', value: receptorNameList(receptorRows).join(', ') || 'None' },
                { label: 'Hovered point', value: elevationHoverText() },
                {
                  label: 'Inspection point',
                  value: inspectionPoint
                    ? `${formatUnitValue(inspectionPoint.x, 'm', 2)}, ${formatUnitValue(inspectionPoint.y, 'm', 2)}, ${formatUnitValue(inspectionPoint.z, 'm', 2)}`
                    : 'Click the plot to place a temporary probe point.',
                },
                { label: 'Model mode', value: formatMetricValue(plotMetadata.model_mode as Primitive) },
              ]}
            />
            {selectedElevationWarningText ? <InfoBanner>{selectedElevationWarningText}</InfoBanner> : null}
            <Panel title="Legend" description="Highest-consequence bands remain highest in the legend order.">
              <CompactLegend thresholds={displayThresholds} />
            </Panel>
          </Panel>
        </div>
      ) : null}


      {activeTab === 'scene' ? (
        <Panel title="3D view" description="Rotate the same free-field jet fire. The flame is a cone along the calculated axis. Radiation shells are screening envelopes, not CFD." className="jet-fire-plot-panel">
          <div className="jet-fire-view-row">
            <JetFireScene3DGate flameGeometry={flameGeometry} planSlice={planSliceForPlot} elevationSlice={elevationSliceForPlot} />
            <JetFireContextCard
              flameGeometry={flameGeometry}
              receptorRows={receptorRows}
              note="Screening 3D envelope built from the stored plan and elevation radiation grids, revolved about the flame axis. Not a CFD flame."
            />
          </div>
        </Panel>
      ) : null}

      {activeTab === 'distance' ? (
        <div className="stack">
          <EngineeringLineChart title="Radiation vs distance" lines={distanceLines} thresholds={displayThresholds} receptorMarkers={receptorMarkers} />
          <EngineeringBarChart title="Threshold contour distance" rows={thresholdBars} />
        </div>
      ) : null}

      {activeTab === 'receptors' ? (
        <div className="stack">
          <DataTable
            title="Receptor results"
            description="Saved receptor radiation with direct links into the current plan and elevation views."
            clickableKey="label"
            selectedKey={selectedReceptorLabel}
            onSelect={(value) => setSelectedReceptorLabel(value)}
            columns={[
              { key: 'label', label: 'Receptor' },
              {
                key: 'band_preview',
                label: 'Band preview',
                render: (row) => <SmallBandBar value={Number(row.selected_radiation_kw_m2 ?? 0)} />,
              },
              { key: 'x_distance_m', label: 'X (m)', align: 'right' },
              { key: 'crosswind_distance_m', label: 'Y (m)', align: 'right' },
              { key: 'receptor_height_m', label: 'Z (m)', align: 'right' },
              { key: 'selected_radiation_kw_m2', label: 'Radiation (kW/m²)', align: 'right' },
              { key: 'threshold_band', label: 'Threshold band' },
              { key: 'distance_to_source_m', label: 'Distance to source (m)', align: 'right' },
              { key: 'near_field_flag', label: 'Near-field flag' },
              {
                key: 'slice_visibility',
                label: 'Visible in slices',
                render: (row) => {
                  const onPlan = Math.abs(Number(row.receptor_height_m ?? 0) - Number(planSliceForPlot.fixed_z_m ?? 0)) < 1e-9
                  const onElevation = Math.abs(Number(row.crosswind_distance_m ?? 0) - Number(elevationSliceForPlot.fixed_y_m ?? 0)) < 1e-9
                  return `${onPlan ? 'Plan' : 'Projected'} / ${onElevation ? 'Elevation' : 'Projected'}`
                },
              },
              { key: 'notes', label: 'Notes' },
            ]}
            rows={receptorRows}
          />
        </div>
      ) : null}

      {activeTab === 'thresholds' ? (
        <div className="stack">
          <DataTable
            title="Threshold contours"
            description="Plan and elevation summaries for the stored default slices."
            columns={[
              { key: 'threshold_kw_m2', label: 'Threshold (kW/m²)', align: 'right' },
              { key: 'label', label: 'Consequence label' },
              {
                key: 'plan_max_downflame_distance_m',
                label: 'Plan max down-flame (m)',
                align: 'right',
                render: (row) => formatUnitValue(asNumber(asRecord(row.plan)?.max_downflame_distance_m), 'm', 2),
              },
              {
                key: 'plan_max_crosswind_distance_m',
                label: 'Plan max crosswind (m)',
                align: 'right',
                render: (row) => formatUnitValue(asNumber(asRecord(row.plan)?.max_crosswind_distance_m), 'm', 2),
              },
              {
                key: 'plan_area_m2',
                label: 'Plan area (m²)',
                align: 'right',
                render: (row) => formatUnitValue(asNumber(asRecord(row.plan)?.approximate_area_m2), 'm²', 1),
              },
              {
                key: 'elevation_max_downflame_distance_m',
                label: 'Elevation max down-flame (m)',
                align: 'right',
                render: (row) => formatUnitValue(asNumber(asRecord(row.elevation)?.max_downflame_distance_m), 'm', 2),
              },
              {
                key: 'elevation_max_height_m',
                label: 'Elevation max height (m)',
                align: 'right',
                render: (row) => formatUnitValue(asNumber(asRecord(row.elevation)?.max_height_m), 'm', 2),
              },
              {
                key: 'contour_available',
                label: 'Contour available',
                render: (row) =>
                  asRecord(row.plan)?.contour_available || asRecord(row.elevation)?.contour_available ? 'Yes' : 'No',
              },
              { key: 'notes', label: 'Notes' },
            ]}
            rows={contourSummary}
          />
          <Panel title="Selected threshold readout" description="Quick summary for the currently emphasized threshold in the plan and elevation views.">
            <div className="two-column">
              <div className="readout-card-grid">
                <article className="readout-card">
                  <span>Plan max down-flame</span>
                  <strong>{formatUnitValue(asNumber(sliceThresholdPlan?.max_downflame_distance_m), 'm', 2)}</strong>
                </article>
                <article className="readout-card">
                  <span>Plan max crosswind</span>
                  <strong>{formatUnitValue(asNumber(sliceThresholdPlan?.max_crosswind_distance_m), 'm', 2)}</strong>
                </article>
              </div>
              <div className="readout-card-grid">
                <article className="readout-card">
                  <span>Elevation max down-flame</span>
                  <strong>{formatUnitValue(asNumber(sliceThresholdElevation?.max_downflame_distance_m), 'm', 2)}</strong>
                </article>
                <article className="readout-card">
                  <span>Elevation max height</span>
                  <strong>{formatUnitValue(asNumber(sliceThresholdElevation?.max_height_m), 'm', 2)}</strong>
                </article>
              </div>
            </div>
          </Panel>
        </div>
      ) : null}

      {activeTab === 'assumptions' ? (
        <div className="stack">
          {displayWarningRows.length ? (
            <Panel title="Warnings" description="Saved engineering warnings and display-specific cautions.">
              <div className="list-stack">
                {displayWarningRows.map((warning, index) => (
                  <div key={`${warning.code ?? 'warning'}-${index}`} className="list-row">
                    <div>
                      <strong>{warning.message}</strong>
                      <span>{warning.code ?? prettyLabel(String(warning.severity ?? 'info'))}</span>
                    </div>
                    <span className={`status-pill ${severityTone(warning.severity)}`.trim()}>{warning.severity ?? 'info'}</span>
                  </div>
                ))}
              </div>
            </Panel>
          ) : null}
          <div className="two-column">
            <Panel title="Assumptions" description="Saved assumptions, default selections, and display caveats.">
              <div className="narrative-block">
                {assumptions.map((line, index) => (
                  <p key={`assumption-${index}`}>{line}</p>
                ))}
                {applicabilityNotes.map((line, index) => (
                  <p key={`applicability-${index}`}>{line}</p>
                ))}
              </div>
            </Panel>
            <Panel title="Methodology and interpretation" description="Saved calculation basis notes that travel with the result snapshot.">
              <div className="narrative-block">
                {methodLines.map((line, index) => (
                  <p key={`method-${index}`}>{line}</p>
                ))}
                {interpretationLines.map((line, index) => (
                  <p key={`note-${index}`}>{line}</p>
                ))}
              </div>
            </Panel>
          </div>
          <Panel title="References" description="Reference lines saved from the Jet Fire module output.">
            <div className="narrative-block">
              {references.map((line, index) => (
                <p key={`reference-${index}`}>{line}</p>
              ))}
            </div>
          </Panel>
        </div>
      ) : null}

      {activeTab === 'export' ? (
        <div className="stack">
          <Panel title="Export-ready plot data" description="The portal rebuilds PDF and XLSX outputs from this stored visualisation snapshot only.">
            <div className="two-column">
              <MetadataList rows={metadataRows} />
              <MetadataList
                rows={[
                  { label: 'Plan slices stored', value: String(planSlices.length) },
                  { label: 'Elevation slices stored', value: String(elevationSlices.length) },
                  { label: 'Default plan slice', value: formatUnitValue(planSliceForPlot.fixed_z_m, 'm', 2) },
                  { label: 'Default elevation slice', value: formatUnitValue(elevationSliceForPlot.fixed_y_m, 'm', 2) },
                  { label: 'Thresholds stored', value: displayThresholds.map((row) => formatMetricValue(row.value_kw_m2)).join(', ') },
                ]}
              />
            </div>
          </Panel>
          <InfoBanner tone="warning">
            Radiation contours are calculated for the displayed plane only. Plan-view contours are calculated at the selected height. Elevation-view contours are calculated at the selected vertical slice. Do not use the displayed contour as a three-dimensional envelope without engineering review.
          </InfoBanner>
          <Panel title="Export sheets and graphics" description="These saved data structures feed the module-aware PDF and XLSX outputs.">
            <div className="detail-list">
              <div>
                <strong>PDF content</strong>
                <span>Summary cards, plan view, elevation view, radiation-vs-distance chart, receptor table, contour summary, methodology, warnings, and references.</span>
              </div>
              <div>
                <strong>XLSX sheets</strong>
                <span>Summary, Plan View Grid, Elevation View Grid, Contour Summary, Plot Metadata, inputs, receptor results, thresholds, warnings, and references.</span>
              </div>
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  )
}
