import { Component, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import PlotlyImport from 'plotly.js-dist-min'

type PlotPayload = {
  pool?: { polygon_xy_m?: number[][] }
  flame?: {
    elevation_outline_xz?: number[][]
    axis?: number[][]
    top_centre_m?: number[]
    base_radius_m?: number
    length_m?: number
    tilt_from_vertical_deg?: number
  }
  receptors?: Array<{ label?: string; x_m?: number; y_m?: number; z_m?: number; status?: string }>
  contours?: Array<{ level_kW_m2?: number; polyline_xy_m?: number[][]; z_m?: number; contour_status?: string }>
}

function resolvePlotly(value: unknown) {
  if (value && typeof value === 'object' && 'newPlot' in value) return value
  if (value && typeof value === 'object' && 'default' in value) {
    const nested = (value as { default: unknown }).default
    if (nested && typeof nested === 'object' && 'newPlot' in nested) return nested
  }
  return value
}

function plotFailureMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  if (typeof error === 'string' && error.trim()) return error.trim()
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
          <strong>3D plot error</strong>
          <p>{this.state.message}</p>
        </div>
      )
    }
    return this.props.children
  }
}

function circleTrace(cx: number, cy: number, cz: number, radius: number, name: string) {
  const n = 48
  const x: number[] = []
  const y: number[] = []
  const z: number[] = []
  for (let i = 0; i <= n; i += 1) {
    const a = (2 * Math.PI * i) / n
    x.push(cx + radius * Math.cos(a))
    y.push(cy + radius * Math.sin(a))
    z.push(cz)
  }
  return { type: 'scatter3d', mode: 'lines', name, x, y, z, line: { color: '#c2410c', width: 4 }, hoverinfo: 'skip' }
}

export function PoolFireScene3D({ plot }: { plot: PlotPayload }) {
  const host = useRef<HTMLDivElement | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const node = host.current
    if (!node) return undefined
    let cancelled = false
    const plotly = resolvePlotly(PlotlyImport) as { newPlot: Function; purge: (el: HTMLElement) => void }
    const pool = plot.pool?.polygon_xy_m ?? []
    const radius = plot.flame?.base_radius_m ?? 0
    const top = plot.flame?.top_centre_m ?? [0, 0, 0]
    const contours = plot.contours ?? []
    const data: unknown[] = []
    if (pool.length > 2) {
      data.push({
        type: 'scatter3d',
        mode: 'lines',
        name: 'Pool',
        x: pool.map((pt) => pt[0]),
        y: pool.map((pt) => pt[1]),
        z: pool.map(() => 0),
        line: { color: '#111827', width: 6 },
      })
    }
    if (radius > 0) {
      data.push(circleTrace(0, 0, 0, radius, 'Flame base'))
      data.push(circleTrace(top[0] ?? 0, top[1] ?? 0, top[2] ?? 0, radius, 'Flame top'))
      for (const angle of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
        data.push({
          type: 'scatter3d',
          mode: 'lines',
          name: 'Flame generator',
          showlegend: false,
          x: [radius * Math.cos(angle), (top[0] ?? 0) + radius * Math.cos(angle)],
          y: [radius * Math.sin(angle), (top[1] ?? 0) + radius * Math.sin(angle)],
          z: [0, top[2] ?? 0],
          line: { color: '#ea580c', width: 3 },
          hoverinfo: 'skip',
        })
      }
    }
    const axis = plot.flame?.axis ?? []
    if (axis.length > 1) {
      data.push({
        type: 'scatter3d',
        mode: 'lines',
        name: 'Flame axis',
        x: axis.map((pt) => pt[0]),
        y: axis.map((pt) => pt[1] ?? 0),
        z: axis.map((pt) => pt[2] ?? 0),
        line: { color: '#0f172a', width: 5 },
      })
    }
    contours.forEach((contour) => {
      const line = contour.polyline_xy_m ?? []
      if (line.length < 3) return
      data.push({
        type: 'scatter3d',
        mode: 'lines',
        name: `${contour.level_kW_m2} kW/m2`,
        x: line.map((pt) => pt[0]),
        y: line.map((pt) => pt[1]),
        z: line.map(() => contour.z_m ?? 1.5),
        line: { width: 3 },
      })
    })
    const receptors = plot.receptors ?? []
    if (receptors.length) {
      data.push({
        type: 'scatter3d',
        mode: 'markers',
        name: 'Receptors',
        x: receptors.map((item) => item.x_m ?? 0),
        y: receptors.map((item) => item.y_m ?? 0),
        z: receptors.map((item) => item.z_m ?? 0),
        text: receptors.map((item) => `${item.label ?? 'Receptor'} ${item.status ?? ''}`),
        marker: { size: 5, color: receptors.map((item) => (item.status === 'ENGULFED' ? '#991b1b' : '#1d4ed8')) },
      })
    }
    const layout = {
      margin: { l: 12, r: 12, t: 28, b: 16 },
      scene: {
        aspectmode: 'data',
        xaxis: { title: 'Downwind x (m)', showgrid: true, gridcolor: '#d7e2ea', zeroline: true, zerolinecolor: '#64748b', showticklabels: true, ticks: 'outside' },
        yaxis: { title: 'Crosswind y (m)', showgrid: true, gridcolor: '#d7e2ea', zeroline: true, zerolinecolor: '#64748b', showticklabels: true, ticks: 'outside' },
        zaxis: { title: 'Height z (m)', showgrid: true, gridcolor: '#d7e2ea', zeroline: true, zerolinecolor: '#64748b', showticklabels: true, ticks: 'outside' },
      },
      showlegend: false,
      paper_bgcolor: '#f8fafc',
    }
    plotly.newPlot(node, data, layout, { displayModeBar: false, responsive: true }).catch((caught: unknown) => {
      if (!cancelled) setError(plotFailureMessage(caught))
    })
    return () => {
      cancelled = true
      plotly.purge(node)
    }
  }, [plot])

  if (error) {
    return (
      <div className="plot-empty-state">
        <strong>3D plot error</strong>
        <p>{error}</p>
      </div>
    )
  }

  return (
    <SceneErrorBoundary>
      <p className="jet-fire-view-note">THIS IS NOT CFD</p>
      <div ref={host} className="jet-fire-scene-plot" style={{ width: '100%', height: 'min(62vh, 680px)' }} />
    </SceneErrorBoundary>
  )
}
