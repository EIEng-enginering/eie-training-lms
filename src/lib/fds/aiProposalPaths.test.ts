import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyAcceptedScalarProposal } from "./aiProposalPaths";
import type { PrescribedSurfaceFireScenario } from "./contracts";

function loadExample(): PrescribedSurfaceFireScenario {
  const fixturePath = path.join(process.cwd(), "calculations", "fds", "examples", "scenario.prescribed-pool-fire.json");
  return JSON.parse(readFileSync(fixturePath, "utf8"));
}

describe("applyAcceptedScalarProposal", () => {
  it("applies an allowlisted path and records provenance", () => {
    const scenario = loadExample();
    const updated = applyAcceptedScalarProposal(scenario, {
      path: "/fire/hrrpuaKwM2",
      proposedValue: 750,
      provenanceStatus: "AI_SUGGESTED_UNCONFIRMED",
      reason: "User specified a larger design fire",
    });
    expect(updated.fire.hrrpuaKwM2).toBe(750);
    const record = updated.provenance.find((p) => p.path === "/fire/hrrpuaKwM2");
    expect(record?.status).toBe("ASSUMED_USER_APPROVED");
  });

  it("rejects a path outside the allowlist", () => {
    const scenario = loadExample();
    expect(() =>
      applyAcceptedScalarProposal(scenario, {
        path: "/obstructions",
        proposedValue: [{ id: "X", bounds: [0, 1, 0, 1, 0, 1] }],
        provenanceStatus: "AI_SUGGESTED_UNCONFIRMED",
        reason: "attempted array write",
      }),
    ).toThrow();
  });

  it("rejects a prototype-pollution style path", () => {
    const scenario = loadExample();
    expect(() =>
      applyAcceptedScalarProposal(scenario, {
        // Not in the allowlist either, but this specifically checks the
        // __proto__ guard would also fire if it somehow were.
        path: "/__proto__/polluted",
        proposedValue: true,
        provenanceStatus: "AI_SUGGESTED_UNCONFIRMED",
        reason: "malicious",
      }),
    ).toThrow();
  });

  it("does not let an AI proposal directly claim CONTROLLED_DATABASE provenance", () => {
    const scenario = loadExample();
    const updated = applyAcceptedScalarProposal(scenario, {
      path: "/fire/hrrpuaKwM2",
      proposedValue: 900,
      provenanceStatus: "CONTROLLED_DATABASE",
      sourceId: "made-up-source",
      reason: "AI claims this came from a controlled database",
    });
    const record = updated.provenance.find((p) => p.path === "/fire/hrrpuaKwM2");
    expect(record?.status).toBe("ASSUMED_USER_APPROVED");
  });

  it("does not mutate the original scenario object", () => {
    const scenario = loadExample();
    const originalHrr = scenario.fire.hrrpuaKwM2;
    applyAcceptedScalarProposal(scenario, {
      path: "/fire/hrrpuaKwM2",
      proposedValue: 999,
      provenanceStatus: "AI_SUGGESTED_UNCONFIRMED",
      reason: "test",
    });
    expect(scenario.fire.hrrpuaKwM2).toBe(originalHrr);
  });
});
