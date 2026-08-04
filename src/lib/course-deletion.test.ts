import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  getCourseImportDirectory,
  isPathWithinDirectory,
  partitionCourseDeletionProducts,
} from "./course-deletion";

describe("course deletion helpers", () => {
  it("splits deletable and historical products correctly", () => {
    expect(
      partitionCourseDeletionProducts([
        { id: "course", hasOrderHistory: false },
        { id: "module", hasOrderHistory: true },
      ]),
    ).toEqual({
      deletableProductIds: ["course"],
      archivalProductIds: ["module"],
    });
  });

  it("only accepts cleanup targets inside the private upload directory", () => {
    const baseDir = path.resolve("C:/Code/Website3/storage/private");

    expect(
      isPathWithinDirectory(baseDir, path.join(baseDir, "modules", "abc123")),
    ).toBe(true);
    expect(
      isPathWithinDirectory(baseDir, path.resolve("C:/Code/Website3/storage/other")),
    ).toBe(false);
  });

  it("builds the import directory inside private storage", () => {
    expect(getCourseImportDirectory("fire-and-explosion-study")).toContain(
      path.join("storage", "private", "imports", "fire-and-explosion-study"),
    );
  });
});
