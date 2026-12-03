import { describe, expect, it } from "vitest";
import { buildProcessThermoExternalAiPrompt } from "./processThermodynamicsExternalAiPrompt";

describe("buildProcessThermoExternalAiPrompt", () => {
  it("embeds the engineer's description and the full field/enum reference", () => {
    const prompt = buildProcessThermoExternalAiPrompt({ description: "Methane at 50 bar(a) and 30 C.", mode: "organize" });
    expect(prompt).toContain("Methane at 50 bar(a) and 30 C.");
    expect(prompt).toContain("PT Flash & Stream Properties");
    expect(prompt).toContain("EIE Screening PR/Wilson");
    expect(prompt).toContain("Carbon Dioxide");
    expect(prompt).toContain("```json");
  });

  it("switches instructions between organize-only and research mode", () => {
    const organize = buildProcessThermoExternalAiPrompt({ description: "x", mode: "organize" });
    const research = buildProcessThermoExternalAiPrompt({ description: "x", mode: "research" });
    expect(organize).toContain("ORGANIZE ONLY");
    expect(organize).not.toContain("ALLOW RESEARCH");
    expect(research).toContain("ALLOW RESEARCH");
    expect(research).not.toContain("ORGANIZE ONLY");
  });

  it("always requires the exact AI_SUGGESTED_UNCONFIRMED provenance status", () => {
    const prompt = buildProcessThermoExternalAiPrompt({ description: "x", mode: "organize" });
    expect(prompt).toContain("AI_SUGGESTED_UNCONFIRMED");
  });

  it("prompts for a fallback description when none is supplied", () => {
    const prompt = buildProcessThermoExternalAiPrompt({ description: "   ", mode: "organize" });
    expect(prompt).toContain("No description was entered");
  });
});
