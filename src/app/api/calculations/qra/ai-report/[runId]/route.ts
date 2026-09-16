import { NextResponse } from 'next/server'
import { calculationActor, canAccessCalculationModule, getCalculationApiUser } from '@/lib/calculations/access'
import { getSavedRun } from '@/lib/calculations/case-db'
import { buildQraAiConsequenceReport, renderQraAiConsequenceReportMarkdown } from '@/lib/calculations/qraAiConsequenceReport'

export const dynamic = 'force-dynamic'

function safeFilename(value: string) {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'qra-ai-consequence-report'
}

/**
 * Internal AI-facing consequence modelling dossier.
 *
 * This endpoint never recalculates a QRA. It reads the stored deterministic
 * completed run and serializes it into either JSON or Markdown for use by a
 * report-writing AI. Query string: ?format=json or ?format=markdown.
 */
export async function GET(request: Request, context: { params: Promise<{ runId: string }> }) {
  const user = await getCalculationApiUser()
  if (!user) {
    return NextResponse.json({ error: 'Calculations are available to signed-in users only.' }, { status: 403 })
  }

  const { runId } = await context.params
  const principal = calculationActor(user)
  const saved = await getSavedRun(principal, runId)
  if (!saved || !canAccessCalculationModule(user.role, { slug: saved.moduleSlug, key: saved.moduleKey })) {
    return NextResponse.json({ error: 'Run was not found.' }, { status: 404 })
  }
  if (saved.moduleKey !== 'qra') {
    return NextResponse.json({ error: 'This AI report export is only available for QRA runs.' }, { status: 400 })
  }
  if (saved.status !== 'completed') {
    return NextResponse.json({ error: 'The AI report can only be exported from a completed QRA run.' }, { status: 409 })
  }

  const report = buildQraAiConsequenceReport({
    runId: saved.publicId,
    output: saved.output,
    caseWorkflowStatus: saved.workflowStatus,
  })

  const url = new URL(request.url)
  const format = (url.searchParams.get('format') || 'markdown').toLowerCase()
  const baseName = safeFilename(`QRA_AI_Consequence_Report_${saved.publicId}`)

  if (format === 'json') {
    const pretty = url.searchParams.get('pretty') === '1'
    return new NextResponse(JSON.stringify(report, null, pretty ? 2 : undefined), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${baseName}.json"`,
        'Cache-Control': 'no-store',
      },
    })
  }
  if (format !== 'markdown' && format !== 'md') {
    return NextResponse.json({ error: "format must be 'markdown' or 'json'." }, { status: 400 })
  }

  return new NextResponse(renderQraAiConsequenceReportMarkdown(report), {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="${baseName}.md"`,
      'Cache-Control': 'no-store',
    },
  })
}
