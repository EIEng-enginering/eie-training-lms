import { buildConsequenceFigureSpecs, type IllustrativeImagePrompt, type TechnicalFigureSpec } from './qraConsequenceFigureSpecs'

type PlainRecord = Record<string, unknown>

function asRecord(value: unknown): PlainRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as PlainRecord) : {}
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asStringArray(value: unknown): string[] {
  return asArray(value).map((entry) => String(entry))
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.trim()))]
}

function compactRecord(value: PlainRecord): PlainRecord {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined))
}

function legacySourceTerm(row: PlainRecord): PlainRecord {
  return compactRecord({
    mass_rate_kg_s: row.mass_rate_kg_s,
    released_mass_kg: row.released_mass_kg,
    release_height_m: row.release_height_m,
    representative_hole_mm: row.representative_hole_mm,
  })
}

export type QraAiReportModelRecord = {
  consequenceMode: string
  status: string
  headlineResult: PlainRecord
  detailAvailable: boolean
  deterministicDetail: PlainRecord | null
  methodologyInstruction: string
  limitations: string[]
}

export type QraAiReportScenario = {
  scenarioId: string
  scenarioName: string
  treeName: string | null
  systemName: string | null
  equipmentLabel: string | null
  sourceLocation: PlainRecord
  leakAndFrequencyContext: PlainRecord
  sourceTrace: PlainRecord
  sourceTerm: PlainRecord
  consequenceModesRequested: string[]
  consequenceModels: QraAiReportModelRecord[]
  populationImpacts: unknown[]
  warnings: string[]
  technicalFigures: TechnicalFigureSpec[]
  imagePrompts: IllustrativeImagePrompt[]
}

export type QraAiConsequenceReportPackage = {
  schemaVersion: string
  packageType: 'EIE_QRA_AI_CONSEQUENCE_REPORT_PACKAGE'
  purpose: string
  runId: string
  generatedAt: string
  workflowStatus: string
  reportWriterInstructions: {
    role: string
    authoritativeRules: string[]
    requiredReportStructure: string[]
    figureRules: string[]
    interpretationRules: string[]
  }
  project: PlainRecord
  methodology: PlainRecord
  sourceBasis: unknown[]
  materials: unknown[]
  systems: unknown[]
  inventories: unknown[]
  weather: unknown[]
  populations: unknown[]
  eventTreeBranches: unknown[]
  scenarioDefinitions: unknown[]
  notesAndAssumptions: unknown[]
  methodLines: string[]
  frequencyFoundation: PlainRecord
  consequenceSettings: PlainRecord
  modelVersion: unknown
  scenarios: QraAiReportScenario[]
  figureRegister: TechnicalFigureSpec[]
  imagePromptRegister: IllustrativeImagePrompt[]
  warnings: string[]
  limitations: string[]
  dataCompleteness: {
    scenarioCount: number
    consequenceCalculationCount: number
    detailedCalculationCount: number
    legacyHeadlineOnlyCount: number
    consequenceModesPresent: string[]
  }
  receivingAiChecklist: string[]
}

const MODEL_METHOD_GUIDANCE: Record<string, string> = {
  dispersion:
    'Describe the exact dispersion model/mode identified in deterministicDetail. Report source-term basis, weather case, wind/stability, selected concentration endpoint, centreline/threshold outputs, cloud width/height and applicability/limitations. Never call a screening envelope CFD.',
  jet_fire:
    'Describe the stored jet-fire model and its actual calculation path. Include mass flow actually passed to the model, heat release, Cook flame length where stored, flame axis/geometry, radiative fraction, receptor radiation, threshold distances/contours, warnings, assumptions and references. Do not infer any missing flame dimension.',
  pool_fire:
    'Describe pool-formation basis, confinement, pool area/depth/diameter, burning basis, flame length/tilt, incident radiation, receptors and contour polylines. Explicitly preserve any fixed-depth screening or diesel-correlation limitation.',
  explosion:
    'Describe this result as the QRA integrated engineering overpressure screening kernel unless the stored detail explicitly identifies a different validated explosion model. Report threshold, screening radius, peak screening overpressure and screening basis. Do not imply CFD/VCE detail that was not calculated.',
  smoke:
    'Describe only the stored smoke/fire-visibility model outputs, fire source, weather, optical/visibility criteria and impairment results that are actually present. Clearly distinguish screening from CFD/FDS and do not invent a plume field.',
}

function modelRecord(mode: string, resultValue: unknown): QraAiReportModelRecord {
  const result = asRecord(resultValue)
  const detail = asRecord(result.ai_report_detail)
  const headline = Object.fromEntries(Object.entries(result).filter(([key]) => key !== 'ai_report_detail'))
  return {
    consequenceMode: mode,
    status: String(result.status ?? 'COMPLETE'),
    headlineResult: headline,
    detailAvailable: Object.keys(detail).length > 0,
    deterministicDetail: Object.keys(detail).length ? detail : null,
    methodologyInstruction:
      MODEL_METHOD_GUIDANCE[mode] ??
      `Describe consequence mode '${mode}' only from the stored deterministic fields and model metadata. State explicitly when a dedicated reporting adapter or methodology description is not available.`,
    limitations: Object.keys(detail).length
      ? []
      : ['Detailed deterministic engine output was not retained in this historical run; re-run after installing the AI-report patch for full methodology/intermediate/plotting data.'],
  }
}

function scenarioRecord(rowValue: unknown, index: number): QraAiReportScenario {
  const row = asRecord(rowValue)
  const consequenceResults = asRecord(row.consequence_results)
  const consequenceModels = Object.entries(consequenceResults).map(([mode, result]) => modelRecord(mode, result))
  const figures = buildConsequenceFigureSpecs(row, `scenario-${index + 1}`)
  const retainedSourceTerm = asRecord(row.source_term)
  const sourceTerm = Object.keys(retainedSourceTerm).length ? retainedSourceTerm : legacySourceTerm(row)

  return {
    scenarioId: `scenario-${index + 1}`,
    scenarioName: String(row.scenario_name ?? `Scenario ${index + 1}`),
    treeName: row.tree_name == null ? null : String(row.tree_name),
    systemName: row.system_name == null ? null : String(row.system_name),
    equipmentLabel: row.equipment_label == null ? null : String(row.equipment_label),
    sourceLocation: asRecord(row.source_location),
    leakAndFrequencyContext: compactRecord({
      hole_size_class: row.hole_size_class,
      representative_hole_mm: row.representative_hole_mm,
      leak_frequency_per_year: row.leak_frequency_per_year,
      event_tree_probability_product: row.event_tree_probability_product,
      weather_probability: row.weather_probability,
      wind_direction_probability: row.wind_direction_probability,
      weather_multiplier: row.weather_multiplier,
      physical_scenario_frequency_per_year: row.physical_scenario_frequency_per_year,
      weather_conditioned_frequency_per_year: row.weather_conditioned_frequency_per_year,
      occupancy_factor: row.occupancy_factor,
      frequency_ledger: row.frequency_ledger,
      branch_trace: row.branch_trace,
      frequency_conditioning_trace: row.frequency_conditioning_trace,
      weather_case_name: row.weather_case_name,
    }),
    sourceTrace: asRecord(row.source_trace),
    sourceTerm,
    consequenceModesRequested: asStringArray(row.consequence_modes),
    consequenceModels,
    populationImpacts: asArray(row.population_impacts),
    warnings: asStringArray(row.warnings),
    technicalFigures: figures.technical,
    imagePrompts: figures.imagePrompts,
  }
}

export function buildQraAiConsequenceReport(args: {
  runId: string
  output: unknown
  caseWorkflowStatus: string
}): QraAiConsequenceReportPackage {
  const output = asRecord(args.output)
  const moduleResult = asRecord(output.module_result)
  const scenarios = asArray(moduleResult.scenario_rows).map((row, index) => scenarioRecord(row, index))
  const figureRegister = scenarios.flatMap((scenario) => scenario.technicalFigures)
  const imagePromptRegister = scenarios.flatMap((scenario) => scenario.imagePrompts)
  const modelRecords = scenarios.flatMap((scenario) => scenario.consequenceModels)
  const detailedCalculationCount = modelRecords.filter((record) => record.detailAvailable).length
  const consequenceModesPresent = [...new Set(modelRecords.map((record) => record.consequenceMode))].sort()

  const limitations = uniqueStrings([
    ...asStringArray(moduleResult.limitations),
    ...modelRecords.flatMap((record) => record.limitations),
  ])

  return {
    schemaVersion: 'eie-qra-ai-consequence-report.v1',
    packageType: 'EIE_QRA_AI_CONSEQUENCE_REPORT_PACKAGE',
    purpose:
      'Internal AI-facing consequence-modelling dossier. It is intentionally detailed and is designed to be provided to ChatGPT or another capable AI to draft a complete professional consequence/QRA report without reverse-engineering or inventing deterministic results.',
    runId: args.runId,
    generatedAt: new Date().toISOString(),
    workflowStatus: args.caseWorkflowStatus,
    reportWriterInstructions: {
      role:
        'Act as a senior process-safety/QRA report writer. Convert this package into a complete engineering report while preserving the distinction between deterministic model results, source data, user assumptions and AI-written interpretation.',
      authoritativeRules: [
        'All numerical consequence results in this package are authoritative only to the extent identified by their stored deterministic model/method and limitations.',
        'Never invent a missing number, equation, model, contour, standard, reference, flame dimension, concentration, radiation value, overpressure, plume shape or equipment geometry.',
        'Never silently replace an explicitly stored screening method with a more sophisticated method in the narrative.',
        'When a consequence detail block is absent, state that the historical run retained headline data only and recommend re-running after the detailed-report patch if more detail is required.',
        'Preserve units exactly and state conversions only when they are explicitly supported by the data.',
        'Distinguish calculated values from assumptions and source-derived values.',
      ],
      requiredReportStructure: [
        'Executive consequence summary.',
        'Scope and calculation status.',
        'Project/facility and coordinate basis relevant to consequence modelling.',
        'Input-data basis and source/provenance summary.',
        'Materials and physical-property basis.',
        'Equipment/systems/inventory basis.',
        'Release/source-term methodology and results.',
        'Separate methodology and result chapter for every consequence mode actually present.',
        'Scenario-by-scenario detailed consequence results, including intermediate physical quantities when retained.',
        'Consequence maps/plots and figure schedule using the supplied technical figure specifications.',
        'Assumptions, warnings, applicability statements and limitations.',
        'Model/version register from the stored model identity fields.',
        'Appendix containing detailed scenario/calculation data as appropriate.',
      ],
      figureRules: [
        'Technical consequence figures must be generated from each TECHNICAL_FIGURE_SPEC together with its dataReferences resolved against the same scenario/model deterministicDetail in the companion JSON export, not from image generation.',
        'Illustrative image prompts may be used for explanatory schematics only and must not replace numerical technical plots.',
        'Where the deterministic model stores contour polylines/grids, reproduce those exact data rather than replacing them with schematic circles.',
        'Where only a screening radius/distance is available, label the figure as screening geometry and do not fabricate a directional field.',
        'Every figure must show units, model/method basis, scenario name, relevant source point and a note when geometry is illustrative rather than calculated.',
      ],
      interpretationRules: [
        'Explain why results differ between scenarios using only supplied inputs, weather, source terms and model outputs.',
        'Highlight unusually large/small results only as observations unless a verified cause is present in the data.',
        'State all material limitations that could affect interpretation.',
        'Do not turn screening calculations into claims of final design adequacy.',
      ],
    },
    project: asRecord(moduleResult.project_setup),
    methodology: asRecord(moduleResult.methodology),
    sourceBasis: asArray(moduleResult.source_basis),
    materials: asArray(moduleResult.materials),
    systems: asArray(moduleResult.systems),
    inventories: asArray(moduleResult.inventories),
    weather: asArray(moduleResult.weather_sets),
    populations: asArray(moduleResult.population_sets),
    eventTreeBranches: asArray(moduleResult.event_tree_branches),
    scenarioDefinitions: asArray(moduleResult.scenario_definitions),
    notesAndAssumptions: asArray(moduleResult.notes_and_assumptions),
    methodLines: asStringArray(moduleResult.method_lines),
    frequencyFoundation: asRecord(moduleResult.frequency_foundation),
    consequenceSettings: asRecord(moduleResult.consequence_settings),
    modelVersion: output.module_version,
    scenarios,
    figureRegister,
    imagePromptRegister,
    warnings: uniqueStrings(asStringArray(moduleResult.warnings)),
    limitations,
    dataCompleteness: {
      scenarioCount: scenarios.length,
      consequenceCalculationCount: modelRecords.length,
      detailedCalculationCount,
      legacyHeadlineOnlyCount: modelRecords.length - detailedCalculationCount,
      consequenceModesPresent,
    },
    receivingAiChecklist: [
      'Confirm the package schema/version before drafting.',
      'Read project/methodology/material/system/inventory data before interpreting scenarios.',
      'For each scenario, trace source term -> consequence model -> intermediate values -> headline result -> technical figure specification.',
      'Use deterministicDetail for equations/method lines, flame geometry, thresholds, receptors, contours, logs and references when present.',
      'Create technical charts/maps from the figure specification dataReferences resolved against deterministicDetail in the companion JSON export, using deterministic plotting software.',
      'Use IMAGE_PROMPT entries only for separate explanatory illustrations.',
      'List all warnings and limitations that materially affect the report.',
      'If any required report statement is unsupported by this package, state that it is not available rather than guessing.',
    ],
  }
}

function finiteNumbers(value: unknown, limit = 200000): number[] {
  const out: number[] = []
  const walk = (entry: unknown) => {
    if (out.length >= limit) return
    if (typeof entry === 'number' && Number.isFinite(entry)) {
      out.push(entry)
      return
    }
    if (Array.isArray(entry)) entry.forEach(walk)
  }
  walk(value)
  return out
}

function summarizeLargeArray(value: unknown[]): unknown {
  const first = value[0]
  const twoDimensional = Array.isArray(first)
  if (twoDimensional) {
    const rows = value.length
    const cols = Array.isArray(first) ? first.length : 0
    const nums = finiteNumbers(value)
    let min: number | null = null
    let max: number | null = null
    for (const item of nums) {
      min = min === null ? item : Math.min(min, item)
      max = max === null ? item : Math.max(max, item)
    }
    return {
      _ai_markdown_data_summary: true,
      data_shape: [rows, cols],
      numeric_count: nums.length,
      min,
      max,
      note: 'Full numerical array retained in the JSON export; omitted here to keep the AI-readable Markdown practical.',
    }
  }
  return {
    _ai_markdown_data_summary: true,
    item_count: value.length,
    first_items: value.slice(0, 3).map((item) => compactForMarkdown(item, 1)),
    last_items: value.slice(-2).map((item) => compactForMarkdown(item, 1)),
    note: 'Full array retained in the JSON export; Markdown shows a bounded sample only.',
  }
}

function compactForMarkdown(value: unknown, depth = 0): unknown {
  if (depth > 12) return '[nested data retained in JSON export]'
  if (Array.isArray(value)) {
    const is2d = value.length > 0 && Array.isArray(value[0])
    if ((is2d && value.length * (Array.isArray(value[0]) ? value[0].length : 0) > 400) || value.length > 120) {
      return summarizeLargeArray(value)
    }
    return value.map((item) => compactForMarkdown(item, depth + 1))
  }
  if (value && typeof value === 'object') {
    const record = value as PlainRecord
    return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, compactForMarkdown(item, depth + 1)]))
  }
  return value
}

function codeBlockJson(value: unknown): string {
  return `\n\`\`\`json\n${JSON.stringify(compactForMarkdown(value), null, 2)}\n\`\`\`\n`
}

function heading(level: number, text: string): string {
  return `${'#'.repeat(Math.max(1, Math.min(level, 6)))} ${text}\n`
}

export function renderQraAiConsequenceReportMarkdown(report: QraAiConsequenceReportPackage): string {
  const lines: string[] = []
  lines.push('# EIE QRA — AI Consequence Modelling Report Package\n')
  lines.push(`**Run ID:** ${report.runId}  `)
  lines.push(`**Generated:** ${report.generatedAt}  `)
  lines.push(`**Workflow status:** ${report.workflowStatus}  `)
  lines.push(`**Schema:** ${report.schemaVersion}\n`)
  lines.push('> This is an internal AI-facing engineering dossier. It is not itself the finished client report.\n')
  lines.push('> Dense numerical grids/contour arrays are summarized in this Markdown to avoid duplicate multi-megabyte payloads. The companion JSON export retains the exact numerical arrays once and is the plotting-data authority.\n')

  lines.push(heading(2, 'Instructions to the receiving AI'))
  lines.push(report.reportWriterInstructions.role + '\n')
  lines.push(heading(3, 'Authoritative rules'))
  for (const item of report.reportWriterInstructions.authoritativeRules) lines.push(`- ${item}`)
  lines.push('\n')
  lines.push(heading(3, 'Required report structure'))
  report.reportWriterInstructions.requiredReportStructure.forEach((item, index) => lines.push(`${index + 1}. ${item}`))
  lines.push('\n')
  lines.push(heading(3, 'Figure rules'))
  report.reportWriterInstructions.figureRules.forEach((item) => lines.push(`- ${item}`))
  lines.push('\n')

  lines.push(heading(2, 'Project and methodology data'))
  lines.push(heading(3, 'Project'))
  lines.push(codeBlockJson(report.project))
  lines.push(heading(3, 'Methodology'))
  lines.push(codeBlockJson(report.methodology))
  lines.push(heading(3, 'Consequence settings'))
  lines.push(codeBlockJson(report.consequenceSettings))
  lines.push(heading(3, 'Source basis'))
  lines.push(codeBlockJson(report.sourceBasis))
  lines.push(heading(3, 'Materials'))
  lines.push(codeBlockJson(report.materials))
  lines.push(heading(3, 'Systems'))
  lines.push(codeBlockJson(report.systems))
  lines.push(heading(3, 'Inventories'))
  lines.push(codeBlockJson(report.inventories))
  lines.push(heading(3, 'Weather'))
  lines.push(codeBlockJson(report.weather))
  lines.push(heading(3, 'Event-tree branches'))
  lines.push(codeBlockJson(report.eventTreeBranches))
  lines.push(heading(3, 'Scenario definitions'))
  lines.push(codeBlockJson(report.scenarioDefinitions))
  lines.push(heading(3, 'Notes and assumptions'))
  lines.push(codeBlockJson(report.notesAndAssumptions))
  lines.push(heading(3, 'Model methodology lines'))
  lines.push(codeBlockJson(report.methodLines))
  lines.push(heading(3, 'Frequency foundation'))
  lines.push(codeBlockJson(report.frequencyFoundation))

  lines.push(heading(2, 'Data completeness'))
  lines.push(codeBlockJson(report.dataCompleteness))

  lines.push(heading(2, 'Detailed consequence scenarios'))
  report.scenarios.forEach((scenario, scenarioIndex) => {
    lines.push(heading(3, `${scenarioIndex + 1}. ${scenario.scenarioName}`))
    lines.push(`**System:** ${scenario.systemName ?? 'Not available'}  `)
    lines.push(`**Equipment:** ${scenario.equipmentLabel ?? 'Not available'}  `)
    lines.push(`**Event tree:** ${scenario.treeName ?? 'Not available'}\n`)
    lines.push(heading(4, 'Source location'))
    lines.push(codeBlockJson(scenario.sourceLocation))
    lines.push(heading(4, 'Leak/frequency context'))
    lines.push(codeBlockJson(scenario.leakAndFrequencyContext))
    lines.push(heading(4, 'Source provenance'))
    lines.push(codeBlockJson(scenario.sourceTrace))
    lines.push(heading(4, 'Release/source-term result'))
    lines.push(codeBlockJson(scenario.sourceTerm))

    scenario.consequenceModels.forEach((model, modelIndex) => {
      lines.push(heading(4, `${modelIndex + 1}. ${model.consequenceMode.replace(/_/g, ' ')}`))
      lines.push(`**Stored status:** ${model.status}  `)
      lines.push(`**Detailed deterministic result retained:** ${model.detailAvailable ? 'Yes' : 'No'}\n`)
      lines.push(`**Report-writing methodology instruction:** ${model.methodologyInstruction}\n`)
      lines.push(heading(5, 'Headline result'))
      lines.push(codeBlockJson(model.headlineResult))
      if (model.deterministicDetail) {
        lines.push(heading(5, 'Full deterministic detail'))
        lines.push(codeBlockJson(model.deterministicDetail))
      }
      if (model.limitations.length) {
        lines.push(heading(5, 'Model/reporting limitations'))
        model.limitations.forEach((item) => lines.push(`- ${item}`))
        lines.push('\n')
      }
    })

    if (scenario.technicalFigures.length) {
      lines.push(heading(4, 'Technical figure specifications'))
      scenario.technicalFigures.forEach((figure) => {
        lines.push(heading(5, figure.title))
        lines.push(codeBlockJson(figure))
      })
    }
    if (scenario.imagePrompts.length) {
      lines.push(heading(4, 'Illustrative image prompts'))
      scenario.imagePrompts.forEach((prompt) => {
        lines.push(heading(5, prompt.title))
        lines.push(prompt.prompt + '\n')
        lines.push('**Authority:** Illustrative only; never replace the deterministic technical figure/data.\n')
      })
    }
    if (scenario.warnings.length) {
      lines.push(heading(4, 'Scenario warnings'))
      scenario.warnings.forEach((item) => lines.push(`- ${item}`))
      lines.push('\n')
    }
  })

  lines.push(heading(2, 'Project-level warnings'))
  report.warnings.forEach((item) => lines.push(`- ${item}`))
  lines.push('\n')
  lines.push(heading(2, 'Project-level limitations'))
  report.limitations.forEach((item) => lines.push(`- ${item}`))
  lines.push('\n')
  lines.push(heading(2, 'Receiving AI final checklist'))
  report.receivingAiChecklist.forEach((item, index) => lines.push(`${index + 1}. ${item}`))
  lines.push('\n')
  lines.push('---\n')
  lines.push('End of internal AI consequence-modelling dossier.\n')
  return lines.join('\n')
}
