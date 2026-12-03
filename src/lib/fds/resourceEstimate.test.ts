import { describe, expect, it } from "vitest";
import { calculateMesh } from "./resourceEstimate";

describe("calculateMesh", () => {
  it("matches the Python calculate_mesh result for the shared example fixture", () => {
    // Domain 5x5x2.5, cell size 0.2 -> 25 x 25 x 13 cells (same assertion as
    // calculations/fds/tests/test_validation.py::test_example_is_valid).
    const mesh = calculateMesh({ xMin: 0, xMax: 5, yMin: 0, yMax: 5, zMin: 0, zMax: 2.5 }, 0.2);
    expect(mesh.i).toBe(25);
    expect(mesh.j).toBe(25);
    expect(mesh.k).toBe(13);
    expect(mesh.totalCells).toBe(25 * 25 * 13);
  });

  it("rejects a non-positive cell size", () => {
    expect(() => calculateMesh({ xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 }, 0)).toThrow();
    expect(() => calculateMesh({ xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 }, -1)).toThrow();
  });

  it("rejects a degenerate domain", () => {
    expect(() => calculateMesh({ xMin: 0, xMax: 0, yMin: 0, yMax: 1, zMin: 0, zMax: 1 }, 0.1)).toThrow();
  });
});
