import { Component, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import PlotlyImport from 'plotly.js-dist-min'

import { HeatLevelKey } from './JetFireContourPlot'

function resolvePlotly(value: unknown) {
  if (value && typeof value === 'object' && 'newPlot' in value) {
    return value
  }
  if (value && typeof value === 'object' && 'default' in value) {
    const nested = (value as { default: unknown }).default
    if (nested && typeof nested === 'object' && 'newPlot' in nested) {
      return nested
    }
  }
  return value
}

function plotFailureMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim()
  }
  if (typeof error === 'string' && error.trim()) {
    return error.trim()
  }
  return 'The 3D view failed to render.'
}

class SceneErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null }

  static getDerivedStateFromError(error: unknown) {
    return { message: plotFailureMessage(error) }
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

type Vec3 = { x: number; y: number; z: number }
type SliceLike = {
  fixed_z_m?: number
  fixed_y_m?: number
  x_values_m?: number[]
  y_values_m?: number[]
  z_values_m?: number[]
  flux_grid_kw_m2?: number[][]
}
type Station = { s: number; r: number }
type PlotlyModule = {
  newPlot?: (element: HTMLElement, data: object[], layout: object, config: object) => Promise<unknown>
  purge?: (element: HTMLElement) => void
  Plots?: { resize?: (element: HTMLElement) => void }
}

const INJURY = 5
const ESCALATION = 12.5
const EQUIPMENT = 37.5
const MAX_STATIONS = 18
const MAX_AZIMUTH = 16
const MAX_VERTICES = 720

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

function finite(value: unknown, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function vec(value: unknown, fallback: Vec3): Vec3 {
  const record = asRecord(value)
  if (!record) {
    return fallback
  }
  return {
    x: finite(record.x_m ?? record.x, fallback.x),
    y: finite(record.y_m ?? record.y, fallback.y),
    z: finite(record.z_m ?? record.z, fallback.z),
  }
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }
}

function scale(a: Vec3, amount: number): Vec3 {
  return { x: a.x * amount, y: a.y * amount, z: a.z * amount }
}

function dot(a: Vec3, b: Vec3) {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  }
}

function lengthOf(a: Vec3) {
  return Math.hypot(a.x, a.y, a.z)
}

function normalise(a: Vec3): Vec3 {
  const length = lengthOf(a) || 1
  return scale(a, 1 / length)
}

function frameOf(axis: Vec3) {
  const helper = Math.abs(axis.z) < 0.85 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }
  const n = normalise(cross(axis, helper))
  const b = normalise(cross(axis, n))
  return { n, b }
}

function numberList(value: unknown) {
  return asArray(value).map((item) => Number(item)).filter((item) => Number.isFinite(item))
}

function downsampleStations(stations: Station[], max = MAX_STATIONS) {
  const usable = stations.filter((station) => Number.isFinite(station.s) && Number.isFinite(station.r))
  if (usable.length <= max) {
    return usable
  }
  const last = usable.length - 1
  return Array.from({ length: max }, (_, index) => usable[Math.round((index * last) / (max - 1))])
}

type ConeSpec = {
  release: Vec3
  root: Vec3
  tip: Vec3
  axis: Vec3
  length: number
  liftOff: number
  stations: Station[]
}

function flameCone(flameGeometry: Record<string, unknown>): ConeSpec | null {
  const cone = asRecord(flameGeometry.cone)
  const release = vec(cone?.release_point ?? flameGeometry.release_point, { x: 0, y: 0, z: finite(flameGeometry.release_height_m, 0) })
  const root = vec(cone?.root ?? flameGeometry.flame_root ?? flameGeometry.release_point, release)
  const tip = vec(cone?.tip ?? flameGeometry.flame_tip, { x: 0, y: 0, z: 0 })
  const axisVector = {
    x: tip.x - root.x,
    y: tip.y - root.y,
    z: tip.z - root.z,
  }
  const length = lengthOf(axisVector) || finite(cone?.length_m ?? flameGeometry.flame_length_m, 0)
  if (length < 0.05) {
    return null
  }
  const axis = lengthOf(axisVector) > 1e-6 ? normalise(axisVector) : { x: 1, y: 0, z: 0 }
  const profile = asArray<Record<string, unknown>>(cone?.radius_profile)
  const width = finite(cone?.width_m ?? flameGeometry.display_width_m, Math.max(length * 0.15, 0.4))
  const half = Math.max(width / 2, 0.2)
  const fallback = [
    { fraction: 0, radius_m: half * 0.36 },
    { fraction: 0.16, radius_m: half * 0.78 },
    { fraction: 0.48, radius_m: half * 0.62 },
    { fraction: 0.78, radius_m: half * 0.3 },
    { fraction: 1, radius_m: Math.max(half * 0.06, 0.05) },
  ]
  const stations = downsampleStations((profile.length ? profile : fallback).map((row) => ({
    s: finite(row.fraction, 0) * length,
    r: Math.max(finite(row.radius_m, half * 0.2), 0.05),
  })))
  return {
    release,
    root,
    tip,
    axis,
    length,
    liftOff: finite(cone?.lift_off_m ?? flameGeometry.lift_off_m, 0),
    stations,
  }
}

function revolve(root: Vec3, axis: Vec3, stations: Station[], azimuth = MAX_AZIMUTH) {
  const capped = downsampleStations(stations)
  const ringCount = Math.max(2, capped.length)
  const spokeCount = Math.max(8, Math.min(MAX_AZIMUTH, azimuth, Math.floor(MAX_VERTICES / ringCount)))
  const { n, b } = frameOf(axis)
  const x: number[] = []
  const y: number[] = []
  const z: number[] = []
  capped.forEach((station) => {
    for (let index = 0; index < spokeCount; index += 1) {
      const theta = (2 * Math.PI * index) / spokeCount
      const point = add(add(root, scale(axis, station.s)), add(scale(n, Math.cos(theta) * station.r), scale(b, Math.sin(theta) * station.r)))
      x.push(finite(point.x))
      y.push(finite(point.y))
      z.push(Math.max(finite(point.z), 0))
    }
  })
  const i: number[] = []
  const j: number[] = []
  const k: number[] = []
  for (let station = 0; station < capped.length - 1; station += 1) {
    for (let index = 0; index < spokeCount; index += 1) {
      const next = (index + 1) % spokeCount
      const a0 = station * spokeCount + index
      const a1 = station * spokeCount + next
      const b0 = (station + 1) * spokeCount + index
      const b1 = (station + 1) * spokeCount + next
      i.push(a0, a0)
      j.push(a1, b1)
      k.push(b1, b0)
    }
  }
  return { x, y, z, i, j, k }
}

function rangeOf(values: number[]) {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  values.forEach((value) => {
    if (!Number.isFinite(value)) {
      return
    }
    if (value < min) {
      min = value
    }
    if (value > max) {
      max = value
    }
  })
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return [0, 0]
  }
  return [min, max]
}

function collectRadii(planSlice: SliceLike | null, elevationSlice: SliceLike | null, cone: ConeSpec, threshold: number) {
  const samples: Station[] = []
  const pushPoint = (point: Vec3, value: number) => {
    if (!(value >= threshold)) {
      return
    }
    const delta = { x: point.x - cone.root.x, y: point.y - cone.root.y, z: point.z - cone.root.z }
    const s = dot(delta, cone.axis)
    if (s < -0.45 * cone.length || s > 2.2 * cone.length) {
      return
    }
    const radial = lengthOf({
      x: delta.x - cone.axis.x * s,
      y: delta.y - cone.axis.y * s,
      z: delta.z - cone.axis.z * s,
    })
    if (Number.isFinite(radial)) {
      samples.push({ s, r: radial })
    }
  }

  const walk = (xValues: number[], axisValues: number[], grid: number[][], locate: (x: number, axis: number) => Vec3) => {
    const rowStep = Math.max(1, Math.ceil(axisValues.length / 36))
    const colStep = Math.max(1, Math.ceil(xValues.length / 36))
    for (let row = 0; row < axisValues.length; row += rowStep) {
      const values = grid[row]
      if (!values) {
        continue
      }
      for (let column = 0; column < xValues.length; column += colStep) {
        pushPoint(locate(xValues[column], axisValues[row]), Number(values[column] ?? 0))
      }
    }
  }

  if (planSlice) {
    const xValues = numberList(planSlice.x_values_m)
    const yValues = numberList(planSlice.y_values_m)
    const grid = planSlice.flux_grid_kw_m2 ?? []
    const z = finite(planSlice.fixed_z_m, 0)
    if (xValues.length && yValues.length && grid.length) {
      walk(xValues, yValues, grid, (x, y) => ({ x, y, z }))
    }
  }
  if (elevationSlice) {
    const xValues = numberList(elevationSlice.x_values_m)
    const zValues = numberList(elevationSlice.z_values_m)
    const grid = elevationSlice.flux_grid_kw_m2 ?? []
    const y = finite(elevationSlice.fixed_y_m, 0)
    if (xValues.length && zValues.length && grid.length) {
      walk(xValues, zValues, grid, (x, z) => ({ x, y, z }))
    }
  }

  if (!samples.length) {
    return []
  }
  const [sMin, sMax] = rangeOf(samples.map((sample) => sample.s))
  if (sMax - sMin < 0.2) {
    return []
  }
  const count = 12
  const radii = Array.from({ length: count }, () => 0)
  samples.forEach((sample) => {
    const index = Math.min(count - 1, Math.max(0, Math.round(((sample.s - sMin) / (sMax - sMin)) * (count - 1))))
    radii[index] = Math.max(radii[index], sample.r)
  })
  const known = radii.map((radius, index) => (radius > 0.05 ? index : -1)).filter((index) => index >= 0)
  if (known.length < 2) {
    return []
  }
  for (let index = known[0]; index <= known[known.length - 1]; index += 1) {
    if (radii[index] > 0.05) {
      continue
    }
    const left = [...known].reverse().find((item) => item < index)
    const right = known.find((item) => item > index)
    if (left === undefined || right === undefined) {
      continue
    }
    const span = right - left
    radii[index] = radii[left] + ((radii[right] - radii[left]) * (index - left)) / span
  }
  return downsampleStations(
    radii
      .map((radius, index) => ({
        s: sMin + ((sMax - sMin) * index) / (count - 1),
        r: radius,
      }))
      .filter((station) => station.r > 0.08),
  )
}

function boundsOf(points: Array<{ x: number[]; y: number[]; z: number[] }>) {
  const xs = points.flatMap((mesh) => mesh.x)
  const ys = points.flatMap((mesh) => mesh.y)
  const zs = points.flatMap((mesh) => mesh.z)
  if (!xs.length) {
    return { x: [-2, 10], y: [-6, 6], z: [0, 8] }
  }
  const [xMin, xMax] = rangeOf(xs)
  const [yMin, yMax] = rangeOf(ys)
  const [zMin, zMax] = rangeOf(zs)
  const span = Math.max(xMax - xMin, yMax - yMin, zMax - zMin, 4)
  const pad = Math.max(1.5, 0.1 * span)
  return {
    x: [xMin - pad, xMax + pad],
    y: [yMin - pad, yMax + pad],
    z: [0, Math.max(zMax, zMin, 1) + pad],
  }
}

function meshTrace(mesh: { x: number[]; y: number[]; z: number[]; i: number[]; j: number[]; k: number[] }, name: string, color: string, opacity: number) {
  if (mesh.x.length < 3 || !mesh.i.length) {
    return null
  }
  return {
    type: 'mesh3d',
    name,
    x: mesh.x,
    y: mesh.y,
    z: mesh.z,
    i: mesh.i,
    j: mesh.j,
    k: mesh.k,
    color,
    opacity,
    flatshading: true,
    hoverinfo: 'name',
    showlegend: false,
    lighting: { ambient: 0.78, diffuse: 0.55, specular: 0.08, roughness: 0.85 },
  }
}

function buildScene(flameGeometry: Record<string, unknown>, planSlice: SliceLike | null, elevationSlice: SliceLike | null) {
  const cone = flameCone(flameGeometry)
  if (!cone) {
    return null
  }
  const flameMesh = revolve(cone.root, cone.axis, cone.stations, MAX_AZIMUTH)
  const shells = [
    { value: INJURY, name: 'Injury 5 kW/m2', color: '#d97706', opacity: 0.2 },
    { value: ESCALATION, name: 'Escalation 12.5 kW/m2', color: '#dc2626', opacity: 0.3 },
    { value: EQUIPMENT, name: 'Equipment 37.5 kW/m2', color: '#7f1d1d', opacity: 0.46 },
  ]
    .map((band) => {
      const stations = collectRadii(planSlice, elevationSlice, cone, band.value)
      if (stations.length < 2) {
        return null
      }
      return meshTrace(revolve(cone.root, cone.axis, stations, MAX_AZIMUTH), band.name, band.color, band.opacity)
    })
    .filter((trace) => trace != null)

  const meshes = [flameMesh, ...shells]
  const groundSpan = boundsOf(meshes)
  const ground = {
    type: 'mesh3d',
    name: 'Ground',
    x: [groundSpan.x[0], groundSpan.x[1], groundSpan.x[1], groundSpan.x[0]],
    y: [groundSpan.y[0], groundSpan.y[0], groundSpan.y[1], groundSpan.y[1]],
    z: [0, 0, 0, 0],
    i: [0, 0],
    j: [1, 2],
    k: [2, 3],
    color: '#e7f0e4',
    opacity: 1,
    hoverinfo: 'skip',
    showlegend: false,
  }
  const midpoint = add(cone.root, scale(cone.axis, cone.length * 0.45))
  const flameTrace = meshTrace(flameMesh, 'Flame', '#f97316', 0.9)
  const traces: Array<Record<string, unknown>> = [ground, ...shells]
  if (flameTrace) {
    traces.push(flameTrace)
  }
  traces.push(
    {
      type: 'scatter3d',
      name: 'Release',
      mode: 'markers+text',
      x: [cone.release.x],
      y: [cone.release.y],
      z: [cone.release.z],
      text: ['Release'],
      textposition: 'top center',
      textfont: { size: 12, color: '#0f172a' },
      marker: { size: 6, color: '#0f172a' },
      hoverinfo: 'name',
      showlegend: false,
    },
    {
      type: 'scatter3d',
      name: 'Flame length',
      mode: 'text',
      x: [midpoint.x],
      y: [midpoint.y],
      z: [midpoint.z + Math.max(cone.length * 0.08, 0.6)],
      text: ['Flame ' + cone.length.toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' m'],
      textfont: { size: 13, color: '#9a3412' },
      hoverinfo: 'skip',
      showlegend: false,
    },
  )
  if (cone.liftOff > 0.05) {
    traces.push({
      type: 'scatter3d',
      name: 'Lift-off',
      mode: 'lines',
      x: [cone.release.x, cone.root.x],
      y: [cone.release.y, cone.root.y],
      z: [cone.release.z, cone.root.z],
      line: { color: '#7c2d12', width: 4 },
      hoverinfo: 'skip',
      showlegend: false,
    })
  }
  return {
    traces,
    bounds: boundsOf(meshes),
    shellCount: shells.length,
  }
}

function SafePlot({ data, layout }: { data: Array<Record<string, unknown>>; layout: Record<string, unknown> }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const host = hostRef.current
    if (!host) {
      return
    }
    let cancelled = false
    const Plotly = resolvePlotly(PlotlyImport) as PlotlyModule
    if (!Plotly || typeof Plotly.newPlot !== 'function') {
      setError('Plotly did not load, so the 3D view could not be drawn.')
      return
    }
    const config = { responsive: true, scrollZoom: true, displaylogo: false, displayModeBar: true, plotGlPixelRatio: 1 }
    Promise.resolve()
      .then(() => Plotly.newPlot!(host, data, layout, config))
      .then(() => {
        if (!cancelled) {
          setReady(true)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(plotFailureMessage(err))
        }
      })

    const onResize = () => {
      try {
        Plotly.Plots?.resize?.(host)
      } catch {
        // Resize is optional if WebGL is already unusable.
      }
    }
    const onContextLost = (event: Event) => {
      event.preventDefault()
      if (!cancelled) {
        setError('WebGL could not keep the 3D view open.')
      }
    }
    window.addEventListener('resize', onResize)
    host.addEventListener('webglcontextlost', onContextLost, true)
    return () => {
      cancelled = true
      window.removeEventListener('resize', onResize)
      host.removeEventListener('webglcontextlost', onContextLost, true)
      try {
        Plotly.purge?.(host)
      } catch {
        // Teardown can throw after a failed WebGL draw.
      }
    }
  }, [data, layout])

  if (error) {
    return (
      <div className="plot-empty-state">
        <strong>3D view could not be drawn</strong>
        <p>{error}</p>
      </div>
    )
  }

  return (
    <>
      {ready ? null : (
        <div className="plot-empty-state">
          <strong>Loading 3D view</strong>
          <p>Preparing the rotatable flame cone.</p>
        </div>
      )}
      <div ref={hostRef} className="jet-fire-scene-plot" style={{ width: '100%', height: 'min(62vh, 680px)' }} />
    </>
  )
}

export function JetFireScene3D({
  flameGeometry,
  planSlice,
  elevationSlice,
}: {
  flameGeometry: Record<string, unknown>
  planSlice: SliceLike | null
  elevationSlice: SliceLike | null
}) {
  const built = useMemo(() => {
    try {
      return { scene: buildScene(flameGeometry, planSlice, elevationSlice), error: null as string | null }
    } catch (error) {
      return { scene: null, error: plotFailureMessage(error) }
    }
  }, [elevationSlice, flameGeometry, planSlice])

  const layout = useMemo(() => {
    if (!built.scene) {
      return null
    }
    return {
      autosize: true,
      margin: { l: 12, r: 12, t: 28, b: 16 },
      paper_bgcolor: '#f8fafc',
      showlegend: false,
      uirevision: 'jet-fire-scene',
      scene: {
        aspectmode: 'data',
        dragmode: 'orbit',
        bgcolor: '#f8fafc',
        uirevision: 'jet-fire-scene',
        xaxis: { title: { text: 'Downwind x (m)' }, range: built.scene.bounds.x, showgrid: true, gridcolor: '#d7e2ea', zeroline: true, zerolinecolor: '#64748b', showticklabels: true, ticks: 'outside' },
        yaxis: { title: { text: 'Crosswind y (m)' }, range: built.scene.bounds.y, showgrid: true, gridcolor: '#d7e2ea', zeroline: true, zerolinecolor: '#64748b', showticklabels: true, ticks: 'outside' },
        zaxis: { title: { text: 'Height z (m)' }, range: built.scene.bounds.z, showgrid: true, gridcolor: '#d7e2ea', zeroline: true, zerolinecolor: '#64748b', showticklabels: true, ticks: 'outside' },
        camera: {
          eye: { x: 1.45, y: -1.65, z: 0.78 },
          up: { x: 0, y: 0, z: 1 },
        },
      },
    }
  }, [built.scene])

  if (built.error) {
    return (
      <div className="plot-empty-state">
        <strong>3D view could not be drawn</strong>
        <p>{built.error}</p>
      </div>
    )
  }

  if (!built.scene || !layout) {
    return (
      <div className="plot-empty-state">
        <strong>3D view unavailable</strong>
        <p>This saved result does not include flame geometry. Run the model again.</p>
      </div>
    )
  }

  return (
    <SceneErrorBoundary>
      <div className="jet-fire-scene-shell">
        <SafePlot data={built.scene.traces} layout={layout} />
        <HeatLevelKey />
        <p className="jet-fire-scene-hint">Drag to orbit. Scroll to zoom. {built.scene.shellCount ? 'Radiation shells are screening envelopes from the stored slices.' : 'No stored cell reached the injury band, so only the flame cone is shown.'}</p>
      </div>
    </SceneErrorBoundary>
  )
}