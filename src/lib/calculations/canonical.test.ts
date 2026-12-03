import { describe, expect, it } from "vitest";
import { canonicalInputFingerprint, sha256Utf8, stableJsonStringify } from "./canonical";

describe("stableJsonStringify", () => {
  it("produces identical output regardless of key order", () => {
    const a = { b: 2, a: 1, c: { z: 1, y: 2 } };
    const b = { a: 1, c: { y: 2, z: 1 }, b: 2 };
    expect(stableJsonStringify(a)).toBe(stableJsonStringify(b));
  });

  it("sorts keys recursively inside arrays of objects", () => {
    const a = { rows: [{ b: 2, a: 1 }, { d: 4, c: 3 }] };
    const b = { rows: [{ a: 1, b: 2 }, { c: 3, d: 4 }] };
    expect(stableJsonStringify(a)).toBe(stableJsonStringify(b));
  });

  it("distinguishes values that actually differ", () => {
    expect(stableJsonStringify({ a: 1 })).not.toBe(stableJsonStringify({ a: 2 }));
  });

  it("preserves array element order (only object keys are sorted)", () => {
    expect(stableJsonStringify([1, 2, 3])).not.toBe(stableJsonStringify([3, 2, 1]));
  });
});

describe("sha256Utf8", () => {
  it("is deterministic for the same input", () => {
    expect(sha256Utf8("hello")).toBe(sha256Utf8("hello"));
  });

  it("produces a 64-character lowercase hex digest", () => {
    expect(sha256Utf8("hello")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs for different input", () => {
    expect(sha256Utf8("hello")).not.toBe(sha256Utf8("world"));
  });
});

describe("canonicalInputFingerprint", () => {
  it("is stable under key reordering, matching stableJsonStringify's contract", () => {
    const a = { systems: [{ name: "A", x: 1 }], materials: [{ name: "M" }] };
    const b = { materials: [{ name: "M" }], systems: [{ x: 1, name: "A" }] };
    expect(canonicalInputFingerprint(a)).toBe(canonicalInputFingerprint(b));
  });

  it("changes when a real input value changes", () => {
    const a = { materials: [{ name: "M", molecular_weight_g_mol: 16.043 }] };
    const b = { materials: [{ name: "M", molecular_weight_g_mol: 16.044 }] };
    expect(canonicalInputFingerprint(a)).not.toBe(canonicalInputFingerprint(b));
  });
});
