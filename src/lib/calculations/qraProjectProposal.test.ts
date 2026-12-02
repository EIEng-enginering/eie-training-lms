import { describe, expect, it } from "vitest";
import {
  buildAcceptedInventoryRow,
  buildAcceptedPopulationSetRow,
  buildAcceptedSystemRow,
  buildAcceptedWeatherRow,
} from "./qraProjectProposal";

describe("buildAcceptedSystemRow", () => {
  it("copies the allowlisted fields and appends an audit note", () => {
    const proposal = {
      system: { system_name: "Gas processing train", fluid: "Natural gas", phase: "gas" as const, segment_kind: "topsides" as const, operating_pressure_barg: 50, operating_temperature_c: 25, notes: "" },
      reason: "Description names a gas processing train.",
    };
    const row = buildAcceptedSystemRow(proposal, { name: "Test User" });
    expect(row.system_name).toBe("Gas processing train");
    expect(row.operating_pressure_barg).toBe(50);
    expect(String(row.notes)).toContain("AI-drafted by the QRA project assistant");
    expect(String(row.notes)).toContain("Test User");
  });

  it("omits fields the AI left undefined rather than writing null", () => {
    const proposal = {
      system: { system_name: "Wellhead intake", fluid: "", phase: "gas" as const, segment_kind: "wellhead" as const, operating_pressure_barg: undefined, operating_temperature_c: undefined, notes: "" },
      reason: "r",
    };
    const row = buildAcceptedSystemRow(proposal, { name: "Test User" });
    expect("operating_pressure_barg" in row).toBe(false);
    expect("operating_temperature_c" in row).toBe(false);
  });
});

describe("buildAcceptedInventoryRow", () => {
  it("links the proposed system and material by name", () => {
    const proposal = {
      inventory: { inventory_name: "Separator inventory", system_name: "Gas processing train", material_name: "Separator gas", operating_pressure_barg: undefined, operating_temperature_c: undefined, inventory_kg: undefined, notes: "" },
      reason: "r",
    };
    const row = buildAcceptedInventoryRow(proposal, { name: "Test User" });
    expect(row.system_name).toBe("Gas processing train");
    expect(row.material_name).toBe("Separator gas");
    expect(String(row.notes)).toContain("AI-drafted by the QRA project assistant");
  });
});

describe("buildAcceptedWeatherRow", () => {
  it("always frames the accepted row as an illustrative placeholder needing real site data", () => {
    const proposal = {
      weather: { name: "Neutral baseline", stability_class: "D" as const, wind_speed_m_s: 3.5, wind_direction_sector: "prevailing", notes: "" },
      reason: "Common neutral default.",
    };
    const row = buildAcceptedWeatherRow(proposal, { name: "Test User" });
    expect(row.stability_class).toBe("D");
    expect(String(row.notes)).toContain("illustrative placeholder");
    expect(String(row.notes)).toContain("replace with real site meteorological data");
  });
});

describe("buildAcceptedPopulationSetRow", () => {
  it("marks the set name as AI-drafted since population entities have no notes field to carry an audit trail", () => {
    const proposal = {
      populationSet: { name: "Control room", points: [{ name: "Operator station", population: 4, x_m: 10, y_m: 5, indoor_fraction: 1 }] },
      reason: "Description mentions a manned control room.",
    };
    const row = buildAcceptedPopulationSetRow(proposal);
    expect(row.name).toBe("Control room (AI-drafted, review before use)");
    const points = row.points as Array<Record<string, unknown>>;
    expect(points).toHaveLength(1);
    expect(points[0].population).toBe(4);
    expect(points[0].vulnerability_multiplier).toBe(1.0);
  });

  it("defaults missing coordinates/indoor fraction rather than writing undefined", () => {
    const proposal = {
      populationSet: { name: "Muster point", points: [{ name: "Point A", population: 8, x_m: undefined, y_m: undefined, indoor_fraction: undefined }] },
      reason: "r",
    };
    const row = buildAcceptedPopulationSetRow(proposal);
    const points = row.points as Array<Record<string, unknown>>;
    expect(points[0].x_m).toBe(0);
    expect(points[0].y_m).toBe(0);
    expect(points[0].indoor_fraction).toBe(0);
  });
});
