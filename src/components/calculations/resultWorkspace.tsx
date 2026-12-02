import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { CSEMEMResultWorkspace } from './CSEMEMResultWorkspace'
import { EERATRResultWorkspace } from './EERATRResultWorkspace'
import { FireExplosionStudyResultWorkspace } from './FireExplosionStudyResultWorkspace'
import { HAZIDResultWorkspace } from './HAZIDResultWorkspace'
import { JetFireResultWorkspace, type JetFireProbePoint } from './JetFireResultWorkspace'
import { SmokeFireResultWorkspace } from './SmokeFireResultWorkspace'
import { PoolFireResultWorkspace } from './PoolFireResultWorkspace'
import { LeakFrequencyResultWorkspace } from './LeakFrequencyResultWorkspace'
import { OilSpillResultWorkspace } from './OilSpillResultWorkspace'
import { ProcessSafetyMonteCarloLabResultWorkspace } from './ProcessSafetyMonteCarloLabResultWorkspace'
import { ProcessThermodynamicsResultWorkspace } from './ProcessThermodynamicsResultWorkspace'
import { QRAResultWorkspace } from './QRAResultWorkspace'
import { ReleaseFlowResultWorkspace } from './ReleaseFlowResultWorkspace'
import type { CaseRecord } from './types'
import { ChartPlaceholder, EmptyState, InfoBanner, MetricCard, Panel, RiskMatrix, StatusPill } from './ui'

type ResultSummary = NonNullable<NonNullable<CaseRecord['result']>['summary']>
type TableRow = Record<string, unknown>
type PlotType = 'centerline' | 'width' | 'height' | 'threshold' | 'poi' | 'timeHistory'
type ResultTab = 'summary' | 'tables' | 'graphs' | 'spatial' | 'methodology' | 'notes'
type SpatialMode = 'thresholdFootprint' | 'multiThreshold' | 'weatherOverlay' | 'poiOverlay' | 'verticalSlice'
type LabelDensity = 'low' | 'medium' | 'high'
type Alignment = 'left' | 'right'
type Primitive = boolean | number | string | null | undefined

type TableColumn = {
  key: string
  label: string
  align?: Alignment
  format?: (value: unknown, row: TableRow) => string
}

type Point = {
  x: number
  y: number
}

type PlotLine = {
  color: string
  dashArray?: string
  emphasis?: boolean
  label: string
  points: Point[]
}

type PlotAnnotation = {
  color: string
  label: string
  x: number
  y: number
}

type ThresholdGuide = {
  color: string
  label: string
  value: number
}

type PlotBar = {
  color: string
  label: string
  value: number
}

type OverlayMarker = {
  color: string
  label: string
  value: number
}

type SpatialExtent = {
  x_max: number
  x_min: number
  y_max: number
  y_min: number
}

type ContourSegment = {
  level: number
  x1: number
  x2: number
  y1: number
  y2: number
}

type GasThresholdRow = {
  concentration_ppm: number
  distance_m: number | null
  height_m: number | null
  width_m: number | null
}

type GasPoiRow = {
  comments?: string | null
  concentration: number
  name: string
  threshold_ratio?: number | null
  x: number
  y: number
  z: number
}

type DistanceResultRow = {
  centerline_concentration_ppm: number
  distance_m: number
}

type WeatherComparisonRow = {
  max_centerline_concentration_ppm: number
  max_centerline_distance_m: number
  selected_endpoint_distance_m?: number | null
  stability_class: string
  weather_case: string
  wind_speed_m_s: number
}

type CaseComparisonProfile = {
  case_name: string
  centerline_concentration_kg_m3: number[]
  centerline_concentration_ppm: number[]
  height_m: number[]
  max_centerline_concentration_ppm: number
  max_centerline_distance_m: number
  stability_class: string
  threshold_distances_ppm: Record<string, number | null>
  width_full_m: number[]
  width_half_m: number[]
  wind_speed_m_s: number
  x_m: number[]
}

type GasPlotMetadata = {
  default_case_name?: string
  plot_availability?: Record<string, boolean>
  selected_endpoint_ppm?: number
  unavailable_reasons?: Record<string, string>
  units?: Record<string, string>
}

type GasSpatialData = {
  available?: boolean
  contour_grids?: {
    selected_case_concentration_ppm?: number[][]
    selected_case_name?: string
    weather_overlay_grids?: Record<string, number[][]>
  }
  contour_levels?: number[]
  default_extent?: SpatialExtent
  default_slice_height_m?: number
  poi_points?: Array<{ comments?: string; name: string; x: number; y: number; z?: number }>
  release_point?: { x: number; y: number }
  selected_endpoint_ppm?: number
  wind_vector?: { dx: number; dy: number; speed_m_s: number }
  x_grid_m?: number[]
  y_grid_m?: number[]
}

type GasOutputs = {
  cloud_height_m_at_selected_endpoint?: number | null
  cloud_width_m_at_selected_endpoint?: number | null
  distance_0p5x_endpoint_m?: number | null
  distance_1p0x_endpoint_m?: number | null
  distance_results_table?: DistanceResultRow[]
  dominant_endpoint_distance_m?: number | null
  dominant_endpoint_ppm?: number | null
  effective_source_mass_rate_kg_s?: number | null
  max_centerline_concentration_ppm?: number | null
  max_centerline_distance_m?: number | null
  mixture_mw_g_mol?: number | null
  plume_travel_direction?: string | null
  release_type?: string | null
  selected_endpoint_distance_m?: number | null
  selected_endpoint_ppm?: number | null
  threshold_results_table?: GasThresholdRow[]
  weather_case_comparison_table?: WeatherComparisonRow[]
}

type GasSeries = {
  case_comparison_profiles?: CaseComparisonProfile[]
  centerline_concentration_profile?: {
    concentration_kg_m3?: number[]
    concentration_ppm?: number[]
    x_m?: number[]
  }
  distance_of_interest_profile?: DistanceResultRow[]
  height_profile?: {
    height_m?: number[]
    x_m?: number[]
  }
  width_profile?: {
    full_width_m?: number[]
    half_width_m?: number[]
    x_m?: number[]
  }
}

type GasModuleResult = {
  applicability_notes?: string[]
  concentrations_of_interest?: number[]
  distances_of_interest?: number[]
  inputs_used?: Record<string, unknown>
  interpretation_lines?: string[]
  method_lines?: string[]
  mode?: string
  outputs?: GasOutputs
  plot_metadata?: GasPlotMetadata
  poi_results?: GasPoiRow[]
  series?: GasSeries
  spatial_data?: GasSpatialData
  summary_lines?: string[]
  threshold_results?: GasThresholdRow[]
  title?: string
  warnings?: string[]
  weather_case_name?: string | null
}

const TAB_ORDER: Array<{ id: ResultTab; label: string }> = [
  { id: 'summary', label: 'Summary' },
  { id: 'tables', label: 'Tables' },
  { id: 'graphs', label: 'Graphs' },
  { id: 'spatial', label: 'Spatial View' },
  { id: 'methodology', label: 'Methodology' },
  { id: 'notes', label: 'Plot Notes' },
]

const PLOT_OPTIONS: Array<{ id: PlotType; label: string }> = [
  { id: 'centerline', label: 'Centerline concentration vs downwind distance' },
  { id: 'width', label: 'Cloud width vs downwind distance' },
  { id: 'height', label: 'Cloud height vs downwind distance' },
  { id: 'threshold', label: 'Threshold distance comparison' },
  { id: 'poi', label: 'POI concentration plot' },
  { id: 'timeHistory', label: 'Time history' },
]

const SPATIAL_OPTIONS: Array<{ id: SpatialMode; label: string; disabled?: boolean }> = [
  { id: 'thresholdFootprint', label: 'Threshold footprint only' },
  { id: 'multiThreshold', label: 'Multi-threshold contours' },
  { id: 'weatherOverlay', label: 'Weather case overlay' },
  { id: 'poiOverlay', label: 'Receptor / POI overlay' },
  { id: 'verticalSlice', label: 'Vertical slice placeholder', disabled: true },
]

const CASE_COLORS = ['#1e5a83', '#d97706', '#0f766e', '#7c3aed', '#b45309']
const CASE_DASHES = ['', '8 5', '4 4', '10 6 2 6', '3 5']
const LABEL_DENSITY_STEP: Record<LabelDensity, number> = { low: 18, medium: 10, high: 6 }

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function formatDate(value?: string | null) {
  if (!value) {
    return 'Not yet recorded'
  }
  return new Date(value).toLocaleString()
}

function formatMetricValue(value: Primitive, maximumFractionDigits = 6) {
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

function prettyLabel(key: string) {
  return key.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}

function formatThresholdKey(value: number) {
  return value.toFixed(6)
}

function getGasModuleResult(summary: ResultSummary): GasModuleResult | null {
  const candidate = asRecord(summary.module_result)
  if (!candidate) {
    return null
  }
  const series = asRecord(candidate.series)
  const outputs = asRecord(candidate.outputs)
  if (!series || !outputs) {
    return null
  }
  return candidate as unknown as GasModuleResult
}

function primitiveToText(value: unknown) {
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number') {
    return formatMetricValue(value)
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (value === null || value === undefined) {
    return 'Not available'
  }
  return JSON.stringify(value)
}

function formatTableCell(value: unknown) {
  if (typeof value === 'number') {
    return formatMetricValue(value)
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (value === null || value === undefined || value === '') {
    return 'Not available'
  }
  if (Array.isArray(value)) {
    return value.map((entry) => primitiveToText(entry)).join(', ')
  }
  if (typeof value === 'object') {
    return JSON.stringify(value)
  }
  return String(value)
}

function buildCsv(columns: TableColumn[], rows: TableRow[]) {
  const header = columns.map((column) => `"${column.label.replace(/"/g, '""')}"`).join(',')
  const lines = rows.map((row) =>
    columns
      .map((column) => {
        const rawValue = row[column.key]
        return `"${formatTableCell(rawValue).replace(/"/g, '""')}"`
      })
      .join(','),
  )
  return [header, ...lines].join('\n')
}

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      return
    }
  }
}

function materialDescriptor(inputsUsed: Record<string, unknown>, mode: string) {
  const composition = Array.isArray(inputsUsed.composition) ? inputsUsed.composition : []
  const primary = asRecord(composition[0])
  const componentName = primary ? asString(primary.component) : null
  if (componentName && composition.length > 1) {
    return `${componentName}-rich blend / ${mode}`
  }
  if (componentName) {
    return `${componentName} / ${mode}`
  }
  return mode
}

function normalizeProfile(profile: CaseComparisonProfile): CaseComparisonProfile {
  return profile
}

function buildSelectedProfile(result: GasModuleResult): CaseComparisonProfile {
  const selectedName = result.weather_case_name || result.plot_metadata?.default_case_name || 'Selected weather case'
  const thresholdDistances: Record<string, number | null> = {}
  for (const row of result.threshold_results ?? []) {
    thresholdDistances[formatThresholdKey(row.concentration_ppm)] = row.distance_m
  }
  return {
    case_name: selectedName,
    centerline_concentration_kg_m3: result.series?.centerline_concentration_profile?.concentration_kg_m3 ?? [],
    centerline_concentration_ppm: result.series?.centerline_concentration_profile?.concentration_ppm ?? [],
    height_m: result.series?.height_profile?.height_m ?? [],
    max_centerline_concentration_ppm: asNumber(result.outputs?.max_centerline_concentration_ppm) ?? 0,
    max_centerline_distance_m: asNumber(result.outputs?.max_centerline_distance_m) ?? 0,
    stability_class: asString(result.inputs_used?.stability_class) ?? 'D',
    threshold_distances_ppm: thresholdDistances,
    width_full_m: result.series?.width_profile?.full_width_m ?? [],
    width_half_m: result.series?.width_profile?.half_width_m ?? [],
    wind_speed_m_s: asNumber(result.inputs_used?.wind_speed_m_s) ?? 0,
    x_m: result.series?.centerline_concentration_profile?.x_m ?? [],
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function tickStep(range: number, targetTicks: number) {
  if (!Number.isFinite(range) || range <= 0) {
    return 1
  }
  const raw = range / Math.max(targetTicks, 1)
  const exponent = Math.floor(Math.log10(raw))
  const base = 10 ** exponent
  const normalized = raw / base
  if (normalized < 1.5) {
    return base
  }
  if (normalized < 3) {
    return 2 * base
  }
  if (normalized < 7) {
    return 5 * base
  }
  return 10 * base
}

function buildLinearTicks(min: number, max: number, targetTicks = 6) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return [0, 1]
  }
  if (min === max) {
    return [min, min + 1]
  }
  const step = tickStep(max - min, targetTicks)
  const start = Math.floor(min / step) * step
  const end = Math.ceil(max / step) * step
  const values: number[] = []
  for (let current = start; current <= end + step * 0.5; current += step) {
    values.push(Number(current.toFixed(12)))
  }
  return values
}

function buildLogTicks(min: number, max: number) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max <= 0) {
    return [1, 10]
  }
  const start = Math.floor(Math.log10(min))
  const end = Math.ceil(Math.log10(max))
  const values: number[] = []
  for (let exponent = start; exponent <= end; exponent += 1) {
    values.push(10 ** exponent)
  }
  return values
}

function buildLogMinorTicks(min: number, max: number) {
  const major = buildLogTicks(min, max)
  const values: number[] = []
  for (let index = 0; index < major.length - 1; index += 1) {
    const base = major[index]
    for (let multiplier = 2; multiplier < 10; multiplier += 1) {
      const tick = base * multiplier
      if (tick > min && tick < max) {
        values.push(tick)
      }
    }
  }
  return values
}

function svgPath(points: Point[], xScale: (value: number) => number, yScale: (value: number) => number) {
  return points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${xScale(point.x).toFixed(2)} ${yScale(point.y).toFixed(2)}`)
    .join(' ')
}

function arrayMax(values: number[]) {
  return values.reduce((max, value) => (Number.isFinite(value) ? Math.max(max, value) : max), Number.NEGATIVE_INFINITY)
}

function arrayMin(values: number[]) {
  return values.reduce((min, value) => (Number.isFinite(value) ? Math.min(min, value) : min), Number.POSITIVE_INFINITY)
}

function toDisplayRow(key: string, value: unknown, unit?: string | null): TableRow {
  return { parameter: prettyLabel(key), value: unit ? formatUnitValue(value as Primitive, unit) : formatTableCell(value) }
}

function flattenScalarInputs(inputsUsed: Record<string, unknown>) {
  return Object.entries(inputsUsed)
    .filter(([, value]) => !Array.isArray(value) && (typeof value !== 'object' || value === null))
    .map(([key, value]) => ({ key, value }))
}

function serializeGridPoint(value: number, min: number, max: number) {
  if (!Number.isFinite(value) || max <= min) {
    return 0
  }
  return clamp((value - min) / (max - min), 0, 1)
}

function heatColor(ratio: number) {
  const hue = 210 - ratio * 165
  const saturation = 72
  const lightness = 92 - ratio * 38
  return `hsl(${hue.toFixed(0)} ${saturation}% ${lightness.toFixed(0)}%)`
}

function interpolateEdge(pointA: Point, valueA: number, pointB: Point, valueB: number, level: number): Point {
  if (valueA === valueB) {
    return { x: (pointA.x + pointB.x) / 2, y: (pointA.y + pointB.y) / 2 }
  }
  const ratio = clamp((level - valueA) / (valueB - valueA), 0, 1)
  return {
    x: pointA.x + (pointB.x - pointA.x) * ratio,
    y: pointA.y + (pointB.y - pointA.y) * ratio,
  }
}

function buildContourSegments(grid: number[][], xGrid: number[], yGrid: number[], level: number, step: number) {
  const segments: ContourSegment[] = []
  for (let yIndex = 0; yIndex < yGrid.length - step; yIndex += step) {
    for (let xIndex = 0; xIndex < xGrid.length - step; xIndex += step) {
      const p0 = { x: xGrid[xIndex], y: yGrid[yIndex] }
      const p1 = { x: xGrid[xIndex + step], y: yGrid[yIndex] }
      const p2 = { x: xGrid[xIndex + step], y: yGrid[yIndex + step] }
      const p3 = { x: xGrid[xIndex], y: yGrid[yIndex + step] }
      const v0 = grid[yIndex]?.[xIndex]
      const v1 = grid[yIndex]?.[xIndex + step]
      const v2 = grid[yIndex + step]?.[xIndex + step]
      const v3 = grid[yIndex + step]?.[xIndex]
      if ([v0, v1, v2, v3].some((value) => !Number.isFinite(value))) {
        continue
      }

      const index =
        (Number(v0 >= level) << 0) |
        (Number(v1 >= level) << 1) |
        (Number(v2 >= level) << 2) |
        (Number(v3 >= level) << 3)

      if (index === 0 || index === 15) {
        continue
      }

      const edgePoints = [
        interpolateEdge(p0, v0, p1, v1, level),
        interpolateEdge(p1, v1, p2, v2, level),
        interpolateEdge(p2, v2, p3, v3, level),
        interpolateEdge(p3, v3, p0, v0, level),
      ]

      const segmentMap: Record<number, Array<[number, number]>> = {
        1: [[3, 0]],
        2: [[0, 1]],
        3: [[3, 1]],
        4: [[1, 2]],
        5: [
          [3, 2],
          [0, 1],
        ],
        6: [[0, 2]],
        7: [[3, 2]],
        8: [[2, 3]],
        9: [[0, 2]],
        10: [
          [0, 3],
          [1, 2],
        ],
        11: [[1, 2]],
        12: [[3, 1]],
        13: [[0, 1]],
        14: [[3, 0]],
      }

      for (const [fromEdge, toEdge] of segmentMap[index] ?? []) {
        const fromPoint = edgePoints[fromEdge]
        const toPoint = edgePoints[toEdge]
        segments.push({ level, x1: fromPoint.x, x2: toPoint.x, y1: fromPoint.y, y2: toPoint.y })
      }
    }
  }
  return segments
}

function computeAutoExtent(grid: number[][], xGrid: number[], yGrid: number[], threshold: number, fallback: SpatialExtent) {
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  for (let rowIndex = 0; rowIndex < grid.length; rowIndex += 1) {
    for (let columnIndex = 0; columnIndex < (grid[rowIndex]?.length ?? 0); columnIndex += 1) {
      if ((grid[rowIndex]?.[columnIndex] ?? Number.NEGATIVE_INFINITY) >= threshold) {
        minX = Math.min(minX, xGrid[columnIndex] ?? fallback.x_min)
        maxX = Math.max(maxX, xGrid[columnIndex] ?? fallback.x_max)
        minY = Math.min(minY, yGrid[rowIndex] ?? fallback.y_min)
        maxY = Math.max(maxY, yGrid[rowIndex] ?? fallback.y_max)
      }
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minY) || !Number.isFinite(maxY)) {
    return fallback
  }

  const padX = Math.max((maxX - minX) * 0.15, 25)
  const padY = Math.max((maxY - minY) * 0.15, 25)
  return {
    x_max: maxX + padX,
    x_min: Math.max(fallback.x_min, minX - padX),
    y_max: maxY + padY,
    y_min: minY - padY,
  }
}

function PlotTabs({ active, onChange }: { active: ResultTab; onChange: (value: ResultTab) => void }) {
  return (
    <div className="result-tab-strip" role="tablist" aria-label="Result sections">
      {TAB_ORDER.map((tab) => (
        <button
          key={tab.id}
          className={`result-tab ${active === tab.id ? 'is-active' : ''}`.trim()}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

function SortableDataTable({
  columns,
  description,
  rows,
  title,
}: {
  columns: TableColumn[]
  description?: string
  rows: TableRow[]
  title: string
}) {
  const [sortKey, setSortKey] = useState<string>(columns[0]?.key ?? '')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')
  const [copyMessage, setCopyMessage] = useState<string | null>(null)

  const sortedRows = [...rows].sort((left, right) => {
    const leftValue = left[sortKey]
    const rightValue = right[sortKey]
    const leftNumber = typeof leftValue === 'number' ? leftValue : Number.NaN
    const rightNumber = typeof rightValue === 'number' ? rightValue : Number.NaN
    if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
      return sortDirection === 'asc' ? leftNumber - rightNumber : rightNumber - leftNumber
    }
    const leftText = formatTableCell(leftValue).toLowerCase()
    const rightText = formatTableCell(rightValue).toLowerCase()
    return sortDirection === 'asc' ? leftText.localeCompare(rightText) : rightText.localeCompare(leftText)
  })

  async function handleCopy() {
    await copyText(buildCsv(columns, sortedRows))
    setCopyMessage('Copied table to clipboard.')
    window.setTimeout(() => setCopyMessage(null), 1600)
  }

  return (
    <section className="engineering-table-card">
      <div className="engineering-table-header">
        <div>
          <h3>{title}</h3>
          {description ? <p>{description}</p> : null}
        </div>
        <div className="engineering-table-actions">
          {copyMessage ? <span className="engineering-copy-status">{copyMessage}</span> : null}
          <button className="secondary-button" type="button" onClick={() => void handleCopy()}>
            Copy table
          </button>
        </div>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} className={column.align === 'right' ? 'is-right' : ''}>
                  <button
                    className={`table-sort-button ${sortKey === column.key ? 'is-active' : ''}`.trim()}
                    type="button"
                    onClick={() => {
                      if (sortKey === column.key) {
                        setSortDirection((current) => (current === 'asc' ? 'desc' : 'asc'))
                        return
                      }
                      setSortKey(column.key)
                      setSortDirection('asc')
                    }}
                  >
                    {column.label}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row, rowIndex) => (
              <tr key={`${title}-${rowIndex}`}>
                {columns.map((column) => {
                  const value = row[column.key]
                  return (
                    <td key={column.key} className={column.align === 'right' ? 'is-right' : ''}>
                      {column.format ? column.format(value, row) : formatTableCell(value)}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function EngineeringLinePlot({
  annotations,
  emptyMessage,
  lines,
  logY,
  svgRef,
  thresholdGuides,
  title,
  xLabel,
  yLabel,
  showLegend = true,
  showMarkers = true,
}: {
  annotations: PlotAnnotation[]
  emptyMessage: string
  lines: PlotLine[]
  logY: boolean
  svgRef: React.MutableRefObject<SVGSVGElement | null>
  thresholdGuides: ThresholdGuide[]
  title: string
  xLabel: string
  yLabel: string
  showLegend?: boolean
  showMarkers?: boolean
}) {
  const usableLines = lines
    .map((line) => ({
      ...line,
      points: line.points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y) && (!logY || point.y > 0)),
    }))
    .filter((line) => line.points.length >= 2)

  if (!usableLines.length) {
    return (
      <div className="plot-empty-state">
        <strong>{title}</strong>
        <p>{emptyMessage}</p>
      </div>
    )
  }

  const width = 960
  const height = 560
  const margin = { bottom: 72, left: 86, right: 32, top: 52 }
  const innerWidth = width - margin.left - margin.right
  const innerHeight = height - margin.top - margin.bottom
  const xValues = usableLines.flatMap((line) => line.points.map((point) => point.x))
  const yValues = usableLines.flatMap((line) => line.points.map((point) => point.y))
  const xMin = arrayMin(xValues)
  const xMax = arrayMax(xValues)
  const yMin = logY ? Math.max(arrayMin(yValues), Number.MIN_VALUE) : arrayMin(yValues)
  const yMax = arrayMax(yValues)
  const majorXTicks = buildLinearTicks(xMin, xMax, 7)
  const majorYTicks = logY ? buildLogTicks(yMin, yMax) : buildLinearTicks(yMin, yMax, 6)
  const minorYTicks = logY ? buildLogMinorTicks(yMin, yMax) : []

  const xScale = (value: number) => margin.left + ((value - xMin) / Math.max(xMax - xMin, 1)) * innerWidth
  const yScale = (value: number) => {
    if (logY) {
      const minLog = Math.log10(yMin)
      const maxLog = Math.log10(yMax)
      return margin.top + innerHeight - ((Math.log10(value) - minLog) / Math.max(maxLog - minLog, 1)) * innerHeight
    }
    return margin.top + innerHeight - ((value - yMin) / Math.max(yMax - yMin, 1)) * innerHeight
  }

  return (
    <div className="engineering-plot-shell">
      <svg ref={svgRef} className="engineering-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
        <rect x="0" y="0" width={width} height={height} fill="#ffffff" rx="26" />
        <text x={margin.left} y="28" className="plot-title">
          {title}
        </text>
        <g>
          {majorXTicks.map((tick) => (
            <g key={`x-${tick}`}>
              <line x1={xScale(tick)} x2={xScale(tick)} y1={margin.top} y2={margin.top + innerHeight} className="plot-grid-line" />
              <text x={xScale(tick)} y={height - 28} textAnchor="middle" className="plot-axis-tick">
                {formatMetricValue(tick, 2)}
              </text>
            </g>
          ))}
          {minorYTicks.map((tick) => (
            <line
              key={`minor-y-${tick}`}
              x1={margin.left}
              x2={margin.left + innerWidth}
              y1={yScale(tick)}
              y2={yScale(tick)}
              className="plot-grid-line is-minor"
            />
          ))}
          {majorYTicks.map((tick) => (
            <g key={`y-${tick}`}>
              <line x1={margin.left} x2={margin.left + innerWidth} y1={yScale(tick)} y2={yScale(tick)} className="plot-grid-line" />
              <text x={margin.left - 16} y={yScale(tick) + 4} textAnchor="end" className="plot-axis-tick">
                {logY ? tick.toExponential(0).replace('+', '') : formatMetricValue(tick, 2)}
              </text>
            </g>
          ))}
          {thresholdGuides.map((guide) => (
            <g key={guide.label}>
              <line
                x1={margin.left}
                x2={margin.left + innerWidth}
                y1={yScale(guide.value)}
                y2={yScale(guide.value)}
                className="plot-threshold-line"
                stroke={guide.color}
              />
              <text x={margin.left + innerWidth - 8} y={yScale(guide.value) - 8} textAnchor="end" className="plot-threshold-label">
                {guide.label}
              </text>
            </g>
          ))}
          {usableLines.map((line) => (
            <g key={line.label}>
              <path
                d={svgPath(line.points, xScale, yScale)}
                fill="none"
                stroke={line.color}
                strokeDasharray={line.dashArray}
                strokeWidth={line.emphasis ? 3.2 : 2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={line.emphasis ? 1 : 0.7}
              />
              {showMarkers
                ? line.points
                    .filter((_, index) => index % Math.max(Math.floor(line.points.length / 18), 1) === 0)
                    .map((point, index) => (
                      <circle
                        key={`${line.label}-marker-${index}`}
                        cx={xScale(point.x)}
                        cy={yScale(point.y)}
                        r={line.emphasis ? 4 : 3}
                        fill="#ffffff"
                        stroke={line.color}
                        strokeWidth={1.8}
                      />
                    ))
                : null}
            </g>
          ))}
          {annotations.map((annotation) => (
            <g key={`${annotation.label}-${annotation.x}-${annotation.y}`}>
              <line
                x1={xScale(annotation.x)}
                x2={xScale(annotation.x) + 42}
                y1={yScale(annotation.y)}
                y2={yScale(annotation.y) - 38}
                stroke={annotation.color}
                strokeWidth="1.7"
                markerEnd="url(#plot-arrow)"
              />
              <text x={xScale(annotation.x) + 48} y={yScale(annotation.y) - 42} className="plot-annotation-text">
                {annotation.label}
              </text>
            </g>
          ))}
          <defs>
            <marker id="plot-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 8 4 L 0 8 z" fill="#b45309" />
            </marker>
          </defs>
        </g>
        <line x1={margin.left} x2={margin.left + innerWidth} y1={margin.top + innerHeight} y2={margin.top + innerHeight} className="plot-axis-line" />
        <line x1={margin.left} x2={margin.left} y1={margin.top} y2={margin.top + innerHeight} className="plot-axis-line" />
        <text x={margin.left + innerWidth / 2} y={height - 8} textAnchor="middle" className="plot-axis-label">
          {xLabel}
        </text>
        <text
          x={18}
          y={margin.top + innerHeight / 2}
          textAnchor="middle"
          className="plot-axis-label"
          transform={`rotate(-90 18 ${margin.top + innerHeight / 2})`}
        >
          {yLabel}
        </text>
        {showLegend ? (
          <g className="plot-legend-box">
            <rect
              x={width - 250}
              y={margin.top + 10}
              width="214"
              height={Math.max(usableLines.length * 26 + 18, 46)}
              rx="18"
              fill="rgba(255,255,255,0.94)"
              stroke="rgba(18,58,90,0.18)"
            />
            {usableLines.map((line, index) => (
              <g key={`${line.label}-legend`} transform={`translate(${width - 232}, ${margin.top + 28 + index * 24})`}>
                <line x1="0" x2="28" y1="0" y2="0" stroke={line.color} strokeWidth={line.emphasis ? 3 : 2.4} strokeDasharray={line.dashArray} />
                <text x="38" y="4" className="plot-legend-text">
                  {line.label}
                </text>
              </g>
            ))}
          </g>
        ) : null}
      </svg>
    </div>
  )
}

function EngineeringBarPlot({
  bars,
  emptyMessage,
  overlayMarkers,
  referenceLine,
  svgRef,
  title,
  xLabel,
  yLabel,
}: {
  bars: PlotBar[]
  emptyMessage: string
  overlayMarkers: OverlayMarker[]
  referenceLine?: ThresholdGuide | null
  svgRef: React.MutableRefObject<SVGSVGElement | null>
  title: string
  xLabel: string
  yLabel: string
}) {
  if (!bars.length) {
    return (
      <div className="plot-empty-state">
        <strong>{title}</strong>
        <p>{emptyMessage}</p>
      </div>
    )
  }

  const width = 960
  const height = 560
  const margin = { bottom: 108, left: 86, right: 32, top: 52 }
  const innerWidth = width - margin.left - margin.right
  const innerHeight = height - margin.top - margin.bottom
  const barWidth = innerWidth / Math.max(bars.length * 1.4, 1)
  const values = bars.map((bar) => bar.value)
  if (referenceLine?.value) {
    values.push(referenceLine.value)
  }
  for (const marker of overlayMarkers) {
    values.push(marker.value)
  }
  const yMax = Math.max(arrayMax(values), 1)
  const yTicks = buildLinearTicks(0, yMax, 6)
  const yScale = (value: number) => margin.top + innerHeight - (value / Math.max(yMax, 1)) * innerHeight

  return (
    <div className="engineering-plot-shell">
      <svg ref={svgRef} className="engineering-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
        <rect x="0" y="0" width={width} height={height} fill="#ffffff" rx="26" />
        <text x={margin.left} y="28" className="plot-title">
          {title}
        </text>
        {yTicks.map((tick) => (
          <g key={tick}>
            <line x1={margin.left} x2={margin.left + innerWidth} y1={yScale(tick)} y2={yScale(tick)} className="plot-grid-line" />
            <text x={margin.left - 16} y={yScale(tick) + 4} textAnchor="end" className="plot-axis-tick">
              {formatMetricValue(tick, 2)}
            </text>
          </g>
        ))}
        {referenceLine ? (
          <g>
            <line
              x1={margin.left}
              x2={margin.left + innerWidth}
              y1={yScale(referenceLine.value)}
              y2={yScale(referenceLine.value)}
              className="plot-threshold-line"
              stroke={referenceLine.color}
            />
            <text x={margin.left + innerWidth - 8} y={yScale(referenceLine.value) - 8} textAnchor="end" className="plot-threshold-label">
              {referenceLine.label}
            </text>
          </g>
        ) : null}
        {bars.map((bar, index) => {
          const x = margin.left + index * (barWidth * 1.4) + barWidth * 0.2
          const barHeight = margin.top + innerHeight - yScale(bar.value)
          return (
            <g key={bar.label}>
              <rect x={x} y={yScale(bar.value)} width={barWidth} height={barHeight} rx="12" fill={bar.color} opacity="0.9" />
              <text x={x + barWidth / 2} y={yScale(bar.value) - 8} textAnchor="middle" className="plot-axis-tick">
                {formatMetricValue(bar.value, 2)}
              </text>
              <text
                x={x + barWidth / 2}
                y={height - 30}
                textAnchor="end"
                className="plot-axis-tick"
                transform={`rotate(-35 ${x + barWidth / 2} ${height - 30})`}
              >
                {bar.label}
              </text>
            </g>
          )
        })}
        {overlayMarkers.map((marker, index) => {
          const x = margin.left + index * (barWidth * 1.4) + barWidth * 0.7
          return (
            <g key={marker.label}>
              <circle cx={x} cy={yScale(marker.value)} r="6" fill="#ffffff" stroke={marker.color} strokeWidth="2.5" />
              <text x={x + 8} y={yScale(marker.value) - 10} className="plot-annotation-text">
                {marker.label}
              </text>
            </g>
          )
        })}
        <line x1={margin.left} x2={margin.left + innerWidth} y1={margin.top + innerHeight} y2={margin.top + innerHeight} className="plot-axis-line" />
        <line x1={margin.left} x2={margin.left} y1={margin.top} y2={margin.top + innerHeight} className="plot-axis-line" />
        <text x={margin.left + innerWidth / 2} y={height - 6} textAnchor="middle" className="plot-axis-label">
          {xLabel}
        </text>
        <text
          x={18}
          y={margin.top + innerHeight / 2}
          textAnchor="middle"
          className="plot-axis-label"
          transform={`rotate(-90 18 ${margin.top + innerHeight / 2})`}
        >
          {yLabel}
        </text>
      </svg>
    </div>
  )
}

function GenericResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  if (!caseRecord.result) {
    return (
      <EmptyState
        title="No result snapshot yet"
        description="Save the case inputs and run the calculation to populate results, chart placeholders, and exports."
      />
    )
  }

  const summary = caseRecord.result.summary
  const metricEntries = Object.entries(summary.metrics ?? {})
  const recommendationEntries = Object.entries(summary.recommendations ?? {}).filter(
    ([, value]) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean',
  )
  const moduleResult = summary.module_result as Record<string, unknown> | undefined
  const moduleWarnings = Array.isArray(moduleResult?.warnings) ? (moduleResult.warnings as unknown[]) : []
  const moduleSummaryLines = Array.isArray(moduleResult?.summary_lines) ? (moduleResult.summary_lines as unknown[]) : []
  const thresholdRows = Array.isArray(moduleResult?.threshold_results)
    ? (moduleResult.threshold_results as Array<Record<string, unknown>>)
    : []
  const poiRows = Array.isArray(moduleResult?.poi_results) ? (moduleResult.poi_results as Array<Record<string, unknown>>) : []
  const logLines = Array.isArray(summary.log) ? summary.log : []
  const nodeEntries = Array.isArray((summary as Record<string, unknown>).nodes)
    ? ((summary as Record<string, unknown>).nodes as Array<Record<string, unknown>>)
    : []

  return (
    <div className="stack">
      <InfoBanner tone="warning">{summary.warning}</InfoBanner>
      {nodeEntries.length ? (
        <Panel
          title="Calculation nodes"
          description="Every node this scenario attempted, including outcome types with no model implemented yet -- nothing is hidden or silently skipped."
        >
          <div className="detail-list">
            {nodeEntries.map((node) => {
              const nodeId = String(node.nodeId ?? '')
              const moduleKey = node.moduleKey ? String(node.moduleKey) : null
              const status = String(node.status ?? '')
              const reason = typeof node.reason === 'string' ? node.reason : null
              const errorMessage =
                node.error && typeof node.error === 'object' && typeof (node.error as Record<string, unknown>).message === 'string'
                  ? String((node.error as Record<string, unknown>).message)
                  : null
              const nodeResult = node.result as Record<string, unknown> | undefined
              return (
                <div key={nodeId}>
                  <strong>
                    {prettyLabel(nodeId)}
                    {moduleKey ? ` (${moduleKey})` : ''}
                  </strong>
                  <span>
                    {status}
                    {reason ? ` -- ${reason}` : ''}
                    {errorMessage ? ` -- ${errorMessage}` : ''}
                    {nodeResult ? ` -- module ${String(nodeResult.moduleVersion ?? '?')}` : ''}
                  </span>
                </div>
              )
            })}
          </div>
        </Panel>
      ) : null}
      <div className="metric-grid">
        {metricEntries.map(([key, value]) => (
          <MetricCard key={key} label={prettyLabel(key)} value={formatMetricValue(value)} />
        ))}
      </div>

      <Panel
        title="Recommendations"
        description={
          typeof summary.recommendations?.workflow_hint === 'string'
            ? summary.recommendations.workflow_hint
            : 'Engineering interpretation and workflow guidance.'
        }
      >
        {recommendationEntries.length ? (
          <div className="detail-list">
            {recommendationEntries.map(([key, value]) => (
              <div key={key}>
                <strong>{prettyLabel(key)}</strong>
                <span>{formatMetricValue(value as Primitive)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p>No recommendation lines were provided.</p>
        )}
        <div className="chip-row">
          <span className="chip">{summary.module_version}</span>
          <span className="chip">{formatDate(summary.calculation_timestamp)}</span>
          <span className="chip">{summary.run_by}</span>
        </div>
      </Panel>

      {moduleSummaryLines.length ? (
        <Panel title="Summary Narrative" description="Module-generated summary statements for this case.">
          <div className="list-stack">
            {moduleSummaryLines.map((line, index) => (
              <div className="list-row" key={`summary-${index}`}>
                <span>{String(line)}</span>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      {moduleWarnings.length ? (
        <Panel title="Module Warnings" description="Engineering warnings and applicability caveats returned by the calculation module.">
          <div className="list-stack">
            {moduleWarnings.map((line, index) => (
              <div className="list-row" key={`warning-${index}`}>
                <span>{String(line)}</span>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      {thresholdRows.length ? (
        <Panel title="Threshold Results" description="Threshold-distance summary from module output.">
          <div className="field-grid">
            {thresholdRows.map((row, index) => (
              <div className="readout-card" key={`threshold-${index}`}>
                <span>{formatMetricValue(row.concentration_ppm as Primitive)} ppm</span>
                <strong>{formatMetricValue(row.distance_m as Primitive)} m</strong>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      {poiRows.length ? (
        <Panel title="POI Results" description="Calculated concentrations at saved points of interest.">
          <div className="field-grid">
            {poiRows.map((row, index) => (
              <div className="readout-card" key={`poi-${index}`}>
                <span>{formatMetricValue(row.name as Primitive)}</span>
                <strong>{formatMetricValue(row.concentration as Primitive)} ppm</strong>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      <div className="two-column">
        <Panel title="Chart" description="Module-provided chart summary for this run.">
          <ChartPlaceholder chart={caseRecord.result.chart} />
        </Panel>
        {caseRecord.result.riskMatrix ? (
          <Panel title="Risk Matrix" description="Module-provided risk position indicator.">
            <RiskMatrix matrix={caseRecord.result.riskMatrix} />
          </Panel>
        ) : (
          <Panel title="Risk Matrix" description="Not provided by this module run.">
            <EmptyState title="No risk matrix" description="This result did not include a risk-matrix payload." />
          </Panel>
        )}
      </div>

      {logLines.length ? (
        <Panel title="Calculation Log" description="Execution trace captured during the run.">
          <div className="list-stack">
            {logLines.map((line, index) => (
              <div className="list-row" key={`log-${index}`}>
                <span>{line}</span>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}
    </div>
  )
}

function GasDispersionWorkspace({ caseRecord, moduleResult }: { caseRecord: CaseRecord; moduleResult: GasModuleResult }) {
  const summary = caseRecord.result?.summary
  const resultId = useId().replace(/:/g, '-')
  const [activeTab, setActiveTab] = useState<ResultTab>('summary')
  const [plotType, setPlotType] = useState<PlotType>('centerline')
  const [compareCases, setCompareCases] = useState(true)
  const [logY, setLogY] = useState(false)
  const [showMarkers, setShowMarkers] = useState(true)
  const [showAnnotations, setShowAnnotations] = useState(true)
  const [graphMessage, setGraphMessage] = useState<string | null>(null)
  const [methodZoom, setMethodZoom] = useState(1)
  const [spatialMode, setSpatialMode] = useState<SpatialMode>('thresholdFootprint')
  const [showPoiMarkers, setShowPoiMarkers] = useState(true)
  const [showFilledContours, setShowFilledContours] = useState(true)
  const [labelDensity, setLabelDensity] = useState<LabelDensity>('medium')
  const [autoScale, setAutoScale] = useState(true)
  const [equalAspect, setEqualAspect] = useState(true)
  const [sliceHeight, setSliceHeight] = useState(asNumber(moduleResult.spatial_data?.default_slice_height_m) ?? 1)
  const [savedPoiMessage, setSavedPoiMessage] = useState<string | null>(null)
  const [inspectionPoint, setInspectionPoint] = useState<Point | null>(null)
  const [savedInspectionPois, setSavedInspectionPois] = useState<Array<Point & { id: string }>>([])
  const [cursorPoint, setCursorPoint] = useState<Point | null>(null)
  const figureRef = useRef<SVGSVGElement | null>(null)

  const outputs = moduleResult.outputs ?? {}
  const plotMetadata = moduleResult.plot_metadata ?? {}
  const spatialData = moduleResult.spatial_data ?? {}
  const thresholdRows = moduleResult.threshold_results ?? []
  const poiRows = moduleResult.poi_results ?? []
  const warnings = moduleResult.warnings ?? []
  const interpretationLines = moduleResult.interpretation_lines ?? []
  const summaryLines = moduleResult.summary_lines ?? []
  const applicabilityNotes = moduleResult.applicability_notes ?? []
  const inputsUsed = moduleResult.inputs_used ?? {}
  const concentrationThresholds = thresholdRows.length
    ? thresholdRows.map((row) => row.concentration_ppm)
    : moduleResult.concentrations_of_interest?.length
      ? moduleResult.concentrations_of_interest
      : [asNumber(outputs.selected_endpoint_ppm) ?? 1]
  const selectedThresholdDefault = asNumber(outputs.selected_endpoint_ppm) ?? concentrationThresholds[0] ?? 1
  const [selectedThreshold, setSelectedThreshold] = useState(selectedThresholdDefault)

  const comparisonProfiles = (moduleResult.series?.case_comparison_profiles ?? []).map(normalizeProfile)
  const selectedProfile = buildSelectedProfile(moduleResult)
  const allProfiles = comparisonProfiles.length
    ? comparisonProfiles
    : [selectedProfile]
  const weatherCaseNames = allProfiles.map((profile) => profile.case_name)
  const [selectedWeatherCase, setSelectedWeatherCase] = useState(moduleResult.weather_case_name ?? weatherCaseNames[0] ?? selectedProfile.case_name)
  const weatherCaseRows = outputs.weather_case_comparison_table ?? []
  const overlayWeatherCases = Object.keys(spatialData.contour_grids?.weather_overlay_grids ?? {})
  const [selectedOverlayCase, setSelectedOverlayCase] = useState(overlayWeatherCases[0] ?? selectedWeatherCase)
  const thresholdRowForSelected = thresholdRows.find(
    (row) => formatThresholdKey(row.concentration_ppm) === formatThresholdKey(selectedThreshold),
  )

  useEffect(() => {
    function handleZoomShortcut(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey)) {
        return
      }
      if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        setMethodZoom((current) => Math.min(current + 0.1, 1.8))
      } else if (event.key === '-') {
        event.preventDefault()
        setMethodZoom((current) => Math.max(current - 0.1, 0.7))
      } else if (event.key === '0') {
        event.preventDefault()
        setMethodZoom(1)
      }
    }

    window.addEventListener('keydown', handleZoomShortcut)
    return () => window.removeEventListener('keydown', handleZoomShortcut)
  }, [])

  function resetGraphView() {
    setPlotType('centerline')
    setSelectedThreshold(selectedThresholdDefault)
    setSelectedWeatherCase(moduleResult.weather_case_name ?? weatherCaseNames[0] ?? selectedProfile.case_name)
    setCompareCases(true)
    setLogY(false)
    setShowMarkers(true)
    setShowAnnotations(true)
    setGraphMessage(null)
  }

  function exportCurrentFigure() {
    if (!figureRef.current) {
      setGraphMessage('This figure does not currently expose an exportable SVG canvas.')
      return
    }
    const serialized = new XMLSerializer().serializeToString(figureRef.current)
    const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${caseRecord.title}-${plotType}.svg`
    link.click()
    URL.revokeObjectURL(url)
  }

  function showUnavailableReason() {
    const key = plotTypeToAvailabilityKey(plotType)
    const available = plotMetadata.plot_availability?.[key]
    const reason =
      plotMetadata.unavailable_reasons?.[key] ??
      (available === false ? 'This result payload does not include the requested plot for the selected mode.' : 'This plot is available for the current result payload.')
    setGraphMessage(reason)
  }

  const summaryCards = [
    {
      label: 'Material / Mode',
      value: materialDescriptor(inputsUsed, moduleResult.mode ?? 'Screening mode'),
      subValue: asString(outputs.release_type),
    },
    {
      label: 'Release Type',
      value: formatMetricValue(outputs.release_type as Primitive),
      subValue: `Source term ${formatUnitValue(outputs.effective_source_mass_rate_kg_s as Primitive, 'kg/s', 3)}`,
    },
    {
      label: 'Weather Case',
      value: formatMetricValue(moduleResult.weather_case_name as Primitive),
      subValue: `${formatMetricValue(inputsUsed.stability_class as Primitive)} / ${formatUnitValue(inputsUsed.wind_speed_m_s as Primitive, 'm/s', 2)}`,
    },
    {
      label: 'Dominant Endpoint',
      value:
        outputs.dominant_endpoint_ppm && outputs.dominant_endpoint_distance_m
          ? `${formatMetricValue(outputs.dominant_endpoint_ppm, 0)} ppm`
          : 'Not reached',
      subValue:
        outputs.dominant_endpoint_ppm && outputs.dominant_endpoint_distance_m
          ? `${formatUnitValue(outputs.dominant_endpoint_distance_m, 'm', 2)} downwind`
          : 'No threshold crossing in current sweep',
    },
    {
      label: 'Max Centerline Concentration',
      value: formatUnitValue(outputs.max_centerline_concentration_ppm as Primitive, 'ppm', 0),
      subValue: `at ${formatUnitValue(outputs.max_centerline_distance_m as Primitive, 'm', 2)}`,
    },
    {
      label: 'Distance to Selected Threshold',
      value: formatUnitValue(outputs.selected_endpoint_distance_m as Primitive, 'm', 2),
      subValue: `${formatUnitValue(outputs.selected_endpoint_ppm as Primitive, 'ppm', 0)} target`,
    },
    {
      label: 'Distance to 0.5x Threshold',
      value: formatUnitValue(outputs.distance_0p5x_endpoint_m as Primitive, 'm', 2),
      subValue: 'Half-threshold crossing',
    },
    {
      label: 'Distance to 1.0x Threshold',
      value: formatUnitValue(outputs.distance_1p0x_endpoint_m as Primitive, 'm', 2),
      subValue: 'Full-threshold crossing',
    },
    {
      label: 'Warning Count',
      value: warnings.length,
      subValue: warnings.length ? 'Review applicability notes below' : 'No module warnings returned',
    },
  ]

  const keyOutputRows = [
    { label: 'Selected threshold distance', value: formatUnitValue(outputs.selected_endpoint_distance_m as Primitive, 'm', 2) },
    { label: 'Centerline maximum', value: `${formatUnitValue(outputs.max_centerline_concentration_ppm as Primitive, 'ppm', 0)} at ${formatUnitValue(outputs.max_centerline_distance_m as Primitive, 'm', 2)}` },
    { label: 'Width at selected threshold', value: formatUnitValue(outputs.cloud_width_m_at_selected_endpoint as Primitive, 'm', 2) },
    { label: 'Height at selected threshold', value: formatUnitValue(outputs.cloud_height_m_at_selected_endpoint as Primitive, 'm', 2) },
    { label: 'Plume direction', value: formatMetricValue(outputs.plume_travel_direction as Primitive) },
    { label: 'Effective source term', value: formatUnitValue(outputs.effective_source_mass_rate_kg_s as Primitive, 'kg/s', 3) },
  ]

  const inputSnapshotRows = [
    toDisplayRow('mass_rate_kg_s', inputsUsed.mass_rate_kg_s, 'kg/s'),
    toDisplayRow('release_height_m', inputsUsed.release_height_m, 'm'),
    toDisplayRow('ambient_temp_c', inputsUsed.ambient_temp_c, 'degC'),
    toDisplayRow('ambient_pressure_kpa', inputsUsed.ambient_pressure_kpa, 'kPa'),
    toDisplayRow('target_concentration_ppm', inputsUsed.target_concentration_ppm, 'ppm'),
    toDisplayRow('wind_speed_m_s', inputsUsed.wind_speed_m_s, 'm/s'),
    toDisplayRow('stability_class', inputsUsed.stability_class),
    toDisplayRow('roughness', inputsUsed.roughness),
    toDisplayRow('x_min_m', inputsUsed.x_min_m, 'm'),
    toDisplayRow('x_max_m', inputsUsed.x_max_m, 'm'),
    toDisplayRow('n_points', inputsUsed.n_points),
    toDisplayRow('unit_system', inputsUsed.unit_system),
  ]

  const scenarioMetadataRows: TableRow[] = [
    { field: 'Module title', value: moduleResult.title ?? caseRecord.module.name },
    { field: 'Mode', value: moduleResult.mode ?? 'Not available' },
    { field: 'Weather case', value: moduleResult.weather_case_name ?? 'Not available' },
    { field: 'Release type', value: outputs.release_type ?? 'Not available' },
    { field: 'Mixture MW (g/mol)', value: outputs.mixture_mw_g_mol ?? 'Not available' },
    { field: 'Plume travel direction', value: outputs.plume_travel_direction ?? 'Not available' },
    { field: 'Run by', value: summary?.run_by ?? 'Not available' },
    { field: 'Timestamp', value: summary?.calculation_timestamp ?? 'Not available' },
  ]

  const inputTableRows = flattenScalarInputs(inputsUsed).map(({ key, value }) => ({
    field: prettyLabel(key),
    value: formatTableCell(value),
  }))

  const thresholdTableRows = thresholdRows.map((row) => ({
    concentration_ppm: row.concentration_ppm,
    distance_m: row.distance_m,
    width_m: row.width_m,
    height_m: row.height_m,
  }))

  const distanceTableRows = (outputs.distance_results_table ?? []).map((row) => ({
    centerline_concentration_ppm: row.centerline_concentration_ppm,
    distance_m: row.distance_m,
  }))

  const weatherComparisonTableRows = weatherCaseRows.map((row) => ({
    max_centerline_concentration_ppm: row.max_centerline_concentration_ppm,
    max_centerline_distance_m: row.max_centerline_distance_m,
    selected_endpoint_distance_m: row.selected_endpoint_distance_m,
    stability_class: row.stability_class,
    weather_case: row.weather_case,
    wind_speed_m_s: row.wind_speed_m_s,
  }))

  const poiTableRows = poiRows.map((row) => ({
    comments: row.comments ?? '',
    concentration: row.concentration,
    name: row.name,
    threshold_ratio: row.threshold_ratio ?? null,
    x: row.x,
    y: row.y,
    z: row.z,
  }))

  const warningTableRows = warnings.map((warning, index) => ({
    id: index + 1,
    note: warning,
  }))

  const selectedProfileRecord =
    allProfiles.find((profile) => profile.case_name === selectedWeatherCase) ??
    allProfiles.find((profile) => profile.case_name === moduleResult.weather_case_name) ??
    selectedProfile

  const linesForPlots = allProfiles.filter((profile) => compareCases || profile.case_name === selectedProfileRecord.case_name)
  const thresholdDistanceForSelected = selectedProfileRecord.threshold_distances_ppm[formatThresholdKey(selectedThreshold)]

  const centerlineLines: PlotLine[] = linesForPlots.map((profile, index) => ({
    color: CASE_COLORS[index % CASE_COLORS.length],
    dashArray: CASE_DASHES[index % CASE_DASHES.length],
    emphasis: profile.case_name === selectedProfileRecord.case_name,
    label: `${profile.case_name} (${profile.stability_class} / ${formatUnitValue(profile.wind_speed_m_s, 'm/s', 1)})`,
    points: profile.x_m.map((value, pointIndex) => ({
      x: value,
      y: profile.centerline_concentration_ppm[pointIndex] ?? Number.NaN,
    })),
  }))

  const widthLines: PlotLine[] = linesForPlots.map((profile, index) => ({
    color: CASE_COLORS[index % CASE_COLORS.length],
    dashArray: CASE_DASHES[index % CASE_DASHES.length],
    emphasis: profile.case_name === selectedProfileRecord.case_name,
    label: `${profile.case_name} width`,
    points: profile.x_m.map((value, pointIndex) => ({
      x: value,
      y: profile.width_full_m[pointIndex] ?? Number.NaN,
    })),
  }))

  const heightLines: PlotLine[] = linesForPlots.map((profile, index) => ({
    color: CASE_COLORS[index % CASE_COLORS.length],
    dashArray: CASE_DASHES[index % CASE_DASHES.length],
    emphasis: profile.case_name === selectedProfileRecord.case_name,
    label: `${profile.case_name} height`,
    points: profile.x_m.map((value, pointIndex) => ({
      x: value,
      y: profile.height_m[pointIndex] ?? Number.NaN,
    })),
  }))

  const plotAnnotations: PlotAnnotation[] =
    showAnnotations && thresholdDistanceForSelected
      ? [
          {
            color: '#b45309',
            label: `Threshold crossing at ${formatUnitValue(thresholdDistanceForSelected, 'm', 1)}`,
            x: thresholdDistanceForSelected,
            y: selectedThreshold,
          },
        ]
      : []

  const widthAnnotation: PlotAnnotation[] =
    showAnnotations && thresholdDistanceForSelected && thresholdRowForSelected?.width_m
      ? [
          {
            color: '#b45309',
            label: `Width ${formatUnitValue(thresholdRowForSelected.width_m, 'm', 1)}`,
            x: thresholdDistanceForSelected,
            y: thresholdRowForSelected.width_m,
          },
        ]
      : []

  const heightAnnotation: PlotAnnotation[] =
    showAnnotations && thresholdDistanceForSelected && thresholdRowForSelected?.height_m
      ? [
          {
            color: '#b45309',
            label: `Height ${formatUnitValue(thresholdRowForSelected.height_m, 'm', 1)}`,
            x: thresholdDistanceForSelected,
            y: thresholdRowForSelected.height_m,
          },
        ]
      : []

  const thresholdBars: PlotBar[] = thresholdRows.map((row, index) => ({
    color: CASE_COLORS[index % CASE_COLORS.length],
    label: `${formatMetricValue(row.concentration_ppm, 0)} ppm`,
    value: row.distance_m ?? 0,
  }))

  const thresholdOverlayMarkers: OverlayMarker[] = compareCases
    ? weatherCaseRows
        .map((row, index) => ({
          color: CASE_COLORS[index % CASE_COLORS.length],
          label: row.weather_case,
          value: row.selected_endpoint_distance_m ?? 0,
        }))
        .filter((row) => row.value > 0)
    : []

  const poiBars: PlotBar[] = poiRows.map((row, index) => ({
    color: CASE_COLORS[index % CASE_COLORS.length],
    label: row.name,
    value: row.concentration,
  }))

  const plotAvailabilityKey = plotTypeToAvailabilityKey(plotType)
  const plotAvailable = plotMetadata.plot_availability?.[plotAvailabilityKey] ?? (plotType !== 'timeHistory' || false)
  const unavailableReason =
    plotMetadata.unavailable_reasons?.[plotAvailabilityKey] ??
    (plotType === 'timeHistory'
      ? 'This mode is steady-state. Time history is only available for transient or puff-capable dispersion modes.'
      : 'The selected engineering output is not available in the saved result payload.')

  const defaultExtent = spatialData.default_extent ?? { x_max: 2000, x_min: -30, y_max: 1000, y_min: -1000 }
  const selectedGrid = spatialData.contour_grids?.selected_case_concentration_ppm ?? []
  const overlayGrid = spatialData.contour_grids?.weather_overlay_grids?.[selectedOverlayCase] ?? []
  const activeGrid =
    spatialMode === 'weatherOverlay' && overlayGrid.length
      ? overlayGrid
      : selectedGrid
  const contourLevels =
    spatialMode === 'thresholdFootprint'
      ? [selectedThreshold]
      : spatialMode === 'weatherOverlay'
        ? [selectedThreshold]
        : spatialData.contour_levels?.length
          ? spatialData.contour_levels
          : concentrationThresholds
  const xGrid = spatialData.x_grid_m ?? []
  const yGrid = spatialData.y_grid_m ?? []

  const activeExtent = useMemo(() => {
    if (!autoScale || !activeGrid.length || !xGrid.length || !yGrid.length) {
      return defaultExtent
    }
    return computeAutoExtent(activeGrid, xGrid, yGrid, Math.min(...contourLevels), defaultExtent)
  }, [activeGrid, autoScale, contourLevels, defaultExtent, xGrid, yGrid])

  const contourSegments = useMemo(() => {
    if (!activeGrid.length || !xGrid.length || !yGrid.length) {
      return [] as ContourSegment[]
    }
    return contourLevels.flatMap((level) => buildContourSegments(activeGrid, xGrid, yGrid, level, 4))
  }, [activeGrid, contourLevels, xGrid, yGrid])

  const overlaySegments = useMemo(() => {
    if (spatialMode !== 'weatherOverlay' || !overlayGrid.length || !xGrid.length || !yGrid.length) {
      return [] as ContourSegment[]
    }
    return buildContourSegments(overlayGrid, xGrid, yGrid, selectedThreshold, 4)
  }, [overlayGrid, selectedThreshold, spatialMode, xGrid, yGrid])

  const sectionedMethodology = buildMethodSections(moduleResult.method_lines ?? [], interpretationLines, applicabilityNotes)

  function handleSpatialPointer(event: React.MouseEvent<SVGSVGElement>) {
    const target = event.currentTarget
    const bounds = target.getBoundingClientRect()
    const xRatio = (event.clientX - bounds.left) / Math.max(bounds.width, 1)
    const yRatio = (event.clientY - bounds.top) / Math.max(bounds.height, 1)
    setCursorPoint({
      x: activeExtent.x_min + xRatio * (activeExtent.x_max - activeExtent.x_min),
      y: activeExtent.y_max - yRatio * (activeExtent.y_max - activeExtent.y_min),
    })
  }

  function handleSpatialClick() {
    if (cursorPoint) {
      setInspectionPoint(cursorPoint)
    }
  }

  async function saveClickedPointAsPoi() {
    if (!inspectionPoint) {
      return
    }
    const id = `POI-${savedInspectionPois.length + 1}`
    const nextPoint = { ...inspectionPoint, id }
    setSavedInspectionPois((current) => [...current, nextPoint])
    await copyText(`${id},${nextPoint.x.toFixed(2)},${nextPoint.y.toFixed(2)},${sliceHeight.toFixed(2)},Temporary inspection point`)
    setSavedPoiMessage(`${id} saved in this session and copied to clipboard as a CSV row.`)
    window.setTimeout(() => setSavedPoiMessage(null), 1800)
  }

  if (!summary) {
    return null
  }

  return (
    <div className="stack">
      <InfoBanner tone="warning">{summary.warning}</InfoBanner>
      <div className="result-overview-bar">
        <StatusPill value={formatMetricValue(summary.metrics.risk_category as Primitive)} />
        <div className="chip-row">
          <span className="chip">{summary.module_version}</span>
          <span className="chip">{formatDate(summary.calculation_timestamp)}</span>
          <span className="chip">{summary.run_by}</span>
        </div>
      </div>
      <PlotTabs active={activeTab} onChange={setActiveTab} />

      {activeTab === 'summary' ? (
        <div className="stack">
          <div className="summary-card-grid">
            {summaryCards.map((card) => (
              <article key={card.label} className="summary-highlight-card">
                <span>{card.label}</span>
                <strong>{card.value}</strong>
                <small>{card.subValue}</small>
              </article>
            ))}
          </div>
          <div className="two-column">
            <Panel title="Summary Narrative" description="Dashboard narrative reproduced from the original model output.">
              <div className="narrative-block">
                {summaryLines.concat(interpretationLines).map((line, index) => (
                  <p key={`summary-line-${index}`}>{line}</p>
                ))}
              </div>
            </Panel>
            <Panel title="Key Outputs" description="Selected threshold response, geometric footprint, and source-term summary.">
              <div className="detail-list">
                {keyOutputRows.map((row) => (
                  <div key={row.label}>
                    <strong>{row.label}</strong>
                    <span>{row.value}</span>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
          <div className="two-column">
            <Panel title="Input Snapshot" description="Critical inputs captured with the saved case result.">
              <div className="detail-list">
                {inputSnapshotRows.map((row) => (
                  <div key={String(row.parameter)}>
                    <strong>{String(row.parameter)}</strong>
                    <span>{String(row.value)}</span>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel title="Warnings" description="Validation, model, and applicability notes returned by the engine.">
              {warnings.length ? (
                <div className="warning-stack">
                  {warnings.map((warning, index) => (
                    <div className="warning-item" key={`warning-${index}`}>
                      <strong>Warning {index + 1}</strong>
                      <span>{warning}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title="No warnings returned" description="The saved result did not include additional model warnings." />
              )}
            </Panel>
          </div>
        </div>
      ) : null}

      {activeTab === 'tables' ? (
        <div className="stack">
          <SortableDataTable
            title="Scenario Metadata"
            description="Module, mode, run timestamp, and summary scenario values."
            columns={[
              { key: 'field', label: 'Field' },
              { key: 'value', label: 'Value' },
            ]}
            rows={scenarioMetadataRows}
          />
          <SortableDataTable
            title="Inputs Used"
            description="Scalar inputs captured in the saved engineering case payload."
            columns={[
              { key: 'field', label: 'Input' },
              { key: 'value', label: 'Value' },
            ]}
            rows={inputTableRows}
          />
          <SortableDataTable
            title="Threshold Results"
            description="Concentrations of interest and associated downwind footprint dimensions."
            columns={[
              { key: 'concentration_ppm', label: 'Concentration (ppm)', align: 'right' },
              { key: 'distance_m', label: 'Distance (m)', align: 'right' },
              { key: 'width_m', label: 'Width (m)', align: 'right' },
              { key: 'height_m', label: 'Height (m)', align: 'right' },
            ]}
            rows={thresholdTableRows}
          />
          <SortableDataTable
            title="Distances of Interest"
            description="Saved concentrations at nominated downwind distances."
            columns={[
              { key: 'distance_m', label: 'Distance (m)', align: 'right' },
              { key: 'centerline_concentration_ppm', label: 'Centerline concentration (ppm)', align: 'right' },
            ]}
            rows={distanceTableRows}
          />
          <SortableDataTable
            title="Weather Case Comparison"
            description="Cross-case screening comparison for the saved scenario."
            columns={[
              { key: 'weather_case', label: 'Weather case' },
              { key: 'stability_class', label: 'Stability class' },
              { key: 'wind_speed_m_s', label: 'Wind speed (m/s)', align: 'right' },
              { key: 'max_centerline_concentration_ppm', label: 'Max centerline (ppm)', align: 'right' },
              { key: 'max_centerline_distance_m', label: 'Max distance (m)', align: 'right' },
              { key: 'selected_endpoint_distance_m', label: 'Selected threshold distance (m)', align: 'right' },
            ]}
            rows={weatherComparisonTableRows}
          />
          <SortableDataTable
            title="POI Results"
            description="Screening concentrations calculated at points of interest."
            columns={[
              { key: 'name', label: 'POI' },
              { key: 'x', label: 'X (m)', align: 'right' },
              { key: 'y', label: 'Y (m)', align: 'right' },
              { key: 'z', label: 'Z (m)', align: 'right' },
              { key: 'concentration', label: 'Concentration (ppm)', align: 'right' },
              { key: 'threshold_ratio', label: 'Threshold ratio', align: 'right' },
              { key: 'comments', label: 'Comments' },
            ]}
            rows={poiTableRows}
          />
          <SortableDataTable
            title="Warnings"
            description="Applicability and review notes generated by the saved run."
            columns={[
              { key: 'id', label: 'ID', align: 'right' },
              { key: 'note', label: 'Warning' },
            ]}
            rows={warningTableRows}
          />
        </div>
      ) : null}

      {activeTab === 'graphs' ? (
        <div className="stack">
          <Panel title="Graph Workspace" description="Original engineering graph controls adapted to the portal.">
            <div className="graph-toolbar">
              <label className="field">
                <span>Plot type</span>
                <select value={plotType} onChange={(event) => setPlotType(event.target.value as PlotType)}>
                  {PLOT_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Threshold</span>
                <select value={selectedThreshold} onChange={(event) => setSelectedThreshold(Number(event.target.value))}>
                  {concentrationThresholds.map((threshold) => (
                    <option key={threshold} value={threshold}>
                      {formatMetricValue(threshold, 0)} ppm
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Weather case</span>
                <select value={selectedWeatherCase} onChange={(event) => setSelectedWeatherCase(event.target.value)}>
                  {weatherCaseNames.map((weatherCase) => (
                    <option key={weatherCase} value={weatherCase}>
                      {weatherCase}
                    </option>
                  ))}
                </select>
              </label>
              <label className="checkbox-group">
                <span>Compare cases</span>
                <label className="checkbox-row">
                  <input type="checkbox" checked={compareCases} onChange={(event) => setCompareCases(event.target.checked)} />
                  <span>Overlay comparison cases</span>
                </label>
              </label>
              <label className="checkbox-group">
                <span>Log Y</span>
                <label className="checkbox-row">
                  <input type="checkbox" checked={logY} onChange={(event) => setLogY(event.target.checked)} />
                  <span>Logarithmic concentration axis</span>
                </label>
              </label>
              <label className="checkbox-group">
                <span>Show markers</span>
                <label className="checkbox-row">
                  <input type="checkbox" checked={showMarkers} onChange={(event) => setShowMarkers(event.target.checked)} />
                  <span>Expose engineering markers</span>
                </label>
              </label>
              <label className="checkbox-group">
                <span>Show annotations</span>
                <label className="checkbox-row">
                  <input type="checkbox" checked={showAnnotations} onChange={(event) => setShowAnnotations(event.target.checked)} />
                  <span>Threshold and crossing callouts</span>
                </label>
              </label>
              <div className="graph-toolbar-actions">
                <button className="secondary-button" type="button" onClick={resetGraphView}>
                  Reset view
                </button>
                <button className="secondary-button" type="button" onClick={exportCurrentFigure}>
                  Export figure
                </button>
                <button className="ghost-button" type="button" onClick={showUnavailableReason}>
                  Why unavailable
                </button>
              </div>
            </div>
            {graphMessage ? <InfoBanner>{graphMessage}</InfoBanner> : null}
            {!plotAvailable && plotType === 'timeHistory' ? (
              <div className="plot-empty-state">
                <strong>Time history is not applicable</strong>
                <p>{unavailableReason}</p>
              </div>
            ) : null}
            {plotType === 'centerline' ? (
              <EngineeringLinePlot
                annotations={showAnnotations ? plotAnnotations : []}
                emptyMessage="Centerline concentration data was not available in the saved result."
                lines={centerlineLines}
                logY={logY}
                showMarkers={showMarkers}
                svgRef={figureRef}
                thresholdGuides={[{ color: '#b45309', label: `${formatMetricValue(selectedThreshold, 0)} ppm threshold`, value: selectedThreshold }]}
                title="Centerline concentration vs downwind distance"
                xLabel="Downwind distance (m)"
                yLabel={logY ? 'Concentration (ppm, log scale)' : 'Concentration (ppm)'}
              />
            ) : null}
            {plotType === 'width' ? (
              <EngineeringLinePlot
                annotations={showAnnotations ? widthAnnotation : []}
                emptyMessage="Cloud width data was not available in the saved result."
                lines={widthLines}
                logY={false}
                showMarkers={showMarkers}
                svgRef={figureRef}
                thresholdGuides={[]}
                title="Cloud width vs downwind distance"
                xLabel="Downwind distance (m)"
                yLabel="Width (m)"
              />
            ) : null}
            {plotType === 'height' ? (
              <EngineeringLinePlot
                annotations={showAnnotations ? heightAnnotation : []}
                emptyMessage="Cloud height data was not available in the saved result."
                lines={heightLines}
                logY={false}
                showMarkers={showMarkers}
                svgRef={figureRef}
                thresholdGuides={[]}
                title="Cloud height vs downwind distance"
                xLabel="Downwind distance (m)"
                yLabel="Height (m)"
              />
            ) : null}
            {plotType === 'threshold' ? (
              <EngineeringBarPlot
                bars={thresholdBars}
                emptyMessage="Threshold comparison bars were not present in the saved result."
                overlayMarkers={thresholdOverlayMarkers}
                referenceLine={null}
                svgRef={figureRef}
                title="Threshold distance comparison"
                xLabel="Concentration threshold"
                yLabel="Distance (m)"
              />
            ) : null}
            {plotType === 'poi' ? (
              <EngineeringBarPlot
                bars={poiBars}
                emptyMessage="No point-of-interest concentrations were returned for this run."
                overlayMarkers={[]}
                referenceLine={{
                  color: '#b45309',
                  label: `${formatMetricValue(selectedThreshold, 0)} ppm threshold`,
                  value: selectedThreshold,
                }}
                svgRef={figureRef}
                title="POI concentration plot"
                xLabel="Point of interest"
                yLabel="Concentration (ppm)"
              />
            ) : null}
            {plotType === 'timeHistory' ? (
              <div className="plot-empty-state">
                <strong>Time history is not applicable</strong>
                <p>This steady-state screening mode does not include transient time-history output. The portal now explains that explicitly instead of showing a broken chart.</p>
              </div>
            ) : null}
          </Panel>
        </div>
      ) : null}

      {activeTab === 'spatial' ? (
        <div className="stack">
          {!spatialData.available ? (
            <Panel title="Spatial View" description="Plan-view contour footprint">
              <EmptyState
                title="Spatial view unavailable"
                description="This mode currently provides 1D screening curves only. Plan-view contours are not available until contour-capable dispersion output is implemented."
              />
            </Panel>
          ) : (
            <Panel title="Spatial View" description="Plan-view screening contour footprint with receptor overlays and inspection controls.">
              <div className="graph-toolbar">
                <label className="field">
                  <span>Spatial mode</span>
                  <select value={spatialMode} onChange={(event) => setSpatialMode(event.target.value as SpatialMode)}>
                    {SPATIAL_OPTIONS.map((option) => (
                      <option key={option.id} value={option.id} disabled={option.disabled}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Weather overlay</span>
                  <select value={selectedOverlayCase} onChange={(event) => setSelectedOverlayCase(event.target.value)}>
                    {overlayWeatherCases.map((weatherCase) => (
                      <option key={weatherCase} value={weatherCase}>
                        {weatherCase}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Label density</span>
                  <select value={labelDensity} onChange={(event) => setLabelDensity(event.target.value as LabelDensity)}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </label>
                <label className="field">
                  <span>Slice height (m)</span>
                  <input type="number" value={sliceHeight} step="0.1" onChange={(event) => setSliceHeight(Number(event.target.value))} />
                </label>
                <label className="checkbox-group">
                  <span>POI markers</span>
                  <label className="checkbox-row">
                    <input type="checkbox" checked={showPoiMarkers} onChange={(event) => setShowPoiMarkers(event.target.checked)} />
                    <span>Show receptor markers</span>
                  </label>
                </label>
                <label className="checkbox-group">
                  <span>Filled contours</span>
                  <label className="checkbox-row">
                    <input type="checkbox" checked={showFilledContours} onChange={(event) => setShowFilledContours(event.target.checked)} />
                    <span>Use filled contour shading</span>
                  </label>
                </label>
                <label className="checkbox-group">
                  <span>Auto scale</span>
                  <label className="checkbox-row">
                    <input type="checkbox" checked={autoScale} onChange={(event) => setAutoScale(event.target.checked)} />
                    <span>Fit to active footprint</span>
                  </label>
                </label>
                <label className="checkbox-group">
                  <span>Equal aspect ratio</span>
                  <label className="checkbox-row">
                    <input type="checkbox" checked={equalAspect} onChange={(event) => setEqualAspect(event.target.checked)} />
                    <span>Preserve engineering scale</span>
                  </label>
                </label>
              </div>
              {savedPoiMessage ? <InfoBanner>{savedPoiMessage}</InfoBanner> : null}
              {sliceHeight !== (spatialData.default_slice_height_m ?? 1) ? (
                <InfoBanner tone="warning">
                  The saved payload currently contains a single plan-view slice at {formatUnitValue(spatialData.default_slice_height_m ?? 1, 'm', 1)}. The control is shown for UX parity, but the displayed contour grid stays tied to the saved slice until multi-slice output is added.
                </InfoBanner>
              ) : null}
              <div className="spatial-toolbar">
                <span>
                  Crosshair: {cursorPoint ? `${formatUnitValue(cursorPoint.x, 'm', 2)}, ${formatUnitValue(cursorPoint.y, 'm', 2)}` : 'Move across the figure'}
                </span>
                <span>
                  Inspection point: {inspectionPoint ? `${formatUnitValue(inspectionPoint.x, 'm', 2)}, ${formatUnitValue(inspectionPoint.y, 'm', 2)}` : 'Click to place a temporary point'}
                </span>
                <button className="secondary-button" type="button" disabled={!inspectionPoint} onClick={() => void saveClickedPointAsPoi()}>
                  Save clicked point as POI
                </button>
              </div>
              <div className="engineering-plot-shell">
                <svg
                  className="engineering-plot"
                  viewBox={`${activeExtent.x_min} ${-activeExtent.y_max} ${activeExtent.x_max - activeExtent.x_min} ${activeExtent.y_max - activeExtent.y_min}`}
                  preserveAspectRatio={equalAspect ? 'xMidYMid meet' : 'none'}
                  onClick={handleSpatialClick}
                  onMouseLeave={() => setCursorPoint(null)}
                  onMouseMove={handleSpatialPointer}
                >
                  <rect
                    x={activeExtent.x_min}
                    y={-activeExtent.y_max}
                    width={activeExtent.x_max - activeExtent.x_min}
                    height={activeExtent.y_max - activeExtent.y_min}
                    fill="#ffffff"
                    rx="24"
                  />
                  {showFilledContours && activeGrid.length ? (
                    <g opacity="0.78">
                      {activeGrid
                        .filter((_, rowIndex) => rowIndex % 4 === 0)
                        .flatMap((row, rowIndex) =>
                          row
                            .filter((_, columnIndex) => columnIndex % 4 === 0)
                            .map((value, columnIndex) => {
                              const gridY = yGrid[rowIndex * 4]
                              const gridYNext = yGrid[Math.min(rowIndex * 4 + 4, yGrid.length - 1)] ?? gridY
                              const gridX = xGrid[columnIndex * 4]
                              const gridXNext = xGrid[Math.min(columnIndex * 4 + 4, xGrid.length - 1)] ?? gridX
                              const ratio = serializeGridPoint(
                                value,
                                Math.min(...contourLevels, selectedThreshold),
                                Math.max(arrayMax(activeGrid.flat()), selectedThreshold),
                              )
                              return (
                                <rect
                                  key={`fill-${rowIndex}-${columnIndex}`}
                                  x={gridX}
                                  y={-gridYNext}
                                  width={Math.max(gridXNext - gridX, 6)}
                                  height={Math.max(gridYNext - gridY, 6)}
                                  fill={heatColor(ratio)}
                                  stroke="none"
                                />
                              )
                            }),
                        )}
                    </g>
                  ) : null}
                  <g>
                    {contourSegments.map((segment, index) => (
                      <line
                        key={`segment-${index}`}
                        x1={segment.x1}
                        x2={segment.x2}
                        y1={-segment.y1}
                        y2={-segment.y2}
                        stroke={CASE_COLORS[index % CASE_COLORS.length]}
                        strokeWidth={segment.level === selectedThreshold ? 4 : 2.2}
                        strokeDasharray={segment.level === selectedThreshold ? '10 6' : '6 4'}
                      />
                    ))}
                    {spatialMode === 'weatherOverlay'
                      ? overlaySegments.map((segment, index) => (
                          <line
                            key={`overlay-${index}`}
                            x1={segment.x1}
                            x2={segment.x2}
                            y1={-segment.y1}
                            y2={-segment.y2}
                            stroke="#d97706"
                            strokeWidth="2.8"
                            strokeDasharray="3 5"
                            opacity="0.95"
                          />
                        ))
                      : null}
                  </g>
                  {contourSegments
                    .filter((_, index) => index % LABEL_DENSITY_STEP[labelDensity] === 0)
                    .map((segment, index) => (
                      <text key={`label-${index}`} x={(segment.x1 + segment.x2) / 2} y={-(segment.y1 + segment.y2) / 2} className="spatial-label">
                        {formatMetricValue(segment.level, 0)} ppm
                      </text>
                    ))}
                  {showPoiMarkers
                    ? (spatialData.poi_points ?? []).map((poi) => (
                        <g key={poi.name} className="spatial-poi">
                          <circle cx={poi.x} cy={-poi.y} r="10" fill="#ffffff" stroke="#123a5a" strokeWidth="2.2" />
                          <text x={poi.x + 12} y={-poi.y - 12} className="spatial-poi-label">
                            {poi.name}
                          </text>
                        </g>
                      ))
                    : null}
                  {savedInspectionPois.map((poi) => (
                    <g key={poi.id}>
                      <rect x={poi.x - 8} y={-poi.y - 8} width="16" height="16" fill="#d97706" opacity="0.9" />
                      <text x={poi.x + 12} y={-poi.y + 4} className="spatial-poi-label">
                        {poi.id}
                      </text>
                    </g>
                  ))}
                  {inspectionPoint ? (
                    <g>
                      <circle cx={inspectionPoint.x} cy={-inspectionPoint.y} r="9" fill="#d97706" opacity="0.35" />
                      <circle cx={inspectionPoint.x} cy={-inspectionPoint.y} r="4" fill="#d97706" />
                    </g>
                  ) : null}
                  {cursorPoint ? (
                    <g opacity="0.7">
                      <line x1={cursorPoint.x} x2={cursorPoint.x} y1={-activeExtent.y_max} y2={-activeExtent.y_min} className="plot-grid-line is-minor" />
                      <line x1={activeExtent.x_min} x2={activeExtent.x_max} y1={-cursorPoint.y} y2={-cursorPoint.y} className="plot-grid-line is-minor" />
                    </g>
                  ) : null}
                  <g>
                    <circle cx={spatialData.release_point?.x ?? 0} cy={-(spatialData.release_point?.y ?? 0)} r="12" fill="#123a5a" />
                    <text x={(spatialData.release_point?.x ?? 0) + 16} y={-(spatialData.release_point?.y ?? 0) - 12} className="spatial-poi-label">
                      Release point
                    </text>
                  </g>
                  <g className="spatial-north-arrow" transform={`translate(${activeExtent.x_max - 120} ${-activeExtent.y_max + 120})`}>
                    <line x1="0" x2="0" y1="42" y2="-18" stroke="#123a5a" strokeWidth="5" />
                    <path d="M -12 -4 L 0 -24 L 12 -4" fill="none" stroke="#123a5a" strokeWidth="5" />
                    <text x="0" y="-34" textAnchor="middle" className="spatial-direction-label">
                      N
                    </text>
                  </g>
                  <g className="spatial-wind-arrow" transform={`translate(${(spatialData.release_point?.x ?? 0) + 80} ${-(spatialData.release_point?.y ?? 0) - 60})`}>
                    <line x1="-48" x2="48" y1="0" y2="0" stroke="#d97706" strokeWidth="5" markerEnd={`url(#wind-arrow-${resultId})`} />
                    <text x="0" y="-14" textAnchor="middle" className="spatial-direction-label">
                      Wind {formatUnitValue((spatialData.wind_vector?.speed_m_s ?? inputsUsed.wind_speed_m_s) as Primitive, 'm/s', 1)}
                    </text>
                  </g>
                  <defs>
                    <marker id={`wind-arrow-${resultId}`} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="8" markerHeight="8" orient="auto">
                      <path d="M 0 0 L 8 4 L 0 8 z" fill="#d97706" />
                    </marker>
                  </defs>
                </svg>
              </div>
            </Panel>
          )}
        </div>
      ) : null}

      {activeTab === 'methodology' ? (
        <div className="stack">
          <Panel title="Methodology" description="Sectioned engineering method notes with the same readable structure expected from the desktop model.">
            <div className="methodology-toolbar">
              <div className="button-row">
                <button className="secondary-button" type="button" onClick={() => setMethodZoom((current) => Math.max(current - 0.1, 0.7))}>
                  A-
                </button>
                <button className="secondary-button" type="button" onClick={() => setMethodZoom((current) => Math.min(current + 0.1, 1.8))}>
                  A+
                </button>
                <button className="ghost-button" type="button" onClick={() => setMethodZoom(1)}>
                  Reset
                </button>
              </div>
              <span className="chip">Keyboard: Ctrl + / Ctrl - / Ctrl 0</span>
            </div>
            <div className="methodology-body" style={{ fontSize: `${methodZoom}rem` }}>
              {sectionedMethodology.map((section) => (
                <section key={section.title} className="methodology-section">
                  <h3>{section.title}</h3>
                  <div className="narrative-block">
                    {section.lines.map((line, index) => (
                      <p key={`${section.title}-${index}`}>{line}</p>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </Panel>
        </div>
      ) : null}

      {activeTab === 'notes' ? (
        <div className="stack">
          <Panel title="Plot Notes" description="Plain-English interpretation guidance for the saved engineering views.">
            <div className="note-grid">
              <article className="note-card">
                <h3>Interpretation Guidance</h3>
                <div className="narrative-block">
                  {interpretationLines.map((line, index) => (
                    <p key={`interpretation-${index}`}>{line}</p>
                  ))}
                </div>
              </article>
              <article className="note-card">
                <h3>Applicability Notes</h3>
                <div className="narrative-block">
                  {applicabilityNotes.map((line, index) => (
                    <p key={`applicability-${index}`}>{line}</p>
                  ))}
                </div>
              </article>
              <article className="note-card">
                <h3>Weather Overlay Use</h3>
                <div className="narrative-block">
                  <p>Overlay cases are sensitivity scenarios. They are intended to show how stability class and wind speed shift the screening footprint, not to replace a probability-weighted meteorological study.</p>
                  <p>The selected weather case remains visually emphasized throughout the graph workspace so the case record still has one clear engineering basis.</p>
                </div>
              </article>
              <article className="note-card">
                <h3>Unavailable Views</h3>
                <div className="narrative-block">
                  <p>{plotMetadata.unavailable_reasons?.time_history ?? 'Time history is intentionally unavailable for the steady-state screening mode.'}</p>
                  <p>Vertical slices remain disabled until contour-capable multi-slice or transient payloads are implemented by the calculation engine.</p>
                </div>
              </article>
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  )
}

function buildMethodSections(methodLines: string[], interpretationLines: string[], applicabilityNotes: string[]) {
  const sections: Array<{ title: string; lines: string[] }> = []
  let currentSection: { title: string; lines: string[] } | null = null

  for (const rawLine of methodLines) {
    const line = rawLine.trim()
    if (!line) {
      continue
    }
    const isSectionTitle = line === line.toUpperCase() && /^[A-Z0-9 /.-]+$/.test(line)
    if (isSectionTitle) {
      currentSection = { title: line, lines: [] }
      sections.push(currentSection)
      continue
    }
    if (!currentSection) {
      currentSection = { title: 'MODE OVERVIEW', lines: [] }
      sections.push(currentSection)
    }
    currentSection.lines.push(rawLine)
  }

  sections.push({
    title: 'INTERPRETATION NOTES',
    lines: interpretationLines.length ? interpretationLines : ['No interpretation notes were returned by the saved result payload.'],
  })
  sections.push({
    title: 'LIMITATIONS',
    lines: applicabilityNotes.length ? applicabilityNotes : ['No additional limitations were returned by the saved result payload.'],
  })
  return sections
}

function plotTypeToAvailabilityKey(plotType: PlotType) {
  const lookup: Record<PlotType, string> = {
    centerline: 'centerline',
    height: 'height',
    poi: 'poi_concentration',
    threshold: 'threshold_distance_comparison',
    timeHistory: 'time_history',
    width: 'width',
  }
  return lookup[plotType]
}

export function ResultWorkspace({
  caseRecord,
  onAddJetFireReceptor,
}: {
  caseRecord: CaseRecord
  onAddJetFireReceptor?: (probePoint: JetFireProbePoint) => Promise<void>
}) {
  if (!caseRecord.result) {
    return (
      <EmptyState
        title="No result snapshot yet"
        description="Save the case inputs and run the calculation to populate results, tables, plots, and exports."
      />
    )
  }

  if (caseRecord.module.key === 'gas-dispersion-screening') {
    const gasModuleResult = getGasModuleResult(caseRecord.result.summary)
    if (gasModuleResult) {
      return <GasDispersionWorkspace caseRecord={caseRecord} moduleResult={gasModuleResult} />
    }
  }

  if (caseRecord.module.key === 'jet-fire-radiation') {
    return <JetFireResultWorkspace caseRecord={caseRecord} onAddJetFireReceptor={onAddJetFireReceptor} />
  }

  if (caseRecord.module.key === 'smoke-fire-visibility') {
    return <SmokeFireResultWorkspace caseRecord={caseRecord} />
  }

  if (caseRecord.module.key === 'pool-fire-thermal-radiation') {
    return <PoolFireResultWorkspace caseRecord={caseRecord} />
  }

  if (caseRecord.module.key === 'release-flow-rates') {
    return <ReleaseFlowResultWorkspace caseRecord={caseRecord} />
  }

  if (caseRecord.module.key === 'c-semem-explosion') {
    return <CSEMEMResultWorkspace caseRecord={caseRecord} />
  }

  if (caseRecord.module.key === 'leak-frequency-parts-count') {
    return <LeakFrequencyResultWorkspace caseRecord={caseRecord} />
  }

  if (caseRecord.module.key === 'oil-spill-dispersion') {
    return <OilSpillResultWorkspace caseRecord={caseRecord} />
  }

  if (caseRecord.module.key === 'process-safety-monte-carlo-lab') {
    return <ProcessSafetyMonteCarloLabResultWorkspace caseRecord={caseRecord} />
  }

  if (caseRecord.module.key === 'qra') {
    return <QRAResultWorkspace caseRecord={caseRecord} />
  }

  if (caseRecord.module.key === 'process-thermodynamics') {
    return <ProcessThermodynamicsResultWorkspace caseRecord={caseRecord} />
  }

  if (caseRecord.module.key === 'escape-evacuation-rescue') {
    return <EERATRResultWorkspace caseRecord={caseRecord} />
  }

  if (caseRecord.module.key === 'hazid-hazop-support') {
    return <HAZIDResultWorkspace caseRecord={caseRecord} />
  }

  if (caseRecord.module.key === 'consequence-modelling') {
    return <FireExplosionStudyResultWorkspace caseRecord={caseRecord} />
  }

  return <GenericResultWorkspace caseRecord={caseRecord} />
}
