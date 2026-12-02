import { useMemo, useState } from 'react'

import type { InputValue, ModuleDetail } from './types'
import { InfoBanner } from './ui'
import { QRA_AI_DESCRIPTION_MAX_CHARS } from '@/lib/calculations/qraAiProvider'
import type { QraEventTreeStructureResponse, QraMaterialDraftResponse, QraProjectDraftResponse } from '@/lib/calculations/qraAiProvider'
import { buildAcceptedBranchRow, buildAcceptedScenarioStructureRow } from '@/lib/calculations/qraEventTreeStructureProposal'
import { QRA_MATERIAL_ASSISTANT_INPUT_GUIDE } from '@/lib/calculations/qraMaterialAssistantGuide'
import { buildAcceptedMaterialRow } from '@/lib/calculations/qraMaterialProposal'
import {
  buildAcceptedInventoryRow,
  buildAcceptedPopulationSetRow,
  buildAcceptedSystemRow,
  buildAcceptedWeatherRow,
} from '@/lib/calculations/qraProjectProposal'

type Props = {
  schema: ModuleDetail['inputSchema']
  values: Record<string, InputValue>
  onChange: (name: string, value: InputValue) => void
  caseId?: string
}

const REFERENCE_OPTIONS = [
  'REF-IOGP-434-01',
  'REF-IOGP-434-02',
  'REF-IOGP-434-03',
  'REF-IOGP-434-04',
  'REF-PLOFAM-2',
  'REF-HSE-FRED',
  'REF-PGS3',
  'REF-FLANDERS-HANDBOEK-2025',
  'REF-RIVM-BEVB-2022-0169',
  'REF-DNV-PIPELINES-2025',
  'REF-PARLOC-2012',
  'REF-EGIG-12',
  'REF-CONCAWE-8-25',
  'REF-BLOWOUT-LOWC',
  'REF-HCR-2016-2021-XLSX',
] as const

function asObject(value: InputValue | undefined, fallback: Record<string, InputValue> = {}) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, InputValue>
  }
  return fallback
}

function asArray(value: InputValue | undefined, fallback: InputValue[] = []) {
  return Array.isArray(value) ? value : fallback
}

function stringValue(value: unknown, fallback = '') {
  if (value === null || value === undefined) {
    return fallback
  }
  return String(value)
}

function booleanValue(value: unknown, fallback = false) {
  return typeof value === 'boolean' ? value : fallback
}

function multilineValue(value: unknown) {
  if (Array.isArray(value)) {
    return value.map((entry) => String(entry)).join('\n')
  }
  return stringValue(value)
}

function readDefault(schema: ModuleDetail['inputSchema'], fieldName: string) {
  return schema.find((field) => field.name === fieldName)?.default
}

function sectionHeader(title: string, description: string) {
  return (
    <div className="gas-form-section-header">
      <div>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
    </div>
  )
}

function updateArrayRow(rows: InputValue[], index: number, key: string, nextValue: InputValue) {
  return rows.map((row, rowIndex) => {
    if (rowIndex !== index || !row || typeof row !== 'object' || Array.isArray(row)) {
      return row
    }
    return { ...(row as Record<string, InputValue>), [key]: nextValue }
  })
}

function addRow(rows: InputValue[], template: Record<string, InputValue>) {
  return [...rows, template]
}

function removeRow(rows: InputValue[], index: number) {
  return rows.filter((_, rowIndex) => rowIndex !== index)
}

function downloadTextFile(filename: string, contents: string) {
  const blob = new Blob([contents], { type: 'text/markdown' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function SummaryTable({
  title,
  rows,
  columns,
}: {
  title: string
  rows: Array<Record<string, InputValue>>
  columns: string[]
}) {
  if (!rows.length) {
    return null
  }
  return (
    <div className="stack">
      <div className="gas-form-section-header">
        <div>
          <h3>{title}</h3>
        </div>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column}>{column.replace(/_/g, ' ')}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${title}-${index}`}>
                {columns.map((column) => (
                  <td key={column}>{stringValue(row[column])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function QRAManualForm({ schema, values, onChange, caseId }: Props) {
  const defaults = useMemo(
    () => ({
      projectSetup: asObject(readDefault(schema, 'project_setup') as InputValue | undefined),
      methodology: asObject(readDefault(schema, 'methodology') as InputValue | undefined),
      materials: asArray(readDefault(schema, 'materials') as InputValue | undefined),
      systems: asArray(readDefault(schema, 'systems') as InputValue | undefined),
      inventories: asArray(readDefault(schema, 'inventories') as InputValue | undefined),
      partsCountRows: asArray(readDefault(schema, 'parts_count_rows') as InputValue | undefined),
      eventTreeBranches: asArray(readDefault(schema, 'event_tree_branches') as InputValue | undefined),
      scenarioDefinitions: asArray(readDefault(schema, 'scenario_definitions') as InputValue | undefined),
      weatherSets: asArray(readDefault(schema, 'weather_sets') as InputValue | undefined),
      populationSets: asArray(readDefault(schema, 'population_sets') as InputValue | undefined),
      consequenceSettings: asObject(readDefault(schema, 'consequence_settings') as InputValue | undefined),
      monteCarloSettings: asObject(readDefault(schema, 'monte_carlo_settings') as InputValue | undefined),
      aiSettings: asObject(readDefault(schema, 'ai_settings') as InputValue | undefined),
      selectedReferences: asArray(readDefault(schema, 'selected_references') as InputValue | undefined),
      notes: asArray(readDefault(schema, 'notes_and_assumptions') as InputValue | undefined),
    }),
    [schema],
  )

  const projectSetup = asObject(values.project_setup, defaults.projectSetup)
  const methodology = asObject(values.methodology, defaults.methodology)
  const materials = asArray(values.materials).length ? asArray(values.materials) : defaults.materials
  const systems = asArray(values.systems).length ? asArray(values.systems) : defaults.systems
  const inventories = asArray(values.inventories).length ? asArray(values.inventories) : defaults.inventories
  const partsCountRows = asArray(values.parts_count_rows).length ? asArray(values.parts_count_rows) : defaults.partsCountRows
  const eventTreeBranches = asArray(values.event_tree_branches).length ? asArray(values.event_tree_branches) : defaults.eventTreeBranches
  const scenarioDefinitions = asArray(values.scenario_definitions).length ? asArray(values.scenario_definitions) : defaults.scenarioDefinitions
  const weatherSets = asArray(values.weather_sets).length ? asArray(values.weather_sets) : defaults.weatherSets
  const populationSets = asArray(values.population_sets).length ? asArray(values.population_sets) : defaults.populationSets
  const consequenceSettings = asObject(values.consequence_settings, defaults.consequenceSettings)
  const monteCarloSettings = asObject(values.monte_carlo_settings, defaults.monteCarloSettings)
  const aiSettings = asObject(values.ai_settings, defaults.aiSettings)

  // Integrated QRA programme, Phase 6 (docs/consequence/INTEGRATED_QRA_PROGRAMME.md):
  // QRA Material Input Assistant review state. An AI draft is held only in
  // this local component state -- it is never written into `values` (the
  // only thing the calculation engine ever sees) until the user explicitly
  // accepts one proposal at a time.
  const [materialAiDescription, setMaterialAiDescription] = useState('')
  const [materialAiDraft, setMaterialAiDraft] = useState<QraMaterialDraftResponse | null>(null)
  const [materialAiBusy, setMaterialAiBusy] = useState(false)
  const [materialAiError, setMaterialAiError] = useState<string | null>(null)

  async function askMaterialAi() {
    setMaterialAiBusy(true)
    setMaterialAiError(null)
    try {
      const response = await fetch('/api/calculations/qra/ai/material-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: materialAiDescription, currentMaterials: materials }),
      })
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error || 'The AI material assistant is temporarily unavailable.')
      }
      const data = (await response.json()) as QraMaterialDraftResponse
      setMaterialAiDraft(data)
    } catch (error) {
      setMaterialAiError(error instanceof Error ? error.message : 'Could not reach the AI material assistant.')
    } finally {
      setMaterialAiBusy(false)
    }
  }

  function acceptMaterialProposal(proposal: NonNullable<typeof materialAiDraft>['materialProposals'][number]) {
    const row = buildAcceptedMaterialRow(proposal, { name: 'the signed-in user' })
    onChange('materials', addRow(materials, row as Record<string, InputValue>))
    setMaterialAiDraft((prev) => (prev ? { ...prev, materialProposals: prev.materialProposals.filter((p) => p !== proposal) } : prev))
  }

  function rejectMaterialProposal(proposal: NonNullable<typeof materialAiDraft>['materialProposals'][number]) {
    setMaterialAiDraft((prev) => (prev ? { ...prev, materialProposals: prev.materialProposals.filter((p) => p !== proposal) } : prev))
  }

  // AI whole-project draft assistant. Same review discipline as the
  // material assistant above: held only in local state, never written
  // into `values` until an explicit per-item Accept click. Deliberately
  // has no event-tree/scenario/parts-count proposals to accept at all --
  // the response schema itself has no such fields (see
  // QRA_PROJECT_DRAFT_SYSTEM_RULES).
  const [projectAiDescription, setProjectAiDescription] = useState('')
  const [projectAiDraft, setProjectAiDraft] = useState<QraProjectDraftResponse | null>(null)
  const [projectAiBusy, setProjectAiBusy] = useState(false)
  const [projectAiError, setProjectAiError] = useState<string | null>(null)

  async function askProjectAi() {
    setProjectAiBusy(true)
    setProjectAiError(null)
    try {
      const currentProject = {
        materials,
        systems,
        inventories,
        weather: weatherSets,
        population: populationSets,
      }
      const response = await fetch('/api/calculations/qra/ai/project-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: projectAiDescription,
          // Sending what's already accepted lets the assistant refine/
          // extend the project on a second or third call instead of
          // reproposing the same records (QRA_PROJECT_DRAFT_SYSTEM_RULES's
          // "Iteration" rule) -- omit entirely on a genuinely empty project
          // so the not-yet-defined case still reads as "first draft".
          currentProject:
            materials.length || systems.length || inventories.length || weatherSets.length || populationSets.length
              ? currentProject
              : undefined,
        }),
      })
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error || 'The AI project assistant is temporarily unavailable.')
      }
      const data = (await response.json()) as QraProjectDraftResponse
      setProjectAiDraft(data)
    } catch (error) {
      setProjectAiError(error instanceof Error ? error.message : 'Could not reach the AI project assistant.')
    } finally {
      setProjectAiBusy(false)
    }
  }

  function acceptProjectMaterial(proposal: NonNullable<typeof projectAiDraft>['materialProposals'][number]) {
    const row = buildAcceptedMaterialRow(proposal, { name: 'the signed-in user' })
    onChange('materials', addRow(materials, row as Record<string, InputValue>))
    setProjectAiDraft((prev) => (prev ? { ...prev, materialProposals: prev.materialProposals.filter((p) => p !== proposal) } : prev))
  }

  function acceptProjectSystem(proposal: NonNullable<typeof projectAiDraft>['systemProposals'][number]) {
    const row = buildAcceptedSystemRow(proposal, { name: 'the signed-in user' })
    onChange('systems', addRow(systems, row as Record<string, InputValue>))
    setProjectAiDraft((prev) => (prev ? { ...prev, systemProposals: prev.systemProposals.filter((p) => p !== proposal) } : prev))
  }

  function acceptProjectInventory(proposal: NonNullable<typeof projectAiDraft>['inventoryProposals'][number]) {
    const row = buildAcceptedInventoryRow(proposal, { name: 'the signed-in user' })
    onChange('inventories', addRow(inventories, row as Record<string, InputValue>))
    setProjectAiDraft((prev) => (prev ? { ...prev, inventoryProposals: prev.inventoryProposals.filter((p) => p !== proposal) } : prev))
  }

  function acceptProjectWeather(proposal: NonNullable<typeof projectAiDraft>['weatherProposals'][number]) {
    const row = buildAcceptedWeatherRow(proposal, { name: 'the signed-in user' })
    onChange('weather_sets', addRow(weatherSets, row as Record<string, InputValue>))
    setProjectAiDraft((prev) => (prev ? { ...prev, weatherProposals: prev.weatherProposals.filter((p) => p !== proposal) } : prev))
  }

  function acceptProjectPopulation(proposal: NonNullable<typeof projectAiDraft>['populationProposals'][number]) {
    const row = buildAcceptedPopulationSetRow(proposal)
    onChange('population_sets', addRow(populationSets, row as Record<string, InputValue>))
    setProjectAiDraft((prev) => (prev ? { ...prev, populationProposals: prev.populationProposals.filter((p) => p !== proposal) } : prev))
  }

  function rejectProjectProposal<K extends 'materialProposals' | 'systemProposals' | 'inventoryProposals' | 'weatherProposals' | 'populationProposals'>(
    key: K,
    proposal: NonNullable<typeof projectAiDraft>[K][number],
  ) {
    setProjectAiDraft((prev) => (prev ? { ...prev, [key]: (prev[key] as typeof proposal[]).filter((p) => p !== proposal) } : prev))
  }

  // AI event-tree/scenario *structure* assistant. Deliberately a separate
  // tool from the project assistant above, with a stricter response
  // schema that has no field for a probability, frequency or occupancy
  // value anywhere in it -- see QRA_EVENT_TREE_STRUCTURE_SYSTEM_RULES.
  // Every accepted branch/scenario is written via
  // qraEventTreeStructureProposal.ts, which always leaves probability/
  // occupancy_factor/wind_direction_probability as an empty string,
  // exactly like a manually added blank row.
  const [eventTreeAiGuidance, setEventTreeAiGuidance] = useState('')
  const [eventTreeAiDraft, setEventTreeAiDraft] = useState<QraEventTreeStructureResponse | null>(null)
  const [eventTreeAiBusy, setEventTreeAiBusy] = useState(false)
  const [eventTreeAiError, setEventTreeAiError] = useState<string | null>(null)

  async function askEventTreeAi() {
    setEventTreeAiBusy(true)
    setEventTreeAiError(null)
    try {
      const currentProject = {
        materials,
        systems,
        inventories,
        weather: weatherSets,
        eventTreeBranches,
        scenarioDefinitions,
      }
      const response = await fetch('/api/calculations/qra/ai/event-tree-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: eventTreeAiGuidance, currentProject }),
      })
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error || 'The AI event-tree assistant is temporarily unavailable.')
      }
      const data = (await response.json()) as QraEventTreeStructureResponse
      setEventTreeAiDraft(data)
    } catch (error) {
      setEventTreeAiError(error instanceof Error ? error.message : 'Could not reach the AI event-tree assistant.')
    } finally {
      setEventTreeAiBusy(false)
    }
  }

  function acceptEventTreeBranch(proposal: NonNullable<typeof eventTreeAiDraft>['branchProposals'][number]) {
    const row = buildAcceptedBranchRow(proposal, { name: 'the signed-in user' })
    onChange('event_tree_branches', addRow(eventTreeBranches, row as Record<string, InputValue>))
    setEventTreeAiDraft((prev) => (prev ? { ...prev, branchProposals: prev.branchProposals.filter((p) => p !== proposal) } : prev))
  }

  function acceptEventTreeScenario(proposal: NonNullable<typeof eventTreeAiDraft>['scenarioProposals'][number]) {
    const row = buildAcceptedScenarioStructureRow(proposal, { name: 'the signed-in user' })
    onChange('scenario_definitions', addRow(scenarioDefinitions, row as Record<string, InputValue>))
    setEventTreeAiDraft((prev) => (prev ? { ...prev, scenarioProposals: prev.scenarioProposals.filter((p) => p !== proposal) } : prev))
  }

  function rejectEventTreeProposal<K extends 'branchProposals' | 'scenarioProposals'>(
    key: K,
    proposal: NonNullable<typeof eventTreeAiDraft>[K][number],
  ) {
    setEventTreeAiDraft((prev) => (prev ? { ...prev, [key]: (prev[key] as typeof proposal[]).filter((p) => p !== proposal) } : prev))
  }

  const selectedReferences = asArray(values.selected_references).length ? asArray(values.selected_references) : defaults.selectedReferences
  const notes = asArray(values.notes_and_assumptions).length ? asArray(values.notes_and_assumptions) : defaults.notes

  const validationIssues: string[] = []
  if (!stringValue(projectSetup.facility_name)) {
    validationIssues.push('Facility name is recommended so the QRA report is traceable.')
  }
  if (!materials.length) {
    validationIssues.push('At least one hazardous material is required.')
  }
  if (!systems.length) {
    validationIssues.push('At least one system or segment is required.')
  }
  if (!partsCountRows.length) {
    validationIssues.push('At least one parts-count row is required for the frequency basis.')
  }
  if (!eventTreeBranches.length) {
    validationIssues.push('At least one explicit event-tree branch set is required.')
  }
  if (!scenarioDefinitions.length) {
    validationIssues.push('At least one scenario definition is required.')
  }
  if (!selectedReferences.includes('REF-IOGP-434-01')) {
    validationIssues.push('REF-IOGP-434-01 must remain selected for v1 process-equipment QRA.')
  }

  return (
    <div className="stack">
      <div className="button-row">
        <button
          className="ghost-button"
          type="button"
          onClick={() => downloadTextFile('qra-material-assistant-input-guide.md', QRA_MATERIAL_ASSISTANT_INPUT_GUIDE)}
        >
          Download AI material assistant input guide
        </button>
      </div>
      {sectionHeader(
        'AI Project Assistant',
        'Describe the facility once and review a proposed starting draft across materials, systems, inventories, an illustrative weather case, and population points -- every proposal is unconfirmed until you accept it individually below, section by section. Call it again after accepting some proposals (with a refined or extended description) to add more without repeating what you already have -- it is iterative, not one-shot. An AI event-tree/scenario structure assistant further down proposes branch and scenario skeletons once materials and systems exist; leak-frequency parts count and every probability/occupancy value are never proposed anywhere -- they need your project’s approved methodology and real equipment data, not an AI guess.',
      )}
      <div className="field field-span-2">
        <textarea
          rows={10}
          placeholder="e.g. Offshore gas platform: wellhead intake, three-phase separator, gas processing train (dehydration, compression), export compressor to a subsea pipeline. Manned control room during operations."
          value={projectAiDescription}
          onChange={(event) => setProjectAiDescription(event.target.value)}
        />
        <small>
          {projectAiDescription.length.toLocaleString('en-US')} / {QRA_AI_DESCRIPTION_MAX_CHARS.toLocaleString('en-US')} characters -- long, detailed descriptions (up to roughly 10,000-15,000 words) are fine and will generally give the assistant more to work with.
        </small>
      </div>
      <button className="secondary-button" type="button" disabled={projectAiBusy || !projectAiDescription.trim()} onClick={() => void askProjectAi()}>
        {projectAiBusy ? 'Thinking...' : 'Ask assistant to draft the project'}
      </button>
      {projectAiError ? <InfoBanner tone="warning">{projectAiError}</InfoBanner> : null}
      {projectAiDraft ? (
        <div className="engineering-table-wrap">
          <p>{projectAiDraft.assistantMessage}</p>

          {projectAiDraft.materialProposals.length ? (
            <>
              <h4>Materials</h4>
              {projectAiDraft.materialProposals.map((proposal, index) => (
                <div key={`project-material-${index}`} className="gas-chip-editor-header">
                  <div>
                    <strong>{proposal.material.name}</strong> — {proposal.material.hazard_class}, {proposal.material.phase}
                    <div><small>{proposal.reason}</small></div>
                  </div>
                  <div>
                    <button className="secondary-button" type="button" onClick={() => acceptProjectMaterial(proposal)}>Accept</button>
                    <button className="ghost-button" type="button" onClick={() => rejectProjectProposal('materialProposals', proposal)}>Reject</button>
                  </div>
                </div>
              ))}
            </>
          ) : null}

          {projectAiDraft.systemProposals.length ? (
            <>
              <h4>Systems</h4>
              {projectAiDraft.systemProposals.map((proposal, index) => (
                <div key={`project-system-${index}`} className="gas-chip-editor-header">
                  <div>
                    <strong>{proposal.system.system_name}</strong> — {proposal.system.fluid || 'fluid not stated'}, {proposal.system.phase}, {proposal.system.segment_kind}
                    <div><small>{proposal.reason}</small></div>
                  </div>
                  <div>
                    <button className="secondary-button" type="button" onClick={() => acceptProjectSystem(proposal)}>Accept</button>
                    <button className="ghost-button" type="button" onClick={() => rejectProjectProposal('systemProposals', proposal)}>Reject</button>
                  </div>
                </div>
              ))}
            </>
          ) : null}

          {projectAiDraft.inventoryProposals.length ? (
            <>
              <h4>Inventories</h4>
              {projectAiDraft.inventoryProposals.map((proposal, index) => (
                <div key={`project-inventory-${index}`} className="gas-chip-editor-header">
                  <div>
                    <strong>{proposal.inventory.inventory_name}</strong> — {proposal.inventory.system_name} / {proposal.inventory.material_name}
                    <div><small>{proposal.reason}</small></div>
                  </div>
                  <div>
                    <button className="secondary-button" type="button" onClick={() => acceptProjectInventory(proposal)}>Accept</button>
                    <button className="ghost-button" type="button" onClick={() => rejectProjectProposal('inventoryProposals', proposal)}>Reject</button>
                  </div>
                </div>
              ))}
            </>
          ) : null}

          {projectAiDraft.weatherProposals.length ? (
            <>
              <h4>Weather</h4>
              {projectAiDraft.weatherProposals.map((proposal, index) => (
                <div key={`project-weather-${index}`} className="gas-chip-editor-header">
                  <div>
                    <strong>{proposal.weather.name}</strong> — stability {proposal.weather.stability_class}, {proposal.weather.wind_speed_m_s} m/s
                    <div><small>Illustrative placeholder — replace with real site meteorological data. {proposal.reason}</small></div>
                  </div>
                  <div>
                    <button className="secondary-button" type="button" onClick={() => acceptProjectWeather(proposal)}>Accept</button>
                    <button className="ghost-button" type="button" onClick={() => rejectProjectProposal('weatherProposals', proposal)}>Reject</button>
                  </div>
                </div>
              ))}
            </>
          ) : null}

          {projectAiDraft.populationProposals.length ? (
            <>
              <h4>Population</h4>
              {projectAiDraft.populationProposals.map((proposal, index) => (
                <div key={`project-population-${index}`} className="gas-chip-editor-header">
                  <div>
                    <strong>{proposal.populationSet.name}</strong> — {proposal.populationSet.points.length} point(s)
                    <div><small>{proposal.reason}</small></div>
                  </div>
                  <div>
                    <button className="secondary-button" type="button" onClick={() => acceptProjectPopulation(proposal)}>Accept</button>
                    <button className="ghost-button" type="button" onClick={() => rejectProjectProposal('populationProposals', proposal)}>Reject</button>
                  </div>
                </div>
              ))}
            </>
          ) : null}

          {projectAiDraft.deferredSections.length ? (
            <div>
              <h4>Not proposed — needs your approved methodology</h4>
              <ul>
                {projectAiDraft.deferredSections.map((item, index) => (
                  <li key={`deferred-${index}`}>
                    <strong>{item.section}:</strong> {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {projectAiDraft.questions.length ? (
            <div className="space-y-1">
              <h4>Open questions</h4>
              {projectAiDraft.questions.map((question) => (
                <p key={question.id}>
                  <span className="mr-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">{question.importance}</span>
                  {question.question}
                </p>
              ))}
            </div>
          ) : null}

          {projectAiDraft.assumptions.length ? (
            <div>
              <h4>Assumptions</h4>
              <ul>
                {projectAiDraft.assumptions.map((assumption, index) => (
                  <li key={`project-assumption-${index}`}>{assumption}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {sectionHeader(
        'Project Setup',
        'Define the QRA scope, engineering grid, and report intent before configuring the deterministic or AI-assisted workflow.',
      )}
      <div className="field-grid">
        <label className="field">
          <span>Project ID</span>
          <input value={stringValue(projectSetup.project_id)} onChange={(event) => onChange('project_setup', { ...projectSetup, project_id: event.target.value })} />
        </label>
        <label className="field">
          <span>Facility name</span>
          <input value={stringValue(projectSetup.facility_name)} onChange={(event) => onChange('project_setup', { ...projectSetup, facility_name: event.target.value })} />
        </label>
        <label className="field">
          <span>Facility type</span>
          <select value={stringValue(projectSetup.facility_type, 'offshore topsides')} onChange={(event) => onChange('project_setup', { ...projectSetup, facility_type: event.target.value })}>
            {['offshore topsides', 'onshore chemical', 'onshore petrochemical', 'onshore oil and gas', 'pipeline', 'storage terminal', 'well facility'].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Study purpose</span>
          <select value={stringValue(projectSetup.study_purpose, 'full_qra_screening')} onChange={(event) => onChange('project_setup', { ...projectSetup, study_purpose: event.target.value })}>
            {['screening', 'qra', 'safety_case', 'land_use_planning', 'alarp', 'design_comparison', 'full_qra_screening'].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Region</span>
          <input value={stringValue(projectSetup.region)} onChange={(event) => onChange('project_setup', { ...projectSetup, region: event.target.value })} />
        </label>
        <label className="field">
          <span>Jurisdiction</span>
          <input value={stringValue(projectSetup.jurisdiction)} onChange={(event) => onChange('project_setup', { ...projectSetup, jurisdiction: event.target.value })} />
        </label>
        <label className="field">
          <span>QRA level</span>
          <select value={stringValue(projectSetup.qra_level, 'Level 4')} onChange={(event) => onChange('project_setup', { ...projectSetup, qra_level: event.target.value })}>
            {['Level 1', 'Level 2', 'Level 3', 'Level 4'].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Default frequency basis</span>
          <input value={stringValue(projectSetup.default_frequency_basis)} onChange={(event) => onChange('project_setup', { ...projectSetup, default_frequency_basis: event.target.value })} />
        </label>
        <label className="field">
          <span>Report intent</span>
          <select value={stringValue(projectSetup.report_intent, 'draft')} onChange={(event) => onChange('project_setup', { ...projectSetup, report_intent: event.target.value })}>
            {['draft', 'final'].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Grid X min (m)</span>
          <input type="number" value={stringValue(projectSetup.grid_x_min_m)} onChange={(event) => onChange('project_setup', { ...projectSetup, grid_x_min_m: event.target.value })} />
        </label>
        <label className="field">
          <span>Grid X max (m)</span>
          <input type="number" value={stringValue(projectSetup.grid_x_max_m)} onChange={(event) => onChange('project_setup', { ...projectSetup, grid_x_max_m: event.target.value })} />
        </label>
        <label className="field">
          <span>Grid Y min (m)</span>
          <input type="number" value={stringValue(projectSetup.grid_y_min_m)} onChange={(event) => onChange('project_setup', { ...projectSetup, grid_y_min_m: event.target.value })} />
        </label>
        <label className="field">
          <span>Grid Y max (m)</span>
          <input type="number" value={stringValue(projectSetup.grid_y_max_m)} onChange={(event) => onChange('project_setup', { ...projectSetup, grid_y_max_m: event.target.value })} />
        </label>
        <label className="field">
          <span>Grid NX</span>
          <input type="number" value={stringValue(projectSetup.grid_nx)} onChange={(event) => onChange('project_setup', { ...projectSetup, grid_nx: event.target.value })} />
        </label>
        <label className="field">
          <span>Grid NY</span>
          <input type="number" value={stringValue(projectSetup.grid_ny)} onChange={(event) => onChange('project_setup', { ...projectSetup, grid_ny: event.target.value })} />
        </label>
      </div>

      {sectionHeader(
        'Reference Library / Selected Sources',
        'Pick the approved and supporting sources that define the methodology. The engine will not silently swap to another basis.',
      )}
      <div className="field-grid">
        {REFERENCE_OPTIONS.map((referenceCode) => {
          const isSelected = selectedReferences.some((value) => String(value) === referenceCode)
          return (
            <label key={referenceCode} className="checkbox-field">
              <input
                type="checkbox"
                checked={isSelected}
                onChange={(event) => {
                  if (event.target.checked) {
                    onChange('selected_references', [...selectedReferences, referenceCode])
                    return
                  }
                  onChange(
                    'selected_references',
                    selectedReferences.filter((value) => String(value) !== referenceCode),
                  )
                }}
              />
              <span>{referenceCode}</span>
            </label>
          )
        })}
      </div>
      <InfoBanner>
        Only curated and approved structured datasets should become calculation-approved. In v1, `REF-IOGP-434-01` remains the first authoritative process-equipment basis.
      </InfoBanner>

      {sectionHeader(
        'Methodology Builder',
        'Record the governing methodology, AI mode, and source hierarchy so the saved run remains reproducible and reviewable.',
      )}
      <div className="field-grid">
        <label className="field field-span-2">
          <span>Selected standard / methodology</span>
          <input value={stringValue(methodology.selected_standard)} onChange={(event) => onChange('methodology', { ...methodology, selected_standard: event.target.value })} />
        </label>
        <label className="field">
          <span>Authoritative result mode</span>
          <input value={stringValue(methodology.authoritative_result_mode)} onChange={(event) => onChange('methodology', { ...methodology, authoritative_result_mode: event.target.value })} />
        </label>
        <label className="field">
          <span>AI enabled</span>
          <select value={booleanValue(methodology.ai_enabled, true) ? 'true' : 'false'} onChange={(event) => onChange('methodology', { ...methodology, ai_enabled: event.target.value === 'true' })}>
            <option value="true">true</option>
            <option value="false">false</option>
          </select>
        </label>
        <label className="field">
          <span>Internet mode</span>
          <select value={stringValue(methodology.internet_mode, 'disabled')} onChange={(event) => onChange('methodology', { ...methodology, internet_mode: event.target.value })}>
            {['disabled', 'restricted', 'unrestricted'].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="field field-span-2">
          <span>Source hierarchy note</span>
          <textarea rows={3} value={stringValue(methodology.source_hierarchy_note)} onChange={(event) => onChange('methodology', { ...methodology, source_hierarchy_note: event.target.value })} />
        </label>
      </div>

      {sectionHeader(
        'Materials and Inventories',
        'Define the representative hazardous materials, then link stored inventories to systems so the deterministic consequence engine has a clear source-term basis.',
      )}
      <div className="gas-chip-editor-header">
        <small>These rows are frozen into the run snapshot and traced into the QRA audit object.</small>
        <button className="secondary-button" type="button" onClick={() => onChange('materials', addRow(materials, { name: `Material ${materials.length + 1}`, representative_substance: '', phase: 'gas', hazard_class: 'flammable_gas', lower_heating_value_mj_kg: '', flammable_endpoint_ppm: '', composition_lines: ['Methane,16.043,1.0'], notes: '' }))}>
          Add material
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Substance</th>
              <th>Phase</th>
              <th>Hazard class</th>
              <th>LHV (MJ/kg)</th>
              <th>Endpoint (ppm)</th>
              <th>Composition</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {materials.map((material, index) => {
              const row = asObject(material as InputValue)
              return (
                <tr key={`material-${index}`}>
                  <td><input value={stringValue(row.name)} onChange={(event) => onChange('materials', updateArrayRow(materials, index, 'name', event.target.value))} /></td>
                  <td><input value={stringValue(row.representative_substance)} onChange={(event) => onChange('materials', updateArrayRow(materials, index, 'representative_substance', event.target.value))} /></td>
                  <td><input value={stringValue(row.phase, 'gas')} onChange={(event) => onChange('materials', updateArrayRow(materials, index, 'phase', event.target.value))} /></td>
                  <td><input value={stringValue(row.hazard_class, 'flammable_gas')} onChange={(event) => onChange('materials', updateArrayRow(materials, index, 'hazard_class', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.lower_heating_value_mj_kg)} onChange={(event) => onChange('materials', updateArrayRow(materials, index, 'lower_heating_value_mj_kg', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.flammable_endpoint_ppm)} onChange={(event) => onChange('materials', updateArrayRow(materials, index, 'flammable_endpoint_ppm', event.target.value))} /></td>
                  <td><textarea rows={2} value={multilineValue(row.composition_lines)} onChange={(event) => onChange('materials', updateArrayRow(materials, index, 'composition_lines', event.target.value.split(/\r?\n/).filter(Boolean)))} /></td>
                  <td><button className="ghost-button" type="button" onClick={() => onChange('materials', removeRow(materials, index))}>Remove</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="gas-chip-editor-header">
        <small>AI material assistant: describe a hazardous material in plain language and review proposed field values before accepting any of them. Every proposal starts unconfirmed and is never written into this project until you click Accept.</small>
      </div>
      <div className="field field-span-2">
        <textarea
          rows={6}
          placeholder="e.g. Methane feed gas at the separator inlet, mostly methane with some ethane, pipeline-quality natural gas."
          value={materialAiDescription}
          onChange={(event) => setMaterialAiDescription(event.target.value)}
        />
        <small>
          {materialAiDescription.length.toLocaleString('en-US')} / {QRA_AI_DESCRIPTION_MAX_CHARS.toLocaleString('en-US')} characters -- a long, detailed description is fine.
        </small>
      </div>
      <button className="secondary-button" type="button" disabled={materialAiBusy || !materialAiDescription.trim()} onClick={() => void askMaterialAi()}>
        {materialAiBusy ? 'Thinking...' : 'Ask assistant'}
      </button>
      {materialAiError ? <InfoBanner tone="warning">{materialAiError}</InfoBanner> : null}
      {materialAiDraft ? (
        <div className="engineering-table-wrap">
          <p>{materialAiDraft.assistantMessage}</p>
          {materialAiDraft.materialProposals.map((proposal, index) => (
            <div key={`material-proposal-${index}`} className="gas-chip-editor-header">
              <div>
                <strong>{proposal.material.name}</strong> — {proposal.material.hazard_class}, {proposal.material.phase}
                <div><small>{proposal.reason}</small></div>
              </div>
              <div>
                <button className="secondary-button" type="button" onClick={() => acceptMaterialProposal(proposal)}>
                  Accept
                </button>
                <button className="ghost-button" type="button" onClick={() => rejectMaterialProposal(proposal)}>
                  Reject
                </button>
              </div>
            </div>
          ))}
          {materialAiDraft.questions.length ? (
            <div>
              <small>Open questions</small>
              <ul>
                {materialAiDraft.questions.map((question) => (
                  <li key={question.id}>
                    [{question.importance}] {question.question}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {materialAiDraft.assumptions.length ? (
            <div>
              <small>Assumptions</small>
              <ul>
                {materialAiDraft.assumptions.map((assumption, index) => (
                  <li key={index}>{assumption}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="gas-chip-editor-header">
        <small>Inventories link a system to a material and provide the pressure, temperature, and isolated quantity used by the consequence engine.</small>
        <button className="secondary-button" type="button" onClick={() => onChange('inventories', addRow(inventories, { inventory_name: `Inventory ${inventories.length + 1}`, system_name: stringValue(asObject(systems[0] as InputValue).system_name, ''), material_name: stringValue(asObject(materials[0] as InputValue).name, ''), operating_pressure_barg: '', operating_temperature_c: '', inventory_kg: '', isolation_volume_m3: '', line_pack_kg: '', release_height_m: '', release_duration_s: '', notes: '' }))}>
          Add inventory
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>System</th>
              <th>Material</th>
              <th>Pressure (barg)</th>
              <th>Temperature (C)</th>
              <th>Inventory (kg)</th>
              <th>Release height (m)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {inventories.map((inventory, index) => {
              const row = asObject(inventory as InputValue)
              return (
                <tr key={`inventory-${index}`}>
                  <td><input value={stringValue(row.inventory_name)} onChange={(event) => onChange('inventories', updateArrayRow(inventories, index, 'inventory_name', event.target.value))} /></td>
                  <td><input value={stringValue(row.system_name)} onChange={(event) => onChange('inventories', updateArrayRow(inventories, index, 'system_name', event.target.value))} /></td>
                  <td><input value={stringValue(row.material_name)} onChange={(event) => onChange('inventories', updateArrayRow(inventories, index, 'material_name', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.operating_pressure_barg)} onChange={(event) => onChange('inventories', updateArrayRow(inventories, index, 'operating_pressure_barg', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.operating_temperature_c)} onChange={(event) => onChange('inventories', updateArrayRow(inventories, index, 'operating_temperature_c', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.inventory_kg)} onChange={(event) => onChange('inventories', updateArrayRow(inventories, index, 'inventory_kg', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.release_height_m)} onChange={(event) => onChange('inventories', updateArrayRow(inventories, index, 'release_height_m', event.target.value))} /></td>
                  <td><button className="ghost-button" type="button" onClick={() => onChange('inventories', removeRow(inventories, index))}>Remove</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {sectionHeader(
        'Systems / Segments and Parts Count',
        'Define systems and then count the process equipment rows that generate the leak-frequency foundation.',
      )}
      <div className="gas-chip-editor-header">
        <small>Use canonical equipment types and avoid double counting instrument bundles or attached flanges where the source definition excludes them.</small>
        <button className="secondary-button" type="button" onClick={() => onChange('systems', addRow(systems, { system_name: `System ${systems.length + 1}`, pid_number: '', pid_revision: '', fluid: '', phase: 'gas', operating_pressure_barg: '', operating_temperature_c: '', inventory_kg: '', isolation_philosophy: '', segment_kind: 'topsides', selected_basis: stringValue(projectSetup.default_frequency_basis), basis_reason: '', source_x_m: '', source_y_m: '', release_height_m: '', notes: '' }))}>
          Add system
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>System</th>
              <th>P&amp;ID</th>
              <th>Fluid</th>
              <th>Phase</th>
              <th>Segment kind</th>
              <th>Basis</th>
              <th>X (m)</th>
              <th>Y (m)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {systems.map((system, index) => {
              const row = asObject(system as InputValue)
              return (
                <tr key={`system-${index}`}>
                  <td><input value={stringValue(row.system_name)} onChange={(event) => onChange('systems', updateArrayRow(systems, index, 'system_name', event.target.value))} /></td>
                  <td><input value={stringValue(row.pid_number)} onChange={(event) => onChange('systems', updateArrayRow(systems, index, 'pid_number', event.target.value))} /></td>
                  <td><input value={stringValue(row.fluid)} onChange={(event) => onChange('systems', updateArrayRow(systems, index, 'fluid', event.target.value))} /></td>
                  <td><input value={stringValue(row.phase, 'gas')} onChange={(event) => onChange('systems', updateArrayRow(systems, index, 'phase', event.target.value))} /></td>
                  <td><input value={stringValue(row.segment_kind, 'topsides')} onChange={(event) => onChange('systems', updateArrayRow(systems, index, 'segment_kind', event.target.value))} /></td>
                  <td><input value={stringValue(row.selected_basis, stringValue(projectSetup.default_frequency_basis))} onChange={(event) => onChange('systems', updateArrayRow(systems, index, 'selected_basis', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.source_x_m)} onChange={(event) => onChange('systems', updateArrayRow(systems, index, 'source_x_m', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.source_y_m)} onChange={(event) => onChange('systems', updateArrayRow(systems, index, 'source_y_m', event.target.value))} /></td>
                  <td><button className="ghost-button" type="button" onClick={() => onChange('systems', removeRow(systems, index))}>Remove</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="gas-chip-editor-header">
        <small>These parts-count rows are passed through the shared leak-frequency engine and then into the QRA event tree and consequence layers.</small>
        <button className="secondary-button" type="button" onClick={() => onChange('parts_count_rows', addRow(partsCountRows, { system_name: stringValue(asObject(systems[0] as InputValue).system_name, ''), pid_reference: '', tag_number: '', user_equipment_label: '', canonical_equipment_type: 'manual_valves', count: 1, length_m: '', nominal_diameter_mm: '', connection_diameter_mm: '', largest_connection_mm: '', source_basis: stringValue(projectSetup.default_frequency_basis), notes: '' }))}>
          Add parts-count row
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>System</th>
              <th>Tag</th>
              <th>Label</th>
              <th>Canonical type</th>
              <th>Count</th>
              <th>Length (m)</th>
              <th>Nominal dia (mm)</th>
              <th>Largest conn. (mm)</th>
              <th>Basis</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {partsCountRows.map((partCountRow, index) => {
              const row = asObject(partCountRow as InputValue)
              return (
                <tr key={`part-count-${index}`}>
                  <td><input value={stringValue(row.system_name)} onChange={(event) => onChange('parts_count_rows', updateArrayRow(partsCountRows, index, 'system_name', event.target.value))} /></td>
                  <td><input value={stringValue(row.tag_number)} onChange={(event) => onChange('parts_count_rows', updateArrayRow(partsCountRows, index, 'tag_number', event.target.value))} /></td>
                  <td><input value={stringValue(row.user_equipment_label)} onChange={(event) => onChange('parts_count_rows', updateArrayRow(partsCountRows, index, 'user_equipment_label', event.target.value))} /></td>
                  <td><input value={stringValue(row.canonical_equipment_type, 'manual_valves')} onChange={(event) => onChange('parts_count_rows', updateArrayRow(partsCountRows, index, 'canonical_equipment_type', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.count, '1')} onChange={(event) => onChange('parts_count_rows', updateArrayRow(partsCountRows, index, 'count', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.length_m)} onChange={(event) => onChange('parts_count_rows', updateArrayRow(partsCountRows, index, 'length_m', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.nominal_diameter_mm)} onChange={(event) => onChange('parts_count_rows', updateArrayRow(partsCountRows, index, 'nominal_diameter_mm', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.largest_connection_mm)} onChange={(event) => onChange('parts_count_rows', updateArrayRow(partsCountRows, index, 'largest_connection_mm', event.target.value))} /></td>
                  <td><input value={stringValue(row.source_basis, stringValue(projectSetup.default_frequency_basis))} onChange={(event) => onChange('parts_count_rows', updateArrayRow(partsCountRows, index, 'source_basis', event.target.value))} /></td>
                  <td><button className="ghost-button" type="button" onClick={() => onChange('parts_count_rows', removeRow(partsCountRows, index))}>Remove</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {sectionHeader(
        'Scenario Builder and Event Trees',
        'Define explicit branch probabilities and scenario selections. The engine does not infer missing ignition or isolation branches.',
      )}
      <div className="gas-chip-editor-header">
        <small>Branch groups are checked for completeness when the run is validated.</small>
        <button className="secondary-button" type="button" onClick={() => onChange('event_tree_branches', addRow(eventTreeBranches, { tree_name: 'Flammable gas release', hazard_family: 'flammable_gas', branch_group: 'ignition_outcome', branch_name: `Branch ${eventTreeBranches.length + 1}`, probability: '', source_ref: 'REF-HSE-FRED', notes: '' }))}>
          Add branch
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>Tree</th>
              <th>Group</th>
              <th>Branch</th>
              <th>Probability</th>
              <th>Source</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {eventTreeBranches.map((branch, index) => {
              const row = asObject(branch as InputValue)
              return (
                <tr key={`branch-${index}`}>
                  <td><input value={stringValue(row.tree_name)} onChange={(event) => onChange('event_tree_branches', updateArrayRow(eventTreeBranches, index, 'tree_name', event.target.value))} /></td>
                  <td><input value={stringValue(row.branch_group)} onChange={(event) => onChange('event_tree_branches', updateArrayRow(eventTreeBranches, index, 'branch_group', event.target.value))} /></td>
                  <td><input value={stringValue(row.branch_name)} onChange={(event) => onChange('event_tree_branches', updateArrayRow(eventTreeBranches, index, 'branch_name', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.probability)} onChange={(event) => onChange('event_tree_branches', updateArrayRow(eventTreeBranches, index, 'probability', event.target.value))} /></td>
                  <td><input value={stringValue(row.source_ref)} onChange={(event) => onChange('event_tree_branches', updateArrayRow(eventTreeBranches, index, 'source_ref', event.target.value))} /></td>
                  <td><button className="ghost-button" type="button" onClick={() => onChange('event_tree_branches', removeRow(eventTreeBranches, index))}>Remove</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="gas-chip-editor-header">
        <small>Scenarios combine branch selection, hole-size application, consequence modes, and occupancy assumptions.</small>
        <button className="secondary-button" type="button" onClick={() => onChange('scenario_definitions', addRow(scenarioDefinitions, { scenario_name: `Scenario ${scenarioDefinitions.length + 1}`, tree_name: 'Flammable gas release', material_name: stringValue(asObject(materials[0] as InputValue).name, ''), inventory_name: stringValue(asObject(inventories[0] as InputValue).inventory_name, ''), applies_to_system: stringValue(asObject(systems[0] as InputValue).system_name, ''), applies_to_hole_size_classes: ['10-50'], selected_branch_names: ['Immediate ignition'], consequence_modes: ['jet_fire'], occupancy_factor: '0.35', wind_direction_probability: '0.25', weather_case_name: stringValue(asObject(weatherSets[0] as InputValue).name, ''), notes: '' }))}>
          Add scenario
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>Scenario</th>
              <th>System</th>
              <th>Material</th>
              <th>Inventory</th>
              <th>Branches</th>
              <th>Modes</th>
              <th>Weather</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {scenarioDefinitions.map((scenario, index) => {
              const row = asObject(scenario as InputValue)
              return (
                <tr key={`scenario-${index}`}>
                  <td><input value={stringValue(row.scenario_name)} onChange={(event) => onChange('scenario_definitions', updateArrayRow(scenarioDefinitions, index, 'scenario_name', event.target.value))} /></td>
                  <td><input value={stringValue(row.applies_to_system)} onChange={(event) => onChange('scenario_definitions', updateArrayRow(scenarioDefinitions, index, 'applies_to_system', event.target.value))} /></td>
                  <td><input value={stringValue(row.material_name)} onChange={(event) => onChange('scenario_definitions', updateArrayRow(scenarioDefinitions, index, 'material_name', event.target.value))} /></td>
                  <td><input value={stringValue(row.inventory_name)} onChange={(event) => onChange('scenario_definitions', updateArrayRow(scenarioDefinitions, index, 'inventory_name', event.target.value))} /></td>
                  <td><input value={Array.isArray(row.selected_branch_names) ? row.selected_branch_names.map((value) => String(value)).join(', ') : stringValue(row.selected_branch_names)} onChange={(event) => onChange('scenario_definitions', updateArrayRow(scenarioDefinitions, index, 'selected_branch_names', event.target.value.split(',').map((value) => value.trim()).filter(Boolean)))} /></td>
                  <td><input value={Array.isArray(row.consequence_modes) ? row.consequence_modes.map((value) => String(value)).join(', ') : stringValue(row.consequence_modes)} onChange={(event) => onChange('scenario_definitions', updateArrayRow(scenarioDefinitions, index, 'consequence_modes', event.target.value.split(',').map((value) => value.trim()).filter(Boolean)))} /></td>
                  <td><input value={stringValue(row.weather_case_name)} onChange={(event) => onChange('scenario_definitions', updateArrayRow(scenarioDefinitions, index, 'weather_case_name', event.target.value))} /></td>
                  <td><button className="ghost-button" type="button" onClick={() => onChange('scenario_definitions', removeRow(scenarioDefinitions, index))}>Remove</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="gas-chip-editor-header">
        <small>
          AI event-tree structure assistant: proposes branch and scenario <em>structure</em> (names and groupings only) from the
          materials/systems/weather already defined above -- it never proposes a probability, frequency, occupancy factor, or
          wind-direction probability. Every accepted branch and scenario still needs those filled in from your approved
          methodology before the case can run. Add optional guidance below (or leave blank to let it work from the project alone),
          and call it again as you add more materials/systems to extend the tree incrementally.
        </small>
      </div>
      <div className="field field-span-2">
        <textarea
          rows={4}
          placeholder="Optional -- e.g. Focus on the export compressor system; use a single flammable-gas tree covering all systems."
          value={eventTreeAiGuidance}
          onChange={(event) => setEventTreeAiGuidance(event.target.value)}
        />
      </div>
      <button
        className="secondary-button"
        type="button"
        disabled={eventTreeAiBusy || (!materials.length && !systems.length)}
        onClick={() => void askEventTreeAi()}
      >
        {eventTreeAiBusy ? 'Thinking...' : 'Ask assistant to propose event-tree structure'}
      </button>
      {!materials.length && !systems.length ? (
        <InfoBanner tone="warning">Define at least one material and system above first -- the assistant only references records already in this project.</InfoBanner>
      ) : null}
      {eventTreeAiError ? <InfoBanner tone="warning">{eventTreeAiError}</InfoBanner> : null}
      {eventTreeAiDraft ? (
        <div className="engineering-table-wrap">
          <p>{eventTreeAiDraft.assistantMessage}</p>

          {eventTreeAiDraft.branchProposals.length ? (
            <>
              <h4>Branches (structure only -- no probability)</h4>
              {eventTreeAiDraft.branchProposals.map((proposal, index) => (
                <div key={`event-tree-branch-${index}`} className="gas-chip-editor-header">
                  <div>
                    <strong>{proposal.branch.tree_name}</strong> — {proposal.branch.branch_group}: {proposal.branch.branch_name}
                    <div><small>{proposal.reason}</small></div>
                  </div>
                  <div>
                    <button className="secondary-button" type="button" onClick={() => acceptEventTreeBranch(proposal)}>Accept</button>
                    <button className="ghost-button" type="button" onClick={() => rejectEventTreeProposal('branchProposals', proposal)}>Reject</button>
                  </div>
                </div>
              ))}
            </>
          ) : null}

          {eventTreeAiDraft.scenarioProposals.length ? (
            <>
              <h4>Scenarios (structure only -- no occupancy/wind-direction probability)</h4>
              {eventTreeAiDraft.scenarioProposals.map((proposal, index) => (
                <div key={`event-tree-scenario-${index}`} className="gas-chip-editor-header">
                  <div>
                    <strong>{proposal.scenario.scenario_name}</strong> — {proposal.scenario.applies_to_system} / {proposal.scenario.material_name},{' '}
                    branches: {proposal.scenario.selected_branch_names.join(', ')}, modes: {proposal.scenario.consequence_modes.join(', ')}
                    <div><small>{proposal.reason}</small></div>
                  </div>
                  <div>
                    <button className="secondary-button" type="button" onClick={() => acceptEventTreeScenario(proposal)}>Accept</button>
                    <button className="ghost-button" type="button" onClick={() => rejectEventTreeProposal('scenarioProposals', proposal)}>Reject</button>
                  </div>
                </div>
              ))}
            </>
          ) : null}

          {eventTreeAiDraft.questions.length ? (
            <div className="space-y-1">
              <h4>Open questions</h4>
              {eventTreeAiDraft.questions.map((question) => (
                <p key={question.id}>
                  <span className="mr-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">{question.importance}</span>
                  {question.question}
                </p>
              ))}
            </div>
          ) : null}

          {eventTreeAiDraft.assumptions.length ? (
            <div>
              <h4>Assumptions</h4>
              <ul>
                {eventTreeAiDraft.assumptions.map((assumption, index) => (
                  <li key={`event-tree-assumption-${index}`}>{assumption}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {sectionHeader(
        'Consequence Model Setup',
        'These settings control which deterministic screening engines are active and how weather, population, and uncertainty are represented in the run.',
      )}
      <div className="field-grid">
        <label className="checkbox-field">
          <input type="checkbox" checked={booleanValue(consequenceSettings.enable_gas_dispersion, true)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, enable_gas_dispersion: event.target.checked })} />
          <span>Enable gas dispersion</span>
        </label>
        <label className="checkbox-field">
          <input type="checkbox" checked={booleanValue(consequenceSettings.enable_jet_fire, true)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, enable_jet_fire: event.target.checked })} />
          <span>Enable jet fire</span>
        </label>
        <label className="checkbox-field">
          <input type="checkbox" checked={booleanValue(consequenceSettings.enable_explosion_screening, true)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, enable_explosion_screening: event.target.checked })} />
          <span>Enable explosion screening</span>
        </label>
        <label className="checkbox-field">
          <input type="checkbox" checked={booleanValue(consequenceSettings.enable_toxic_screening, false)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, enable_toxic_screening: event.target.checked })} />
          <span>Enable toxic screening</span>
        </label>
        <label className="checkbox-field">
          <input type="checkbox" checked={booleanValue(consequenceSettings.enable_pool_fire_screening, false)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, enable_pool_fire_screening: event.target.checked })} />
          <span>Enable pool fire screening</span>
        </label>
        <label className="field">
          <span>Flammable endpoint (ppm)</span>
          <input type="number" value={stringValue(consequenceSettings.target_flammable_concentration_ppm)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, target_flammable_concentration_ppm: event.target.value })} />
        </label>
        <label className="field">
          <span>Jet fire threshold (kW/m²)</span>
          <input type="number" value={stringValue(consequenceSettings.jet_fire_threshold_kw_m2)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, jet_fire_threshold_kw_m2: event.target.value })} />
        </label>
        <label className="field">
          <span>Explosion threshold (kPa)</span>
          <input type="number" value={stringValue(consequenceSettings.explosion_overpressure_threshold_kpa)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, explosion_overpressure_threshold_kpa: event.target.value })} />
        </label>
        <label className="field">
          <span>Pool fire threshold (kW/m²)</span>
          <input type="number" value={stringValue(consequenceSettings.pool_fire_threshold_kw_m2)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, pool_fire_threshold_kw_m2: event.target.value })} />
        </label>
        <label className="field">
          <span>Pool fire confinement mode</span>
          <select value={stringValue(consequenceSettings.pool_fire_confinement_mode)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, pool_fire_confinement_mode: event.target.value })}>
            <option value="">Not configured</option>
            <option value="bunded">Bunded</option>
            <option value="unconfined">Unconfined</option>
          </select>
        </label>
        <label className="field">
          <span>Pool fire bund area (m²)</span>
          <input type="number" value={stringValue(consequenceSettings.pool_fire_bund_area_m2)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, pool_fire_bund_area_m2: event.target.value })} />
        </label>
        <label className="field">
          <span>Pool fire bund wall height (m)</span>
          <input type="number" value={stringValue(consequenceSettings.pool_fire_bund_wall_height_m)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, pool_fire_bund_wall_height_m: event.target.value })} />
        </label>
        <label className="field">
          <span>Pool fire unconfined depth (m)</span>
          <input type="number" value={stringValue(consequenceSettings.pool_fire_unconfined_depth_m)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, pool_fire_unconfined_depth_m: event.target.value })} />
        </label>
        <label className="field">
          <span>Occupancy default</span>
          <input type="number" value={stringValue(consequenceSettings.occupancy_factor_default)} onChange={(event) => onChange('consequence_settings', { ...consequenceSettings, occupancy_factor_default: event.target.value })} />
        </label>
      </div>

      <div className="gas-chip-editor-header">
        <small>Weather sets provide the probability, stability, and wind basis for scenario weighting and consequence screening.</small>
        <button className="secondary-button" type="button" onClick={() => onChange('weather_sets', addRow(weatherSets, { name: `Weather ${weatherSets.length + 1}`, probability: '', stability_class: 'D', wind_speed_m_s: '', wind_direction_sector: 'E', notes: '' }))}>
          Add weather set
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Probability</th>
              <th>Stability</th>
              <th>Wind speed (m/s)</th>
              <th>Sector</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {weatherSets.map((weatherSet, index) => {
              const row = asObject(weatherSet as InputValue)
              return (
                <tr key={`weather-${index}`}>
                  <td><input value={stringValue(row.name)} onChange={(event) => onChange('weather_sets', updateArrayRow(weatherSets, index, 'name', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.probability)} onChange={(event) => onChange('weather_sets', updateArrayRow(weatherSets, index, 'probability', event.target.value))} /></td>
                  <td><input value={stringValue(row.stability_class, 'D')} onChange={(event) => onChange('weather_sets', updateArrayRow(weatherSets, index, 'stability_class', event.target.value))} /></td>
                  <td><input type="number" value={stringValue(row.wind_speed_m_s)} onChange={(event) => onChange('weather_sets', updateArrayRow(weatherSets, index, 'wind_speed_m_s', event.target.value))} /></td>
                  <td><input value={stringValue(row.wind_direction_sector)} onChange={(event) => onChange('weather_sets', updateArrayRow(weatherSets, index, 'wind_direction_sector', event.target.value))} /></td>
                  <td><button className="ghost-button" type="button" onClick={() => onChange('weather_sets', removeRow(weatherSets, index))}>Remove</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="gas-chip-editor-header">
        <small>Population sets feed the engineering-grid fatality estimates and individual-risk accumulation.</small>
        <button className="secondary-button" type="button" onClick={() => onChange('population_sets', addRow(populationSets, { name: `Population set ${populationSets.length + 1}`, points: [{ name: 'Point 1', x_m: '', y_m: '', population: '', vulnerability_multiplier: '1.0', indoor_fraction: '0.0' }] }))}>
          Add population set
        </button>
      </div>
      <div className="engineering-table-wrap">
        <table className="engineering-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Points</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {populationSets.map((populationSet, index) => {
              const row = asObject(populationSet as InputValue)
              const points = asArray(row.points)
              return (
                <tr key={`population-${index}`}>
                  <td><input value={stringValue(row.name)} onChange={(event) => onChange('population_sets', updateArrayRow(populationSets, index, 'name', event.target.value))} /></td>
                  <td>{`${points.length} point(s)`}</td>
                  <td><button className="ghost-button" type="button" onClick={() => onChange('population_sets', removeRow(populationSets, index))}>Remove</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {sectionHeader(
        'AI Custom Calculation Workspace',
        'Configure the AI-assisted methodology and controlled local worker draft-code workflow. Deterministic built-in calculations remain authoritative unless a reviewer explicitly approves AI output.',
      )}
      <div className="field-grid">
        <label className="checkbox-field">
          <input type="checkbox" checked={booleanValue(aiSettings.enable_ai_jobs, true)} onChange={(event) => onChange('ai_settings', { ...aiSettings, enable_ai_jobs: event.target.checked })} />
          <span>Enable AI jobs</span>
        </label>
        <label className="checkbox-field">
          <input type="checkbox" checked={booleanValue(aiSettings.reviewer_required, true)} onChange={(event) => onChange('ai_settings', { ...aiSettings, reviewer_required: event.target.checked })} />
          <span>Reviewer approval required</span>
        </label>
        <label className="field">
          <span>Internet mode</span>
          <select value={stringValue(aiSettings.internet_mode, 'disabled')} onChange={(event) => onChange('ai_settings', { ...aiSettings, internet_mode: event.target.value })}>
            {['disabled', 'restricted', 'unrestricted'].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Monte Carlo enabled</span>
          <select value={booleanValue(monteCarloSettings.enabled, true) ? 'true' : 'false'} onChange={(event) => onChange('monte_carlo_settings', { ...monteCarloSettings, enabled: event.target.value === 'true' })}>
            <option value="true">true</option>
            <option value="false">false</option>
          </select>
        </label>
        <label className="field">
          <span>Iterations</span>
          <input type="number" value={stringValue(monteCarloSettings.iterations)} onChange={(event) => onChange('monte_carlo_settings', { ...monteCarloSettings, iterations: event.target.value })} />
        </label>
        <label className="field">
          <span>Random seed</span>
          <input type="number" value={stringValue(monteCarloSettings.seed)} onChange={(event) => onChange('monte_carlo_settings', { ...monteCarloSettings, seed: event.target.value })} />
        </label>
        <label className="field field-span-2">
          <span>AI notes</span>
          <textarea rows={3} value={stringValue(aiSettings.notes)} onChange={(event) => onChange('ai_settings', { ...aiSettings, notes: event.target.value })} />
        </label>
      </div>
      <InfoBanner tone="warning">
        AI-generated methodology, retrieval, and custom Python jobs remain draft engineering aids until a reviewer approves them. This module must not silently replace the deterministic built-in result path.
      </InfoBanner>

      {sectionHeader(
        'Validation Issues',
        'These checks help catch missing scope or methodology data before the case is run through the deterministic QRA engine.',
      )}
      <div className="summary-card-grid">
        <div className="summary-highlight-card">
          <span>Materials</span>
          <strong>{materials.length}</strong>
          <small>Hazard definitions available to scenarios.</small>
        </div>
        <div className="summary-highlight-card">
          <span>Systems</span>
          <strong>{systems.length}</strong>
          <small>Process or segment boundaries in scope.</small>
        </div>
        <div className="summary-highlight-card">
          <span>Parts-count rows</span>
          <strong>{partsCountRows.length}</strong>
          <small>Rows contributing to the frequency basis.</small>
        </div>
        <div className="summary-highlight-card">
          <span>Scenarios</span>
          <strong>{scenarioDefinitions.length}</strong>
          <small>Event-tree branches taken through consequence and risk.</small>
        </div>
      </div>
      {validationIssues.length ? (
        <div className="list-stack">
          {validationIssues.map((issue, index) => (
            <div key={`qra-validation-${index}`} className="list-row">
              <div>
                <strong>Validation issue {index + 1}</strong>
                <span>{issue}</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <InfoBanner>Key v1 QRA sections are populated and ready to save into the case snapshot.</InfoBanner>
      )}

      {sectionHeader(
        'Assumptions and Limitations',
        'Make the major engineering assumptions visible in the saved input snapshot so the reviewer can trace them into the final report.',
      )}
      <div className="gas-chip-editor-header">
        <small>These notes are exported with the case and repeated in the QRA result workspace.</small>
        <button className="secondary-button" type="button" onClick={() => onChange('notes_and_assumptions', [...notes, `Assumption ${notes.length + 1}`])}>
          Add assumption
        </button>
      </div>
      <div className="list-stack">
        {notes.map((note, index) => (
          <div key={`note-${index}`} className="list-row">
            <div className="stack" style={{ width: '100%' }}>
              <strong>{`Assumption ${index + 1}`}</strong>
              <textarea
                rows={2}
                value={stringValue(note)}
                onChange={(event) => {
                  const nextNotes = notes.map((entry, noteIndex) => (noteIndex === index ? event.target.value : entry))
                  onChange('notes_and_assumptions', nextNotes)
                }}
              />
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('notes_and_assumptions', notes.filter((_, noteIndex) => noteIndex !== index))}>
              Remove
            </button>
          </div>
        ))}
      </div>
      <InfoBanner tone="warning">
        This QRA module is a deterministic, auditable, preliminary engineering risk workflow. It is suitable for screening and traceable comparative assessment, not as a substitute for validated CFD, jurisdiction-specific final QRA software, or reviewer-approved final design documentation.
      </InfoBanner>
      {caseId ? (
        <InfoBanner>
          Project-scoped QRA system, material, inventory, parts-count, reference, AI job, and reporting APIs are available once the case is saved. This editor remains the frozen case-input path used by the deterministic module runner.
        </InfoBanner>
      ) : null}
    </div>
  )
}

export function QRASavedInputs({ values }: { values: Record<string, InputValue> }) {
  const projectSetup = asObject(values.project_setup)
  const methodology = asObject(values.methodology)
  const materials = asArray(values.materials)
    .map((entry) => asObject(entry))
    .filter((entry): entry is Record<string, InputValue> => Boolean(entry))
  const systems = asArray(values.systems)
    .map((entry) => asObject(entry))
    .filter((entry): entry is Record<string, InputValue> => Boolean(entry))
  const partsCountRows = asArray(values.parts_count_rows)
    .map((entry) => asObject(entry))
    .filter((entry): entry is Record<string, InputValue> => Boolean(entry))
  const scenarios = asArray(values.scenario_definitions)
    .map((entry) => asObject(entry))
    .filter((entry): entry is Record<string, InputValue> => Boolean(entry))
  const references = asArray(values.selected_references)
  const notes = asArray(values.notes_and_assumptions)

  return (
    <div className="stack">
      <div className="summary-card-grid">
        <div className="summary-highlight-card">
          <span>Facility</span>
          <strong>{stringValue(projectSetup.facility_name, 'Not recorded')}</strong>
          <small>{stringValue(projectSetup.facility_type, 'No facility type')}</small>
        </div>
        <div className="summary-highlight-card">
          <span>QRA level</span>
          <strong>{stringValue(projectSetup.qra_level, 'Not recorded')}</strong>
          <small>{stringValue(methodology.selected_standard, 'No methodology')}</small>
        </div>
        <div className="summary-highlight-card">
          <span>Authoritative mode</span>
          <strong>{stringValue(methodology.authoritative_result_mode, 'Not recorded')}</strong>
          <small>Deterministic built-in mode remains governing in v1.</small>
        </div>
      </div>
      <div className="field-grid">
        <div className="readout-card">
          <span>Materials</span>
          <strong>{materials.length}</strong>
        </div>
        <div className="readout-card">
          <span>Systems</span>
          <strong>{systems.length}</strong>
        </div>
        <div className="readout-card">
          <span>Parts-count rows</span>
          <strong>{partsCountRows.length}</strong>
        </div>
        <div className="readout-card">
          <span>Scenarios</span>
          <strong>{scenarios.length}</strong>
        </div>
      </div>
      <SummaryTable title="Systems" rows={systems} columns={['system_name', 'pid_number', 'fluid', 'phase', 'segment_kind', 'selected_basis']} />
      <SummaryTable title="Parts-count rows" rows={partsCountRows} columns={['system_name', 'tag_number', 'user_equipment_label', 'canonical_equipment_type', 'count', 'nominal_diameter_mm', 'source_basis']} />
      {references.length ? (
        <div className="chip-row">
          {references.map((reference) => (
            <span key={String(reference)} className="chip">
              {stringValue(reference)}
            </span>
          ))}
        </div>
      ) : null}
      {notes.length ? (
        <div className="list-stack">
          {notes.map((note, index) => (
            <div key={`saved-qra-note-${index}`} className="list-row">
              <div>
                <strong>{`Assumption ${index + 1}`}</strong>
                <span>{stringValue(note)}</span>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
