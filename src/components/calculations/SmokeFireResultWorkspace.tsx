import { lazy, Suspense, useState } from 'react'

import type { CaseRecord } from './types'
import { InfoBanner, MetricCard, Panel, StatusPill } from './ui'
import { SmokePlanElevationPlots } from './SmokeFireContourPlot'

const SmokeFireScene3D = lazy(() => import('./SmokeFireScene3D').then((module) => ({ default: module.SmokeFireScene3D })))

type Receptor = Record<string, unknown>
type SmokeResult = Record<string, any>

function asResult(caseRecord: CaseRecord): SmokeResult {
  return (caseRecord.result?.summary ?? {}) as SmokeResult
}

function downloadBlob(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function csv(receptors: Receptor[]) {
  const headers = ['name', 'distance_m', 'x_m', 'y_m', 'z_m', 'soot_concentration_g_m3', 'extinction_coefficient_m_1', 'visibility_m', 'status', 'status_plain', 'passes_10m_screen', 'passes_5m_screen']
  const lines = [headers.join(',')]
  receptors.forEach((row) => {
    lines.push(headers.map((key) => JSON.stringify(row[key] ?? '')).join(','))
  })
  return lines.join('\n')
}

export function SmokeFireResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  const result = asResult(caseRecord)
  const receptors = Array.isArray(result.receptors) ? result.receptors as Receptor[] : []
  const primary = result.primary_receptor ?? receptors[0] ?? {}
  const worst = result.worst_receptor ?? primary
  const [show3d, setShow3d] = useState(false)
  const [tab, setTab] = useState<'summary' | 'plots' | 'receptors' | 'assumptions' | 'sensitivity'>('plots')
  const plot = result.plot ?? {}

  function exportJson() {
    downloadBlob(`${caseRecord.title || 'diesel-smoke'}.json`, JSON.stringify(result, null, 2), 'application/json')
  }
  function exportCsv() {
    downloadBlob(`${caseRecord.title || 'diesel-smoke'}-receptors.csv`, csv(receptors), 'text/csv')
  }

  return (
    <div className="stack">
      <InfoBanner tone="warning">{result.screening_badge || 'DEMONSTRATION / SCREENING ONLY - NOT FOR DESIGN USE'}</InfoBanner>
      <div className="button-row">
        {(['summary', 'plots', 'receptors', 'assumptions', 'sensitivity'] as const).map((item) => (
          <button key={item} className={tab === item ? 'primary-button' : 'secondary-button'} type="button" onClick={() => setTab(item)}>{item}</button>
        ))}
        <button className="secondary-button" type="button" onClick={exportJson}>Download JSON</button>
        <button className="secondary-button" type="button" onClick={exportCsv}>Download CSV</button>
      </div>

      {tab === 'summary' ? (
        <div className="stack">
          <div className="metric-grid">
            <MetricCard label="Burning / release rate" value={`${Number(result.metrics?.fuel_burning_rate_kg_s ?? result.source_term?.fuel_burning_rate_kg_s ?? 0).toFixed(5)} kg/s`} />
            <MetricCard label="Plume centreline" value={primary.plume_centerline_height_m ? `${Number(primary.plume_centerline_height_m).toFixed(2)} m` : '-'} />
            <MetricCard label="Primary visibility" value={String(primary.visibility_display ?? '-')} />
            <MetricCard label="Worst receptor" value={`${worst.name ?? '-'} / ${worst.status_plain ?? '-'}`} />
          </div>
          <Panel title="Primary receptor" description="Steady open-air Gaussian smoke screen. Not CFD.">
            <p>{primary.name}: {primary.visibility_display}. Status {primary.status} ({primary.status_plain}).</p>
            <StatusPill value={String(primary.status_plain || primary.status || 'screened')} />
          </Panel>
        </div>
      ) : null}

      {tab === 'plots' ? (
        <div className="stack">
          <SmokePlanElevationPlots plot={plot} receptors={receptors as any} fireType={String(result.inputs_used?.fire_type || result.metrics?.fire_type || 'pool')} locationType={String(result.inputs_used?.location_type || result.metrics?.location_type || plot.location_type || 'onshore')} />
          <Panel title="3D view" description="10 m, 5 m and 3 m visibility envelopes, plume centreline, and fire/release point. Drag to orbit. Scroll to zoom." className="jet-fire-plot-panel">
            {show3d ? (
              <Suspense fallback={<div className="plot-empty-state"><strong>Loading 3D view</strong><p>Preparing the Gaussian screening envelope.</p></div>}>
                <SmokeFireScene3D plot={plot} />
              </Suspense>
            ) : (
              <div className="plot-empty-state">
                <strong>3D view</strong>
                <p>People-effect visibility envelopes, not CFD. The plot loads only after you ask for it.</p>
                <button className="primary-button" type="button" onClick={() => setShow3d(true)}>Show 3D plot</button>
              </div>
            )}
          </Panel>
        </div>
      ) : null}

      {tab === 'receptors' ? (
        <Panel title="Receptors" description="Wind-relative coordinates, concentration, extinction, visibility, and 10 / 5 / 3 m status.">
          <table>
            <thead><tr><th>Name</th><th>x</th><th>y</th><th>z</th><th>Visibility</th><th>Status</th><th>10 m</th><th>5 m</th></tr></thead>
            <tbody>
              {receptors.map((row) => (
                <tr key={String(row.id || row.name)}>
                  <td>{String(row.name ?? '')}</td>
                  <td>{Number(row.x_m ?? 0).toFixed(1)}</td>
                  <td>{Number(row.y_m ?? 0).toFixed(1)}</td>
                  <td>{Number(row.z_m ?? 0).toFixed(1)}</td>
                  <td>{String(row.visibility_display ?? '')}</td>
                  <td>{String(row.status_plain ?? row.status ?? '')}</td>
                  <td>{row.passes_10m_screen ? 'pass' : 'no'}</td>
                  <td>{row.passes_5m_screen ? 'pass' : 'no'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : null}

      {tab === 'assumptions' ? (
        <Panel title="Assumptions" description="Diesel preset, method IDs, sources, and the required engineering disclaimer.">
          <p>{result.disclaimer}</p>
          <p>Method IDs: {(result.method_ids || []).join(', ')}</p>
          <p>Source IDs: {(result.source_ids || []).join(', ')}</p>
          <p>{result.assumptions?.centroid}</p>
          <p>{result.assumptions?.heat_disagreement}</p>
          <p>{result.assumptions?.additive_to_jet_fire}</p>
          <ul>{(result.warnings || []).map((item: { code: string; message: string }) => <li key={item.code}>{item.code}: {item.message}</li>)}</ul>
        </Panel>
      ) : null}

      {tab === 'sensitivity' ? (
        <Panel title="Soot-yield sensitivity" description="0.5x / 1x / 2x around 0.046 kg/kg. Sensitivity points, not a confidence interval.">
          <p>{result.sensitivity?.note}</p>
          <table>
            <thead><tr><th>Point</th><th>Yield</th><th>Receptor</th><th>Visibility</th><th>Status</th></tr></thead>
            <tbody>
              {(result.sensitivity?.rows || []).flatMap((row: any) => (row.receptors || []).map((item: any) => (
                <tr key={`${row.label}-${item.name}`}>
                  <td>{row.label}</td>
                  <td>{row.soot_yield_kg_kg}</td>
                  <td>{item.name}</td>
                  <td>{item.visibility_display}</td>
                  <td>{item.status_plain}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </Panel>
      ) : null}
    </div>
  )
}
