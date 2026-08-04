import { describe, expect, it } from "vitest";
import {
  buildCourseFromParagraphs,
  buildTextSlidesForModule,
  deriveCourseTitleFromFileName,
  isModuleHeading,
  splitParagraphIntoSummary,
  type SourceParagraph,
} from "./docx-course-import";

describe("docx course import helpers", () => {
  it("derives a clean course title from the source file name", () => {
    expect(
      deriveCourseTitleFromFileName("T-004-26-02-Book-Fire and Explosion study Rev C.docx"),
    ).toBe("Fire And Explosion Study");
  });

  it("detects module headings from heading-style chapter markers", () => {
    expect(
      isModuleHeading({
        styleId: "Heading2",
        text: "Chapter 2 — Regulatory framework, standards set, and acceptance basis",
      }),
    ).toBe(true);
    expect(
      isModuleHeading({
        styleId: "NormalWeb",
        text: "Chapter 2 establishes the rules of the game.",
      }),
    ).toBe(false);
  });

  it("builds modules and slide decks from structured source paragraphs", () => {
    const paragraphs: SourceParagraph[] = [
      {
        styleId: "Heading1",
        text: "How to use this outline (and how it maps to an FSA and safety case)",
      },
      {
        styleId: "NormalWeb",
        text: "This chapter explains how the Fire and Explosion Assessment book fits inside a Formal Safety Assessment and safety case submission.",
      },
      {
        styleId: "Heading2",
        text: "Chapter 2 — Regulatory framework, standards set, and acceptance basis",
      },
      {
        styleId: "Heading3",
        text: "Acceptance basis",
      },
      {
        styleId: "NormalWeb",
        text: "Declare the legal framework, standards hierarchy, and the acceptance thresholds that will govern later modelling and ALARP decisions.",
      },
      {
        styleId: "NormalWeb",
        text: "Make the credited safeguard rules explicit before scenario and risk modelling begins.",
      },
    ];

    const course = buildCourseFromParagraphs({
      courseTitle: "Fire and Explosion Study",
      paragraphs,
    });

    expect(course.modules).toHaveLength(2);
    expect(course.modules[1]?.title).toContain("Chapter 2");

    const slides = buildTextSlidesForModule(course.modules[1]!);
    expect(slides[0]?.title).toContain("Chapter 2");
    expect(slides[1]?.title).toBe("Acceptance basis");
    expect(slides[1]?.notes[0]).toContain("Declare the legal framework");
  });

  it("summarises paragraphs for slide bullet points", () => {
    expect(
      splitParagraphIntoSummary(
        "Declare the legal framework, standards hierarchy, and the acceptance thresholds that will govern later modelling and ALARP decisions. Keep the explanation traceable.",
      ),
    ).toBe(
      "Declare the legal framework, standards hierarchy, and the acceptance thresholds that will govern later modelling and ALARP decisions.",
    );
  });
});
