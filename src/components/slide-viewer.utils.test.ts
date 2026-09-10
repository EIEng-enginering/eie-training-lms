import { describe, expect, it } from "vitest";
import {
  clampSlideNumber,
  getHashSlideNumber,
  getLessonProgressPercent,
  getTeacherNotesNarration,
} from "./slide-viewer.utils";

describe("slide viewer utilities", () => {
  it("clamps slide numbers into the available module range", () => {
    expect(clampSlideNumber(-4, 8)).toBe(1);
    expect(clampSlideNumber(3, 8)).toBe(3);
    expect(clampSlideNumber(99, 8)).toBe(8);
  });

  it("returns a sensible default when no slides are available", () => {
    expect(clampSlideNumber(4, 0)).toBe(1);
    expect(getLessonProgressPercent(4, 0)).toBe(0);
  });

  it("calculates a rounded module progress percentage", () => {
    expect(getLessonProgressPercent(1, 8)).toBe(13);
    expect(getLessonProgressPercent(4, 8)).toBe(50);
    expect(getLessonProgressPercent(8, 8)).toBe(100);
  });

  it("extracts a slide number from a lesson hash", () => {
    expect(getHashSlideNumber("#slide-4", 8)).toBe(4);
    expect(getHashSlideNumber("#slide-88", 8)).toBe(8);
    expect(getHashSlideNumber("#overview", 8)).toBeNull();
  });

  it("builds a clean read-aloud script from teacher notes", () => {
    expect(
      getTeacherNotesNarration("Process Safety Engineering", 3, [
        "  Start with the hazard review.  ",
        "",
        "Explain the example before moving on.",
      ]),
    ).toBe(
      "Teacher notes for slide 3 in Process Safety Engineering. Start with the hazard review. Explain the example before moving on.",
    );
    expect(getTeacherNotesNarration("Process Safety Engineering", 3, ["", "   "])).toBe("");
  });

  it("uses reviewed narration ahead of raw notes for read aloud", () => {
    expect(
      getTeacherNotesNarration(
        "Process Safety Engineering",
        5,
        ["Sources: internal workbook reference"],
        "Explain the decision pathway.",
      ),
    ).toBe("Teacher notes for slide 5 in Process Safety Engineering. Explain the decision pathway.");
  });
});
