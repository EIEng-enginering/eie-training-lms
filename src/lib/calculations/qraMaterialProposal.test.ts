import { describe, expect, it } from "vitest";
import { ALLOWED_MATERIAL_PROPOSAL_FIELDS, buildAcceptedMaterialRow } from "./qraMaterialProposal";
import type { QraMaterialFields } from "./qraAiProvider";

function material(overrides: Partial<QraMaterialFields> = {}): QraMaterialFields {
  return {
    name: "Methane feed gas",
    representative_substance: "Methane",
    phase: "gas",
    hazard_class: "flammable_gas",
    molecular_weight_g_mol: 16.043,
    k_ratio: 1.32,
    gas_constant_j_kgk: 518.3,
    liquid_density_kg_m3: undefined,
    lower_heating_value_mj_kg: 50.0,
    flammable_endpoint_ppm: 50000,
    toxic_endpoint_ppm: undefined,
    notes: "",
    ...overrides,
  };
}

describe("buildAcceptedMaterialRow", () => {
  it("copies every allowlisted field present on the proposal", () => {
    const row = buildAcceptedMaterialRow({ material: material(), reason: "User described methane feed gas." }, { name: "Test User" });
    expect(row.name).toBe("Methane feed gas");
    expect(row.hazard_class).toBe("flammable_gas");
    expect(row.molecular_weight_g_mol).toBe(16.043);
  });

  it("omits fields the AI left undefined rather than writing null/0", () => {
    const row = buildAcceptedMaterialRow({ material: material(), reason: "r" }, { name: "Test User" });
    expect("liquid_density_kg_m3" in row).toBe(false);
    expect("toxic_endpoint_ppm" in row).toBe(false);
  });

  it("always starts composition_lines empty -- arrays are out of scope for AI proposals", () => {
    const row = buildAcceptedMaterialRow({ material: material(), reason: "r" }, { name: "Test User" });
    expect(row.composition_lines).toEqual([]);
  });

  it("never copies a field outside the explicit allowlist, even if present on the object", () => {
    const withExtra = { ...material(), dangerous_field: "should never appear" } as unknown as QraMaterialFields;
    const row = buildAcceptedMaterialRow({ material: withExtra, reason: "r" }, { name: "Test User" });
    expect("dangerous_field" in row).toBe(false);
    expect(Object.keys(row).every((key) => (ALLOWED_MATERIAL_PROPOSAL_FIELDS as readonly string[]).includes(key) || key === "composition_lines")).toBe(true);
  });

  it("appends an audit note recording AI origin, accepting user and rationale", () => {
    const acceptedAt = new Date("2026-09-15T10:00:00.000Z");
    const row = buildAcceptedMaterialRow({ material: material({ notes: "" }), reason: "User described methane feed gas." }, { name: "Test User" }, acceptedAt);
    expect(row.notes).toContain("AI-drafted by the QRA material input assistant");
    expect(row.notes).toContain("Test User");
    expect(row.notes).toContain("2026-09-15");
    expect(row.notes).toContain("User described methane feed gas.");
  });

  it("preserves any prior notes rather than overwriting them", () => {
    const row = buildAcceptedMaterialRow({ material: material({ notes: "Prior manual note." }), reason: "r" }, { name: "Test User" });
    expect(row.notes).toContain("Prior manual note.");
    expect(row.notes).toContain("AI-drafted");
  });

  it("includes the source id in the audit note when supplied", () => {
    const row = buildAcceptedMaterialRow({ material: material(), reason: "r", sourceId: "datasheet-1524" }, { name: "Test User" });
    expect(row.notes).toContain("datasheet-1524");
  });
});
