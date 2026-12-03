import { describe, expect, it } from "vitest";
import { buildRenderScript, safeChid, type SmokeviewViewSpec } from "./smokeview";

describe("safeChid", () => {
  it("matches calculations/fds/eie_fds/generator.py::safe_chid for a normal job id", () => {
    expect(safeChid("cmu0o6ium0001unm4f0c3hleu")).toBe("EIE_cmu0o6ium0001unm4f0c3hleu");
  });

  it("replaces unsafe characters and strips leading/trailing underscores", () => {
    // Each unsafe character becomes its own "_" (not collapsed), matching
    // Python's "".join(ch if ch.isalnum() else "_" for ch in job_id) exactly
    // -- only leading/trailing underscores are stripped.
    expect(safeChid("../../etc/passwd; rm -rf")).toBe("EIE_etc_passwd__rm__rf");
  });

  it("falls back to JOB when the id has no safe characters at all", () => {
    expect(safeChid("///")).toBe("EIE_JOB");
  });

  it("truncates to 48 characters before the EIE_ prefix", () => {
    const long = "a".repeat(80);
    const result = safeChid(long);
    expect(result).toBe(`EIE_${"a".repeat(48)}`);
  });
});

describe("buildRenderScript", () => {
  const baseSpec: SmokeviewViewSpec = {
    sliceId: "TEMP_MID_Y",
    quantity: "TEMPERATURE",
    planeAxis: "Y",
    planeValue: 3,
    vector: false,
    timeS: 30,
  };

  it("produces the exact script shape confirmed working against real Smokeview 6.11.2", () => {
    const script = buildRenderScript(baseSpec, "eie_render_test");
    expect(script).toBe(
      [
        "UNLOADALL",
        "LOADSLCF",
        " QUANTITY='TEMPERATURE' PBY=3",
        "SETTIMEVAL",
        " 30",
        "RENDERONCE",
        " eie_render_test",
      ].join("\n"),
    );
  });

  it("maps each plane axis to the correct FDS-style PB keyword", () => {
    expect(buildRenderScript({ ...baseSpec, planeAxis: "X", planeValue: 1 }, "r")).toContain("PBX=1");
    expect(buildRenderScript({ ...baseSpec, planeAxis: "Z", planeValue: 2 }, "r")).toContain("PBZ=2");
  });

  it("adds VECTOR=T only when the spec requests a vector slice", () => {
    expect(buildRenderScript({ ...baseSpec, vector: true }, "r")).toContain("VECTOR=T");
    expect(buildRenderScript(baseSpec, "r")).not.toContain("VECTOR");
  });
});
