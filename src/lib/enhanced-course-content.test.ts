import { describe, expect, it } from "vitest";
import {
  buildEnhancedSlideContent,
  buildCourseBookSectionsFromJson,
  matchCourseBookSectionToSlide,
  parseSlideNotesForEnhancedContent,
} from "./enhanced-course-content";

describe("enhanced course content", () => {
  it("parses labelled PowerPoint note sections", () => {
    const parsed = parseSlideNotesForEnhancedContent([
      "YOUTUBE NARRATION: Explain why ALARP is a structured decision.",
      "PAUSE CUE: Ask learners what evidence is missing.",
      "TRANSITION: Move from evidence to option comparison.",
      "[Sources]: Internal EIE workbook section 2.",
    ]);

    expect(parsed.narration).toEqual(["Explain why ALARP is a structured decision."]);
    expect(parsed.pauseCue).toEqual(["Ask learners what evidence is missing."]);
    expect(parsed.transition).toEqual(["Move from evidence to option comparison."]);
    expect(parsed.sources).toEqual(["Internal EIE workbook section 2."]);
  });

  it("builds a learner guide with old unlabelled notes and a book placeholder", () => {
    const guide = buildEnhancedSlideContent({
      moduleTitle: "Introduction to Process Safety",
      slideTitle: "Why process safety matters",
      slideNumber: 2,
      bulletPoints: ["Major hazards require barrier thinking."],
      notes: ["Use the Texas City case to frame why weak signals matter."],
    });

    expect(guide.narrationText).toBe("Use the Texas City case to frame why weak signals matter.");
    expect(guide.keyIdea).toBe("Major hazards require barrier thinking.");
    expect(guide.activityPrompt).toContain("Introduction to Process Safety");
    expect(guide.bookPlaceholder).toContain("When the Word course book is added");
  });

  it("keeps source notes separate from learner narration", () => {
    const guide = buildEnhancedSlideContent({
      moduleTitle: "Introduction to QRA",
      slideTitle: "Risk contours",
      slideNumber: 8,
      bulletPoints: [],
      notes: [
        "Narration: Risk plots need context before conclusions.",
        "Sources: CCPS example only; verify client basis before reuse.",
      ],
    });

    expect(guide.narrationText).toBe("Risk plots need context before conclusions.");
    expect(guide.sourceNotes).toEqual(["CCPS example only; verify client basis before reuse."]);
    expect(guide.narrationText).not.toContain("CCPS");
  });

  it("builds course book sections from parsed Word paragraphs", () => {
    const sections = buildCourseBookSectionsFromJson({
      paragraphs: [
        { styleId: "Heading1", text: "Process safety foundations" },
        { styleId: "Normal", text: "Process safety is different from personal safety." },
        { styleId: "Heading2", text: "Major accident hazards" },
        { styleId: "Normal", text: "Major hazards require credible controls and escalation." },
      ],
    });

    expect(sections).toEqual([
      {
        title: "Process safety foundations",
        styleId: "Heading1",
        level: 1,
        sortOrder: 1,
        paragraphs: ["Process safety is different from personal safety."],
      },
      {
        title: "Major accident hazards",
        styleId: "Heading2",
        level: 2,
        sortOrder: 2,
        paragraphs: ["Major hazards require credible controls and escalation."],
      },
    ]);
  });

  it("uses slide traceability entries from course books ahead of generic chapter matches", () => {
    const sections = buildCourseBookSectionsFromJson({
      paragraphs: [
        { styleId: "Heading1", text: "Chapter 1 - Broad consequence thinking" },
        {
          styleId: "BodyText",
          text: "This broad chapter mentions release, source, outcomes, harm, barriers and escalation many times.",
        },
        { styleId: "FigureCaption", text: "Figure 2.5 - Immediate ignition creates a local thermal event" },
        { styleId: "SourceNote", text: "Source: EIE Consequences of Major Hazard Events, Slide 12." },
        {
          styleId: "BodyText",
          text: "Immediate ignition reduces cloud travel but creates intense local thermal exposure.",
        },
      ],
    });

    const match = matchCourseBookSectionToSlide({
      sections,
      slideTitle: "A generic release and barrier slide",
      bulletPoints: ["Source release outcome receptor escalation barriers verify"],
      slideNumber: 12,
      totalSlides: 72,
    });

    expect(match?.title).toBe("Chapter 1 - Broad consequence thinking");
    expect(match?.sourceSlideNumber).toBe(12);
    expect(match?.matchScore).toBe(1);
    expect(match?.paragraphs).toContain(
      "Immediate ignition reduces cloud travel but creates intense local thermal exposure.",
    );
  });

  it("prefers an exact slide-title match when source numbering is stale", () => {
    const sections = buildCourseBookSectionsFromJson({
      paragraphs: [
        { styleId: "Heading2", text: "Earlier slide content" },
        { styleId: "unstyled", text: "This belongs to the earlier slide." },
        { styleId: "Caption", text: "Figure 1.1 - Earlier slide content" },
        { styleId: "unstyled", text: "Source: EIE, Example Course, Slide 7." },
        { styleId: "Heading2", text: "The field is a two-way network" },
        { styleId: "unstyled", text: "Fluid flow and support flow travel in opposite directions." },
        { styleId: "Caption", text: "Figure 1.2 - The field is a two-way network" },
        { styleId: "unstyled", text: "Source: EIE, Example Course, Slide 8." },
      ],
    });

    const match = matchCourseBookSectionToSlide({
      sections,
      slideTitle: "The field is a two-way network",
      bulletPoints: [],
      slideNumber: 7,
      totalSlides: 8,
    });

    expect(match?.title).toBe("The field is a two-way network");
    expect(match?.sourceSlideNumber).toBe(8);
    expect(match?.matchScore).toBe(1);
  });

  it("detects slide traceability when source lines are unstyled after captions", () => {
    const sections = buildCourseBookSectionsFromJson({
      paragraphs: [
        { styleId: "Heading2", text: "Industrial drones are becoming resident sensing systems" },
        {
          styleId: "unstyled",
          text: "Drones are increasingly integrated sensing systems rather than flying cameras.",
        },
        { styleId: "Caption", text: "Figure 1.1 - The important shift is from one-off photography" },
        { styleId: "unstyled", text: "Source: EIE, Emergent Airborne Drone Technology, Slide 1." },
      ],
    });

    const match = matchCourseBookSectionToSlide({
      sections,
      slideTitle: "Industrial drones are becoming resident sensing systems",
      bulletPoints: [],
      slideNumber: 1,
      totalSlides: 45,
    });

    expect(match?.title).toBe("Industrial drones are becoming resident sensing systems");
    expect(match?.sourceSlideNumber).toBe(1);
    expect(match?.paragraphs).toContain("Source: EIE, Emergent Airborne Drone Technology, Slide 1.");
  });

  it("keeps the full surrounding book section when FigureCaption carries slide traceability", () => {
    const sections = buildCourseBookSectionsFromJson({
      paragraphs: [
        { styleId: "Heading2", text: "Raw gas is not yet a finished product" },
        {
          styleId: "unstyled",
          text: "A gas plant converts variable feed into controlled product and side streams.",
        },
        {
          styleId: "unstyled",
          text: "Separation is one stage; treating and product conditioning may also be required.",
        },
        { styleId: "FigureIntro", text: "Figure 1.1 preserves the complete course visual." },
        { styleId: "FigureCaption", text: "Figure 1.1 — Raw gas is not yet a finished product" },
        { styleId: "SourceNote", text: "Source: EIE, How Onshore Gas Plants Work, Slide 1." },
      ],
    });

    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({
      title: "Raw gas is not yet a finished product",
      sourceSlideNumber: 1,
    });
    expect(sections[0]?.paragraphs).toEqual([
        "A gas plant converts variable feed into controlled product and side streams.",
        "Separation is one stage; treating and product conditioning may also be required.",
      "Figure 1.1 preserves the complete course visual.",
        "Figure 1.1 — Raw gas is not yet a finished product",
      "Source: EIE, How Onshore Gas Plants Work, Slide 1.",
    ]);
  });

  it("keeps consecutive figure introductions with their own slide sections", () => {
    const sections = buildCourseBookSectionsFromJson({
      paragraphs: [
        { styleId: "Heading2", text: "One shared teaching heading" },
        { styleId: "unstyled", text: "Shared explanation for the first slide." },
        { styleId: "FigureIntro", text: "Figure 1.1 introduces the first slide." },
        { styleId: "FigureCaption", text: "Figure 1.1 - First slide" },
        { styleId: "SourceNote", text: "Source: EIE, Example Course, Slide 1." },
        { styleId: "unstyled", text: "First slide reading guidance." },
        {
          styleId: "unstyled",
          text: "Figure 1.2 develops the next slide through a separate course visual.",
        },
        {
          styleId: "BodyText",
          text: "This connects directly to Figure 1.2, which supports the next learning step.",
        },
        {
          styleId: "BodyText",
          text: "This leads to Figure 1.2, which develops the next learning step.",
        },
        { styleId: "BodyText", text: "Supporting explanation for the second slide visual." },
        { styleId: "FigureIntro", text: "Figure 1.2 introduces the second slide." },
        { styleId: "FigureCaption", text: "Figure 1.2 - Second slide" },
        { styleId: "SourceNote", text: "Source: EIE, Example Course, Slide 2." },
        { styleId: "unstyled", text: "Second slide reading guidance." },
      ],
    });

    expect(sections).toHaveLength(2);
    expect(sections[0]?.sourceSlideNumber).toBe(1);
    expect(sections[0]?.paragraphs).not.toContain(
      "Figure 1.2 develops the next slide through a separate course visual.",
    );
    expect(sections[0]?.paragraphs).not.toContain(
      "This connects directly to Figure 1.2, which supports the next learning step.",
    );
    expect(sections[0]?.paragraphs).not.toContain(
      "This leads to Figure 1.2, which develops the next learning step.",
    );
    expect(sections[0]?.paragraphs).not.toContain("Figure 1.2 introduces the second slide.");
    expect(sections[1]?.sourceSlideNumber).toBe(2);
    expect(sections[1]?.paragraphs).toContain(
      "Figure 1.2 develops the next slide through a separate course visual.",
    );
    expect(sections[1]?.paragraphs).toContain(
      "This connects directly to Figure 1.2, which supports the next learning step.",
    );
    expect(sections[1]?.paragraphs).toContain(
      "This leads to Figure 1.2, which develops the next learning step.",
    );
    expect(sections[1]?.paragraphs).toContain("Supporting explanation for the second slide visual.");
    expect(sections[1]?.paragraphs).toContain("Figure 1.2 introduces the second slide.");
  });

  it("detects slide traceability when both figure and source lines are unstyled", () => {
    const sections = buildCourseBookSectionsFromJson({
      paragraphs: [
        { styleId: "Heading2", text: "A detector trips - are we safe?" },
        {
          styleId: "BodyText",
          text: "A successful indication is not proof of successful protection.",
        },
        { styleId: "unstyled", text: "Figure 1.2 - A detector trips - are we safe?" },
        {
          styleId: "unstyled",
          text: "Source: EIE, Emergency Protection Systems in Oil and Gas Facilities, Course Deck Revision B, Slide 2.",
        },
      ],
    });

    const match = matchCourseBookSectionToSlide({
      sections,
      slideTitle: "A detector trips - are we safe?",
      bulletPoints: [],
      slideNumber: 2,
      totalSlides: 62,
    });

    expect(match?.title).toBe("A detector trips - are we safe?");
    expect(match?.sourceSlideNumber).toBe(2);
    expect(match?.matchScore).toBe(1);
  });

  it("does not borrow a different slide-specific section when no exact slide trace exists", () => {
    const sections = buildCourseBookSectionsFromJson({
      paragraphs: [
        { styleId: "Heading1", text: "General course overview" },
        { styleId: "unstyled", text: "Use this course overview when there is no dedicated slide text." },
        { styleId: "Heading2", text: "Specific slide content" },
        { styleId: "unstyled", text: "This belongs only to slide 4." },
        { styleId: "Caption", text: "Figure 1.4 - Specific slide content" },
        { styleId: "unstyled", text: "Source: EIE, Example Course, Slide 4." },
      ],
    });

    const match = matchCourseBookSectionToSlide({
      sections,
      slideTitle: "Unlisted discussion slide",
      bulletPoints: [],
      slideNumber: 5,
      totalSlides: 8,
    });

    expect(match?.sourceSlideNumber).toBeUndefined();
    expect(match?.title).toBe("General course overview");
  });

  it("does not show unrelated book text on break slides without exact traceability", () => {
    const sections = buildCourseBookSectionsFromJson({
      paragraphs: [
        { styleId: "Heading2", text: "Specific slide content" },
        { styleId: "unstyled", text: "This belongs only to slide 4." },
        { styleId: "Caption", text: "Figure 1.4 - Specific slide content" },
        { styleId: "unstyled", text: "Source: EIE, Example Course, Slide 4." },
      ],
    });

    const match = matchCourseBookSectionToSlide({
      sections,
      slideTitle: "Break 1 - return in ten minutes",
      bulletPoints: [],
      slideNumber: 5,
      totalSlides: 8,
    });

    expect(match).toBeNull();
  });

  it("matches the most relevant course book section to a slide", () => {
    const sections = buildCourseBookSectionsFromJson({
      paragraphs: [
        { styleId: "Heading1", text: "Process safety foundations" },
        { styleId: "Normal", text: "Personal safety and process safety are not the same." },
        { styleId: "Heading1", text: "Safeguards and escalation pathways" },
        { styleId: "Normal", text: "Escalation pathways identify missing safeguards and evidence." },
      ],
    });
    const match = matchCourseBookSectionToSlide({
      sections,
      slideTitle: "Safeguards and escalation",
      bulletPoints: ["Identify missing safeguards and escalation evidence"],
      slideNumber: 4,
      totalSlides: 8,
    });

    expect(match?.title).toBe("Safeguards and escalation pathways");
    expect(match?.matchStatus).toBe("matched");
  });

  it("falls back to a proportional course book section when no strong match exists", () => {
    const sections = buildCourseBookSectionsFromJson({
      paragraphs: [
        { styleId: "Heading1", text: "One" },
        { styleId: "Normal", text: "Alpha." },
        { styleId: "Heading1", text: "Two" },
        { styleId: "Normal", text: "Bravo." },
        { styleId: "Heading1", text: "Three" },
        { styleId: "Normal", text: "Charlie." },
      ],
    });
    const match = matchCourseBookSectionToSlide({
      sections,
      slideTitle: "Unrelated title",
      bulletPoints: [],
      slideNumber: 3,
      totalSlides: 3,
    });

    expect(match?.title).toBe("Three");
    expect(match?.matchStatus).toBe("fallback");
  });
});
