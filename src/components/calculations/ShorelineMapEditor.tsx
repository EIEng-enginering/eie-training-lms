import { useEffect, useMemo, useState, type MouseEvent, type PointerEvent } from 'react'

import { GULF_OF_THAILAND_LAND_AREAS, GULF_OF_THAILAND_PLACE_LABELS } from './gulfOfThailandMap'

type LonLat = [number, number]
type EditableLine = LonLat[]
type EditorMode = 'select' | 'add'
type EditorView = 'gulf' | 'fit'
type SelectedPoint = { lineIndex: number; pointIndex: number }
type Bounds = { lonMin: number; lonMax: number; latMin: number; latMax: number }

const GULF_BASEMAP_IMAGE = '/assets/maps/gulf-of-thailand-nasa-bluemarble.jpg'
const GULF_BASEMAP_BOUNDS: Bounds = {
  lonMin: 98.5,
  lonMax: 105.8,
  latMin: 8.5,
  latMax: 14.7,
}

const DEFAULT_EDITOR_LINE: EditableLine = [
  [101.05, 12.95],
  [101.18, 12.78],
  [101.32, 12.55],
  [101.47, 12.32],
  [101.62, 12.08],
  [101.78, 11.86],
]

function numberOrNull(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function isLonLat(value: unknown): value is LonLat {
  if (!Array.isArray(value) || value.length < 2) {
    return false
  }
  const lon = numberOrNull(value[0])
  const lat = numberOrNull(value[1])
  return lon !== null && lat !== null && lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90
}

function normalizePoint(value: unknown): LonLat | null {
  if (!isLonLat(value)) {
    return null
  }
  return [Number(value[0]), Number(value[1])]
}

function lineFromCoordinates(value: unknown): EditableLine {
  if (!Array.isArray(value)) {
    return []
  }
  return value.map((point) => normalizePoint(point)).filter((point): point is LonLat => point !== null)
}

function linesFromGeometry(geometry: unknown): EditableLine[] {
  const record = geometry && typeof geometry === 'object' && !Array.isArray(geometry) ? (geometry as Record<string, unknown>) : null
  if (!record) {
    return []
  }
  const coordinates = record.coordinates
  if (record.type === 'LineString') {
    const line = lineFromCoordinates(coordinates)
    return line.length >= 2 ? [line] : []
  }
  if (record.type === 'MultiLineString' && Array.isArray(coordinates)) {
    return coordinates.flatMap((line) => linesFromGeometry({ type: 'LineString', coordinates: line }))
  }
  if (record.type === 'Polygon' && Array.isArray(coordinates)) {
    return coordinates.flatMap((ring) => linesFromGeometry({ type: 'LineString', coordinates: ring }))
  }
  if (record.type === 'MultiPolygon' && Array.isArray(coordinates)) {
    return coordinates.flatMap((polygon) => linesFromGeometry({ type: 'Polygon', coordinates: polygon }))
  }
  return []
}

function parseShoreline(value: string): { lines: EditableLine[]; message: string | null } {
  if (!value.trim()) {
    return { lines: [DEFAULT_EDITOR_LINE], message: 'No shoreline JSON was entered; a simple starter line is shown.' }
  }
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>
    if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
      const lines = parsed.features.flatMap((feature) => {
        const featureRecord = feature && typeof feature === 'object' && !Array.isArray(feature) ? (feature as Record<string, unknown>) : null
        return linesFromGeometry(featureRecord?.geometry)
      })
      return lines.length ? { lines, message: null } : { lines: [DEFAULT_EDITOR_LINE], message: 'No editable shoreline line was found in the FeatureCollection.' }
    }
    if (parsed.type === 'Feature') {
      const lines = linesFromGeometry(parsed.geometry)
      return lines.length ? { lines, message: null } : { lines: [DEFAULT_EDITOR_LINE], message: 'The Feature does not contain an editable shoreline line.' }
    }
    const lines = linesFromGeometry(parsed)
    return lines.length ? { lines, message: null } : { lines: [DEFAULT_EDITOR_LINE], message: 'The GeoJSON geometry is not an editable shoreline line.' }
  } catch {
    return { lines: [DEFAULT_EDITOR_LINE], message: 'The shoreline JSON cannot be read; the editor is showing a starter line.' }
  }
}

function cleanLines(lines: EditableLine[]): EditableLine[] {
  return lines
    .map((line) => line.map(([lon, lat]) => [Number(lon.toFixed(6)), Number(lat.toFixed(6))] as LonLat))
    .filter((line) => line.length >= 2)
}

function buildGeojson(lines: EditableLine[]) {
  const cleaned = cleanLines(lines)
  const geometry =
    cleaned.length === 1
      ? { type: 'LineString', coordinates: cleaned[0] }
      : { type: 'MultiLineString', coordinates: cleaned }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: 'edited-model-shoreline',
        properties: {
          name: 'Edited model shoreline',
          source: 'local graphical shoreline editor',
          coordinate_order: 'longitude_latitude',
        },
        geometry,
      },
    ],
  }
}

function cloneLines(lines: EditableLine[]): EditableLine[] {
  return lines.map((line) => line.map(([lon, lat]) => [lon, lat] as LonLat))
}

function allPoints(lines: EditableLine[]) {
  return lines.flatMap((line) => line)
}

function boundsFromPoints(points: LonLat[], fallback: Bounds): Bounds {
  if (!points.length) {
    return fallback
  }
  const lons = points.map(([lon]) => lon)
  const lats = points.map(([, lat]) => lat)
  return {
    lonMin: Math.min(...lons) - 0.25,
    lonMax: Math.max(...lons) + 0.25,
    latMin: Math.min(...lats) - 0.25,
    latMax: Math.max(...lats) + 0.25,
  }
}

function ensureMinimumSpan(bounds: Bounds, lonSpan: number, latSpan: number): Bounds {
  const currentLonSpan = bounds.lonMax - bounds.lonMin
  const currentLatSpan = bounds.latMax - bounds.latMin
  const lonPad = Math.max(0, (lonSpan - currentLonSpan) / 2)
  const latPad = Math.max(0, (latSpan - currentLatSpan) / 2)
  return {
    lonMin: bounds.lonMin - lonPad,
    lonMax: bounds.lonMax + lonPad,
    latMin: bounds.latMin - latPad,
    latMax: bounds.latMax + latPad,
  }
}

function centroid(lines: EditableLine[]): LonLat {
  const points = allPoints(lines)
  if (!points.length) {
    return DEFAULT_EDITOR_LINE[Math.floor(DEFAULT_EDITOR_LINE.length / 2)]
  }
  const lon = points.reduce((total, [pointLon]) => total + pointLon, 0) / points.length
  const lat = points.reduce((total, [, pointLat]) => total + pointLat, 0) / points.length
  return [lon, lat]
}

function formatCoord(point: LonLat | null) {
  if (!point) {
    return 'No point selected'
  }
  return `[${point[0].toFixed(6)}, ${point[1].toFixed(6)}]`
}

function clampLonLat([lon, lat]: LonLat): LonLat {
  return [Math.max(-180, Math.min(180, lon)), Math.max(-90, Math.min(90, lat))]
}

function readPoint(latText?: string, lonText?: string): LonLat | null {
  const lat = numberOrNull(latText)
  const lon = numberOrNull(lonText)
  return lat === null || lon === null ? null : [lon, lat]
}

function toPath(line: EditableLine, sx: (lon: number) => number, sy: (lat: number) => number) {
  return line.map(([lon, lat], index) => `${index === 0 ? 'M' : 'L'} ${sx(lon).toFixed(2)} ${sy(lat).toFixed(2)}`).join(' ')
}

export function ShorelineMapEditor({
  value,
  onApply,
  spillLatitude,
  spillLongitude,
  facilityLatitude,
  facilityLongitude,
}: {
  value: string
  onApply: (value: string) => void
  spillLatitude?: string
  spillLongitude?: string
  facilityLatitude?: string
  facilityLongitude?: string
}) {
  const parsed = useMemo(() => parseShoreline(value), [value])
  const [draftLines, setDraftLines] = useState<EditableLine[]>(() => cloneLines(parsed.lines))
  const [selected, setSelected] = useState<SelectedPoint | null>(null)
  const [dragging, setDragging] = useState<SelectedPoint | null>(null)
  const [mode, setMode] = useState<EditorMode>('select')
  const [view, setView] = useState<EditorView>('fit')

  useEffect(() => {
    setDraftLines(cloneLines(parsed.lines))
    setSelected(parsed.lines[0]?.[0] ? { lineIndex: 0, pointIndex: 0 } : null)
  }, [parsed.lines])

  const spillPoint = readPoint(spillLatitude, spillLongitude)
  const facilityPoint = readPoint(facilityLatitude, facilityLongitude)
  const points = allPoints(draftLines)
  const selectedPoint = selected ? draftLines[selected.lineIndex]?.[selected.pointIndex] ?? null : null
  const bounds =
    view === 'gulf'
      ? GULF_BASEMAP_BOUNDS
      : ensureMinimumSpan(boundsFromPoints([...points, ...(spillPoint ? [spillPoint] : []), ...(facilityPoint ? [facilityPoint] : [])], GULF_BASEMAP_BOUNDS), 1.2, 0.85)
  const width = 860
  const height = 500
  const sx = (lon: number) => ((lon - bounds.lonMin) / (bounds.lonMax - bounds.lonMin || 1)) * width
  const sy = (lat: number) => height - ((lat - bounds.latMin) / (bounds.latMax - bounds.latMin || 1)) * height

  function eventPoint(event: MouseEvent<SVGSVGElement> | PointerEvent<SVGSVGElement>): LonLat {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) / Math.max(rect.width, 1)
    const y = (event.clientY - rect.top) / Math.max(rect.height, 1)
    return clampLonLat([bounds.lonMin + x * (bounds.lonMax - bounds.lonMin), bounds.latMax - y * (bounds.latMax - bounds.latMin)])
  }

  function updatePoint(target: SelectedPoint, point: LonLat) {
    setDraftLines((current) => {
      const next = cloneLines(current)
      if (!next[target.lineIndex]?.[target.pointIndex]) {
        return current
      }
      next[target.lineIndex][target.pointIndex] = point
      return next
    })
  }

  function addPoint(point: LonLat) {
    setDraftLines((current) => {
      const next = cloneLines(current.length ? current : [[]])
      const lineIndex = selected?.lineIndex ?? 0
      const insertionIndex = selected ? selected.pointIndex + 1 : next[lineIndex].length
      next[lineIndex].splice(insertionIndex, 0, point)
      setSelected({ lineIndex, pointIndex: insertionIndex })
      return next
    })
  }

  function deleteSelectedPoint() {
    if (!selected) {
      return
    }
    setDraftLines((current) => {
      const next = cloneLines(current)
      const line = next[selected.lineIndex]
      if (!line || line.length <= 2) {
        return current
      }
      line.splice(selected.pointIndex, 1)
      setSelected({ lineIndex: selected.lineIndex, pointIndex: Math.max(0, selected.pointIndex - 1) })
      return next
    })
  }

  function transformPoints(transform: (point: LonLat, centre: LonLat) => LonLat) {
    setDraftLines((current) => {
      const centre = centroid(current)
      return current.map((line) => line.map((point) => clampLonLat(transform(point, centre))))
    })
  }

  function shift(deltaLon: number, deltaLat: number) {
    transformPoints(([lon, lat]) => [lon + deltaLon, lat + deltaLat])
  }

  function scale(factor: number) {
    transformPoints(([lon, lat], [centreLon, centreLat]) => [centreLon + (lon - centreLon) * factor, centreLat + (lat - centreLat) * factor])
  }

  function rotate(degrees: number) {
    const radians = (degrees * Math.PI) / 180
    const cos = Math.cos(radians)
    const sin = Math.sin(radians)
    transformPoints(([lon, lat], [centreLon, centreLat]) => {
      const x = lon - centreLon
      const y = lat - centreLat
      return [centreLon + x * cos - y * sin, centreLat + x * sin + y * cos]
    })
  }

  function applyToInput() {
    onApply(JSON.stringify(buildGeojson(draftLines), null, 2))
  }

  function resetFromInput() {
    setDraftLines(cloneLines(parsed.lines))
    setSelected(parsed.lines[0]?.[0] ? { lineIndex: 0, pointIndex: 0 } : null)
  }

  return (
    <div className="shoreline-editor field-span">
      <div className="shoreline-editor-header">
        <div>
          <strong>Graphical Shoreline Editor</strong>
          <span>Drag the yellow points until the dashed model shoreline follows the visible coast, then apply it to the model input.</span>
        </div>
        <div className="shoreline-editor-mode">
          <button type="button" className={`secondary-button ${mode === 'select' ? 'is-active' : ''}`.trim()} onClick={() => setMode('select')}>
            Select / drag
          </button>
          <button type="button" className={`secondary-button ${mode === 'add' ? 'is-active' : ''}`.trim()} onClick={() => setMode('add')}>
            Add point
          </button>
        </div>
      </div>

      <div className="shoreline-editor-tools">
        <button type="button" className="secondary-button" onClick={() => setView(view === 'fit' ? 'gulf' : 'fit')}>
          {view === 'fit' ? 'Show full gulf' : 'Fit shoreline'}
        </button>
        <button type="button" className="secondary-button" onClick={() => shift(0, 0.01)}>Move N</button>
        <button type="button" className="secondary-button" onClick={() => shift(0, -0.01)}>Move S</button>
        <button type="button" className="secondary-button" onClick={() => shift(0.01, 0)}>Move E</button>
        <button type="button" className="secondary-button" onClick={() => shift(-0.01, 0)}>Move W</button>
        <button type="button" className="secondary-button" onClick={() => scale(1.02)}>Bigger</button>
        <button type="button" className="secondary-button" onClick={() => scale(0.98)}>Smaller</button>
        <button type="button" className="secondary-button" onClick={() => rotate(-1)}>Rotate left</button>
        <button type="button" className="secondary-button" onClick={() => rotate(1)}>Rotate right</button>
        <button type="button" className="ghost-button" onClick={deleteSelectedPoint}>Delete point</button>
        <button type="button" className="ghost-button" onClick={resetFromInput}>Reset from input</button>
        <button type="button" className="primary-button" onClick={applyToInput}>Apply to model input</button>
      </div>

      <div className="shoreline-editor-map">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Editable shoreline map"
          onClick={(event) => {
            if (mode === 'add') {
              addPoint(eventPoint(event))
            }
          }}
          onPointerMove={(event) => {
            if (dragging) {
              updatePoint(dragging, eventPoint(event))
            }
          }}
          onPointerUp={() => setDragging(null)}
          onPointerLeave={() => setDragging(null)}
        >
          <rect width={width} height={height} fill="#dbeafe" />
          <image
            href={GULF_BASEMAP_IMAGE}
            x={sx(GULF_BASEMAP_BOUNDS.lonMin)}
            y={sy(GULF_BASEMAP_BOUNDS.latMax)}
            width={sx(GULF_BASEMAP_BOUNDS.lonMax) - sx(GULF_BASEMAP_BOUNDS.lonMin)}
            height={sy(GULF_BASEMAP_BOUNDS.latMin) - sy(GULF_BASEMAP_BOUNDS.latMax)}
            preserveAspectRatio="none"
            opacity="0.98"
          />
          <rect width={width} height={height} fill="#073849" opacity="0.12" />
          {GULF_OF_THAILAND_LAND_AREAS.map((area) =>
            area.polygons.map((polygon, polygonIndex) =>
              polygon.map((ring, ringIndex) => (
                <path
                  key={`${area.name}-${polygonIndex}-${ringIndex}`}
                  d={`${ring.map(([lon, lat], index) => `${index === 0 ? 'M' : 'L'} ${sx(lon)} ${sy(lat)}`).join(' ')} Z`}
                  fill={ringIndex === 0 ? 'rgba(235,220,172,0.2)' : 'rgba(182,215,232,0.12)'}
                  stroke={ringIndex === 0 ? 'rgba(255,255,255,0.68)' : 'rgba(159,183,197,0.5)'}
                  strokeWidth={ringIndex === 0 ? '1.2' : '0.7'}
                />
              )),
            ),
          )}
          {GULF_OF_THAILAND_PLACE_LABELS.filter(({ coordinates: [lon, lat] }) => lon >= bounds.lonMin && lon <= bounds.lonMax && lat >= bounds.latMin && lat <= bounds.latMax).map((place) => (
            <g key={place.name} pointerEvents="none">
              <circle cx={sx(place.coordinates[0])} cy={sy(place.coordinates[1])} r="3" fill="#1f2937" stroke="#ffffff" strokeWidth="1.4" />
              <text x={sx(place.coordinates[0]) + 7} y={sy(place.coordinates[1]) - 5} className="plot-axis-tick shoreline-editor-label">
                {place.name}
              </text>
            </g>
          ))}
          {draftLines.map((line, lineIndex) => (
            <g key={`line-${lineIndex}`}>
              <path d={toPath(line, sx, sy)} fill="none" stroke="#fff7ed" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" opacity="0.92" />
              <path d={toPath(line, sx, sy)} fill="none" stroke="#b45309" strokeWidth="3.2" strokeDasharray="8 5" strokeLinecap="round" strokeLinejoin="round" />
              {line.map(([lon, lat], pointIndex) => {
                const isSelected = selected?.lineIndex === lineIndex && selected.pointIndex === pointIndex
                return (
                  <circle
                    key={`point-${lineIndex}-${pointIndex}`}
                    cx={sx(lon)}
                    cy={sy(lat)}
                    r={isSelected ? 7.5 : 5.5}
                    fill={isSelected ? '#dc2626' : '#facc15'}
                    stroke="#111827"
                    strokeWidth="1.4"
                    onPointerDown={(event) => {
                      event.stopPropagation()
                      setMode('select')
                      setSelected({ lineIndex, pointIndex })
                      setDragging({ lineIndex, pointIndex })
                    }}
                  />
                )
              })}
            </g>
          ))}
          {facilityPoint ? (
            <g pointerEvents="none">
              <circle cx={sx(facilityPoint[0])} cy={sy(facilityPoint[1])} r="8" fill="#111827" stroke="#ffffff" strokeWidth="2" />
              <text x={sx(facilityPoint[0]) + 10} y={sy(facilityPoint[1]) - 8} className="plot-axis-tick shoreline-editor-label">
                Facility
              </text>
            </g>
          ) : null}
          {spillPoint ? (
            <g pointerEvents="none">
              <circle cx={sx(spillPoint[0])} cy={sy(spillPoint[1])} r="8" fill="#f97316" stroke="#ffffff" strokeWidth="2" />
              <text x={sx(spillPoint[0]) + 10} y={sy(spillPoint[1]) + 16} className="plot-axis-tick shoreline-editor-label">
                Spill source
              </text>
            </g>
          ) : null}
          <text x="18" y="28" className="plot-title shoreline-editor-title">
            Editable model shoreline
          </text>
          <text x="18" y="50" className="plot-axis-label shoreline-editor-label">
            Yellow points are saved as WGS84 longitude, latitude GeoJSON.
          </text>
        </svg>
      </div>

      <div className="shoreline-editor-readout">
        <span><strong>Selected point</strong>{formatCoord(selectedPoint)}</span>
        <span><strong>Line points</strong>{points.length}</span>
        <span><strong>Mode</strong>{mode === 'add' ? 'Click the map to add a point' : 'Drag a yellow point to align the shoreline'}</span>
        <span><strong>Next step</strong>Apply to model input, then press Save case updates, then Run Calculation.</span>
      </div>
      {parsed.message ? <small className="shoreline-editor-warning">{parsed.message}</small> : null}
    </div>
  )
}
