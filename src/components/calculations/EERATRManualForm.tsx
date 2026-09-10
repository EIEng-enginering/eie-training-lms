import { useMemo } from 'react'

import type { InputValue, ModuleDetail } from './types'
import { InfoBanner } from './ui'

type Props = {
  schema: ModuleDetail['inputSchema']
  values: Record<string, InputValue>
  onChange: (name: string, value: InputValue) => void
  caseId?: string
}

function asObject(value: InputValue | undefined, fallback: Record<string, InputValue> = {}) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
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

function numberValue(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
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

function removeArrayRow(rows: InputValue[], index: number) {
  return rows.filter((_, rowIndex) => rowIndex !== index)
}

function pushRow(rows: InputValue[], template: Record<string, InputValue>) {
  return [...rows, template]
}

function questionLabel(row: Record<string, InputValue>) {
  const id = stringValue(row.question_id)
  const text = stringValue(row.question_text)
  return `${id} ${text}`.trim()
}

function groupBySection(rows: Record<string, InputValue>[]) {
  const groups = new Map<string, Record<string, InputValue>[]>()
  for (const row of rows) {
    const section = stringValue(row.section, 'Questionnaire')
    const current = groups.get(section) ?? []
    current.push(row)
    groups.set(section, current)
  }
  return Array.from(groups.entries())
}

export function EERATRManualForm({ schema, values, onChange }: Props) {
  const defaults = useMemo(
    () => ({
      projectSetup: asObject(readDefault(schema, 'project_setup') as InputValue | undefined),
      questionnaire: asObject(readDefault(schema, 'questionnaire') as InputValue | undefined),
      areas: asArray(readDefault(schema, 'areas') as InputValue | undefined),
      routeNodes: asArray(readDefault(schema, 'route_nodes') as InputValue | undefined),
      routeEdges: asArray(readDefault(schema, 'route_edges') as InputValue | undefined),
      occupancyGroups: asArray(readDefault(schema, 'occupancy_groups') as InputValue | undefined),
      scenarios: asArray(readDefault(schema, 'scenarios') as InputValue | undefined),
      consequenceDatasets: asArray(readDefault(schema, 'consequence_datasets') as InputValue | undefined),
      criteriaRegistry: asArray(readDefault(schema, 'criteria_registry') as InputValue | undefined),
      selectedReferences: asArray(readDefault(schema, 'selected_references') as InputValue | undefined),
      notes: asArray(readDefault(schema, 'notes_and_assumptions') as InputValue | undefined),
    }),
    [schema],
  )

  const projectSetup = asObject(values.project_setup, defaults.projectSetup)
  const questionnaire = asObject(values.questionnaire, defaults.questionnaire)
  const questionnaireAnswers = (asArray(questionnaire.answers, asArray(defaults.questionnaire.answers))
    .map((entry) => asObject(entry))
    .filter((entry): entry is Record<string, InputValue> => Boolean(entry)))
  const areas = asArray(values.areas).length ? asArray(values.areas) : defaults.areas
  const routeNodes = asArray(values.route_nodes).length ? asArray(values.route_nodes) : defaults.routeNodes
  const routeEdges = asArray(values.route_edges).length ? asArray(values.route_edges) : defaults.routeEdges
  const occupancyGroups = asArray(values.occupancy_groups).length ? asArray(values.occupancy_groups) : defaults.occupancyGroups
  const scenarios = asArray(values.scenarios).length ? asArray(values.scenarios) : defaults.scenarios
  const consequenceDatasets = asArray(values.consequence_datasets).length
    ? asArray(values.consequence_datasets)
    : defaults.consequenceDatasets
  const criteriaRegistry = asArray(values.criteria_registry).length ? asArray(values.criteria_registry) : defaults.criteriaRegistry
  const selectedReferences = asArray(values.selected_references).length ? asArray(values.selected_references) : defaults.selectedReferences
  const notes = asArray(values.notes_and_assumptions).length ? asArray(values.notes_and_assumptions) : defaults.notes

  const validationIssues: string[] = []
  if (questionnaireAnswers.length !== 50) {
    validationIssues.push('The controlled questionnaire should contain 50 questions in this release.')
  }
  if (!areas.length) {
    validationIssues.push('At least one area should be configured before running the screening workflow.')
  }
  if (!routeNodes.length || !routeEdges.length) {
    validationIssues.push('Add route nodes and route edges so connectivity checks can run.')
  }
  if (!scenarios.length) {
    validationIssues.push('At least one scenario should be configured for screening.')
  }

  const groupedQuestions = groupBySection(questionnaireAnswers)

  function updateQuestion(index: number, selectedOptionIds: string[]) {
    const nextAnswers = questionnaireAnswers.map((question, questionIndex) => {
      if (questionIndex !== index) {
        return question
      }
      return {
        ...question,
        selected_option_ids: selectedOptionIds,
        valid: selectedOptionIds.length > 0,
        default_used: false,
      }
    })
    onChange('questionnaire', { ...questionnaire, answers: nextAnswers })
  }

  return (
    <div className="stack">
      {validationIssues.length ? (
        <InfoBanner tone="warning">
          <strong>Milestone 1 pre-run checks</strong>
          <ul>
            {validationIssues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </InfoBanner>
      ) : null}

      {sectionHeader(
        'Project Setup',
        'Define the safety-case context, facility identity, and report-control metadata for the EERA TR run.',
      )}
      <div className="field-grid">
        <label className="field">
          <span>Project ID</span>
          <input
            value={stringValue(projectSetup.project_id)}
            onChange={(event) => onChange('project_setup', { ...projectSetup, project_id: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Project name</span>
          <input
            value={stringValue(projectSetup.project_name)}
            onChange={(event) => onChange('project_setup', { ...projectSetup, project_name: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Facility name</span>
          <input
            value={stringValue(projectSetup.facility_name)}
            onChange={(event) => onChange('project_setup', { ...projectSetup, facility_name: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Facility type</span>
          <select
            value={stringValue(projectSetup.facility_type)}
            onChange={(event) => onChange('project_setup', { ...projectSetup, facility_type: event.target.value })}
          >
            {['offshore_fixed', 'offshore_floating', 'fpso', 'normally_unattended_installation'].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Jurisdiction</span>
          <input
            value={stringValue(projectSetup.jurisdiction)}
            onChange={(event) => onChange('project_setup', { ...projectSetup, jurisdiction: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Lifecycle stage</span>
          <select
            value={stringValue(projectSetup.lifecycle_stage)}
            onChange={(event) => onChange('project_setup', { ...projectSetup, lifecycle_stage: event.target.value })}
          >
            {['concept', 'detailed_design', 'operations'].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Prepared by</span>
          <input
            value={stringValue(projectSetup.prepared_by)}
            onChange={(event) => onChange('project_setup', { ...projectSetup, prepared_by: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Checked by</span>
          <input
            value={stringValue(projectSetup.checked_by)}
            onChange={(event) => onChange('project_setup', { ...projectSetup, checked_by: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Approved by</span>
          <input
            value={stringValue(projectSetup.approved_by)}
            onChange={(event) => onChange('project_setup', { ...projectSetup, approved_by: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Report intent</span>
          <select
            value={stringValue(projectSetup.report_intent, 'draft')}
            onChange={(event) => onChange('project_setup', { ...projectSetup, report_intent: event.target.value })}
          >
            {['draft', 'checked', 'final', 'issued'].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="field field-span-2">
          <span>Study reference</span>
          <input
            value={stringValue(projectSetup.study_reference)}
            onChange={(event) => onChange('project_setup', { ...projectSetup, study_reference: event.target.value })}
          />
        </label>
      </div>

      {sectionHeader(
        'Questionnaire',
        'The 50-question methodology register governs the release. Defaults may be shown here, but the run still records whether defaulting was required.',
      )}
      {groupedQuestions.map(([section, questions]) => (
        <div key={section} className="stack">
          <h4>{section}</h4>
          {questions.map((question) => {
            const questionIndex = questionnaireAnswers.findIndex((item) => stringValue(item.question_id) === stringValue(question.question_id))
            const selected = asArray(question.selected_option_ids).map((entry) => stringValue(entry))
            const options = asArray(question.options)
            return (
              <div key={stringValue(question.question_id)} className="field">
                <span>{questionLabel(question)}</span>
                {stringValue(question.selection_mode) === 'single' ? (
                  <select
                    value={selected[0] ?? ''}
                    onChange={(event) => updateQuestion(questionIndex, event.target.value ? [event.target.value] : [])}
                  >
                    <option value="">Select an option</option>
                    {options.map((option) => {
                      const optionObject = asObject(option)
                      return (
                        <option key={stringValue(optionObject?.option_id)} value={stringValue(optionObject?.option_id)}>
                          {stringValue(optionObject?.label)}
                        </option>
                      )
                    })}
                  </select>
                ) : (
                  <div className="chip-row">
                    {options.map((option) => {
                      const optionObject = asObject(option)
                      const optionId = stringValue(optionObject?.option_id)
                      const checked = selected.includes(optionId)
                      return (
                        <label key={optionId} className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(event) => {
                              const next = event.target.checked
                                ? [...selected, optionId]
                                : selected.filter((entry) => entry !== optionId)
                              updateQuestion(questionIndex, next)
                            }}
                          />
                          <span>{stringValue(optionObject?.label)}</span>
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ))}

      {sectionHeader('Facility / Areas', 'Define process, TR, muster, and embarkation areas with their connected route nodes.')}
      {areas.map((entry, index) => {
        const row = asObject(entry)
        if (!row) {
          return null
        }
        return (
          <div key={`area-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field">
                <span>Area ID</span>
                <input value={stringValue(row.area_id)} onChange={(event) => onChange('areas', updateArrayRow(areas, index, 'area_id', event.target.value))} />
              </label>
              <label className="field">
                <span>Name</span>
                <input value={stringValue(row.name)} onChange={(event) => onChange('areas', updateArrayRow(areas, index, 'name', event.target.value))} />
              </label>
              <label className="field">
                <span>Deck</span>
                <input value={stringValue(row.deck)} onChange={(event) => onChange('areas', updateArrayRow(areas, index, 'deck', event.target.value))} />
              </label>
              <label className="field">
                <span>Area type</span>
                <select value={stringValue(row.area_type)} onChange={(event) => onChange('areas', updateArrayRow(areas, index, 'area_type', event.target.value))}>
                  {['process', 'utility', 'accommodation', 'tr', 'muster', 'embarkation', 'helideck'].map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Capacity persons</span>
                <input
                  type="number"
                  value={numberValue(row.capacity_persons)}
                  onChange={(event) => onChange('areas', updateArrayRow(areas, index, 'capacity_persons', Number(event.target.value)))}
                />
              </label>
              <label className="field">
                <span>Normally occupied</span>
                <input
                  type="checkbox"
                  checked={booleanValue(row.normally_occupied, true)}
                  onChange={(event) => onChange('areas', updateArrayRow(areas, index, 'normally_occupied', event.target.checked))}
                />
              </label>
              <label className="field field-span-2">
                <span>Connected route nodes (comma separated)</span>
                <input
                  value={asArray(row.connected_route_nodes).map((item) => stringValue(item)).join(', ')}
                  onChange={(event) =>
                    onChange(
                      'areas',
                      updateArrayRow(
                        areas,
                        index,
                        'connected_route_nodes',
                        event.target.value
                          .split(',')
                          .map((item) => item.trim())
                          .filter(Boolean),
                      ),
                    )
                  }
                />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('areas', removeArrayRow(areas, index))}>
              Remove area
            </button>
          </div>
        )
      })}
      <button
        className="secondary-button"
        type="button"
        onClick={() =>
          onChange(
            'areas',
            pushRow(areas, {
              area_id: `AREA-${areas.length + 1}`,
              name: 'New area',
              deck: '',
              area_type: 'process',
              capacity_persons: 0,
              normally_occupied: true,
              connected_route_nodes: [],
            }),
          )
        }
      >
        Add area
      </button>

      {sectionHeader('Route Graph', 'Define route nodes and route edges for the Milestone 1 connectivity checks.')}
      {routeNodes.map((entry, index) => {
        const row = asObject(entry)
        if (!row) {
          return null
        }
        return (
          <div key={`node-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field">
                <span>Node ID</span>
                <input value={stringValue(row.node_id)} onChange={(event) => onChange('route_nodes', updateArrayRow(routeNodes, index, 'node_id', event.target.value))} />
              </label>
              <label className="field">
                <span>Name</span>
                <input value={stringValue(row.name)} onChange={(event) => onChange('route_nodes', updateArrayRow(routeNodes, index, 'name', event.target.value))} />
              </label>
              <label className="field">
                <span>Area ID</span>
                <input value={stringValue(row.area_id)} onChange={(event) => onChange('route_nodes', updateArrayRow(routeNodes, index, 'area_id', event.target.value))} />
              </label>
              <label className="field">
                <span>Node type</span>
                <select value={stringValue(row.node_type)} onChange={(event) => onChange('route_nodes', updateArrayRow(routeNodes, index, 'node_type', event.target.value))}>
                  {['workplace', 'corridor', 'stair', 'ladder', 'door', 'muster', 'tr', 'embarkation', 'helideck', 'evacuation_endpoint'].map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Capacity persons</span>
                <input
                  type="number"
                  value={numberValue(row.capacity_persons)}
                  onChange={(event) => onChange('route_nodes', updateArrayRow(routeNodes, index, 'capacity_persons', Number(event.target.value)))}
                />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('route_nodes', removeArrayRow(routeNodes, index))}>
              Remove route node
            </button>
          </div>
        )
      })}
      <button
        className="secondary-button"
        type="button"
        onClick={() =>
          onChange(
            'route_nodes',
            pushRow(routeNodes, { node_id: `NODE-${routeNodes.length + 1}`, name: 'New node', area_id: '', node_type: 'corridor', capacity_persons: 0 }),
          )
        }
      >
        Add route node
      </button>

      {routeEdges.map((entry, index) => {
        const row = asObject(entry)
        if (!row) {
          return null
        }
        return (
          <div key={`edge-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field">
                <span>Edge ID</span>
                <input value={stringValue(row.edge_id)} onChange={(event) => onChange('route_edges', updateArrayRow(routeEdges, index, 'edge_id', event.target.value))} />
              </label>
              <label className="field">
                <span>From node</span>
                <input value={stringValue(row.from_node)} onChange={(event) => onChange('route_edges', updateArrayRow(routeEdges, index, 'from_node', event.target.value))} />
              </label>
              <label className="field">
                <span>To node</span>
                <input value={stringValue(row.to_node)} onChange={(event) => onChange('route_edges', updateArrayRow(routeEdges, index, 'to_node', event.target.value))} />
              </label>
              <label className="field">
                <span>Length m</span>
                <input
                  type="number"
                  value={numberValue(row.length_m)}
                  onChange={(event) => onChange('route_edges', updateArrayRow(routeEdges, index, 'length_m', Number(event.target.value)))}
                />
              </label>
              <label className="field">
                <span>Width m</span>
                <input
                  type="number"
                  value={numberValue(row.width_m)}
                  onChange={(event) => onChange('route_edges', updateArrayRow(routeEdges, index, 'width_m', Number(event.target.value)))}
                />
              </label>
              <label className="field">
                <span>Route type</span>
                <select value={stringValue(row.route_type)} onChange={(event) => onChange('route_edges', updateArrayRow(routeEdges, index, 'route_type', event.target.value))}>
                  {['flat', 'stair', 'ladder', 'door', 'corridor', 'external'].map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Capacity persons/min</span>
                <input
                  type="number"
                  value={numberValue(row.capacity_persons_per_min)}
                  onChange={(event) =>
                    onChange('route_edges', updateArrayRow(routeEdges, index, 'capacity_persons_per_min', Number(event.target.value)))
                  }
                />
              </label>
              <label className="field">
                <span>Normally available</span>
                <input
                  type="checkbox"
                  checked={booleanValue(row.normally_available, true)}
                  onChange={(event) => onChange('route_edges', updateArrayRow(routeEdges, index, 'normally_available', event.target.checked))}
                />
              </label>
              <label className="field field-span-2">
                <span>Impairment targets (comma separated)</span>
                <input
                  value={asArray(row.impairment_targets).map((item) => stringValue(item)).join(', ')}
                  onChange={(event) =>
                    onChange(
                      'route_edges',
                      updateArrayRow(
                        routeEdges,
                        index,
                        'impairment_targets',
                        event.target.value
                          .split(',')
                          .map((item) => item.trim())
                          .filter(Boolean),
                      ),
                    )
                  }
                />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('route_edges', removeArrayRow(routeEdges, index))}>
              Remove route edge
            </button>
          </div>
        )
      })}
      <button
        className="secondary-button"
        type="button"
        onClick={() =>
          onChange(
            'route_edges',
            pushRow(routeEdges, {
              edge_id: `EDGE-${routeEdges.length + 1}`,
              from_node: '',
              to_node: '',
              length_m: 0,
              width_m: 0,
              route_type: 'corridor',
              capacity_persons_per_min: 0,
              normally_available: true,
              impairment_targets: [],
            }),
          )
        }
      >
        Add route edge
      </button>

      {sectionHeader('Occupancy', 'Define groups, start areas, operating modes, and mobility basis for the configured POB.')}
      {occupancyGroups.map((entry, index) => {
        const row = asObject(entry)
        if (!row) {
          return null
        }
        return (
          <div key={`occ-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field">
                <span>Group ID</span>
                <input value={stringValue(row.group_id)} onChange={(event) => onChange('occupancy_groups', updateArrayRow(occupancyGroups, index, 'group_id', event.target.value))} />
              </label>
              <label className="field">
                <span>Name</span>
                <input value={stringValue(row.name)} onChange={(event) => onChange('occupancy_groups', updateArrayRow(occupancyGroups, index, 'name', event.target.value))} />
              </label>
              <label className="field">
                <span>Count</span>
                <input
                  type="number"
                  value={numberValue(row.count)}
                  onChange={(event) => onChange('occupancy_groups', updateArrayRow(occupancyGroups, index, 'count', Number(event.target.value)))}
                />
              </label>
              <label className="field">
                <span>Start area ID</span>
                <input value={stringValue(row.start_area_id)} onChange={(event) => onChange('occupancy_groups', updateArrayRow(occupancyGroups, index, 'start_area_id', event.target.value))} />
              </label>
              <label className="field">
                <span>Operating mode</span>
                <input value={stringValue(row.operating_mode)} onChange={(event) => onChange('occupancy_groups', updateArrayRow(occupancyGroups, index, 'operating_mode', event.target.value))} />
              </label>
              <label className="field">
                <span>Mobility class</span>
                <select value={stringValue(row.mobility_class)} onChange={(event) => onChange('occupancy_groups', updateArrayRow(occupancyGroups, index, 'mobility_class', event.target.value))}>
                  {['normal', 'injured', 'mobility_limited', 'assisted'].map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Response delay profile ID</span>
                <input
                  value={stringValue(row.response_delay_profile_id)}
                  onChange={(event) => onChange('occupancy_groups', updateArrayRow(occupancyGroups, index, 'response_delay_profile_id', event.target.value))}
                />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('occupancy_groups', removeArrayRow(occupancyGroups, index))}>
              Remove occupancy group
            </button>
          </div>
        )
      })}
      <button
        className="secondary-button"
        type="button"
        onClick={() =>
          onChange(
            'occupancy_groups',
            pushRow(occupancyGroups, {
              group_id: `OCC-${occupancyGroups.length + 1}`,
              name: 'New occupancy group',
              count: 0,
              start_area_id: '',
              operating_mode: 'normal_operations',
              mobility_class: 'normal',
              response_delay_profile_id: 'DELAY',
            }),
          )
        }
      >
        Add occupancy group
      </button>

      {sectionHeader('Scenario Register', 'Capture screened-in / screened-out scenarios, affected targets, and the linked consequence basis.')}
      {scenarios.map((entry, index) => {
        const row = asObject(entry)
        if (!row) {
          return null
        }
        return (
          <div key={`scenario-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field">
                <span>Scenario ID</span>
                <input value={stringValue(row.scenario_id)} onChange={(event) => onChange('scenarios', updateArrayRow(scenarios, index, 'scenario_id', event.target.value))} />
              </label>
              <label className="field field-span-2">
                <span>Title</span>
                <input value={stringValue(row.title)} onChange={(event) => onChange('scenarios', updateArrayRow(scenarios, index, 'title', event.target.value))} />
              </label>
              <label className="field">
                <span>Hazard type</span>
                <input value={stringValue(row.hazard_type)} onChange={(event) => onChange('scenarios', updateArrayRow(scenarios, index, 'hazard_type', event.target.value))} />
              </label>
              <label className="field">
                <span>Initiating event</span>
                <input value={stringValue(row.initiating_event)} onChange={(event) => onChange('scenarios', updateArrayRow(scenarios, index, 'initiating_event', event.target.value))} />
              </label>
              <label className="field">
                <span>Location area ID</span>
                <input value={stringValue(row.location_area_id)} onChange={(event) => onChange('scenarios', updateArrayRow(scenarios, index, 'location_area_id', event.target.value))} />
              </label>
              <label className="field">
                <span>Severity class</span>
                <select value={stringValue(row.severity_class)} onChange={(event) => onChange('scenarios', updateArrayRow(scenarios, index, 'severity_class', event.target.value))}>
                  {['representative', 'worst_credible', 'design_basis'].map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Screened in</span>
                <input
                  type="checkbox"
                  checked={booleanValue(row.screened_in, true)}
                  onChange={(event) => onChange('scenarios', updateArrayRow(scenarios, index, 'screened_in', event.target.checked))}
                />
              </label>
              <label className="field">
                <span>Frequency band</span>
                <input value={stringValue(row.frequency_band)} onChange={(event) => onChange('scenarios', updateArrayRow(scenarios, index, 'frequency_band', event.target.value))} />
              </label>
              <label className="field field-span-2">
                <span>Linked consequence dataset IDs (comma separated)</span>
                <input
                  value={asArray(row.consequence_dataset_ids).map((item) => stringValue(item)).join(', ')}
                  onChange={(event) =>
                    onChange(
                      'scenarios',
                      updateArrayRow(
                        scenarios,
                        index,
                        'consequence_dataset_ids',
                        event.target.value
                          .split(',')
                          .map((item) => item.trim())
                          .filter(Boolean),
                      ),
                    )
                  }
                />
              </label>
              <label className="field field-span-2">
                <span>Affected targets (comma separated)</span>
                <input
                  value={asArray(row.affected_targets).map((item) => stringValue(item)).join(', ')}
                  onChange={(event) =>
                    onChange(
                      'scenarios',
                      updateArrayRow(
                        scenarios,
                        index,
                        'affected_targets',
                        event.target.value
                          .split(',')
                          .map((item) => item.trim())
                          .filter(Boolean),
                      ),
                    )
                  }
                />
              </label>
              <label className="field field-span-2">
                <span>Screening reason</span>
                <textarea value={stringValue(row.screening_reason)} onChange={(event) => onChange('scenarios', updateArrayRow(scenarios, index, 'screening_reason', event.target.value))} />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('scenarios', removeArrayRow(scenarios, index))}>
              Remove scenario
            </button>
          </div>
        )
      })}
      <button
        className="secondary-button"
        type="button"
        onClick={() =>
          onChange(
            'scenarios',
            pushRow(scenarios, {
              scenario_id: `SCN-${scenarios.length + 1}`,
              title: 'New scenario',
              hazard_type: '',
              initiating_event: '',
              location_area_id: '',
              operating_mode: 'normal_operations',
              severity_class: 'representative',
              screened_in: true,
              frequency_band: '',
              consequence_dataset_ids: [],
              affected_targets: [],
              credited_barriers: [],
              degraded_barrier_cases: [],
              common_cause_group: '',
              screening_reason: '',
            }),
          )
        }
      >
        Add scenario
      </button>

      {sectionHeader('Consequence Datasets', 'Register imported, manual, or simplified consequence basis records and their source references.')}
      {consequenceDatasets.map((entry, index) => {
        const row = asObject(entry)
        if (!row) {
          return null
        }
        return (
          <div key={`cons-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field">
                <span>Dataset ID</span>
                <input value={stringValue(row.dataset_id)} onChange={(event) => onChange('consequence_datasets', updateArrayRow(consequenceDatasets, index, 'dataset_id', event.target.value))} />
              </label>
              <label className="field">
                <span>Scenario ID</span>
                <input value={stringValue(row.scenario_id)} onChange={(event) => onChange('consequence_datasets', updateArrayRow(consequenceDatasets, index, 'scenario_id', event.target.value))} />
              </label>
              <label className="field">
                <span>Source type</span>
                <select value={stringValue(row.source_type)} onChange={(event) => onChange('consequence_datasets', updateArrayRow(consequenceDatasets, index, 'source_type', event.target.value))}>
                  {['imported', 'manual', 'simplified_internal'].map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Model tool</span>
                <input value={stringValue(row.model_tool)} onChange={(event) => onChange('consequence_datasets', updateArrayRow(consequenceDatasets, index, 'model_tool', event.target.value))} />
              </label>
              <label className="field">
                <span>Model version</span>
                <input value={stringValue(row.model_version)} onChange={(event) => onChange('consequence_datasets', updateArrayRow(consequenceDatasets, index, 'model_version', event.target.value))} />
              </label>
              <label className="field field-span-2">
                <span>Source reference</span>
                <input value={stringValue(row.source_ref)} onChange={(event) => onChange('consequence_datasets', updateArrayRow(consequenceDatasets, index, 'source_ref', event.target.value))} />
              </label>
              <label className="field field-span-2">
                <span>Assumptions (comma separated)</span>
                <input
                  value={asArray(row.assumptions).map((item) => stringValue(item)).join(', ')}
                  onChange={(event) =>
                    onChange(
                      'consequence_datasets',
                      updateArrayRow(
                        consequenceDatasets,
                        index,
                        'assumptions',
                        event.target.value
                          .split(',')
                          .map((item) => item.trim())
                          .filter(Boolean),
                      ),
                    )
                  }
                />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('consequence_datasets', removeArrayRow(consequenceDatasets, index))}>
              Remove consequence dataset
            </button>
          </div>
        )
      })}
      <button
        className="secondary-button"
        type="button"
        onClick={() =>
          onChange(
            'consequence_datasets',
            pushRow(consequenceDatasets, {
              dataset_id: `CONS-${consequenceDatasets.length + 1}`,
              scenario_id: '',
              source_type: 'manual',
              model_tool: '',
              model_version: '',
              source_ref: '',
              assumptions: [],
              target_values: [],
            }),
          )
        }
      >
        Add consequence dataset
      </button>

      {sectionHeader('Criteria Registry', 'Store acceptance and survivability criteria in the governed registry instead of hard-coded logic.')}
      {criteriaRegistry.map((entry, index) => {
        const row = asObject(entry)
        if (!row) {
          return null
        }
        return (
          <div key={`criteria-${index}`} className="panel card">
            <div className="field-grid">
              <label className="field">
                <span>Criterion ID</span>
                <input value={stringValue(row.criterion_id)} onChange={(event) => onChange('criteria_registry', updateArrayRow(criteriaRegistry, index, 'criterion_id', event.target.value))} />
              </label>
              <label className="field">
                <span>Target type</span>
                <input value={stringValue(row.target_type)} onChange={(event) => onChange('criteria_registry', updateArrayRow(criteriaRegistry, index, 'target_type', event.target.value))} />
              </label>
              <label className="field">
                <span>Parameter</span>
                <input value={stringValue(row.parameter)} onChange={(event) => onChange('criteria_registry', updateArrayRow(criteriaRegistry, index, 'parameter', event.target.value))} />
              </label>
              <label className="field">
                <span>Limit type</span>
                <input value={stringValue(row.limit_type)} onChange={(event) => onChange('criteria_registry', updateArrayRow(criteriaRegistry, index, 'limit_type', event.target.value))} />
              </label>
              <label className="field">
                <span>Limit value</span>
                <input
                  type="number"
                  value={numberValue(row.limit_value)}
                  onChange={(event) => onChange('criteria_registry', updateArrayRow(criteriaRegistry, index, 'limit_value', Number(event.target.value)))}
                />
              </label>
              <label className="field">
                <span>Unit</span>
                <input value={stringValue(row.unit)} onChange={(event) => onChange('criteria_registry', updateArrayRow(criteriaRegistry, index, 'unit', event.target.value))} />
              </label>
              <label className="field">
                <span>Exposure duration s</span>
                <input
                  type="number"
                  value={numberValue(row.exposure_duration_s)}
                  onChange={(event) => onChange('criteria_registry', updateArrayRow(criteriaRegistry, index, 'exposure_duration_s', Number(event.target.value)))}
                />
              </label>
              <label className="field">
                <span>Source ref</span>
                <input value={stringValue(row.source_ref)} onChange={(event) => onChange('criteria_registry', updateArrayRow(criteriaRegistry, index, 'source_ref', event.target.value))} />
              </label>
              <label className="field">
                <span>Active</span>
                <input
                  type="checkbox"
                  checked={booleanValue(row.active, true)}
                  onChange={(event) => onChange('criteria_registry', updateArrayRow(criteriaRegistry, index, 'active', event.target.checked))}
                />
              </label>
            </div>
            <button className="ghost-button" type="button" onClick={() => onChange('criteria_registry', removeArrayRow(criteriaRegistry, index))}>
              Remove criterion
            </button>
          </div>
        )
      })}

      {sectionHeader('Notes / References', 'Capture selected references and review notes that should appear in the audit trail and reports.')}
      <label className="field">
        <span>Selected references (comma separated)</span>
        <input
          value={selectedReferences.map((item) => stringValue(item)).join(', ')}
          onChange={(event) =>
            onChange(
              'selected_references',
              event.target.value
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean),
            )
          }
        />
      </label>
      <label className="field">
        <span>Notes and assumptions (one per line)</span>
        <textarea
          rows={5}
          value={notes.map((item) => stringValue(item)).join('\n')}
          onChange={(event) =>
            onChange(
              'notes_and_assumptions',
              event.target.value
                .split('\n')
                .map((item) => item.trim())
                .filter(Boolean),
            )
          }
        />
      </label>
    </div>
  )
}

export function EERATRSavedInputs({ values }: { values: Record<string, InputValue> }) {
  const projectSetup = asObject(values.project_setup)
  const questionnaire = asObject(values.questionnaire)
  const answers = asArray(questionnaire.answers)
  const areas = asArray(values.areas)
  const routeNodes = asArray(values.route_nodes)
  const routeEdges = asArray(values.route_edges)
  const occupancyGroups = asArray(values.occupancy_groups)
  const scenarios = asArray(values.scenarios)
  const consequenceDatasets = asArray(values.consequence_datasets)
  const criteriaRegistry = asArray(values.criteria_registry)
  const references = asArray(values.selected_references)
  const notes = asArray(values.notes_and_assumptions)

  return (
    <div className="stack">
      <div className="summary-card-grid">
        <div className="summary-highlight-card">
          <span>Facility</span>
          <strong>{stringValue(projectSetup?.facility_name, 'Not recorded')}</strong>
          <small>{stringValue(projectSetup?.facility_type, 'No facility type')}</small>
        </div>
        <div className="summary-highlight-card">
          <span>Questionnaire</span>
          <strong>{answers.length}</strong>
          <small>{stringValue(questionnaire?.questionnaire_version, 'No version')}</small>
        </div>
        <div className="summary-highlight-card">
          <span>Topology</span>
          <strong>{`${areas.length} areas / ${routeNodes.length} nodes / ${routeEdges.length} edges`}</strong>
          <small>Milestone 1 route-graph basis</small>
        </div>
      </div>
      <div className="field-grid">
        <div className="readout-card">
          <span>Occupancy groups</span>
          <strong>{occupancyGroups.length}</strong>
        </div>
        <div className="readout-card">
          <span>Scenarios</span>
          <strong>{scenarios.length}</strong>
        </div>
        <div className="readout-card">
          <span>Consequence datasets</span>
          <strong>{consequenceDatasets.length}</strong>
        </div>
        <div className="readout-card">
          <span>Criteria</span>
          <strong>{criteriaRegistry.length}</strong>
        </div>
      </div>
      {references.length ? (
        <div className="list-stack">
          {references.map((reference, index) => (
            <div key={`reference-${index}`} className="list-row">
              <div>
                <strong>{stringValue(reference)}</strong>
                <span>Selected methodology / source reference</span>
              </div>
            </div>
          ))}
        </div>
      ) : null}
      {notes.length ? (
        <div className="list-stack">
          {notes.map((note, index) => (
            <div key={`note-${index}`} className="list-row">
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
