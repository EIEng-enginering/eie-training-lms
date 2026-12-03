import { describe, expect, it } from "vitest";
import { buildAcceptedBranchRow, buildAcceptedScenarioStructureRow } from "./qraEventTreeStructureProposal";

describe("buildAcceptedBranchRow", () => {
  it("copies the structural fields and always leaves probability blank", () => {
    const proposal = {
      branch: { tree_name: "Flammable gas release", hazard_family: "flammable_gas", branch_group: "ignition_outcome", branch_name: "Immediate ignition" },
      reason: "Standard ignition-outcome branch for a flammable gas release.",
    };
    const row = buildAcceptedBranchRow(proposal, { name: "Test User" });
    expect(row.tree_name).toBe("Flammable gas release");
    expect(row.branch_group).toBe("ignition_outcome");
    expect(row.branch_name).toBe("Immediate ignition");
    expect(row.probability).toBe("");
    expect(row.source_ref).toBe("");
    expect(String(row.notes)).toContain("AI-drafted structure (no probability proposed)");
    expect(String(row.notes)).toContain("Test User");
  });
});

describe("buildAcceptedScenarioStructureRow", () => {
  it("copies the structural fields and always leaves occupancy/wind-direction probability blank", () => {
    const proposal = {
      scenario: {
        scenario_name: "Export compressor jet fire",
        tree_name: "Flammable gas release",
        material_name: "Natural gas feed",
        inventory_name: "Compressor inventory",
        applies_to_system: "Export compressor",
        selected_branch_names: ["Immediate ignition"],
        consequence_modes: ["jet_fire"],
      },
      reason: "Gas-phase system implies a jet-fire consequence.",
    };
    const row = buildAcceptedScenarioStructureRow(proposal, { name: "Test User" });
    expect(row.scenario_name).toBe("Export compressor jet fire");
    expect(row.applies_to_system).toBe("Export compressor");
    expect(row.selected_branch_names).toEqual(["Immediate ignition"]);
    expect(row.consequence_modes).toEqual(["jet_fire"]);
    expect(row.applies_to_hole_size_classes).toEqual([]);
    expect(row.occupancy_factor).toBe("");
    expect(row.wind_direction_probability).toBe("");
    expect(row.weather_case_name).toBe("");
    expect(String(row.notes)).toContain("AI-drafted structure (no occupancy/wind-direction probability proposed)");
    expect(String(row.notes)).toContain("Test User");
  });
});
