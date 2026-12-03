export type CalculationModuleDef = {
  slug: string;
  key: string;
  label: string;
  title: string;
  description: string;
  demoInputs?: Record<string, unknown>;
};

export const calculationModules = [
  {
    slug: "jet-fire",
    key: "jet-fire-radiation",
    label: "Jet Fire",
    title: "Jet Fire",
    description: "Methane jet-fire screening. Hole, pressure, height, wind, and direction are enough to run.",
    demoInputs: {
      case_name: "Methane jet fire",
      fuel_phase: "gas",
      fuel_preset: "methane",
      hole_diameter_mm: 10,
      upstream_pressure_bar: 10,
      release_height_m: 2,
      wind_speed_m_s: 5,
      jet_direction: "horizontal_downwind",
      release_angle_deg: 0,
      mass_flow_source: "screening_orifice",
      mass_flow_kg_s: 0.093,
    },
  },
  {
    slug: "smoke",
    key: "smoke-fire-visibility",
    label: "Smoke",
    title: "Smoke from Pool or Jet Fire",
    description: "Onshore diesel pool smoke screening with plan and elevation views.",
    demoInputs: {
      location_type: "onshore",
      fire_type: "pool",
      fuel_preset: "diesel",
      pool_diameter_m: 5,
      release_height_m: 0,
      release_direction_deg: 0,
      wind_speed_m_s: 3,
      wind_to_receptor_angle_deg: 0,
      receptor_distance_m: 50,
      receptor_height_m: 2,
      stability_class: "D",
      soot_yield_kg_kg: 0.046,
      burn_fraction: 1,
      radiative_fraction: 0.4,
      visibility_factor: 3,
      mass_extinction_coefficient_m2_kg: 8700,
      criterion_set: "generic_5_10m",
      multiple_receptors: [{ name: "Elevated platform (demo)", distance_m: "50", height_m: "40", angle_deg: "0" }],
    },
  },
  {
    slug: "pool-fire",
    key: "pool-fire-thermal-radiation",
    label: "Pool Fire",
    title: "Pool Fire & Thermal Radiation",
    description: "10 m diesel circle screening for incident thermal radiation.",
    demoInputs: {
      location: "onshore",
      pool_shape: "circular",
      pool_diameter_m: 10,
      material_id: "diesel",
      wind_speed_m_s: 5,
      ambient_temperature_c: 25,
      relative_humidity_percent: 50,
      ambient_pressure_pa: 101325,
      receptor_distance_m: 20,
      distance_reference: "pool_centre",
      receptor_height_m: 1.5,
      receptor_bearing_deg: 0,
      people_criterion_set: "people_hse_osd30_screening",
      burning_rate_model: "diesel_large_pool",
      sep_source: "calculated",
      equipment_criterion_set: "none",
      contour_height_m: 1.5,
      contour_angle_step_deg: 5,
      domain_max_m: 500,
    },
  },
  {
    slug: "gas-dispersion",
    key: "gas-dispersion-screening",
    label: "Gas Dispersion",
    title: "Gas Dispersion",
    description: "Screening gas dispersion from the existing calculation engine.",
  },
  {
    slug: "module-explosion",
    key: "c-semem-explosion",
    label: "Module Explosion",
    title: "C-SEMEM / Module Explosion",
    description: "Semi-empirical module explosion screening.",
  },
  {
    slug: "qra",
    key: "qra",
    label: "QRA",
    title: "Quantitative Risk Assessment",
    description: "Deterministic preliminary QRA workflow.",
  },
  {
    slug: "eera-tr",
    key: "escape-evacuation-rescue",
    label: "EERA TR",
    title: "EERA TR",
    description: "Escape, evacuation, rescue, and temporary refuge screening workflow.",
  },
  {
    slug: "oil-spill",
    key: "oil-spill-dispersion",
    label: "Oil Spill",
    title: "Oil Spill",
    description: "Marine release and oil-spill screening.",
  },
  {
    slug: "hazid",
    key: "hazid-hazop-support",
    label: "HAZID",
    title: "HAZID",
    description: "HAZID workshop register and study workflow.",
  },
  {
    slug: "fire-explosion-study",
    key: "consequence-modelling",
    label: "Fire and Explosion Study",
    title: "Fire and Explosion Study",
    description: "Deterministic fire and explosion study workflow.",
  },
  {
    slug: "leak-frequency",
    key: "leak-frequency-parts-count",
    label: "Leak Frequency",
    title: "Leak Frequency",
    description: "Parts-count leak frequency screening.",
  },
  {
    slug: "release-flow",
    key: "release-flow-rates",
    label: "Release Flow",
    title: "Release Flow",
    description: "Release flow rates and vessel blowdown screening.",
  },
  {
    slug: "monte-carlo",
    key: "process-safety-monte-carlo-lab",
    label: "Process Safety Monte Carlo",
    title: "Process Safety Monte Carlo",
    description: "Preliminary process-safety Monte Carlo lab.",
    demoInputs: {
      project: {
        project_name: "PSMCL Demonstration",
        case_name: "EX-A - Methane-like Choked Gas Release",
        case_purpose: "Demonstrate compressible gas regime selection and source-strength calculation.",
      },
      basis: {
        basis_notes: "Illustrative single-phase gas orifice screening case.",
        assumption_notes: "Constant gamma and Z; short equivalent opening.",
      },
      calculation_type: "release",
      release: {
        release_phase: "gas",
        orifice_diameter_m: 0.01,
        discharge_coefficient: 0.62,
        upstream_pressure_abs_pa: 5000000,
        downstream_pressure_abs_pa: 101325,
        upstream_temperature_k: 298.15,
        molecular_weight_kg_per_mol: 0.01604,
        heat_capacity_ratio: 1.3,
        compressibility_factor: 1,
        duration_s: 60,
      },
      uncertainty: { enabled: false },
      governance: {
        input_status: "draft",
        method_config_version: "psmcl-config-v0.1.0",
        development_status_ack: true,
      },
    },
  },
  {
    slug: "process-thermodynamics",
    key: "process-thermodynamics",
    label: "Process & Thermodynamics",
    title: "Process & Thermodynamics",
    description: "AI-guided process-safety thermodynamics and process design screening calculations with deterministic engineering outputs.",
    demoInputs: {
      problem_description: "Natural-gas stream process-safety screening calculation.",
      calculation_mode: "PT Flash & Stream Properties",
      thermodynamic_method: "EIE Screening PR/Wilson",
      upstream_pressure_bar_a: 50,
      upstream_temperature_c: 30,
      downstream_pressure_bar_a: 10,
      target_enthalpy_kj_kg: 600,
      mass_flow_kg_s: 10,
      vessel_volume_m3: 50,
      liquid_fill_fraction: 0.25,
      compressor_efficiency: 0.75,
      pipe_internal_diameter_mm: 300,
      pipe_length_m: 1000,
      outlet_temperature_c: 80,
      composition: [
        { component: "Methane", mole_fraction: 0.82 },
        { component: "Ethane", mole_fraction: 0.08 },
        { component: "Propane", mole_fraction: 0.05 },
        { component: "Carbon Dioxide", mole_fraction: 0.03 },
        { component: "Nitrogen", mole_fraction: 0.02 },
      ],
      input_provenance: {},
    },
  },
  {
    slug: "consequence",
    key: "consequence-scenario",
    label: "Consequence Scenario",
    title: "Integrated Consequence Scenario",
    description:
      "Orchestrates the existing release, gas-dispersion and jet-fire engines into one chained scenario -- proof-of-concept, not a full QRA (see docs/consequence/).",
  },
] as const satisfies readonly CalculationModuleDef[];

export type CalculationSlug = (typeof calculationModules)[number]["slug"];

export function getCalculationModule(slug: string) {
  return calculationModules.find((item) => item.slug === slug) ?? null;
}

export function getCalculationModuleByKey(key: string) {
  return calculationModules.find((item) => item.key === key) ?? null;
}

export function calculationNavItems() {
  return calculationModules.map((item) => ({
    href: `/calculations/${item.slug}`,
    label: item.label,
    section: "Calculations",
  }));
}
