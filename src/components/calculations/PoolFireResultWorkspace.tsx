import { lazy, Suspense, useState } from 'react'

import type { CaseRecord } from './types'
import { InfoBanner, MetricCard, Panel } from './ui'
import { PoolFireElevationPlot, PoolFirePlanPlot } from './PoolFireContourPlot'

const PoolFireScene3D = lazy(() => import('./PoolFireScene3D').then((module) => ({ default: module.PoolFireScene3D })))

type PoolResult = Record<string, any>

function asResult(caseRecord: CaseRecord): PoolResult {
  return (caseRecord.result?.summary ?? {}) as PoolResult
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

function csv(receptors: Array<Record<string, unknown>>) {
  const headers = [
    'receptor_id', 'label', 'x_m', 'y_m', 'z_m', 'status', 'q_incident_kW_m2',
    'view_factor_max', 'transmissivity', 'path_length_m', 'q_point_source_check_kW_m2',
    'thermal_dose_kW_m2_4_3_s', 'horizontal_distance_from_centre_m', 'horizontal_distance_from_edge_m',
  ]
  const lines = [headers.join(',')]
  receptors.forEach((row) => {
    lines.push(headers.map((key) => JSON.stringify(row[key] ?? '')).join(','))
  })
  return lines.join('\n')
}

function num(value: unknown, digits = 2) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '-'
}

export function PoolFireResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  const result = asResult(caseRecord)
  const receptors = Array.isArray(result.receptors) ? result.receptors as Array<Record<string, any>> : []
  const primary = result.primary_receptor ?? receptors[0] ?? {}
  const people = result.people_criterion_set ?? {}
  const [show3d, setShow3d] = useState(false)
  const [tab, setTab] = useState<'plots' | 'summary' | 'plan' | 'elevation' | 'receptors' | 'assumptions'>('plots')
  const plot = result.plot ?? {}
  const dosePresent = receptors.some((row) => row.thermal_dose_kW_m2_4_3_s != null)

  function exportJson() {
    downloadBlob(`${caseRecord.title || 'diesel-pool-fire'}.json`, JSON.stringify(result, null, 2), 'application/json')
  }
  function exportCsv() {
    downloadBlob(`${caseRecord.title || 'diesel-pool-fire'}-receptors.csv`, csv(receptors), 'text/csv')
  }

  return (
    <div className="stack">
      <InfoBanner tone="warning">{result.disclaimer || result.screening_badge || 'DEMONSTRATION / SCREENING ONLY - NOT FOR DESIGN USE'}</InfoBanner>
      <p className="methane-card-note">{result.screening_badge || 'DEMONSTRATION / SCREENING ONLY - NOT FOR DESIGN USE'}</p>
      <div className="button-row">
        {(['plots', 'summary', 'plan', 'elevation', 'receptors', 'assumptions'] as const).map((item) => (
          <button key={item} className={tab === item ? 'primary-button' : 'secondary-button'} type="button" onClick={() => setTab(item)}>{item}</button>
        ))}
        <button className="secondary-button" type="button" onClick={exportJson}>Download JSON</button>
        <button className="secondary-button" type="button" onClick={exportCsv}>Download CSV</button>
      </div>

      {tab === 'plots' ? (
        <div className="stack fire-plot-stack">
          <PoolFirePlanPlot plot={plot} />
          <PoolFireElevationPlot plot={plot} />
          <Panel title="3D view" description="Idealised solid flame only. THIS IS NOT CFD." className="jet-fire-plot-panel">
            {show3d ? (
              <Suspense fallback={<div className="plot-empty-state"><strong>Loading 3D view</strong><p>Preparing the solid-flame plot.</p></div>}>
                <PoolFireScene3D plot={plot} />
              </Suspense>
            ) : (
              <div className="plot-empty-state">
                <strong>3D view</strong>
                <p>Radiation contours and the idealised flame. The plot loads only after you ask for it.</p>
                <button className="primary-button" type="button" onClick={() => setShow3d(true)}>Show 3D plot</button>
              </div>
            )}
          </Panel>
        </div>
      ) : null}

      {tab === 'summary' ? (
        <div className="stack">
          <div className="metric-grid">
            <MetricCard label="Incident flux" value={primary.status === 'ENGULFED' ? 'ENGULFED' : `${num(primary.q_incident_kW_m2)} kW/m2`} />
            <MetricCard label="SEP used" value={`${num(result.sep_used_kW_m2)} kW/m2`} />
            <MetricCard label="Flame length" value={`${num(result.flame_length_m)} m`} />
            <MetricCard label="Tilt from vertical" value={`${num(result.tilt_from_vertical_deg)} deg`} />
          </div>
          <Panel title="Primary receptor" description="Solid-flame incident flux. Not absorbed load, not lethality, not CFD.">
            <p><strong>{primary.status === 'ENGULFED' ? 'ENGULFED' : `${num(primary.q_incident_kW_m2)} kW/m2`}</strong></p>
            <p>{result.edge_note}</p>
            <p>Criterion set {people.id || people.title}: {people.source_note}</p>
            <ul>
              {(primary.people_criteria_comparison || []).map((item: any) => (
                <li key={`${item.name}-${item.level_kW_m2}`}>{item.name}: {item.exceeded ? 'exceeds' : 'below'} this screening note. {item.note}</li>
              ))}
            </ul>
          </Panel>
          <Panel title="Secondary check - not the result" description="Point-source check at the flame-axis midpoint. No transmissivity. Not a contour and not the displayed radiation.">
            <p>{num(primary.q_point_source_check_kW_m2)} kW/m2. Label: secondary_check_not_for_use.</p>
          </Panel>
          {dosePresent ? (
            <details>
              <summary>Thermal dose - not the people-effect</summary>
              <p>User-supplied duration only. Fireball dose definition I^(4/3) t. Not plotted. No 290 TDU comparison. No probit.</p>
              <ul>
                {receptors.filter((row) => row.thermal_dose_kW_m2_4_3_s != null).map((row) => (
                  <li key={row.receptor_id}>{row.label}: {num(row.thermal_dose_kW_m2_4_3_s, 1)} (kW/m2)^(4/3) s</li>
                ))}
              </ul>
            </details>
          ) : null}
          <Panel title="Three-point wind sensitivity" description="Not a confidence interval. Flame length stays at the still-air Thomas value.">
            <table>
              <thead><tr><th>Wind (m/s)</th><th>Tilt (deg)</th><th>q (kW/m2)</th><th>Status</th></tr></thead>
              <tbody>
                {(result.sensitivity?.rows || []).map((row: any) => (
                  <tr key={row.wind_speed_m_s}>
                    <td>{row.wind_speed_m_s}</td>
                    <td>{num(row.tilt_from_vertical_deg)}</td>
                    <td>{row.q_incident_kW_m2 ?? '-'}</td>
                    <td>{row.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </div>
      ) : null}

      {tab === 'plan' ? (
        <div className="stack">
          <PoolFirePlanPlot plot={plot} />
          <Panel title="3D view" description="Idealised solid flame only. THIS IS NOT CFD." className="jet-fire-plot-panel">
            {show3d ? (
              <Suspense fallback={<div className="plot-empty-state"><strong>Loading 3D view</strong><p>Preparing the solid-flame plot.</p></div>}>
                <PoolFireScene3D plot={plot} />
              </Suspense>
            ) : (
              <div className="plot-empty-state">
                <strong>3D view</strong>
                <p>Idealised solid flame, pool, receptors, and contour lines. The plot loads only after you ask for it.</p>
                <button className="primary-button" type="button" onClick={() => setShow3d(true)}>Show 3D plot</button>
              </div>
            )}
          </Panel>
        </div>
      ) : null}

      {tab === 'elevation' ? <PoolFireElevationPlot plot={plot} /> : null}

      {tab === 'receptors' ? (
        <Panel title="Receptors" description="Incident flux is the headline. Engulfed points are not reported as zero.">
          <table>
            <thead>
              <tr>
                <th>Name</th><th>x</th><th>y</th><th>z</th><th>Status</th><th>q kW/m2</th><th>Fmax</th><th>tau</th><th>Edge m</th>
              </tr>
            </thead>
            <tbody>
              {receptors.map((row) => (
                <tr key={String(row.receptor_id)}>
                  <td>{row.label}</td>
                  <td>{num(row.x_m, 1)}</td>
                  <td>{num(row.y_m, 1)}</td>
                  <td>{num(row.z_m, 1)}</td>
                  <td>{row.status}</td>
                  <td>{row.status === 'ENGULFED' ? 'ENGULFED' : num(row.q_incident_kW_m2)}</td>
                  <td>{num(row.view_factor_max, 4)}</td>
                  <td>{num(row.transmissivity, 4)}</td>
                  <td>{num(row.horizontal_distance_from_edge_m, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : null}

      {tab === 'assumptions' ? (
        <Panel title="Assumptions" description="Method IDs, verification gaps, and the required screening disclaimer.">
          <p>{result.disclaimer}</p>
          <p>{result.location_warning}</p>
          <p>{result.geometry_note}</p>
          <p>Method IDs: {(result.method_ids || []).join(', ')}</p>
          <p>Disabled: {(result.disabled_method_ids || []).join(', ')}</p>
          <p>{result.chi_r_note}</p>
          <ul>{(result.calculation_trace || []).map((item: string) => <li key={item}>{item}</li>)}</ul>
          <ul>{(result.assumptions || []).map((item: any) => <li key={item.id}>{item.id}: {item.assumption} {item.consequence}</li>)}</ul>
          <ul>{(result.verification_gaps || []).map((item: string) => <li key={item}>{item}</li>)}</ul>
          <ul>{(result.warning_details || []).map((item: any) => <li key={item.code}>{item.code}: {item.message}</li>)}</ul>
        </Panel>
      ) : null}
    </div>
  )
}
