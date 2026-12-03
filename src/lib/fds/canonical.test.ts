import { describe, expect, it } from "vitest";
import { sha256Utf8, stableJsonStringify } from "./canonical";

describe("stableJsonStringify", () => {
  it("produces identical output regardless of key order", () => {
    const a = stableJsonStringify({ b: 1, a: 2, c: { z: 1, y: 2 } });
    const b = stableJsonStringify({ a: 2, c: { y: 2, z: 1 }, b: 1 });
    expect(a).toBe(b);
  });

  it("preserves array order (arrays are not sorted)", () => {
    const text = stableJsonStringify({ list: [3, 1, 2] });
    expect(text).toBe('{"list":[3,1,2]}');
  });

  it("hash is stable for structurally-equal-but-differently-ordered objects", () => {
    const a = sha256Utf8(stableJsonStringify({ x: 1, y: 2 }));
    const b = sha256Utf8(stableJsonStringify({ y: 2, x: 1 }));
    expect(a).toBe(b);
  });

  it("hash changes when a value changes", () => {
    const a = sha256Utf8(stableJsonStringify({ x: 1 }));
    const b = sha256Utf8(stableJsonStringify({ x: 2 }));
    expect(a).not.toBe(b);
  });
});
