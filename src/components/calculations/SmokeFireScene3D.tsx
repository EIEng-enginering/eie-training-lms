import { useEffect, useRef, useState } from 'react'
import PlotlyImport from 'plotly.js-dist-min'
import { SmokeVisibilityKey } from './SmokeFireContourPlot'

type Point = { x_m?: number; y_m?: number; z_m?: number }
type Ring = { x_m?: number; y_m?: number[]; z_m?: number[] }
type Envelope = { visibility_m?: number; label?: string; rings?: Ring[] }
type Extent = { x_min?: number; x_max?: number; y_min?: number; y_max?: number; z_min?: number; z_max?: number }

type ScenePayload = {
  source?: Point
  centreline?: Point[]
  envelopes?: Envelope[]
  could_reach?: Ring[]
  deck_line?: { z_m?: number; y_half_m?: number } | null
  jet_axis?: Point[] | null
  extent_m?: Extent
}

function resolvePlotly(value: unknown) {
  if (value && typeof value === 'object' && 'newPlot' in value) return value as { newPlot: Function; purge?: Function }
  const nested = value && typeof value === 'object' && 'default' in value ? (value as { default?: unknown }).default : null
  if (nested && typeof nested === 'object' && 'newPlot' in nested) return nested as { newPlot: Function; purge?: Function }
  return null
}

function finite(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

const LEVELS = [
  { visibility_m: 10, name: '10 m', color: '#facc15', opacity: 0.28 },
  { visibility_m: 5, name: '5 m', color: '#f97316', opacity: 0.38 },
  { visibility_m: 3, name: '3 m', color: '#dc2626', opacity: 0.52 },
]

function envelopeMesh(envelope: Envelope, color: string, opacity: number, name: string) {
  const rings = envelope.rings ?? []
  if (rings.length < 2) return null
  const count = Math.min(...rings.map((ring) => Math.min(ring.y_m?.length ?? 0, ring.z_m?.length ?? 0)))
  if (count < 3) return null
  const xs: number[] = []
  const ys: number[] = []
  const zs: number[] = []
  rings.forEach((ring) => {
    const x = finite(ring.x_m)
    for (let index = 0; index < count; index += 1) {
      xs.push(x)
      ys.push(finite(ring.y_m?.[index]))
      zs.push(finite(ring.z_m?.[index]))
    }
  })
  const i: number[] = []
  const j: number[] = []
  const k: number[] = []
  for (let ringIndex = 0; ringIndex < rings.length - 1; ringIndex += 1) {
    for (let angle = 0; angle < count; angle += 1) {
      const next = (angle + 1) % count
      const p00 = ringIndex * count + angle
      const p01 = ringIndex * count + next
      const p10 = (ringIndex + 1) * count + angle
      const p11 = (ringIndex + 1) * count + next
      i.push(p00, p00)
      j.push(p01, p11)
      k.push(p11, p10)
    }
  }
  return {
    type: 'mesh3d',
    name,
    x: xs,
    y: ys,
    z: zs,
    i,
    j,
    k,
    color,
    opacity,
    flatshading: true,
    hoverinfo: 'name',
    lighting: { ambient: 0.82, diffuse: 0.55, specular: 0.05 },
  }
}

function ringLines(rings: Ring[], name: string, color: string, dash: string) {
  const xs: Array<number | null> = []
  const ys: Array<number | null> = []
  const zs: Array<number | null> = []
  rings.forEach((ring) => {
    const count = Math.min(ring.y_m?.length ?? 0, ring.z_m?.length ?? 0)
    if (count < 3) return
    const x = finite(ring.x_m)
    for (let index = 0; index < count; index += 1) {
      xs.push(x)
      ys.push(finite(ring.y_m?.[index]))
      zs.push(finite(ring.z_m?.[index]))
    }
    xs.push(x, null)
    ys.push(finite(ring.y_m?.[0]), null)
    zs.push(finite(ring.z_m?.[0]), null)
  })
  if (xs.length < 4) return null
  return {
    type: 'scatter3d',
    mode: 'lines',
    name,
    x: xs,
    y: ys,
    z: zs,
    line: { color, width: 4, dash },
    hoverinfo: 'skip',
  }
}

export function SmokeFireScene3D({ plot }: { plot: { scene?: ScenePayload; location_type?: string } }) {
  const host = useRef<HTMLDivElement | null>(null)
  const [error, setError] = useState<string | null>(null)
  const scene = plot.scene
  const offshore = Boolean(scene?.deck_line) || plot.location_type === 'offshore'

  useEffect(() => {
    const element = host.current
    const plotly = resolvePlotly(PlotlyImport)
    if (!element || !plotly || !scene) {
      setError('The 3D plot could not be prepared from the stored screening geometry. Run model again.')
      return
    }
    const envelopes = scene.envelopes ?? []
    if (!envelopes.some((item) => (item.rings?.length ?? 0) > 1)) {
      setError('This saved result has no 10 / 5 / 3 m visibility envelopes. Refresh and Run model again.')
      return
    }
    const data: object[] = []
    LEVELS.forEach((level) => {
      const envelope = envelopes.find((item) => Number(item.visibility_m) === level.visibility_m)
      if (!envelope) return
      const mesh = envelopeMesh(envelope, level.color, level.opacity, level.name)
      if (mesh) data.push(mesh)
    })
    const couldReach = ringLines(scene.could_reach ?? [], 'could reach', '#334155', 'dash')
    if (couldReach) data.push(couldReach)
    const centreline = scene.centreline ?? []
    if (centreline.length > 1) {
      data.push({
        type: 'scatter3d',
        mode: 'lines',
        name: 'plume centreline',
        x: centreline.map((item) => finite(item.x_m)),
        y: centreline.map((item) => finite(item.y_m)),
        z: centreline.map((item) => finite(item.z_m)),
        line: { color: '#1e293b', width: 5 },
      })
    }
    if (scene.jet_axis && scene.jet_axis.length > 1) {
      data.push({
        type: 'scatter3d',
        mode: 'lines',
        name: 'fire axis',
        x: scene.jet_axis.map((item) => finite(item.x_m)),
        y: scene.jet_axis.map((item) => finite(item.y_m)),
        z: scene.jet_axis.map((item) => finite(item.z_m)),
        line: { color: '#c2410c', width: 6 },
      })
    }
    data.push({
      type: 'scatter3d',
      mode: 'markers',
      name: 'fire / release',
      x: [finite(scene.source?.x_m)],
      y: [finite(scene.source?.y_m)],
      z: [finite(scene.source?.z_m)],
      marker: { size: 7, color: '#111827' },
    })
    if (scene.deck_line) {
      const half = Math.max(finite(scene.deck_line.y_half_m, 8), 4)
      const zValue = finite(scene.deck_line.z_m)
      data.push({
        type: 'scatter3d',
        mode: 'lines',
        name: 'deck',
        x: [0, 0],
        y: [-half, half],
        z: [zValue, zValue],
        line: { color: '#64748b', width: 6, dash: 'dash' },
      })
    }
    if (!data.length) {
      setError('The 3D visibility envelopes could not be drawn from this screening result.')
      return
    }
    const extent = scene.extent_m ?? {}
    const xMin = Math.min(finite(extent.x_min, -4), 0)
    const xMax = Math.max(finite(extent.x_max, 40), 8)
    const yHalf = Math.max(Math.abs(finite(extent.y_min, -12)), Math.abs(finite(extent.y_max, 12)), 6)
    const zMax = Math.max(finite(extent.z_max, 16), finite(scene.source?.z_m) + 4, 8)
    const layout = {
      margin: { l: 12, r: 12, t: 28, b: 16 },
      paper_bgcolor: '#f8fafc',
      scene: {
        aspectmode: 'data',
        xaxis: { title: 'Downwind (m)', range: [xMin, xMax], showgrid: true, gridcolor: '#d7e2ea', zeroline: true, zerolinecolor: '#64748b', showticklabels: true, ticks: 'outside' },
        yaxis: { title: 'Crosswind (m)', range: [-yHalf, yHalf], showgrid: true, gridcolor: '#d7e2ea', zeroline: true, zerolinecolor: '#64748b', showticklabels: true, ticks: 'outside' },
        zaxis: { title: 'Height (m)', range: [0, zMax], showgrid: true, gridcolor: '#d7e2ea', zeroline: true, zerolinecolor: '#64748b', showticklabels: true, ticks: 'outside' },
        camera: { eye: { x: 1.35, y: -1.55, z: 0.72 } },
      },
      showlegend: false,
    }
    let cancelled = false
    setError(null)
    plotly.newPlot(element, data, layout, { responsive: true, displaylogo: false, scrollZoom: true })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : 'The 3D view failed to render.')
      })
    return () => {
      cancelled = true
      plotly.purge?.(element)
    }
  }, [scene])

  return (
    <div>
      {error ? (
        <div className="plot-empty-state">
          <strong>3D view could not be drawn</strong>
          <p>{error}</p>
        </div>
      ) : (
        <div ref={host} className="jet-fire-scene-shell jet-fire-scene-plot" />
      )}
      <SmokeVisibilityKey offshore={offshore} />
      <p className="jet-fire-view-note">
        Screening envelopes from the same Gaussian smoke equations. Dashed line is screening wind-wander (could reach), not a validated uncertainty model.
        {offshore ? ' Deck line is at the release height. No platform model.' : ''}
      </p>
    </div>
  )
}
