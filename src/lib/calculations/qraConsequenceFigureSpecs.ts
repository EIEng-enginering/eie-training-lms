type PlainRecord = Record<string, unknown>

function asRecord(value: unknown): PlainRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as PlainRecord) : {}
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function num(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export type TechnicalFigureSpec = {
  id: string
  scenarioId: string
  scenarioName: string
  consequenceMode: string
  figureType: string
  title: string
  purpose: string
  sourceCoordinate: { x_m: number | null; y_m: number | null }
  axes: Array<{ axis: string; label: string; unit: string }>
  exactPlottingData: unknown
  requiredAnnotations: string[]
  limitations: string[]
  doNotInvent: string[]
}

export type IllustrativeImagePrompt = {
  id: string
  scenarioName: string
  consequenceMode: string
  title: string
  prompt: string
  numericalAuthority: 'illustrative-only'
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

function sourceCoordinate(row: PlainRecord) {
  const source = asRecord(row.source_location)
  return { x_m: num(source.x_m), y_m: num(source.y_m) }
}

function figureBase(row: PlainRecord, explicitIdentity?: string): string {
  const parts = [
    // Put the guaranteed per-report scenario identity first so the 80-char
    // slug limit can never truncate uniqueness away when scenario names are long.
    explicitIdentity ?? '',
    String(row.scenario_name ?? 'scenario'),
    row.equipment_label == null ? '' : String(row.equipment_label),
    row.hole_size_class == null ? '' : String(row.hole_size_class),
    row.frequency_record_id == null ? '' : String(row.frequency_record_id),
  ].filter((value) => value.trim())
  return slug(parts.join('-')) || 'scenario'
}

function legacyDetailWarning(detail: PlainRecord): string[] {
  if (Object.keys(detail).length) return []
  return [
    'This stored run predates detailed AI-report retention for this consequence mode. Re-run the QRA after installing the AI-report patch to retain full deterministic engine detail.',
  ]
}

function jetFireFigures(row: PlainRecord, modeResult: PlainRecord, explicitIdentity?: string): { technical: TechnicalFigureSpec[]; image: IllustrativeImagePrompt[] } {
  const scenarioName = String(row.scenario_name ?? 'Unnamed scenario')
  const detail = asRecord(modeResult.ai_report_detail)
  const visualisation = asRecord(detail.visualisation)
  const flameResults = asRecord(detail.flame_results)
  const flameGeometry = asRecord(visualisation.flame_geometry)
  const flameLength = num(flameResults.flame_length_m ?? flameGeometry.flame_length_m)
  const flameAxis = num(flameResults.flame_axis_deg ?? flameGeometry.flame_axis_deg)
  const maxRadiation = num(modeResult.max_selected_radiation_kw_m2)
  const radius = num(modeResult.radius_m)
  const base = figureBase(row, explicitIdentity)

  return {
    technical: [
      {
        id: `${base}-jet-fire-plan-radiation`,
        scenarioId: explicitIdentity ?? base,
        scenarioName,
        consequenceMode: 'jet_fire',
        figureType: 'technical_contour_map',
        title: `${scenarioName} — Jet Fire Thermal Radiation`,
        purpose: 'Reproduce the stored deterministic jet-fire plan-view radiation/threshold result without inventing geometry.',
        sourceCoordinate: sourceCoordinate(row),
        axes: [
          { axis: 'x', label: 'Local X', unit: 'm' },
          { axis: 'y', label: 'Local Y', unit: 'm' },
        ],
        exactPlottingData: {
          dataReferences: [
            'deterministicDetail.visualisation.plan_view',
            'deterministicDetail.visualisation.plan_slices',
            'deterministicDetail.visualisation.contour_summary',
            'deterministicDetail.visualisation.display_thresholds',
            'deterministicDetail.visualisation.flame_geometry',
            'deterministicDetail.threshold_results',
          ],
          headlineRadius_m: radius,
          headlineMaximumRadiation_kW_m2: maxRadiation,
        },
        requiredAnnotations: [
          'Release/source point.',
          flameLength !== null ? `Calculated flame length = ${flameLength} m.` : 'Calculated flame length if retained in the stored run.',
          flameAxis !== null ? `Calculated flame axis/orientation = ${flameAxis} degrees.` : 'Flame orientation if retained in the stored run.',
          'Every thermal-radiation threshold present in the stored result.',
          'Model/version and screening/engineering model status.',
        ],
        limitations: legacyDetailWarning(detail),
        doNotInvent: [
          'Do not create contour shapes that are absent from stored deterministic plotting data.',
          'Do not infer flame length from the consequence radius.',
          'Do not convert the figure into a CFD-style flame field unless CFD data are actually supplied.',
        ],
      },
      {
        id: `${base}-jet-fire-elevation`,
        scenarioId: explicitIdentity ?? base,
        scenarioName,
        consequenceMode: 'jet_fire',
        figureType: 'technical_elevation_plot',
        title: `${scenarioName} — Jet Fire Flame Geometry and Elevation Radiation`,
        purpose: 'Show the stored flame root/tip geometry, release elevation, flame length and elevation-view radiation information.',
        sourceCoordinate: sourceCoordinate(row),
        axes: [
          { axis: 'x', label: 'Down-axis distance', unit: 'm' },
          { axis: 'z', label: 'Elevation', unit: 'm' },
        ],
        exactPlottingData: {
          dataReferences: [
            'deterministicDetail.visualisation.elevation_view',
            'deterministicDetail.visualisation.elevation_slices',
            'deterministicDetail.visualisation.flame_geometry',
            'deterministicDetail.flame_results',
            'deterministicDetail.threshold_results',
          ],
        },
        requiredAnnotations: ['Release elevation.', 'Flame root.', 'Flame tip.', 'Flame length.', 'Thermal-radiation thresholds where data are available.'],
        limitations: legacyDetailWarning(detail),
        doNotInvent: ['Do not invent a flame width or solid-flame geometry when it is not present in the stored engine result.'],
      },
    ],
    image: [
      {
        id: `${base}-jet-fire-illustration`,
        scenarioName,
        consequenceMode: 'jet_fire',
        title: `${scenarioName} — Clean Jet Fire Engineering Illustration`,
        numericalAuthority: 'illustrative-only',
        prompt: [
          'Create a clean professional process-safety engineering schematic of a jet fire for a technical QRA report.',
          `Scenario: ${scenarioName}.`,
          flameLength !== null ? `Label the calculated flame length as ${flameLength} m.` : 'Do not label a flame length unless supplied in the technical data.',
          flameAxis !== null ? `Show the flame axis at the supplied calculated orientation of ${flameAxis} degrees.` : 'Use only the supplied flame orientation data.',
          radius !== null ? `Annotate the reported screening threshold radius of ${radius} m as a numerical callout, not as invented contour geometry.` : '',
          maxRadiation !== null ? `Annotate maximum selected radiation ${maxRadiation} kW/m² where appropriate.` : '',
          'Show the release point, flame root, flame tip, wind arrow only if wind data are supplied, and clearly labelled radiation-zone callouts.',
          'White/light engineering-report background, uncluttered vector-diagram appearance, precise labels, no decorative flames obscuring the engineering geometry.',
          'This is an explanatory illustration only. Do not invent numerical contours, receptor values, CFD fields, equipment geometry, or dimensions not explicitly supplied.',
        ]
          .filter(Boolean)
          .join(' '),
      },
    ],
  }
}

function poolFireFigures(row: PlainRecord, modeResult: PlainRecord, explicitIdentity?: string): { technical: TechnicalFigureSpec[]; image: IllustrativeImagePrompt[] } {
  const scenarioName = String(row.scenario_name ?? 'Unnamed scenario')
  const detail = asRecord(modeResult.ai_report_detail)
  const flame = asRecord(detail.flame)
  const metrics = asRecord(detail.metrics)
  const base = figureBase(row, explicitIdentity)
  const poolArea = num(modeResult.pool_area_m2)
  const poolDiameter = num(modeResult.diameter_used_m ?? asRecord(detail.headline).diameter_used_m)
  const flameLength = num(flame.length_m ?? metrics.flame_length_m)
  const tilt = num(flame.tilt_from_vertical_deg ?? metrics.tilt_from_vertical_deg)

  return {
    technical: [
      {
        id: `${base}-pool-fire-radiation`,
        scenarioId: explicitIdentity ?? base,
        scenarioName,
        consequenceMode: 'pool_fire',
        figureType: 'technical_contour_map',
        title: `${scenarioName} — Pool Fire Thermal Radiation`,
        purpose: 'Plot the stored pool geometry, flame axis and deterministic radiation contour polylines.',
        sourceCoordinate: sourceCoordinate(row),
        axes: [
          { axis: 'x', label: 'Local X', unit: 'm' },
          { axis: 'y', label: 'Local Y', unit: 'm' },
        ],
        exactPlottingData: {
          dataReferences: [
            'deterministicDetail.pool',
            'deterministicDetail.flame',
            'deterministicDetail.contours',
            'deterministicDetail.plot',
            'deterministicDetail.metrics',
            'deterministicDetail.headline',
          ],
        },
        requiredAnnotations: [
          poolArea !== null ? `Pool area = ${poolArea} m².` : 'Pool area where available.',
          poolDiameter !== null ? `Equivalent/used pool diameter = ${poolDiameter} m.` : 'Pool diameter where available.',
          flameLength !== null ? `Calculated flame length = ${flameLength} m.` : 'Calculated flame length where available.',
          tilt !== null ? `Flame tilt from vertical = ${tilt} degrees.` : 'Flame tilt where available.',
          'Confinement mode and bund-overflow status.',
          'All stored radiation contour levels.',
        ],
        limitations: legacyDetailWarning(detail),
        doNotInvent: [
          'Do not replace the stored asymmetric/wind-tilted contour geometry with circles when contour polylines are available.',
          'Do not hide the fixed-depth screening limitation when that pool-formation basis was used.',
        ],
      },
    ],
    image: [
      {
        id: `${base}-pool-fire-illustration`,
        scenarioName,
        consequenceMode: 'pool_fire',
        title: `${scenarioName} — Clean Pool Fire Engineering Illustration`,
        numericalAuthority: 'illustrative-only',
        prompt: [
          'Create a clean technical engineering schematic of a pool fire for a professional QRA consequence report.',
          `Scenario: ${scenarioName}.`,
          poolArea !== null ? `Label calculated pool area ${poolArea} m².` : '',
          poolDiameter !== null ? `Label equivalent/used pool diameter ${poolDiameter} m.` : '',
          flameLength !== null ? `Label calculated flame length ${flameLength} m.` : '',
          tilt !== null ? `Show and label flame tilt from vertical ${tilt} degrees.` : '',
          'Include the pool boundary, flame axis, wind direction only when supplied, and callouts for thermal-radiation zones based only on supplied results.',
          'Use a clean white/light engineering-report background, vector technical-drawing aesthetic, readable dimensions and labels.',
          'Illustrative only: do not invent radiation contour distances, pool geometry, bund dimensions, or CFD flame structure.',
        ]
          .filter(Boolean)
          .join(' '),
      },
    ],
  }
}

function dispersionFigures(row: PlainRecord, modeResult: PlainRecord, explicitIdentity?: string): { technical: TechnicalFigureSpec[]; image: IllustrativeImagePrompt[] } {
  const scenarioName = String(row.scenario_name ?? 'Unnamed scenario')
  const detail = asRecord(modeResult.ai_report_detail)
  const headline = asRecord(detail.headline)
  const spatialData = asRecord(detail.spatial_data)
  const hasSpatialGrid = spatialData.available === true && asArray(spatialData.x_grid_m).length > 1 && asArray(spatialData.y_grid_m).length > 1
  const distance = num(modeResult.radius_m ?? headline.distance_m)
  const width = num(modeResult.cloud_width_m ?? headline.cloud_width_m)
  const height = num(modeResult.cloud_height_m ?? headline.cloud_height_m)
  const endpoint = num(modeResult.endpoint_ppm)
  const base = figureBase(row, explicitIdentity)
  return {
    technical: [
      {
        id: `${base}-dispersion-envelope`,
        scenarioId: explicitIdentity ?? base,
        scenarioName,
        consequenceMode: 'dispersion',
        figureType: hasSpatialGrid ? 'technical_spatial_concentration_map' : 'technical_screening_envelope',
        title: `${scenarioName} — Gas Dispersion Screening Consequence`,
        purpose: 'Plot the exact stored threshold-distance/profile information without presenting screening data as a CFD plume.',
        sourceCoordinate: sourceCoordinate(row),
        axes: [
          { axis: 'x', label: 'Downwind distance', unit: 'm' },
          { axis: 'y', label: 'Crosswind extent / concentration', unit: 'model-dependent' },
        ],
        exactPlottingData: {
          dataReferences: [
            'deterministicDetail.headline',
            'deterministicDetail.inputs',
            'deterministicDetail.outputs',
            'deterministicDetail.threshold_results',
            'deterministicDetail.poi_results',
            'deterministicDetail.profile_results',
            'deterministicDetail.plot_metadata',
            'deterministicDetail.spatial_data',
          ],
          headlineDistance_m: distance,
          endpoint_ppm: endpoint,
        },
        requiredAnnotations: [
          endpoint !== null ? `Selected endpoint = ${endpoint} ppm.` : 'Selected concentration endpoint.',
          distance !== null ? `Calculated selected-endpoint distance = ${distance} m.` : 'Calculated endpoint distance.',
          width !== null ? `Calculated cloud width at selected endpoint = ${width} m.` : 'Cloud width if available.',
          height !== null ? `Calculated cloud height at selected endpoint = ${height} m.` : 'Cloud height if available.',
          'Weather case, wind speed and stability class when retained.',
        ],
        limitations: [
          ...legacyDetailWarning(detail),
          ...(hasSpatialGrid ? ['Spatial concentration grid is a deterministic output of the selected screening model; it is not CFD.'] : []),
        ],
        doNotInvent: [
          'Do not call the stored screening concentration grid CFD.',
          'Do not create a directional footprint if the stored spatial grid is unavailable.',
        ],
      },
    ],
    image: [
      {
        id: `${base}-dispersion-illustration`,
        scenarioName,
        consequenceMode: 'dispersion',
        title: `${scenarioName} — Clean Dispersion Engineering Illustration`,
        numericalAuthority: 'illustrative-only',
        prompt: [
          'Create a clean process-safety engineering schematic explaining a gas dispersion screening result.',
          `Scenario: ${scenarioName}.`,
          distance !== null ? `Label the calculated selected-endpoint distance ${distance} m.` : '',
          width !== null ? `Label cloud width at the selected endpoint ${width} m.` : '',
          height !== null ? `Label cloud height at the selected endpoint ${height} m.` : '',
          endpoint !== null ? `Label the endpoint concentration ${endpoint} ppm.` : '',
          'Show the release source and a restrained schematic plume/envelope only as explanatory geometry.',
          'Do not depict CFD turbulence, concentration colour fields, buildings, terrain, or plume details that are absent from the deterministic model data.',
        ]
          .filter(Boolean)
          .join(' '),
      },
    ],
  }
}

function explosionFigures(row: PlainRecord, modeResult: PlainRecord, explicitIdentity?: string): { technical: TechnicalFigureSpec[]; image: IllustrativeImagePrompt[] } {
  const scenarioName = String(row.scenario_name ?? 'Unnamed scenario')
  const radius = num(modeResult.radius_m)
  const threshold = num(modeResult.threshold_kpa)
  const peak = num(modeResult.peak_overpressure_kpa)
  const base = figureBase(row, explicitIdentity)
  return {
    technical: [
      {
        id: `${base}-explosion-screening`,
        scenarioId: explicitIdentity ?? base,
        scenarioName,
        consequenceMode: 'explosion',
        figureType: 'technical_screening_radius_map',
        title: `${scenarioName} — Explosion Screening Overpressure`,
        purpose: 'Plot the stored screening overpressure radius around the source point and clearly label the screening basis.',
        sourceCoordinate: sourceCoordinate(row),
        axes: [
          { axis: 'x', label: 'Local X', unit: 'm' },
          { axis: 'y', label: 'Local Y', unit: 'm' },
        ],
        exactPlottingData: { modeResult },
        requiredAnnotations: [
          radius !== null ? `Screening radius = ${radius} m.` : 'Screening radius if available.',
          threshold !== null ? `Overpressure threshold = ${threshold} kPa.` : 'Overpressure threshold if available.',
          peak !== null ? `Reported peak screening overpressure = ${peak} kPa.` : 'Peak screening overpressure if available.',
          `Screening basis: ${String(modeResult.screening_basis ?? 'not supplied')}.`,
        ],
        limitations: ['This is an integrated screening overpressure kernel unless a separately validated detailed explosion model is explicitly identified.'],
        doNotInvent: ['Do not depict CFD blast waves, congestion effects, impulse contours or structural damage fields unless those quantities were actually calculated.'],
      },
    ],
    image: [
      {
        id: `${base}-explosion-illustration`,
        scenarioName,
        consequenceMode: 'explosion',
        title: `${scenarioName} — Clean Explosion Screening Illustration`,
        numericalAuthority: 'illustrative-only',
        prompt: [
          'Create a clean engineering schematic for a QRA explosion-screening result, not a dramatic explosion image.',
          `Scenario: ${scenarioName}.`,
          radius !== null ? `Show a labelled screening effect radius of ${radius} m around the source.` : '',
          threshold !== null ? `Label the reported threshold ${threshold} kPa.` : '',
          peak !== null ? `Add a callout for reported peak screening overpressure ${peak} kPa.` : '',
          'Use technical vector-style geometry, restrained labels and a light report background.',
          'Do not invent blast contours, impulse, damage zones, structures, flame geometry or CFD effects beyond the supplied screening result.',
        ]
          .filter(Boolean)
          .join(' '),
      },
    ],
  }
}

function genericFigures(row: PlainRecord, mode: string, modeResult: PlainRecord, explicitIdentity?: string): { technical: TechnicalFigureSpec[]; image: IllustrativeImagePrompt[] } {
  const scenarioName = String(row.scenario_name ?? 'Unnamed scenario')
  const base = figureBase(row, explicitIdentity)
  return {
    technical: [
      {
        id: `${base}-${slug(mode)}-stored-result`,
        scenarioId: explicitIdentity ?? base,
        scenarioName,
        consequenceMode: mode,
        figureType: 'technical_result_plot_to_be_resolved_from_stored_data',
        title: `${scenarioName} — ${mode.replace(/_/g, ' ')}`,
        purpose: 'Create a technical figure only from the stored deterministic result fields available for this consequence mode.',
        sourceCoordinate: sourceCoordinate(row),
        axes: [],
        exactPlottingData: {
          dataReferences: ['headlineResult', 'deterministicDetail'],
          note: 'Resolve against this scenario/consequence model record; do not duplicate heavy arrays in the figure register.',
        },
        requiredAnnotations: ['Model/method identity.', 'Units for every plotted quantity.', 'Source coordinate if spatial data are used.'],
        limitations: ['No dedicated figure adapter exists for this consequence mode yet.'],
        doNotInvent: ['Do not invent geometry, contours or missing numerical values.'],
      },
    ],
    image: [
      {
        id: `${base}-${slug(mode)}-illustration`,
        scenarioName,
        consequenceMode: mode,
        title: `${scenarioName} — ${mode.replace(/_/g, ' ')} explanatory illustration`,
        numericalAuthority: 'illustrative-only',
        prompt: `Create a restrained professional engineering illustration for consequence mode '${mode}' in scenario '${scenarioName}'. Use only numerical labels explicitly supplied in the associated technical data. Do not invent contours, dimensions, physical phenomena, equipment or model outputs.`,
      },
    ],
  }
}

export function buildConsequenceFigureSpecs(rowValue: unknown, explicitIdentity?: string): { technical: TechnicalFigureSpec[]; imagePrompts: IllustrativeImagePrompt[] } {
  const row = asRecord(rowValue)
  const results = asRecord(row.consequence_results)
  const technical: TechnicalFigureSpec[] = []
  const imagePrompts: IllustrativeImagePrompt[] = []

  for (const [mode, resultValue] of Object.entries(results)) {
    const result = asRecord(resultValue)
    let figures
    if (mode === 'jet_fire') figures = jetFireFigures(row, result, explicitIdentity)
    else if (mode === 'pool_fire') figures = poolFireFigures(row, result, explicitIdentity)
    else if (mode === 'dispersion') figures = dispersionFigures(row, result, explicitIdentity)
    else if (mode === 'explosion') figures = explosionFigures(row, result, explicitIdentity)
    else figures = genericFigures(row, mode, result, explicitIdentity)
    technical.push(...figures.technical)
    imagePrompts.push(...figures.image)
  }
  return { technical, imagePrompts }
}
