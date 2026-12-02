import type { Role } from "@prisma/client";
import { getCalculationModule, type CalculationSlug } from "@/lib/calculations/catalog";
import { canAccessCalculationModuleForRole } from "@/lib/calculations/roles";

/**
 * Display catalogue for the calculations front page.
 * Names, categories, and short descriptions follow the old EIE Safety & Risk
 * Modelling Portal module catalogue, limited to modules that exist on this site.
 */
export type PortalCatalogueEntry = {
  slug: CalculationSlug;
  name: string;
  category: string;
  shortDescription: string;
  version: string;
  badge: string;
};

export type PortalCatalogueCard = PortalCatalogueEntry & {
  href: `/calculations/${CalculationSlug}`;
  label: string;
  canOpen: boolean;
};

export const portalCatalogue = [
  {
    slug: "gas-dispersion",
    name: "Gas Dispersion Screening",
    category: "Toxic Dispersion",
    shortDescription: "Production module for gas dispersion screening inside the portal workflow.",
    version: "v1.0.3",
    badge: "Active",
  },
  {
    slug: "jet-fire",
    name: "Jet Fire Modelling",
    category: "Fire and Explosion Modelling",
    shortDescription: "Production jet-fire screening and engineering-support module.",
    version: "v1.0.0",
    badge: "Active",
  },
  {
    slug: "smoke",
    name: "Smoke from Pool or Jet Fire",
    category: "Fire and Explosion Modelling",
    shortDescription: "Screening visibility from diesel pool or jet fire smoke.",
    version: "1.0-screening",
    badge: "Active",
  },
  {
    slug: "pool-fire",
    name: "Pool Fire & Thermal Radiation",
    category: "Fire and Explosion Modelling",
    shortDescription: "Screening incident flux from a defined diesel pool fire.",
    version: "1.0-screening",
    badge: "Active",
  },
  {
    slug: "release-flow",
    name: "Release Flow Rates and Vessel Blowdown",
    category: "Pressure Relief and Blowdown",
    shortDescription: "Production release-flow and blowdown screening module.",
    version: "v1.0.0",
    badge: "Active",
  },
  {
    slug: "module-explosion",
    name: "Module Explosion (C-SEMEM)",
    category: "Fire and Explosion Modelling",
    shortDescription: "Semi-empirical offshore module explosion screening with calibration and uncertainty.",
    version: "v1.0.1",
    badge: "Active",
  },
  {
    slug: "leak-frequency",
    name: "Leak Frequency from P&ID Parts Count",
    category: "Frequency and QRA Data",
    shortDescription: "P&ID parts-count leak-frequency screening with source traceability.",
    version: "v1.0.0",
    badge: "Active",
  },
  {
    slug: "oil-spill",
    name: "Oil Spill Dispersion / Marine Release Screening",
    category: "Environmental Modelling",
    shortDescription: "Preliminary marine oil-spill movement, weathering, shoreline, and receptor screening.",
    version: "v0.4.0",
    badge: "Active",
  },
  {
    slug: "monte-carlo",
    name: "Process Safety Monte Carlo Lab",
    category: "Process Safety Calculations",
    shortDescription: "Development process-safety screening calculations with uncertainty support.",
    version: "v0.1.0",
    badge: "Active",
  },
  {
    slug: "fire-explosion-study",
    name: "Fire and Explosion Study",
    category: "Fire and Explosion Modelling",
    shortDescription: "Preliminary fire and explosion study using the portal's existing consequence methods.",
    version: "v0.1.0",
    badge: "Active",
  },
  {
    slug: "hazid",
    name: "HAZID Workshop Register",
    category: "HAZID and Workshop Preparation",
    shortDescription: "Editable HAZID register drafted from base data and reviewed in-app.",
    version: "v0.1.0",
    badge: "Active",
  },
  {
    slug: "qra",
    name: "QRA",
    category: "QRA",
    shortDescription: "Deterministic QRA workflow with event trees, screening consequences, contours, and traceable reporting.",
    version: "v1.0.0",
    badge: "Active",
  },
  {
    slug: "eera-tr",
    name: "EERA TR Calculation Engine",
    category: "Escape, Evacuation and Rescue",
    shortDescription: "Milestone 1 EERA TR configuration, screening, and audit workflow.",
    version: "v0.1.1",
    badge: "Active",
  },
  {
    slug: "process-thermodynamics",
    name: "Process & Thermodynamics",
    category: "Process Safety Calculations",
    shortDescription: "AI-guided stream, thermodynamic, vessel, compression, line-inventory and heat-duty screening calculations with traceable deterministic outputs.",
    version: "v0.1.0",
    badge: "Development",
  },
  {
    slug: "consequence",
    name: "Integrated Consequence Scenario",
    category: "Fire and Explosion Modelling",
    shortDescription:
      "Architectural proof-of-concept chaining release-flow, gas-dispersion, jet-fire, and (liquid-phase) pool-fire screening into one scenario through the shared calculation engine -- not a full QRA; flash fire, VCE, and toxic outcomes are not yet wired (see docs/consequence/).",
    version: "v0.2.0",
    badge: "Active",
  },
] as const satisfies readonly PortalCatalogueEntry[];

export function portalCatalogueCards(role?: Role): PortalCatalogueCard[] {
  return portalCatalogue.map((entry) => {
    const moduleDef = getCalculationModule(entry.slug);
    if (!moduleDef) {
      throw new Error(`Missing calculation module for ${entry.slug}.`);
    }

    return {
      ...entry,
      href: `/calculations/${entry.slug}` as const,
      label: moduleDef.label,
      canOpen: !role || canAccessCalculationModuleForRole(role, entry),
    };
  });
}
