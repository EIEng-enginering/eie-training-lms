import { Panel } from './ui'

export function QRAAiConsequenceReportExportPanel({ runId }: { runId: string | number }) {
  const encodedRunId = encodeURIComponent(String(runId))
  const base = `/api/calculations/qra/ai-report/${encodedRunId}`

  return (
    <Panel
      title="AI consequence modelling dossier"
      description="Exports the internal consequence-modelling dossier for ChatGPT or another AI. Markdown is AI-readable and summarizes dense numerical arrays; JSON retains the exact deterministic plotting arrays once for technical figure generation."
    >
      <div className="button-row">
        <a className="secondary-button" href={`${base}?format=markdown`} download>
          Download AI report Markdown
        </a>
        <a className="secondary-button" href={`${base}?format=json`} download>
          Download AI report JSON
        </a>
      </div>
      <p className="muted-text">
        Use Markdown for report writing and the companion JSON as the exact numerical plotting-data authority. Image prompts are explanatory only and must not be used to invent numerical contours.
      </p>
    </Panel>
  )
}
