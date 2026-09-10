import { useState, type ReactNode } from 'react'

import { GULF_OF_THAILAND_LAND_AREAS, GULF_OF_THAILAND_PLACE_LABELS } from './gulfOfThailandMap'
import type { CaseRecord } from './types'
import { ChartPlaceholder, EmptyState, InfoBanner, MetricCard, Panel, StatusPill } from './ui'

type TableRow = Record<string, unknown>
type OilTab = 'summary' | 'map' | 'windRose' | 'probabilityMap' | 'tables' | 'method'
type MapZoomMode = 'overview' | 'path' | 'coast' | 'receptors'
type ProbabilityLayer = 'physical' | 'possible'
type MapBounds = { lonMin: number; lonMax: number; latMin: number; latMax: number }
const GULF_BASEMAP_IMAGE = '/assets/maps/gulf-of-thailand-nasa-bluemarble.jpg'
const GULF_BASEMAP_BOUNDS = {
  lonMin: 98.5,
  lonMax: 105.8,
  latMin: 8.5,
  latMax: 14.7,
}
const EARTH_RADIUS_M = 6_371_000

type OilSpillModuleResult = {
  assumptions?: TableRow
  calculation_log?: string[]
  component_hashes?: TableRow
  geojson?: TableRow
  geojson_export?: TableRow
  geometry_layers?: TableRow
  inputs_used?: TableRow
  runtime_identity?: TableRow
  limitations?: string[]
  mass_balance_rows?: TableRow[]
  method_lines?: string[]
  calculation_validity_status?: string
  formal_validation_status?: string
  input_data_quality_status?: string
  intended_use_status?: string
  risk_result_status?: string
  screening_run_status?: string
  model_validity_findings?: TableRow[]
  model_validity_status?: string
  probability_analysis?: TableRow
  projection?: TableRow
  receptor_results?: TableRow[]
  result_hash?: string
  risk_evaluation?: TableRow
  risk_factors?: TableRow[]
  shoreline_results?: TableRow[]
  summary_lines?: string[]
  time_series?: TableRow[]
  warnings?: string[]
}

function asRecord(value: unknown): TableRow | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as TableRow) : null
}

function asRows(value: unknown): TableRow[] {
  return Array.isArray(value) ? value.filter((row): row is TableRow => Boolean(asRecord(row))) : []
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item)) : []
}

function numberValue(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function formatValue(value: unknown, digits = 4): string {
  if (typeof value === 'number') {
    return value.toLocaleString(undefined, { maximumFractionDigits: digits })
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (value === null || value === undefined || value === '') {
    return 'Not available'
  }
  if (Array.isArray(value)) {
    return value.map((item) => formatValue(item, digits)).join(', ')
  }
  if (typeof value === 'object') {
    return JSON.stringify(value)
  }
  return String(value)
}

function prettyLabel(value: string) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}

function deriveColumns(rows: TableRow[], preferred: string[]) {
  const available = new Set<string>()
  for (const row of rows.slice(0, 10)) {
    Object.keys(row).forEach((key) => available.add(key))
  }
  const columns = preferred.filter((column) => available.has(column))
  for (const column of available) {
    if (!columns.includes(column)) {
      columns.push(column)
    }
  }
  return columns
}

function ResultTabButton({ id, label, selected, onClick }: { id: OilTab; label: string; selected: OilTab; onClick: (next: OilTab) => void }) {
  return (
    <button className={`result-tab ${selected === id ? 'is-active' : ''}`.trim()} type="button" onClick={() => onClick(id)}>
      {label}
    </button>
  )
}

function TableCard({ title, description, rows, preferredColumns }: { title: string; description?: string; rows: TableRow[]; preferredColumns: string[] }) {
  if (!rows.length) {
    return (
      <Panel title={title} description={description}>
        <InfoBanner>No rows are available in the saved result snapshot.</InfoBanner>
      </Panel>
    )
  }
  const columns = deriveColumns(rows, preferredColumns)
  return (
    <Panel title={title} description={description}>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column}>{prettyLabel(column)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${title}-${index}`}>
                {columns.map((column) => (
                  <td key={column}>{formatValue(row[column])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function StringListCard({ title, description, values }: { title: string; description?: string; values: string[] }) {
  if (!values.length) {
    return (
      <Panel title={title} description={description}>
        <InfoBanner>No entries are available in the saved result snapshot.</InfoBanner>
      </Panel>
    )
  }
  return (
    <Panel title={title} description={description}>
      <div className="list-stack">
        {values.map((value, index) => (
          <div className="list-row" key={`${title}-${index}`}>
            <span>{value}</span>
          </div>
        ))}
      </div>
    </Panel>
  )
}

function ObjectCard({ title, description, value }: { title: string; description?: string; value: TableRow | null }) {
  const entries = value ? Object.entries(value) : []
  if (!entries.length) {
    return (
      <Panel title={title} description={description}>
        <InfoBanner>No saved values are available for this section.</InfoBanner>
      </Panel>
    )
  }
  return (
    <Panel title={title} description={description}>
      <div className="detail-list">
        {entries.map(([key, entry]) => (
          <div key={key}>
            <strong>{prettyLabel(key)}</strong>
            <span>{formatValue(entry)}</span>
          </div>
        ))}
      </div>
    </Panel>
  )
}

function MassBalancePlot({ rows }: { rows: TableRow[] }) {
  const points = rows
    .map((row) => ({
      time: numberValue(row.time_h) ?? 0,
      surface: numberValue(row.surface_mass_kg) ?? 0,
      evaporated: numberValue(row.evaporated_mass_kg) ?? 0,
      dispersed: numberValue(row.naturally_dispersed_mass_kg) ?? 0,
      stranded: numberValue(row.stranded_mass_kg) ?? 0,
    }))
    .filter((row) => Number.isFinite(row.time))
  if (!points.length) {
    return <EmptyState title="No mass balance" description="Run the case to populate mass balance time history." />
  }
  const width = 760
  const height = 320
  const margin = { top: 30, right: 24, bottom: 48, left: 72 }
  const xMax = Math.max(...points.map((row) => row.time), 1)
  const yMax = Math.max(...points.flatMap((row) => [row.surface, row.evaporated, row.dispersed, row.stranded]), 1)
  const sx = (value: number) => margin.left + (value / xMax) * (width - margin.left - margin.right)
  const sy = (value: number) => height - margin.bottom - (value / yMax) * (height - margin.top - margin.bottom)
  const path = (key: 'surface' | 'evaporated' | 'dispersed' | 'stranded') =>
    points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${sx(point.time).toFixed(2)} ${sy(point[key]).toFixed(2)}`).join(' ')
  const lines = [
    { key: 'surface' as const, label: 'Surface', color: '#1e5a83' },
    { key: 'evaporated' as const, label: 'Evaporated', color: '#d97706' },
    { key: 'dispersed' as const, label: 'Dispersed', color: '#0f766e' },
    { key: 'stranded' as const, label: 'Stranded', color: '#7c3aed' },
  ]
  return (
    <div className="engineering-plot-shell">
      <svg className="engineering-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Oil spill mass balance over time">
        <rect x={margin.left} y={margin.top} width={width - margin.left - margin.right} height={height - margin.top - margin.bottom} fill="#ffffff" stroke="#d6e0e7" />
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
          <g key={ratio}>
            <line x1={margin.left} x2={width - margin.right} y1={sy(yMax * ratio)} y2={sy(yMax * ratio)} className="plot-grid-line" />
            <text x={margin.left - 12} y={sy(yMax * ratio) + 4} textAnchor="end" className="plot-axis-tick">
              {formatValue(yMax * ratio, 0)}
            </text>
          </g>
        ))}
        {lines.map((line) => (
          <path key={line.key} d={path(line.key)} fill="none" stroke={line.color} strokeWidth="3" />
        ))}
        <line x1={margin.left} x2={width - margin.right} y1={height - margin.bottom} y2={height - margin.bottom} className="plot-axis-line" />
        <line x1={margin.left} x2={margin.left} y1={margin.top} y2={height - margin.bottom} className="plot-axis-line" />
        <text x={width / 2} y={height - 10} textAnchor="middle" className="plot-axis-label">
          Time (h)
        </text>
        <text x="20" y={height / 2} textAnchor="middle" className="plot-axis-label" transform={`rotate(-90 20 ${height / 2})`}>
          Mass (kg)
        </text>
        {lines.map((line, index) => (
          <g key={line.label}>
            <rect x={width - margin.right - 150} y={margin.top + index * 20} width="12" height="12" fill={line.color} />
            <text x={width - margin.right - 132} y={margin.top + 10 + index * 20} className="plot-legend-text">
              {line.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}

function geometryPoint(feature: TableRow | null): [number, number] | null {
  const geometry = asRecord(feature?.geometry)
  const coordinates = geometry?.coordinates
  if (geometry?.type === 'Point' && Array.isArray(coordinates) && coordinates.length >= 2) {
    const lon = numberValue(coordinates[0])
    const lat = numberValue(coordinates[1])
    return lon === null || lat === null ? null : [lon, lat]
  }
  return null
}

function featureCollectionFeatures(layer: unknown): TableRow[] {
  const record = asRecord(layer)
  if (!record) {
    return []
  }
  if (record.type === 'Feature') {
    return [record]
  }
  return asRows(record.features)
}

function geometryLineStrings(geometry: TableRow | null): Array<Array<[number, number]>> {
  if (!geometry) {
    return []
  }
  const coordinates = geometry.coordinates
  if (geometry.type === 'LineString' && Array.isArray(coordinates)) {
    return [
      coordinates
        .map((item) => {
          if (!Array.isArray(item) || item.length < 2) {
            return null
          }
          const lon = numberValue(item[0])
          const lat = numberValue(item[1])
          return lon === null || lat === null ? null : ([lon, lat] as [number, number])
        })
        .filter((item): item is [number, number] => Boolean(item)),
    ]
  }
  if (geometry.type === 'Polygon' && Array.isArray(coordinates)) {
    return coordinates.flatMap((ring) => geometryLineStrings({ type: 'LineString', coordinates: ring }))
  }
  if (geometry.type === 'MultiLineString' && Array.isArray(coordinates)) {
    return coordinates.flatMap((line) => geometryLineStrings({ type: 'LineString', coordinates: line }))
  }
  if (geometry.type === 'MultiPolygon' && Array.isArray(coordinates)) {
    return coordinates.flatMap((polygon) => geometryLineStrings({ type: 'Polygon', coordinates: polygon }))
  }
  return []
}

function geometryLineLabelPoint(lines: Array<Array<[number, number]>>): [number, number] | null {
  const line = lines.find((candidate) => candidate.length >= 2)
  if (!line) {
    return null
  }
  return line[Math.floor(line.length / 2)]
}

function ShorelineDefinitionPanel({ geojson, metrics }: { geojson?: TableRow; metrics: TableRow }) {
  const geo = asRecord(geojson)
  const shorelineFeatures = featureCollectionFeatures(geo?.shoreline_screening_geometry)
  const contactFeatures = featureCollectionFeatures(geo?.shoreline_contact_segments)
  const geometryTypes = Array.from(new Set(shorelineFeatures.map((feature) => String(asRecord(feature.geometry)?.type ?? 'geometry'))))
  const shorelinePointCount = shorelineFeatures
    .flatMap((feature) => geometryLineStrings(asRecord(feature.geometry)))
    .reduce((total, line) => total + line.length, 0)
  const featureNames = shorelineFeatures
    .map((feature, index) => {
      const properties = asRecord(feature.properties)
      return String(properties?.name ?? properties?.source_feature_id ?? properties?.id ?? `shoreline ${index + 1}`)
    })
    .slice(0, 3)
  const physicalCoast = numberValue(metrics.physical_cumulative_unique_length_m ?? metrics.physical_affected_coast_length_m)
  const possibleCoast = numberValue(metrics.possible_cumulative_unique_length_m ?? metrics.shoreline_cumulative_unique_length_m ?? metrics.shoreline_affected_length_m)
  const firstContact = numberValue(metrics.first_shoreline_contact_h)
  const featureSummary = shorelineFeatures.length
    ? `${shorelineFeatures.length} model shoreline feature${shorelineFeatures.length === 1 ? '' : 's'} with ${shorelinePointCount} saved map point${shorelinePointCount === 1 ? '' : 's'} (${geometryTypes.join(', ') || 'line geometry'}${featureNames.length ? `: ${featureNames.join(', ')}` : ''})`
    : 'No shoreline geometry was stored with this result.'
  return (
    <Panel title="Shoreline Used By The Model" description="Plain-English meaning for the coast shown on the map.">
      <div className="detail-list">
        <div>
          <strong>What it is</strong>
          <span>The shoreline is the coast line saved in the case GeoJSON. The model uses that line to measure distance to land and to decide when the slick or possible-contact envelope reaches the coast.</span>
        </div>
        <div>
          <strong>How to read the map</strong>
          <span>Dashed grey/yellow line = model shoreline. Red line = part of that shoreline touched by the calculated spill footprint or possible-contact envelope.</span>
        </div>
        <div>
          <strong>This run</strong>
          <span>{featureSummary}</span>
        </div>
        <div>
          <strong>Coast affected</strong>
          <span>
            Physical contacted coast: {formatValue(physicalCoast, 0)} m. Possible-contact coast: {formatValue(possibleCoast, 0)} m. First contact: {firstContact === null ? 'not reached' : `${formatValue(firstContact, 1)} h`}.
          </span>
        </div>
        <div>
          <strong>Map evidence</strong>
          <span>{contactFeatures.length ? `${contactFeatures.length} contact feature${contactFeatures.length === 1 ? '' : 's'} stored for display/export.` : 'No red contact segment was stored for this run.'}</span>
        </div>
      </div>
      <InfoBanner>The shoreline is a simplified screening line for this calculation, not a full live coastline survey.</InfoBanner>
    </Panel>
  )
}

function vectorAngle(direction: unknown, convention: unknown) {
  const directionDeg = numberValue(direction) ?? 0
  const directionTo = convention === 'meteorological_from' || convention === 'from' ? directionDeg + 180 : directionDeg
  return ((directionTo % 360) * Math.PI) / 180
}

function ArrowGlyph({ x, y, angle, color, label }: { x: number; y: number; angle: number; color: string; label: string }) {
  const length = 52
  const x2 = x + Math.sin(angle) * length
  const y2 = y - Math.cos(angle) * length
  const headA = angle + Math.PI * 0.82
  const headB = angle - Math.PI * 0.82
  return (
    <g>
      <line x1={x} y1={y} x2={x2} y2={y2} stroke={color} strokeWidth="3" strokeLinecap="round" />
      <path
        d={`M ${x2} ${y2} L ${x2 + Math.sin(headA) * 12} ${y2 - Math.cos(headA) * 12} M ${x2} ${y2} L ${x2 + Math.sin(headB) * 12} ${y2 - Math.cos(headB) * 12}`}
        stroke={color}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <text x={x} y={y + 22} className="plot-legend-text" fill={color}>
        {label}
      </text>
    </g>
  )
}

function MapLabel({
  x,
  y,
  children,
  className = 'plot-axis-tick',
  fill = '#102a43',
  textAnchor = 'start',
}: {
  x: number
  y: number
  children: ReactNode
  className?: string
  fill?: string
  textAnchor?: 'start' | 'middle' | 'end'
}) {
  return (
    <text x={x} y={y} textAnchor={textAnchor} className={className} style={{ fill }} stroke="#ffffff" strokeWidth="3.5" strokeLinejoin="round" paintOrder="stroke">
      {children}
    </text>
  )
}

function boundsFromCoordinates(coordinates: Array<[number, number]>, padding: number, fallback: MapBounds): MapBounds {
  if (!coordinates.length) {
    return fallback
  }
  const lons = coordinates.map(([lon]) => lon)
  const lats = coordinates.map(([, lat]) => lat)
  return {
    lonMin: Math.min(...lons) - padding,
    lonMax: Math.max(...lons) + padding,
    latMin: Math.min(...lats) - padding,
    latMax: Math.max(...lats) + padding,
  }
}

function ensureMinimumSpan(bounds: MapBounds, minimumLonSpan: number, minimumLatSpan: number): MapBounds {
  const lonSpan = bounds.lonMax - bounds.lonMin
  const latSpan = bounds.latMax - bounds.latMin
  const lonPad = Math.max(0, (minimumLonSpan - lonSpan) / 2)
  const latPad = Math.max(0, (minimumLatSpan - latSpan) / 2)
  return {
    lonMin: bounds.lonMin - lonPad,
    lonMax: bounds.lonMax + lonPad,
    latMin: bounds.latMin - latPad,
    latMax: bounds.latMax + latPad,
  }
}

function zoomBounds(bounds: MapBounds, zoomLevel: number): MapBounds {
  const factors = [1, 0.72, 0.5, 0.35]
  const factor = factors[zoomLevel] ?? 1
  const centreLon = (bounds.lonMin + bounds.lonMax) / 2
  const centreLat = (bounds.latMin + bounds.latMax) / 2
  const halfLon = ((bounds.lonMax - bounds.lonMin) * factor) / 2
  const halfLat = ((bounds.latMax - bounds.latMin) * factor) / 2
  return {
    lonMin: centreLon - halfLon,
    lonMax: centreLon + halfLon,
    latMin: centreLat - halfLat,
    latMax: centreLat + halfLat,
  }
}

function coordinateTicks(minimum: number, maximum: number): number[] {
  const span = maximum - minimum
  const step = span <= 1.2 ? 0.25 : span <= 2.6 ? 0.5 : 1
  const first = Math.ceil(minimum / step) * step
  const ticks: number[] = []
  for (let value = first; value < maximum; value += step) {
    ticks.push(Number(value.toFixed(2)))
    if (ticks.length >= 8) {
      break
    }
  }
  return ticks
}

function formatCoordinate(value: number, suffix: string) {
  return `${value % 1 === 0 ? value.toFixed(0) : value.toFixed(2)}${suffix}`
}

function KeyMarker({ x, y, label, fill, radius = 12 }: { x: number; y: number; label: string; fill: string; radius?: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={radius} fill={fill} stroke="#ffffff" strokeWidth="3" />
      <text x={x} y={y + 4} textAnchor="middle" className="plot-legend-text" style={{ fill: '#ffffff' }} stroke="none">
        {label}
      </text>
    </g>
  )
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value))
}

function localMetresToLonLat(x: number, y: number, originLat: number, originLon: number): [number, number] {
  const originLatRad = (originLat * Math.PI) / 180
  const lat = originLat + (y / EARTH_RADIUS_M) * (180 / Math.PI)
  const lon = originLon + (x / (EARTH_RADIUS_M * Math.max(Math.cos(originLatRad), 0.01))) * (180 / Math.PI)
  return [lon, lat]
}

function wgs84Corners(value: unknown): Array<[number, number]> | null {
  if (!Array.isArray(value) || value.length < 4) {
    return null
  }
  const corners = value
    .map((item) => {
      if (!Array.isArray(item) || item.length < 2) {
        return null
      }
      const lon = numberValue(item[0])
      const lat = numberValue(item[1])
      return lon === null || lat === null ? null : ([lon, lat] as [number, number])
    })
    .filter((item): item is [number, number] => item !== null)
  return corners.length >= 4 ? corners : null
}

function probabilityColor(probability: number) {
  const value = clamp(probability, 0, 1)
  if (value >= 0.75) {
    return '#b91c1c'
  }
  if (value >= 0.5) {
    return '#f97316'
  }
  if (value >= 0.25) {
    return '#facc15'
  }
  if (value >= 0.1) {
    return '#fde68a'
  }
  return '#dbeafe'
}

function polarPoint(cx: number, cy: number, radius: number, angleDeg: number): [number, number] {
  const angle = (angleDeg * Math.PI) / 180
  return [cx + Math.sin(angle) * radius, cy - Math.cos(angle) * radius]
}

function annularSectorPath(cx: number, cy: number, innerRadius: number, outerRadius: number, startDeg: number, endDeg: number) {
  const [outerStartX, outerStartY] = polarPoint(cx, cy, outerRadius, startDeg)
  const [outerEndX, outerEndY] = polarPoint(cx, cy, outerRadius, endDeg)
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0
  if (innerRadius <= 0.5) {
    return `M ${cx.toFixed(2)} ${cy.toFixed(2)} L ${outerStartX.toFixed(2)} ${outerStartY.toFixed(2)} A ${outerRadius.toFixed(2)} ${outerRadius.toFixed(2)} 0 ${largeArc} 1 ${outerEndX.toFixed(2)} ${outerEndY.toFixed(2)} Z`
  }
  const [innerEndX, innerEndY] = polarPoint(cx, cy, innerRadius, endDeg)
  const [innerStartX, innerStartY] = polarPoint(cx, cy, innerRadius, startDeg)
  return `M ${outerStartX.toFixed(2)} ${outerStartY.toFixed(2)} A ${outerRadius.toFixed(2)} ${outerRadius.toFixed(2)} 0 ${largeArc} 1 ${outerEndX.toFixed(2)} ${outerEndY.toFixed(2)} L ${innerEndX.toFixed(2)} ${innerEndY.toFixed(2)} A ${innerRadius.toFixed(2)} ${innerRadius.toFixed(2)} 0 ${largeArc} 0 ${innerStartX.toFixed(2)} ${innerStartY.toFixed(2)} Z`
}

function WindRoseView({ probabilityAnalysis }: { probabilityAnalysis: TableRow }) {
  const windRose = asRecord(probabilityAnalysis.wind_rose)
  const rows = asRows(windRose?.rows)
  if (!windRose || !rows.length) {
    return <EmptyState title="No wind rose" description="The probability run did not store wind-sector rows." />
  }

  const sectorCount = Math.max(1, numberValue(windRose.direction_sector_count) ?? 16)
  const sectorWidth = 360 / sectorCount
  const calmFrequency = numberValue(windRose.calm_frequency) ?? 0
  const recordCount = numberValue(windRose.record_count) ?? 0
  const totalFrequencyCheck = numberValue(windRose.total_frequency_check) ?? null
  const speedBins = Array.from(
    new Map(
      rows
        .map((row) => ({
          index: numberValue(row.speed_bin_index) ?? 0,
          label: String(row.speed_bin_label ?? 'Speed bin'),
        }))
        .sort((left, right) => left.index - right.index)
        .map((row) => [row.index, row.label]),
    ),
  )
  const speedColors = ['#67a9cf', '#a6dba0', '#fee08b', '#fdae61', '#f46d43', '#9e0142', '#4c1d95']
  const rowsBySector = new Map<number, TableRow[]>()
  const sectorTotals = new Map<number, number>()
  for (const row of rows) {
    const sector = numberValue(row.sector_index) ?? 0
    const frequency = numberValue(row.frequency) ?? 0
    const sectorRows = rowsBySector.get(sector) ?? []
    sectorRows.push(row)
    rowsBySector.set(sector, sectorRows)
    sectorTotals.set(sector, (sectorTotals.get(sector) ?? 0) + frequency)
  }
  const maxSectorFrequency = Math.max(...Array.from(sectorTotals.values()), 0.01)
  const width = 760
  const height = 460
  const cx = 300
  const cy = 232
  const maxRadius = 168
  const scaleRadius = (frequency: number) => Math.sqrt(clamp(frequency, 0, maxSectorFrequency) / maxSectorFrequency) * maxRadius
  const directionLabels = [
    { label: 'N', angle: 0 },
    { label: 'E', angle: 90 },
    { label: 'S', angle: 180 },
    { label: 'W', angle: 270 },
  ]

  return (
    <div className="stack">
      <div className="metric-grid">
        <MetricCard label="Wind Records" value={formatValue(recordCount, 0)} />
        <MetricCard label="Calm Frequency" value={`${formatValue(calmFrequency * 100, 1)} %`} />
        <MetricCard label="Non-Calm Frequency" value={`${formatValue((numberValue(windRose.noncalm_frequency) ?? 0) * 100, 1)} %`} />
        <MetricCard label="Frequency Check" value={totalFrequencyCheck === null ? 'Not available' : formatValue(totalFrequencyCheck, 4)} />
      </div>
      <div className="engineering-plot-shell">
        <svg className="engineering-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Wind rose by direction and speed probability">
          <rect x="24" y="20" width={width - 48} height={height - 40} rx="8" fill="#ffffff" stroke="#d6e0e7" />
          {[0.25, 0.5, 0.75, 1].map((ratio) => (
            <g key={ratio}>
              <circle cx={cx} cy={cy} r={maxRadius * Math.sqrt(ratio)} fill="none" stroke="#d6e0e7" strokeWidth="1" />
              <text x={cx + 8} y={cy - maxRadius * Math.sqrt(ratio) + 4} className="plot-axis-tick">
                {formatValue(maxSectorFrequency * ratio * 100, 0)}%
              </text>
            </g>
          ))}
          {Array.from({ length: sectorCount }).map((_, sectorIndex) => {
            const angle = sectorIndex * sectorWidth
            const [x2, y2] = polarPoint(cx, cy, maxRadius + 12, angle)
            return <line key={`spoke-${sectorIndex}`} x1={cx} y1={cy} x2={x2} y2={y2} stroke="#e2e8f0" strokeWidth="1" />
          })}
          {Array.from({ length: sectorCount }).flatMap((_, sectorIndex) => {
            const sectorRows = (rowsBySector.get(sectorIndex) ?? []).sort((left, right) => (numberValue(left.speed_bin_index) ?? 0) - (numberValue(right.speed_bin_index) ?? 0))
            let cumulative = 0
            return sectorRows.map((row) => {
              const frequency = numberValue(row.frequency) ?? 0
              const speedIndex = numberValue(row.speed_bin_index) ?? 0
              const inner = scaleRadius(cumulative)
              cumulative += frequency
              const outer = scaleRadius(cumulative)
              return (
                <path
                  key={`sector-${sectorIndex}-${speedIndex}`}
                  d={annularSectorPath(cx, cy, inner, outer, sectorIndex * sectorWidth - sectorWidth * 0.42, sectorIndex * sectorWidth + sectorWidth * 0.42)}
                  fill={speedColors[speedIndex % speedColors.length]}
                  stroke="#ffffff"
                  strokeWidth="1.2"
                />
              )
            })
          })}
          {directionLabels.map((item) => {
            const [x, y] = polarPoint(cx, cy, maxRadius + 34, item.angle)
            return (
              <text key={item.label} x={x} y={y + 5} textAnchor="middle" className="plot-title" fill="#102a43">
                {item.label}
              </text>
            )
          })}
          <circle cx={cx} cy={cy} r="28" fill="#f8fafc" stroke="#94a3b8" />
          <text x={cx} y={cy - 2} textAnchor="middle" className="plot-axis-tick">
            Calm
          </text>
          <text x={cx} y={cy + 14} textAnchor="middle" className="plot-legend-text">
            {formatValue(calmFrequency * 100, 1)}%
          </text>
          <text x="54" y="54" className="plot-title">
            Wind rose probability
          </text>
          <text x="54" y="77" className="plot-axis-label">
            Direction is wind-from. Radius shows sector frequency; colours show speed bands.
          </text>
          <g transform="translate(560 94)">
            <text x="0" y="-20" className="plot-axis-label">
              Speed bands
            </text>
            {speedBins.map(([index, label], rowIndex) => (
              <g key={`legend-${index}`} transform={`translate(0 ${rowIndex * 24})`}>
                <rect width="14" height="14" rx="2" fill={speedColors[index % speedColors.length]} />
                <text x="22" y="12" className="plot-legend-text">
                  {label}
                </text>
              </g>
            ))}
          </g>
        </svg>
      </div>
    </div>
  )
}

function ProbabilityMapView({ probabilityAnalysis, inputs, geojson }: { probabilityAnalysis: TableRow; inputs: TableRow | null; geojson?: TableRow }) {
  const [layer, setLayer] = useState<ProbabilityLayer>('physical')
  const [zoomLevel, setZoomLevel] = useState(0)
  const grid = asRecord(probabilityAnalysis.probability_grid)
  const sourceLat = numberValue(inputs?.spill_latitude) ?? numberValue(inputs?.release_latitude) ?? 11.45
  const sourceLon = numberValue(inputs?.spill_longitude) ?? numberValue(inputs?.release_longitude) ?? 101.85
  const facilityLat = numberValue(inputs?.facility_latitude) ?? sourceLat
  const facilityLon = numberValue(inputs?.facility_longitude) ?? sourceLon
  const cellSize = numberValue(grid?.cell_size_m) ?? 1000
  const rawRows = asRows(layer === 'physical' ? grid?.physical_any_time_cells : grid?.possible_any_time_cells)
  const cells = rawRows
    .map((row) => {
      const x = numberValue(row.centre_x_m)
      const y = numberValue(row.centre_y_m)
      const probability = numberValue(row.probability)
      if (x === null || y === null || probability === null) {
        return null
      }
      const half = cellSize / 2
      const backendCorners = wgs84Corners(row.wgs84_corners)
      const corners: Array<[number, number]> =
        backendCorners ??
        [
          localMetresToLonLat(x - half, y - half, sourceLat, sourceLon),
          localMetresToLonLat(x + half, y - half, sourceLat, sourceLon),
          localMetresToLonLat(x + half, y + half, sourceLat, sourceLon),
          localMetresToLonLat(x - half, y + half, sourceLat, sourceLon),
        ]
      return { probability, corners }
    })
    .filter((cell): cell is { probability: number; corners: Array<[number, number]> } => cell !== null)

  if (!grid || !cells.length) {
    return <EmptyState title="No probability map" description="The probability run did not store any grid cells for this layer." />
  }

  const geo = asRecord(geojson)
  const shorelineFeatures = featureCollectionFeatures(geo?.shoreline_screening_geometry)
  const shorelineContactFeatures = featureCollectionFeatures(geo?.shoreline_contact_segments)
  const shorelineLines = shorelineFeatures.flatMap((feature) => geometryLineStrings(asRecord(feature.geometry)))
  const shorelineContactLines = shorelineContactFeatures.flatMap((feature) => geometryLineStrings(asRecord(feature.geometry)))
  const shorelineLabelPoint = geometryLineLabelPoint(shorelineLines)
  const shorelineContactLabelPoint = geometryLineLabelPoint(shorelineContactLines)
  const receptorFeatures = featureCollectionFeatures(geo?.receptor_screening_features)
  const receptorPoints = receptorFeatures
    .map((feature) => ({ point: geometryPoint(feature), properties: asRecord(feature.properties) }))
    .filter((item): item is { point: [number, number]; properties: TableRow | null } => item.point !== null)
  const probabilityShoreline = asRecord(probabilityAnalysis.shoreline_probability)
  const maxProbability = Math.max(...cells.map((cell) => cell.probability), 0)
  const allCellCoordinates = cells.flatMap((cell) => cell.corners)
  const baseBounds = ensureMinimumSpan(
    boundsFromCoordinates(
      [
        [sourceLon, sourceLat],
        [facilityLon, facilityLat],
        ...allCellCoordinates,
        ...shorelineLines.flat(),
        ...shorelineContactLines.flat(),
        ...receptorPoints.map((item) => item.point),
      ],
      0.32,
      GULF_BASEMAP_BOUNDS,
    ),
    2.2,
    1.6,
  )
  const zoomedBounds = zoomBounds(baseBounds, zoomLevel)
  const { lonMin, lonMax, latMin, latMax } = zoomedBounds
  const width = 860
  const height = 520
  const margin = { top: 44, right: 36, bottom: 48, left: 56 }
  const sx = (lon: number) => margin.left + ((lon - lonMin) / (lonMax - lonMin || 1)) * (width - margin.left - margin.right)
  const sy = (lat: number) => height - margin.bottom - ((lat - latMin) / (latMax - latMin || 1)) * (height - margin.top - margin.bottom)
  const lonTicks = coordinateTicks(lonMin, lonMax)
  const latTicks = coordinateTicks(latMin, latMax)
  const layerLabel = layer === 'physical' ? 'Physical slick probability' : 'Possible-contact envelope probability'
  const layerDescription =
    layer === 'physical'
      ? 'Cells touched by the calculated physical equivalent slick in at least one ensemble member.'
      : 'Cells touched by the screening possible-contact envelope in at least one ensemble member.'
  const shorelineProbability =
    layer === 'physical' ? probabilityShoreline?.physical_contact_probability : probabilityShoreline?.possible_contact_probability

  return (
    <div className="oil-map-workspace">
      <div className="oil-map-toolbar" aria-label="Probability map controls">
        <div className="oil-map-control-group">
          {([
            ['physical', 'Physical slick'],
            ['possible', 'Possible contact'],
          ] as Array<[ProbabilityLayer, string]>).map(([mode, label]) => (
            <button key={mode} type="button" className={`secondary-button oil-map-button ${layer === mode ? 'is-active' : ''}`.trim()} aria-pressed={layer === mode} onClick={() => setLayer(mode)}>
              {label}
            </button>
          ))}
        </div>
        <div className="oil-map-control-group">
          <button className="secondary-button oil-map-zoom-button" type="button" disabled={zoomLevel === 0} aria-label="Zoom out" onClick={() => setZoomLevel((current) => Math.max(0, current - 1))}>
            -
          </button>
          <span className="oil-map-zoom-readout">{layer === 'physical' ? 'Physical' : 'Possible'}: {zoomLevel + 1}x</span>
          <button className="secondary-button oil-map-zoom-button" type="button" disabled={zoomLevel === 3} aria-label="Zoom in" onClick={() => setZoomLevel((current) => Math.min(3, current + 1))}>
            +
          </button>
        </div>
      </div>
      <div className="metric-grid">
        <MetricCard label="Layer" value={layer === 'physical' ? 'Physical slick' : 'Possible contact'} />
        <MetricCard label="Maximum Cell Probability" value={`${formatValue(maxProbability * 100, 1)} %`} />
        <MetricCard label="Shoreline Contact Probability" value={`${formatValue((numberValue(shorelineProbability) ?? 0) * 100, 1)} %`} />
        <MetricCard label="Grid Cell Size" value={`${formatValue(cellSize, 0)} m`} />
        <MetricCard label="Grid Geometry Source" value={formatValue(grid?.geometry_source)} />
      </div>
      <div className="engineering-plot-shell oil-map-plot-shell">
        <svg className="engineering-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${layerLabel} map`}>
          <defs>
            <clipPath id={`probability-map-clip-${layer}`}>
              <rect x={margin.left} y={margin.top} width={width - margin.left - margin.right} height={height - margin.top - margin.bottom} rx="6" />
            </clipPath>
          </defs>
          <rect x={margin.left} y={margin.top} width={width - margin.left - margin.right} height={height - margin.top - margin.bottom} rx="6" fill="#dbeafe" stroke="#9fb7c5" />
          <g clipPath={`url(#probability-map-clip-${layer})`}>
            <image
              href={GULF_BASEMAP_IMAGE}
              x={sx(GULF_BASEMAP_BOUNDS.lonMin)}
              y={sy(GULF_BASEMAP_BOUNDS.latMax)}
              width={sx(GULF_BASEMAP_BOUNDS.lonMax) - sx(GULF_BASEMAP_BOUNDS.lonMin)}
              height={sy(GULF_BASEMAP_BOUNDS.latMin) - sy(GULF_BASEMAP_BOUNDS.latMax)}
              preserveAspectRatio="none"
              opacity="0.98"
            />
            <rect x={margin.left} y={margin.top} width={width - margin.left - margin.right} height={height - margin.top - margin.bottom} fill="#073849" opacity="0.12" />
            {GULF_OF_THAILAND_LAND_AREAS.map((area) =>
              area.polygons.map((polygon, polygonIndex) =>
                polygon.map((ring, ringIndex) => (
                  <path
                    key={`prob-area-${area.name}-${polygonIndex}-${ringIndex}`}
                    d={`${ring.map(([lon, lat], index) => `${index === 0 ? 'M' : 'L'} ${sx(lon)} ${sy(lat)}`).join(' ')} Z`}
                    fill={ringIndex === 0 ? 'rgba(235,220,172,0.18)' : 'rgba(182,215,232,0.1)'}
                    stroke={ringIndex === 0 ? 'rgba(255,255,255,0.7)' : 'rgba(159,183,197,0.45)'}
                    strokeWidth={ringIndex === 0 ? '1.2' : '0.7'}
                  />
                )),
              ),
            )}
            {cells
              .slice()
              .sort((left, right) => left.probability - right.probability)
              .map((cell, index) => (
                <polygon
                  key={`prob-cell-${index}`}
                  points={cell.corners.map(([lon, lat]) => `${sx(lon).toFixed(2)},${sy(lat).toFixed(2)}`).join(' ')}
                  fill={probabilityColor(cell.probability)}
                  opacity={0.22 + clamp(cell.probability, 0, 1) * 0.58}
                  stroke="rgba(255,255,255,0.38)"
                  strokeWidth="0.45"
                />
              ))}
          </g>
          {lonTicks.map((lon) => (
            <g key={`prob-lon-${lon}`}>
              <line x1={sx(lon)} x2={sx(lon)} y1={margin.top} y2={height - margin.bottom} stroke="#ffffff" strokeWidth="0.8" opacity="0.34" />
              <MapLabel x={sx(lon)} y={height - 22} textAnchor="middle" fill="#24445c">{formatCoordinate(lon, 'E')}</MapLabel>
            </g>
          ))}
          {latTicks.map((lat) => (
            <g key={`prob-lat-${lat}`}>
              <line x1={margin.left} x2={width - margin.right} y1={sy(lat)} y2={sy(lat)} stroke="#ffffff" strokeWidth="0.8" opacity="0.34" />
              <MapLabel x={margin.left - 10} y={sy(lat) + 4} textAnchor="end" fill="#24445c">{formatCoordinate(lat, 'N')}</MapLabel>
            </g>
          ))}
          {shorelineLines.map((line, index) => (
            <path key={`prob-shore-${index}`} d={line.map(([lon, lat], pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${sx(lon).toFixed(2)} ${sy(lat).toFixed(2)}`).join(' ')} fill="none" stroke="#334155" strokeWidth="2.2" strokeDasharray="7 5" />
          ))}
          {shorelineLabelPoint ? (
            <MapLabel x={sx(shorelineLabelPoint[0]) + 10} y={sy(shorelineLabelPoint[1]) - 10} fill="#334155">
              Model shoreline
            </MapLabel>
          ) : null}
          {shorelineContactLines.map((line, index) => (
            <path key={`prob-shore-contact-${index}`} d={line.map(([lon, lat], pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${sx(lon).toFixed(2)} ${sy(lat).toFixed(2)}`).join(' ')} fill="none" stroke="#dc2626" strokeWidth="5" strokeLinecap="round" />
          ))}
          {shorelineContactLabelPoint ? (
            <MapLabel x={sx(shorelineContactLabelPoint[0]) + 10} y={sy(shorelineContactLabelPoint[1]) + 18} fill="#dc2626">
              Affected coast
            </MapLabel>
          ) : null}
          <KeyMarker x={sx(facilityLon)} y={sy(facilityLat)} label="F" fill="#111827" />
          <KeyMarker x={sx(sourceLon)} y={sy(sourceLat)} label="S" fill="#f97316" />
          {receptorPoints.map((item, index) => <KeyMarker key={`prob-receptor-${index}`} x={sx(item.point[0])} y={sy(item.point[1])} label="R" fill="#7c2d12" radius={10} />)}
          <MapLabel x={margin.left + 18} y={margin.top + 28} className="plot-title" fill="#0f3d56">
            {layerLabel}
          </MapLabel>
          <text x={margin.left + 18} y={margin.top + 51} className="plot-axis-label" fill="#24445c">
            {layerDescription}
          </text>
          <g transform={`translate(${width - margin.right - 184} ${margin.top + 68})`}>
            <rect x="-12" y="-30" width="176" height="146" rx="6" fill="#ffffff" opacity="0.88" stroke="#cbd5e1" />
            <text x="0" y="-10" className="plot-axis-label">
              Probability
            </text>
            {[0.1, 0.25, 0.5, 0.75, 1].map((value, index) => (
              <g key={`prob-legend-${value}`} transform={`translate(0 ${index * 22 + 6})`}>
                <rect width="18" height="14" rx="2" fill={probabilityColor(value)} opacity={0.78} />
                <text x="26" y="12" className="plot-legend-text">
                  {value === 1 ? '100%' : `${formatValue(value * 100, 0)}%+`}
                </text>
              </g>
            ))}
          </g>
        </svg>
      </div>
      <div className="oil-map-key-grid" aria-label="Probability map key">
        <div className="oil-map-key-item">
          <span className="oil-map-key-token is-facility">F</span>
          <span><strong>Facility</strong>Reference location for the example</span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-token is-release">S</span>
          <span><strong>Spill source</strong>Local metre probability grid is displayed in WGS84</span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-line is-model-shoreline" />
          <span><strong>Model shoreline</strong>Dashed line is the case GeoJSON coast used for distance/contact checks</span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-line is-coast-impact" />
          <span><strong>Contact coast</strong>Red line shows deterministic shoreline contact features</span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-line is-envelope" />
          <span><strong>Probability cells</strong>{layerDescription}</span>
        </div>
      </div>
      <p className="oil-map-attribution">Local probability display. Basemap: NASA Blue Marble; coastline/labels: Natural Earth; probabilities are conditional on the provided wind records.</p>
    </div>
  )
}

function initialOilTab(): OilTab {
  if (typeof window === 'undefined') {
    return 'map'
  }
  const requested = new URLSearchParams(window.location.search).get('tab') ?? window.location.hash.replace(/^#/, '')
  if (requested === 'windRose' || requested === 'probabilityMap' || requested === 'summary' || requested === 'map' || requested === 'tables' || requested === 'method') {
    return requested
  }
  return 'map'
}

function PlanView({ rows, geojson, inputs, metrics }: { rows: TableRow[]; geojson?: TableRow; inputs: TableRow | null; metrics: TableRow }) {
  const [viewMode, setViewMode] = useState<MapZoomMode>('overview')
  const [zoomLevel, setZoomLevel] = useState(0)
  const points = rows
    .map((row) => ({
      lat: numberValue(row.centre_latitude),
      lon: numberValue(row.centre_longitude),
      radius: numberValue(row.slick_equivalent_radius_m) ?? numberValue(row.slick_radius_m) ?? 0,
      displayRadius: numberValue(row.slick_display_radius_m) ?? numberValue(row.slick_equivalent_radius_m) ?? numberValue(row.slick_radius_m) ?? 0,
      contactRadius: numberValue(row.possible_contact_envelope_radius_m) ?? numberValue(row.slick_equivalent_radius_m) ?? numberValue(row.slick_radius_m) ?? 0,
      surfaceMass: numberValue(row.surface_mass_kg) ?? 0,
      time: numberValue(row.time_h) ?? 0,
    }))
    .filter((row): row is { lat: number; lon: number; radius: number; displayRadius: number; contactRadius: number; surfaceMass: number; time: number } => row.lat !== null && row.lon !== null && Number.isFinite(row.lat) && Number.isFinite(row.lon))
  if (!points.length) {
    return <EmptyState title="No plan view" description="Run the case to populate the stored trajectory." />
  }
  const geo = asRecord(geojson)
  const facilityFeature = asRecord(geo?.offshore_facility)
  const facilityPoint = geometryPoint(facilityFeature)
  const facilityLon = numberValue(inputs?.facility_longitude) ?? facilityPoint?.[0] ?? points[0].lon
  const facilityLat = numberValue(inputs?.facility_latitude) ?? facilityPoint?.[1] ?? points[0].lat
  const facilityName = String(inputs?.facility_name ?? asRecord(facilityFeature?.properties)?.name ?? 'Example Offshore Facility')
  const shorelineFeatures = featureCollectionFeatures(geo?.shoreline_screening_geometry)
  const receptorFeatures = featureCollectionFeatures(geo?.receptor_screening_features)
  const shorelineContactFeatures = featureCollectionFeatures(geo?.shoreline_contact_segments)
  const receptorContactFeatures = featureCollectionFeatures(geo?.receptor_contact_features)
  const shorelineLines = shorelineFeatures.flatMap((feature) => geometryLineStrings(asRecord(feature.geometry)))
  const shorelineContactLines = shorelineContactFeatures.flatMap((feature) => geometryLineStrings(asRecord(feature.geometry)))
  const shorelineLabelPoint = geometryLineLabelPoint(shorelineLines)
  const shorelineContactLabelPoint = geometryLineLabelPoint(shorelineContactLines)
  const firstShorelineImpactProperties = asRecord(asRecord(shorelineContactFeatures[0])?.properties)
  const shorelineImpactLon = numberValue(firstShorelineImpactProperties?.contact_longitude)
  const shorelineImpactLat = numberValue(firstShorelineImpactProperties?.contact_latitude)
  const shorelineImpactPoint = shorelineImpactLon === null || shorelineImpactLat === null ? null : ([shorelineImpactLon, shorelineImpactLat] as [number, number])
  const shorelineImpactLength = numberValue(metrics.shoreline_cumulative_unique_length_m) ?? numberValue(firstShorelineImpactProperties?.cumulative_unique_intersection_length_m) ?? numberValue(metrics.shoreline_affected_length_m) ?? 0
  const shorelineImpactSlickRadius = numberValue(firstShorelineImpactProperties?.slick_equivalent_radius_m) ?? numberValue(firstShorelineImpactProperties?.slick_radius_m) ?? 0
  const receptorPoints = receptorFeatures
    .map((feature) => ({ point: geometryPoint(feature), properties: asRecord(feature.properties) }))
    .filter((item): item is { point: [number, number]; properties: TableRow | null } => item.point !== null)
  const receptorContactPoints = receptorContactFeatures
    .map((feature) => ({ point: geometryPoint(feature), properties: asRecord(feature.properties) }))
    .filter((item): item is { point: [number, number]; properties: TableRow | null } => item.point !== null)
  const width = 860
  const height = 520
  const margin = { top: 44, right: 36, bottom: 48, left: 56 }
  const finalPoint = points[points.length - 1]
  const firstShorelineContactH = numberValue(metrics.first_shoreline_contact_h)
  const shorelineContactPoint =
    firstShorelineContactH === null
      ? null
      : points.reduce((best, point) => (Math.abs(point.time - firstShorelineContactH) < Math.abs(best.time - firstShorelineContactH) ? point : best), points[0])
  const shorelineImpactDisplayPoint = shorelineImpactPoint
    ? {
        lon: shorelineImpactPoint[0],
        lat: shorelineImpactPoint[1],
        radius: shorelineImpactSlickRadius || shorelineContactPoint?.radius || 0,
        displayRadius: shorelineImpactSlickRadius || shorelineContactPoint?.displayRadius || 0,
        contactRadius: shorelineImpactSlickRadius || shorelineContactPoint?.contactRadius || shorelineContactPoint?.radius || 0,
        surfaceMass: numberValue(firstShorelineImpactProperties?.surface_mass_kg) ?? shorelineContactPoint?.surfaceMass ?? 0,
        time: firstShorelineContactH ?? shorelineContactPoint?.time ?? 0,
      }
    : null
  const surfacePathPoints = shorelineContactPoint ? points.filter((point) => point.time <= shorelineContactPoint.time) : points
  const postContactPathPoints = shorelineContactPoint ? points.filter((point) => point.time >= shorelineContactPoint.time) : []
  const finalDisplayPoint = finalPoint.surfaceMass > 1e-6 && finalPoint.radius > 0 ? finalPoint : shorelineImpactDisplayPoint ?? shorelineContactPoint ?? finalPoint
  const metresPerLonDegreeAtFacility = 111_320 * Math.cos((facilityLat * Math.PI) / 180)
  const lonCandidates = [
    facilityLon,
    ...points.map((point) => point.lon),
    ...shorelineLines.flatMap((line) => line.map((point) => point[0])),
    ...shorelineContactLines.flatMap((line) => line.map((point) => point[0])),
    ...(shorelineImpactPoint ? [shorelineImpactPoint[0]] : []),
    ...receptorPoints.map((item) => item.point[0]),
    ...receptorContactPoints.map((item) => item.point[0]),
  ]
  const latCandidates = [
    facilityLat,
    ...points.map((point) => point.lat),
    ...shorelineLines.flatMap((line) => line.map((point) => point[1])),
    ...shorelineContactLines.flatMap((line) => line.map((point) => point[1])),
    ...(shorelineImpactPoint ? [shorelineImpactPoint[1]] : []),
    ...receptorPoints.map((item) => item.point[1]),
    ...receptorContactPoints.map((item) => item.point[1]),
  ]
  const dataLonMin = Math.min(...lonCandidates)
  const dataLonMax = Math.max(...lonCandidates)
  const dataLatMin = Math.min(...latCandidates)
  const dataLatMax = Math.max(...latCandidates)
  const overviewBounds = ensureMinimumSpan(
    {
      lonMin: Math.min(facilityLon - 2.4, dataLonMin - 0.35, 99.2),
      lonMax: Math.max(facilityLon + 3.0, dataLonMax + 0.35, 104.4),
      latMin: Math.min(facilityLat - 2.7, dataLatMin - 0.35, 9.3),
      latMax: Math.max(facilityLat + 2.4, dataLatMax + 0.35, 13.9),
    },
    3.2,
    2.4,
  )
  const pathBounds = ensureMinimumSpan(boundsFromCoordinates(points.map((point) => [point.lon, point.lat]), 0.28, overviewBounds), 1.05, 0.82)
  const finalRadiusLon = Math.max(0.18, (Math.max(finalDisplayPoint.contactRadius, finalDisplayPoint.displayRadius, finalDisplayPoint.radius, 1.0) / Math.max(metresPerLonDegreeAtFacility, 1)) * 2.8)
  const finalRadiusLat = Math.max(0.18, (Math.max(finalDisplayPoint.contactRadius, finalDisplayPoint.displayRadius, finalDisplayPoint.radius, 1.0) / 111_320) * 2.8)
  const finalBounds = ensureMinimumSpan(
    {
      lonMin: finalDisplayPoint.lon - finalRadiusLon,
      lonMax: finalDisplayPoint.lon + finalRadiusLon,
      latMin: finalDisplayPoint.lat - finalRadiusLat,
      latMax: finalDisplayPoint.lat + finalRadiusLat,
    },
    0.85,
    0.66,
  )
  const receptorCoordinates = [...receptorPoints.map((item) => item.point), ...receptorContactPoints.map((item) => item.point)]
  const receptorBounds = ensureMinimumSpan(boundsFromCoordinates(receptorCoordinates, 0.32, pathBounds), 1.1, 0.84)
  const selectedBounds = {
    overview: overviewBounds,
    path: pathBounds,
    coast: finalBounds,
    receptors: receptorBounds,
  }[viewMode]
  const zoomedBounds = zoomBounds(selectedBounds, zoomLevel)
  const { lonMin, lonMax, latMin, latMax } = zoomedBounds
  const sx = (lon: number) => margin.left + ((lon - lonMin) / (lonMax - lonMin || 1)) * (width - margin.left - margin.right)
  const sy = (lat: number) => height - margin.bottom - ((lat - latMin) / (latMax - latMin || 1)) * (height - margin.top - margin.bottom)
  const pointPath = (pathPoints: typeof points) => pathPoints.map((point, index) => `${index === 0 ? 'M' : 'L'} ${sx(point.lon).toFixed(2)} ${sy(point.lat).toFixed(2)}`).join(' ')
  const activePath = pointPath(surfacePathPoints)
  const postContactPath = pointPath(postContactPathPoints)
  const metresPerPixel = ((lonMax - lonMin) * metresPerLonDegreeAtFacility) / (width - margin.left - margin.right)
  const radiusScale = 1 / Math.max(metresPerPixel, 1)
  const mapWidthNauticalMiles = ((lonMax - lonMin) * metresPerLonDegreeAtFacility) / 1852
  const scaleNauticalMiles = mapWidthNauticalMiles > 160 ? 50 : mapWidthNauticalMiles > 70 ? 25 : 10
  const scalePixels = Math.min(190, Math.max(58, (scaleNauticalMiles * 1852) / Math.max(metresPerPixel, 1)))
  const scaleX = width - margin.right - scalePixels - 30
  const scaleY = height - margin.bottom - 26
  const labelledTimes = [0, 12, 24, 72]
  const labelledPoints = labelledTimes
    .map((target) => points.reduce((best, point) => (Math.abs(point.time - target) < Math.abs(best.time - target) ? point : best), points[0]))
    .filter((point, index, array) => array.findIndex((item) => item.time === point.time) === index)
  const showGeographicLabels = viewMode === 'overview' && zoomLevel === 0
  const visiblePlaceLabels = showGeographicLabels
    ? GULF_OF_THAILAND_PLACE_LABELS.filter(({ name, coordinates: [lon, lat] }) => ['Bangkok', 'Pattaya'].includes(name) && lon >= lonMin && lon <= lonMax && lat >= latMin && lat <= latMax)
    : []
  const lonTicks = coordinateTicks(lonMin, lonMax)
  const latTicks = coordinateTicks(latMin, latMax)
  const viewModeLabel = {
    overview: 'Overview',
    path: 'Spill path',
    coast: 'Coast impact',
    receptors: 'Receptors',
  }[viewMode]
  const finalHasSurfaceSlick = finalPoint.surfaceMass > 1e-6 && finalPoint.radius > 0
  const receptorContactCount = new Set(
    receptorContactFeatures
      .map((feature) => {
        const props = asRecord(feature.properties)
        return String(props?.receptor_feature_id ?? props?.name ?? '')
      })
      .filter(Boolean),
  ).size
  const receptorCount = receptorPoints.length
  const mapRiskResultStatus = String(metrics.risk_result_status ?? '')
  const mapRiskIsActionable = mapRiskResultStatus === '' || mapRiskResultStatus === 'screening_result'
  const riskCategory = mapRiskIsActionable ? String(metrics.risk_category ?? 'Screening') : 'Risk not assessable'
  const riskColor = !mapRiskIsActionable ? '#64748b' : riskCategory === 'Severe' ? '#991b1b' : riskCategory === 'High' ? '#b45309' : riskCategory === 'Moderate' ? '#a16207' : '#047857'
  return (
    <div className="oil-map-workspace">
      <div className="oil-map-toolbar" aria-label="Map zoom controls">
        <div className="oil-map-control-group">
          {([
            ['overview', 'Overview'],
            ['path', 'Spill path'],
            ['coast', 'Coast impact'],
            ['receptors', 'Receptors'],
          ] as Array<[MapZoomMode, string]>).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={`secondary-button oil-map-button ${viewMode === mode ? 'is-active' : ''}`.trim()}
              aria-pressed={viewMode === mode}
              onClick={() => {
                setViewMode(mode)
                setZoomLevel(0)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="oil-map-control-group">
          <button className="secondary-button oil-map-zoom-button" type="button" disabled={zoomLevel === 0} aria-label="Zoom out" onClick={() => setZoomLevel((current) => Math.max(0, current - 1))}>
            -
          </button>
          <span className="oil-map-zoom-readout">{viewModeLabel}: {zoomLevel + 1}x</span>
          <button className="secondary-button oil-map-zoom-button" type="button" disabled={zoomLevel === 3} aria-label="Zoom in" onClick={() => setZoomLevel((current) => Math.min(3, current + 1))}>
            +
          </button>
          <button
            className="secondary-button oil-map-button"
            type="button"
            onClick={() => {
              setViewMode('overview')
              setZoomLevel(0)
            }}
          >
            Reset
          </button>
        </div>
      </div>
      <div className="engineering-plot-shell oil-map-plot-shell">
      <svg className="engineering-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Gulf of Thailand oil spill screening map">
        <defs>
          <linearGradient id="gulf-water" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0%" stopColor="#e0f2fe" />
            <stop offset="100%" stopColor="#b6d7e8" />
          </linearGradient>
          <clipPath id="gulf-map-plot-clip">
            <rect x={margin.left} y={margin.top} width={width - margin.left - margin.right} height={height - margin.top - margin.bottom} rx="6" />
          </clipPath>
        </defs>
        <rect x={margin.left} y={margin.top} width={width - margin.left - margin.right} height={height - margin.top - margin.bottom} rx="6" fill="url(#gulf-water)" stroke="#9fb7c5" />
        <g clipPath="url(#gulf-map-plot-clip)">
          <image
            href={GULF_BASEMAP_IMAGE}
            x={sx(GULF_BASEMAP_BOUNDS.lonMin)}
            y={sy(GULF_BASEMAP_BOUNDS.latMax)}
            width={sx(GULF_BASEMAP_BOUNDS.lonMax) - sx(GULF_BASEMAP_BOUNDS.lonMin)}
            height={sy(GULF_BASEMAP_BOUNDS.latMin) - sy(GULF_BASEMAP_BOUNDS.latMax)}
            preserveAspectRatio="none"
            opacity="0.98"
          />
          <rect x={margin.left} y={margin.top} width={width - margin.left - margin.right} height={height - margin.top - margin.bottom} fill="#073849" opacity="0.16" />
        </g>
        {lonTicks.map((lon) => (
          <g key={`lon-${lon}`}>
            <line x1={sx(lon)} x2={sx(lon)} y1={margin.top} y2={height - margin.bottom} stroke="#ffffff" strokeWidth="0.8" opacity="0.34" />
            <MapLabel x={sx(lon)} y={height - 22} textAnchor="middle" fill="#24445c">{formatCoordinate(lon, 'E')}</MapLabel>
          </g>
        ))}
        {latTicks.map((lat) => (
          <g key={`lat-${lat}`}>
            <line x1={margin.left} x2={width - margin.right} y1={sy(lat)} y2={sy(lat)} stroke="#ffffff" strokeWidth="0.8" opacity="0.34" />
            <MapLabel x={margin.left - 10} y={sy(lat) + 4} textAnchor="end" fill="#24445c">{formatCoordinate(lat, 'N')}</MapLabel>
          </g>
        ))}
        <g clipPath="url(#gulf-map-plot-clip)">
          {GULF_OF_THAILAND_LAND_AREAS.map((area) =>
            area.polygons.map((polygon, polygonIndex) =>
              polygon.map((ring, ringIndex) => (
                <path
                  key={`${area.name}-${polygonIndex}-${ringIndex}`}
                  d={`${ring.map(([lon, lat], index) => `${index === 0 ? 'M' : 'L'} ${sx(lon)} ${sy(lat)}`).join(' ')} Z`}
                  fill={ringIndex === 0 ? 'rgba(235,220,172,0.22)' : 'rgba(182,215,232,0.16)'}
                  stroke={ringIndex === 0 ? 'rgba(255,255,255,0.72)' : 'rgba(159,183,197,0.52)'}
                  strokeWidth={ringIndex === 0 ? '1.35' : '0.8'}
                />
              )),
            ),
          )}
        </g>
        {showGeographicLabels ? GULF_OF_THAILAND_LAND_AREAS.filter(({ label: [lon, lat] }) => lon >= lonMin && lon <= lonMax && lat >= latMin && lat <= latMax).map((area) => (
          <MapLabel key={`${area.name}-label`} x={sx(area.label[0])} y={sy(area.label[1])} className="plot-annotation-text" fill="#435037">
            {area.name}
          </MapLabel>
        )) : null}
        {visiblePlaceLabels.map((place) => (
          <g key={place.name}>
            <circle cx={sx(place.coordinates[0])} cy={sy(place.coordinates[1])} r="3.5" fill="#1f2937" stroke="#ffffff" strokeWidth="1.6" opacity="0.88" />
            <MapLabel x={sx(place.coordinates[0]) + 7} y={sy(place.coordinates[1]) - 5} fill="#334155">
              {place.name}
            </MapLabel>
          </g>
        ))}
        <MapLabel x={margin.left + 18} y={margin.top + 28} className="plot-title" fill="#0f3d56">
          Gulf of Thailand screening map
        </MapLabel>
        <rect x={width - margin.right - 156} y={margin.top + 14} width="136" height="30" rx="4" fill={riskColor} opacity="0.94" />
        <text x={width - margin.right - 88} y={margin.top + 34} textAnchor="middle" className="plot-legend-text" fill="#ffffff">
          {mapRiskIsActionable ? `${riskCategory} risk` : riskCategory}
        </text>
        {shorelineLines.map((line, index) => (
          <path key={`shore-${index}`} d={line.map(([lon, lat], pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${sx(lon).toFixed(2)} ${sy(lat).toFixed(2)}`).join(' ')} fill="none" stroke="#fef3c7" strokeWidth="4.5" strokeOpacity="0.9" strokeDasharray="7 5" />
        ))}
        {shorelineLines.map((line, index) => (
          <path key={`shore-core-${index}`} d={line.map(([lon, lat], pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${sx(lon).toFixed(2)} ${sy(lat).toFixed(2)}`).join(' ')} fill="none" stroke="#56624b" strokeWidth="2.2" strokeDasharray="7 5" />
        ))}
        {shorelineLabelPoint ? (
          <MapLabel x={sx(shorelineLabelPoint[0]) + 10} y={sy(shorelineLabelPoint[1]) - 12} fill="#334155">
            Model shoreline
          </MapLabel>
        ) : null}
        {points.filter((point, index) => point.surfaceMass > 1e-6 && (index % 6 === 0 || index === points.length - 1)).map((point) => (
          <circle key={`slick-${point.time}`} cx={sx(point.lon)} cy={sy(point.lat)} r={Math.max(2, point.radius * radiusScale)} fill="rgba(217,119,6,0.22)" stroke="rgba(146,64,14,0.72)" strokeWidth="1.4" />
        ))}
        {points.filter((point, index) => point.surfaceMass > 1e-6 && point.contactRadius > point.radius && (index % 6 === 0 || index === points.length - 1)).map((point) => (
          <circle key={`contact-envelope-${point.time}`} cx={sx(point.lon)} cy={sy(point.lat)} r={Math.max(3, point.contactRadius * radiusScale)} fill="none" stroke="rgba(37,99,235,0.62)" strokeWidth="1.5" strokeDasharray="5 5" />
        ))}
        {shorelineContactPoint && shorelineContactPoint.radius > 0 ? (
          <circle
            cx={sx(shorelineContactPoint.lon)}
            cy={sy(shorelineContactPoint.lat)}
            r={Math.max(5, shorelineContactPoint.radius * radiusScale)}
            fill="rgba(220,38,38,0.12)"
            stroke="#dc2626"
            strokeWidth="2.4"
            strokeDasharray="8 5"
          />
        ) : null}
        {postContactPath ? <path d={postContactPath} fill="none" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" opacity="0.72" /> : null}
        {postContactPath ? <path d={postContactPath} fill="none" stroke="#64748b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="9 7" opacity="0.86" /> : null}
        <path d={activePath} fill="none" stroke="#ffffff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" opacity="0.9" />
        <path d={activePath} fill="none" stroke="#0f5e7d" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <KeyMarker x={sx(facilityLon)} y={sy(facilityLat)} label="1" fill="#111827" />
        <KeyMarker x={sx(points[0].lon)} y={sy(points[0].lat)} label="2" fill="#f97316" />
        {finalHasSurfaceSlick ? <circle cx={sx(finalPoint.lon)} cy={sy(finalPoint.lat)} r={Math.max(6, finalPoint.radius * radiusScale)} fill="rgba(180,83,9,0.16)" stroke="#b45309" strokeWidth="2" /> : null}
        <KeyMarker x={sx(finalDisplayPoint.lon)} y={sy(finalDisplayPoint.lat)} label={finalHasSurfaceSlick ? '3' : 'C'} fill={finalHasSurfaceSlick ? '#b45309' : '#dc2626'} />
        {viewMode === 'path' && zoomLevel > 0 ? labelledPoints.map((point) => (
          <g key={`label-${point.time}`}>
            <circle cx={sx(point.lon)} cy={sy(point.lat)} r="3" fill="#0f5e7d" />
            <MapLabel x={sx(point.lon) + 8} y={sy(point.lat) - 8} fill="#0f5e7d">
              {formatValue(point.time, 0)} h
            </MapLabel>
          </g>
        )) : null}
        {receptorPoints.map((item, index) => (
          <g key={`receptor-${index}`}>
            <KeyMarker x={sx(item.point[0])} y={sy(item.point[1])} label="R" fill="#7c2d12" radius={10} />
          </g>
        ))}
        {shorelineContactLines.map((line, index) => (
          <path key={`shore-contact-halo-${index}`} d={line.map(([lon, lat], pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${sx(lon).toFixed(2)} ${sy(lat).toFixed(2)}`).join(' ')} fill="none" stroke="#ffffff" strokeWidth="8" strokeLinecap="round" opacity="0.92" />
        ))}
        {shorelineContactLines.map((line, index) => (
          <path key={`shore-contact-${index}`} d={line.map(([lon, lat], pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${sx(lon).toFixed(2)} ${sy(lat).toFixed(2)}`).join(' ')} fill="none" stroke="#dc2626" strokeWidth="5" strokeLinecap="round" />
        ))}
        {shorelineContactLabelPoint ? (
          <MapLabel x={sx(shorelineContactLabelPoint[0]) + 12} y={sy(shorelineContactLabelPoint[1]) + 18} fill="#dc2626">
            Affected coast
          </MapLabel>
        ) : null}
        {receptorContactPoints.map((item, index) => (
          <g key={`receptor-contact-${index}`}>
            <circle cx={sx(item.point[0])} cy={sy(item.point[1])} r="10" fill="none" stroke="#dc2626" strokeWidth="3" />
            <path d={`M ${sx(item.point[0]) - 7} ${sy(item.point[1]) - 7} L ${sx(item.point[0]) + 7} ${sy(item.point[1]) + 7} M ${sx(item.point[0]) + 7} ${sy(item.point[1]) - 7} L ${sx(item.point[0]) - 7} ${sy(item.point[1]) + 7}`} stroke="#dc2626" strokeWidth="3" strokeLinecap="round" />
          </g>
        ))}
        <ArrowGlyph x={margin.left + 36} y={height - margin.bottom - 70} angle={vectorAngle(inputs?.wind_direction_deg, inputs?.wind_direction_convention)} color="#2563eb" label="Wind" />
        <ArrowGlyph x={margin.left + 130} y={height - margin.bottom - 70} angle={vectorAngle(inputs?.surface_current_direction_deg, inputs?.current_direction_convention)} color="#0f766e" label="Current" />
        <g>
          <line x1={scaleX} x2={scaleX + scalePixels} y1={scaleY} y2={scaleY} stroke="#111827" strokeWidth="4" />
          <line x1={scaleX} x2={scaleX} y1={scaleY - 6} y2={scaleY + 6} stroke="#111827" strokeWidth="3" />
          <line x1={scaleX + scalePixels} x2={scaleX + scalePixels} y1={scaleY - 6} y2={scaleY + 6} stroke="#111827" strokeWidth="3" />
          <MapLabel x={scaleX + scalePixels / 2} y={scaleY - 10} textAnchor="middle" fill="#111827">{scaleNauticalMiles} nmi</MapLabel>
        </g>
        <g transform={`translate(${width - margin.right - 42} ${height - margin.bottom - 74})`}>
          <path d="M 0 -22 L 8 6 L 0 1 L -8 6 Z" fill="#111827" stroke="#ffffff" strokeWidth="1.5" />
          <MapLabel x={0} y={22} textAnchor="middle" fill="#111827">N</MapLabel>
        </g>
      </svg>
      </div>
      <div className="oil-map-key-grid" aria-label="Map key">
        <div className="oil-map-key-item">
          <span className="oil-map-key-token is-facility">1</span>
          <span><strong>Facility</strong>{facilityName}</span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-token is-release">2</span>
          <span><strong>Release point</strong>Start of calculated trajectory</span>
        </div>
        <div className="oil-map-key-item">
          <span className={`oil-map-key-token ${finalHasSurfaceSlick ? 'is-final' : 'is-contact'}`.trim()}>{finalHasSurfaceSlick ? '3' : 'C'}</span>
          <span>
            <strong>{finalHasSurfaceSlick ? 'Final slick' : 'Shoreline contact'}</strong>
            {finalHasSurfaceSlick
              ? `${formatValue(finalPoint.time, 0)} h, equivalent radius ${formatValue(finalPoint.radius, 0)} m`
              : `Contact at ${formatValue(firstShorelineContactH, 1)} h; equivalent radius ${formatValue(shorelineImpactSlickRadius || shorelineContactPoint?.radius, 0)} m`}
          </span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-line is-model-shoreline" />
          <span><strong>Model shoreline</strong>Dashed coast line saved in the case GeoJSON and used for distance/contact checks</span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-line is-coast-impact" />
          <span><strong>Affected coast</strong>Red section of the model shoreline touched by the footprint/envelope: {formatValue(shorelineImpactLength, 0)} m</span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-token is-receptor">R</span>
          <span><strong>Receptors</strong>{receptorCount} screened, {receptorContactCount} contacts</span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-line is-path" />
          <span><strong>Trajectory</strong>Current, wind drift, tide, and diffusion result path</span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-line is-post-contact" />
          <span><strong>After contact</strong>Muted dashed centre drift is not a coastal-resolved slick path</span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-line is-slick" />
          <span><strong>Slick radius</strong>Amber circles show physical equivalent slick extent snapshots</span>
        </div>
        <div className="oil-map-key-item">
          <span className="oil-map-key-line is-envelope" />
          <span><strong>Contact envelope</strong>Blue dashed circles show screening-only possible contact, not physical slick extent</span>
        </div>
      </div>
      <p className="oil-map-attribution">Local screening map. Basemap: NASA Blue Marble; coastline/labels: Natural Earth; coordinates: WGS84.</p>
    </div>
  )
}

export function OilSpillResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  const [activeTab, setActiveTab] = useState<OilTab>(() => initialOilTab())
  const summary = caseRecord.result?.summary
  const moduleResult = asRecord(summary?.module_result) as OilSpillModuleResult | null
  if (!summary || !moduleResult) {
    return <EmptyState title="No oil-spill result" description="Run the case to generate oil-spill screening results." />
  }

  const metrics = summary.metrics ?? {}
  const riskResultStatus = String(metrics.risk_result_status ?? moduleResult.risk_result_status ?? '')
  const actionableRisk = riskResultStatus === '' || riskResultStatus === 'screening_result'
  const riskCategoryValue = actionableRisk ? formatValue(metrics.risk_category) : 'Risk not assessable'
  const timeSeries = asRows(moduleResult.time_series)
  const massBalanceRows = asRows(moduleResult.mass_balance_rows)
  const receptorRows = asRows(moduleResult.receptor_results)
  const shorelineRows = asRows(moduleResult.shoreline_results)
  const riskRows = asRows(moduleResult.risk_factors)
  const warningLines = asStrings(moduleResult.warnings)
  const methodLines = asStrings(moduleResult.method_lines)
  const limitationLines = asStrings(moduleResult.limitations)
  const probabilityAnalysis = asRecord(moduleResult.probability_analysis)
  const probabilityShoreline = asRecord(probabilityAnalysis?.shoreline_probability)
  const probabilityEnsemble = asRecord(probabilityAnalysis?.ensemble)
  const probabilityMembers = asRows(probabilityAnalysis?.member_summaries)
  const probabilityWindRose = asRecord(probabilityAnalysis?.wind_rose)
  const probabilityWindRoseRows = asRows(probabilityWindRose?.rows)
  const probabilityGrid = asRecord(probabilityAnalysis?.probability_grid)
  const physicalProbabilityCells = asRows(probabilityGrid?.physical_any_time_cells)
  const possibleProbabilityCells = asRows(probabilityGrid?.possible_any_time_cells)
  const resultGeojson = moduleResult.geometry_layers ?? moduleResult.geojson
  const tabItems: Array<[OilTab, string]> = [
    ['summary', 'Summary'],
    ['map', 'Map'],
  ]
  if (probabilityAnalysis) {
    tabItems.push(['windRose', 'Wind Rose'], ['probabilityMap', 'Probability Map'])
  }
  tabItems.push(['tables', 'Tables'], ['method', 'Method'])
  const selectedTab = tabItems.some(([id]) => id === activeTab) ? activeTab : 'map'

  return (
    <div className="stack">
      <InfoBanner tone="warning">{summary.warning}</InfoBanner>
      <div className="result-tab-row">
        {tabItems.map(([id, label]) => (
          <ResultTabButton key={id} id={id} label={label} selected={selectedTab} onClick={setActiveTab} />
        ))}
      </div>

      {selectedTab === 'summary' ? (
        <>
          <div className="metric-grid">
            <MetricCard label="Risk Category" value={riskCategoryValue} />
            <MetricCard label="Formal Validation" value={formatValue(metrics.formal_validation_status ?? moduleResult.formal_validation_status)} />
            <MetricCard label="Screening Run" value={formatValue(metrics.screening_run_status ?? moduleResult.screening_run_status ?? metrics.calculation_validity_status ?? moduleResult.calculation_validity_status)} />
            <MetricCard label="Risk Result" value={formatValue(metrics.risk_result_status ?? moduleResult.risk_result_status)} />
            <MetricCard label="Intended Use" value={formatValue(metrics.intended_use_status ?? moduleResult.intended_use_status)} />
            <MetricCard label="Released Mass" value={`${formatValue(metrics.released_mass_kg, 0)} kg`} />
            <MetricCard label="Inventory Source" value={formatValue(metrics.release_mass_source)} />
            <MetricCard label="Final Surface Mass" value={`${formatValue(metrics.final_surface_mass_kg, 0)} kg`} />
            <MetricCard label="Stranded Mass" value={`${formatValue(metrics.stranded_mass_kg, 0)} kg`} />
            <MetricCard label="Max Equivalent Radius" value={`${formatValue(metrics.max_slick_equivalent_radius_m ?? metrics.max_slick_radius_m, 1)} m`} />
            <MetricCard label="Max Display Radius" value={`${formatValue(metrics.max_slick_display_radius_m ?? metrics.max_slick_radius_m, 1)} m`} />
            <MetricCard label="Domain Extent" value={`${formatValue(metrics.calculation_domain_extent_m, 0)} m`} />
            <MetricCard label="Shoreline Contact History" value={formatValue(metrics.ever_shoreline_contacted ?? metrics.shoreline_contact)} />
            <MetricCard label="Current Shore Contact" value={formatValue(metrics.currently_contacting_shoreline)} />
            <MetricCard label="First Shore Contact" value={`${formatValue(metrics.first_shoreline_contact_h, 1)} h`} />
            <MetricCard label="Possible-Contact Coast" value={`${formatValue(metrics.possible_cumulative_unique_length_m ?? metrics.shoreline_cumulative_unique_length_m ?? metrics.shoreline_affected_length_m, 0)} m`} />
            <MetricCard label="Physical Contacted Coast" value={`${formatValue(metrics.physical_cumulative_unique_length_m ?? metrics.physical_affected_coast_length_m, 0)} m`} />
            <MetricCard label="Max Instant Coast" value={`${formatValue(metrics.shoreline_max_instantaneous_intersection_length_m, 0)} m`} />
            <MetricCard label="Raw Risk Score" value={formatValue(metrics.raw_risk_score ?? metrics.risk_score)} />
            <MetricCard label="Mass Balance Error" value={`${formatValue(metrics.mass_balance_error_percent, 4)} %`} />
            {probabilityAnalysis ? <MetricCard label="Wind Probability Members" value={formatValue(probabilityEnsemble?.completed_members)} /> : null}
            {probabilityAnalysis ? <MetricCard label="Physical Coast Probability" value={formatValue(probabilityShoreline?.physical_contact_probability)} /> : null}
            {probabilityAnalysis ? <MetricCard label="Possible Coast Probability" value={formatValue(probabilityShoreline?.possible_contact_probability)} /> : null}
          </div>
          <ShorelineDefinitionPanel geojson={resultGeojson} metrics={metrics} />
          <div className="two-column">
            <Panel title="Mass Balance" description="Stored result snapshot by final process bucket.">
              <ChartPlaceholder chart={caseRecord.result?.chart ?? {}} />
            </Panel>
            <Panel title="Result Identity" description="Audit values generated by the calculation run.">
              <div className="detail-list">
                <div>
                  <strong>Module version</strong>
                  <span>{summary.module_version}</span>
                </div>
                <div>
                  <strong>Generated</strong>
                  <span>{new Date(summary.calculation_timestamp).toLocaleString()}</span>
                </div>
                <div>
                  <strong>Run by</strong>
                  <span>{summary.run_by}</span>
                </div>
                <div>
                  <strong>Result hash</strong>
                  <span>{formatValue(moduleResult.result_hash)}</span>
                </div>
                <div>
                  <strong>Risk config</strong>
                  <span>{formatValue(metrics.risk_config_version)}</span>
                </div>
              </div>
            </Panel>
          </div>
          <Panel title="Mass History" description="Surface, evaporated, dispersed, and stranded oil through time.">
            <MassBalancePlot rows={massBalanceRows} />
          </Panel>
          {warningLines.length ? <StringListCard title="Warnings" values={warningLines} /> : null}
          {probabilityAnalysis ? (
            <Panel title="Metocean Probability Analysis" description="Conditional local ensemble; deterministic risk remains separate.">
              <div className="detail-list">
                <div>
                  <strong>Development status</strong>
                  <span>{formatValue(probabilityAnalysis.development_status)}</span>
                </div>
                <div>
                  <strong>Uncertainty scope</strong>
                  <span>{formatValue(probabilityAnalysis.uncertainty_scope)}</span>
                </div>
                <div>
                  <strong>Current treatment</strong>
                  <span>{formatValue(asRecord(probabilityAnalysis.ensemble)?.current_treatment)}</span>
                </div>
                <div>
                  <strong>Wind-current pairing</strong>
                  <span>{formatValue(asRecord(probabilityAnalysis.ensemble)?.wind_current_pairing)}</span>
                </div>
                <div>
                  <strong>Schema</strong>
                  <span>{formatValue(probabilityAnalysis.schema_version)}</span>
                </div>
                <div>
                  <strong>Result hash</strong>
                  <span>{formatValue(probabilityAnalysis.probability_result_hash)}</span>
                </div>
              </div>
              <InfoBanner>Use the Wind Rose and Probability Map tabs to inspect the directional record, current treatment, and mapped probability cells.</InfoBanner>
            </Panel>
          ) : null}
        </>
      ) : null}

      {selectedTab === 'map' ? (
        <>
          <ShorelineDefinitionPanel geojson={resultGeojson} metrics={metrics} />
          <Panel
            title="Plan View"
            description="Trajectory and final slick-radius footprint from the saved result snapshot."
          >
            <PlanView rows={timeSeries} geojson={resultGeojson} inputs={asRecord(moduleResult.inputs_used)} metrics={metrics} />
          </Panel>
          <Panel title="Map Export" description="GeoJSON export is not available in this training-site build.">
            <div className="button-row">
              <button className="secondary-button" type="button" disabled>
                GeoJSON unavailable
              </button>
              <StatusPill value={actionableRisk ? String(metrics.risk_category ?? 'Screening') : 'Risk not assessable'} />
            </div>
            <InfoBanner>Use the on-page map and saved result tables for review. No GeoJSON file has been generated for this result.</InfoBanner>
          </Panel>
        </>
      ) : null}

      {selectedTab === 'windRose' && probabilityAnalysis ? (
        <Panel title="Wind Rose" description="Directional wind-from frequency with speed bands used by the probability ensemble. In matched mode, each row also keeps its paired current record.">
          <WindRoseView probabilityAnalysis={probabilityAnalysis} />
        </Panel>
      ) : null}

      {selectedTab === 'probabilityMap' && probabilityAnalysis ? (
        <>
          <ShorelineDefinitionPanel geojson={resultGeojson} metrics={metrics} />
          <Panel title="Probability Map" description="Mapped ensemble probability for physical slick cells and screening possible-contact cells.">
            <ProbabilityMapView probabilityAnalysis={probabilityAnalysis} inputs={asRecord(moduleResult.inputs_used)} geojson={resultGeojson} />
          </Panel>
        </>
      ) : null}

      {selectedTab === 'tables' ? (
        <>
          <TableCard title="Time Series" rows={timeSeries} preferredColumns={['time_h', 'centre_latitude', 'centre_longitude', 'surface_mass_kg', 'evaporated_mass_kg', 'dispersed_mass_kg', 'emulsified_volume_m3', 'slick_physical_area_m2', 'slick_equivalent_radius_m', 'slick_display_radius_m', 'radius_basis', 'current_shoreline_contact', 'minimum_shoreline_distance_m']} />
          <TableCard title="Mass Balance" rows={massBalanceRows} preferredColumns={['time_h', 'released_mass_kg', 'surface_mass_kg', 'evaporated_mass_kg', 'naturally_dispersed_mass_kg', 'stranded_mass_kg', 'mass_balance_error_percent']} />
          <TableCard title="Receptor Results" rows={receptorRows} preferredColumns={['name', 'type', 'sensitivity', 'minimum_distance_m', 'contact_flag', 'geometric_contact_flag', 'within_buffer_flag', 'first_contact_time_h', 'contact_duration_h', 'exposure_flag']} />
          <TableCard title="Shoreline Results" rows={shorelineRows} preferredColumns={['time_h', 'current_contact_flag', 'ever_contacted_flag', 'minimum_distance_m', 'instantaneous_unique_intersection_length_m', 'cumulative_unique_intersection_length_m', 'contact_mass_fraction', 'contact_zone_mass_kg', 'slick_equivalent_radius_m', 'slick_display_radius_m', 'surface_mass_kg', 'stranded_mass_kg']} />
          <TableCard title="Risk Factors" rows={riskRows} preferredColumns={['factor', 'score', 'basis']} />
          {probabilityAnalysis ? <TableCard title="Wind Rose Frequencies" rows={probabilityWindRoseRows} preferredColumns={['sector_index', 'sector_label', 'speed_bin_index', 'speed_bin_label', 'weight', 'frequency']} /> : null}
          {probabilityAnalysis ? <TableCard title="Metocean Probability Members" rows={probabilityMembers} preferredColumns={['member_id', 'weight', 'wind_speed_m_s', 'wind_direction_from_deg', 'surface_current_speed_m_s', 'surface_current_direction_deg', 'current_composition', 'source_timestamp', 'source_record_id', 'final_surface_mass_kg', 'stranded_mass_kg', 'possible_shoreline_contact', 'physical_shoreline_contact', 'risk_category']} /> : null}
          {probabilityAnalysis ? <TableCard title="Physical Probability Grid" rows={physicalProbabilityCells} preferredColumns={['cell_i', 'cell_j', 'centre_x_m', 'centre_y_m', 'probability']} /> : null}
          {probabilityAnalysis ? <TableCard title="Possible-Contact Probability Grid" rows={possibleProbabilityCells} preferredColumns={['cell_i', 'cell_j', 'centre_x_m', 'centre_y_m', 'probability']} /> : null}
          <TableCard title="Validation Findings" rows={asRows(moduleResult.model_validity_findings)} preferredColumns={['severity', 'code', 'message']} />
        </>
      ) : null}

      {selectedTab === 'method' ? (
        <>
          <ObjectCard title="Inputs Used" value={asRecord(moduleResult.inputs_used)} />
          <ObjectCard title="Assumptions" value={asRecord(moduleResult.assumptions)} />
          <ObjectCard title="Projection" value={asRecord(moduleResult.projection)} />
          <ObjectCard title="Runtime Identity" value={asRecord(moduleResult.runtime_identity)} />
          <ObjectCard title="Component Hashes" value={asRecord(moduleResult.component_hashes)} />
          {probabilityAnalysis ? <ObjectCard title="Wind Probability Analysis" value={probabilityAnalysis} /> : null}
          <ObjectCard title="Risk Evaluation" value={asRecord(moduleResult.risk_evaluation)} />
          <StringListCard title="Methodology" values={methodLines} />
          <StringListCard title="Limitations" values={limitationLines} />
          <StringListCard title="Calculation Log" values={asStrings(moduleResult.calculation_log)} />
        </>
      ) : null}
    </div>
  )
}
