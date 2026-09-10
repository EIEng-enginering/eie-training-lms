import { describe, expect, it } from "vitest";
import { buildCourseFromPptxDeck } from "./pptx-course-import";

describe("pptx course import helpers", () => {
  it("splits the deck into modules using chapter slides anywhere in the slide text", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/T-004-26-02-PP Process Safety Basics Rev E.pptx",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title: "Process Safety Basics",
            bulletPoints: ["Course welcome"],
            notes: ["Welcome to the course."],
          },
          {
            slideNumber: 2,
            title: "Chapter 1: Process safety fundamentals",
            bulletPoints: ["Learning objectives:"],
            notes: ["Module 1 note."],
          },
          {
            slideNumber: 3,
            title: "Why process safety matters",
            bulletPoints: ["Prevent major accident events"],
            notes: ["Context note."],
          },
          {
            slideNumber: 4,
            title: "Learning objectives:",
            bulletPoints: ["Apply bowtie thinking", "Chapter 2: Barrier thinking"],
            notes: ["Module 2 note."],
          },
          {
            slideNumber: 5,
            title: "Preventive and mitigative barriers",
            bulletPoints: ["Different roles"],
            notes: ["Barrier note."],
          },
          {
            slideNumber: 6,
            title: "Mechanical integrity and assurance",
            bulletPoints: ["Chapter 3", "Audience: Intermediate"],
            notes: ["Module 3 note."],
          },
        ],
      },
    });

    expect(imported.title).toBe("Process Safety Basics");
    expect(imported.slug).toBe("process-safety-basics");
    expect(imported.modules.map((module) => module.title)).toEqual([
      "Chapter 1: Process safety fundamentals",
      "Chapter 2: Barrier thinking",
      "Chapter 3: Mechanical integrity and assurance",
    ]);
    expect(imported.modules[0]?.slides.map((slide) => slide.title)).toEqual([
      "Process Safety Basics",
      "Chapter 1: Process safety fundamentals",
      "Why process safety matters",
    ]);
    expect(imported.modules[1]?.slides.map((slide) => slide.slideNumber)).toEqual([1, 2]);
  });

  it("does not treat chapter intent slides as new module boundaries", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/process-safety.pptx",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title: "Course intro",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 2,
            title: "Chapter 1: Foundations",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 3,
            title: "Chapter intent",
            bulletPoints: ["Explain the basics clearly."],
            notes: [],
          },
          {
            slideNumber: 4,
            title: "Chapter 2: Hazard review",
            bulletPoints: [],
            notes: [],
          },
        ],
      },
    });

    expect(imported.modules.map((module) => module.title)).toEqual([
      "Chapter 1: Foundations",
      "Chapter 2: Hazard review",
    ]);
    expect(imported.modules[0]?.slides).toHaveLength(3);
  });

  it("does not create modules from agenda bullets that mention later chapters", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/hazop-attendance.pptx",
      courseTitle: "HAZOP for Team Members: How to Contribute Well",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title: "HAZOP for Team Members: How to Contribute Well",
            bulletPoints: ["Course positioning"],
            notes: [],
          },
          {
            slideNumber: 2,
            title: "Course Agenda",
            bulletPoints: [
              "Chapter 1 — Welcome, Course Promise, and Incident Hook",
              "Chapter 2 — What HAZOP Is and Why Team Members Matter",
            ],
            notes: [],
          },
          {
            slideNumber: 3,
            title: "Chapter 1 — Welcome, Course Promise, and Incident Hook",
            bulletPoints: ["Incident hook"],
            notes: [],
          },
          {
            slideNumber: 4,
            title: "Chapter 2 — What HAZOP Is and Why Team Members Matter",
            bulletPoints: ["What a HAZOP is"],
            notes: [],
          },
        ],
      },
    });

    expect(imported.modules.map((module) => module.title)).toEqual([
      "Chapter 1: Welcome, Course Promise, and Incident Hook",
      "Chapter 2: What HAZOP Is and Why Team Members Matter",
    ]);
    expect(imported.modules[0]?.slides.map((slide) => slide.title)).toEqual([
      "HAZOP for Team Members: How to Contribute Well",
      "Course Agenda",
      "Chapter 1 — Welcome, Course Promise, and Incident Hook",
    ]);
  });

  it("does not create a separate module for chapter key takeaway slides", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/hazop-attendance.pptx",
      courseTitle: "HAZOP for Team Members: How to Contribute Well",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title: "Chapter 1 — Welcome, Course Promise, and Incident Hook",
            bulletPoints: ["Audience level: Intermediate"],
            notes: [],
          },
          {
            slideNumber: 2,
            title: "Key messages",
            bulletPoints: ["What strong workshop contributions look like"],
            notes: [],
          },
          {
            slideNumber: 3,
            title: "Chapter 1 Key Takeaway",
            bulletPoints: ["Be prepared and speak clearly."],
            notes: [],
          },
          {
            slideNumber: 4,
            title: "Chapter 2 — What HAZOP Is and Why Team Members Matter",
            bulletPoints: ["Audience level: Intermediate"],
            notes: [],
          },
        ],
      },
    });

    expect(imported.modules.map((module) => module.title)).toEqual([
      "Chapter 1: Welcome, Course Promise, and Incident Hook",
      "Chapter 2: What HAZOP Is and Why Team Members Matter",
    ]);
    expect(imported.modules[0]?.slides.map((slide) => slide.title)).toEqual([
      "Chapter 1 — Welcome, Course Promise, and Incident Hook",
      "Key messages",
      "Chapter 1 Key Takeaway",
    ]);
  });

  it("does not create modules from internal LMS exam bank divider slides", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/investigation.pptx",
      courseTitle: "Process Safety Incident Investigation: Finding System Causes",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title: "Chapter 1: Welcome, Course Promise, and Why Incident Investigation Matters",
            bulletPoints: ["Why the course matters"],
            notes: [],
          },
          {
            slideNumber: 2,
            title: "Why investigation quality matters",
            bulletPoints: ["Learning before blame"],
            notes: [],
          },
          {
            slideNumber: 3,
            title: "Chapter 2: What Counts as a Process Safety Incident, Near Miss, or Weak Signal?",
            bulletPoints: ["Classification basics"],
            notes: [],
          },
          {
            slideNumber: 4,
            title: "Chapter 2 LMS Exam Bank",
            bulletPoints: ["Internal authoring content only"],
            notes: [],
          },
          {
            slideNumber: 5,
            title: "Chapter 3 LMS Exam Bank",
            bulletPoints: ["Internal authoring content only"],
            notes: [],
          },
        ],
      },
    });

    expect(imported.modules.map((module) => module.title)).toEqual([
      "Chapter 1: Welcome, Course Promise, and Why Incident Investigation Matters",
      "Chapter 2: What Counts as a Process Safety Incident, Near Miss, or Weak Signal?",
    ]);
    expect(imported.modules[1]?.slides.map((slide) => slide.title)).toEqual([
      "Chapter 2: What Counts as a Process Safety Incident, Near Miss, or Weak Signal?",
      "Chapter 2 LMS Exam Bank",
      "Chapter 3 LMS Exam Bank",
    ]);
  });

  it("merges consecutive continuation divider slides into one module", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/qra-deck.pptx",
      courseTitle: "QRA, Consequence Modelling and Emergency Decision-Making Basis",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title: "Course intro",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 2,
            title: "Chapter 1 — Why QRA Matters (1/2)",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 3,
            title: "Chapter 1 — Why QRA Matters (2/2)",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 4,
            title: "Why high-hazard facilities need structured risk evidence",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 5,
            title: "Chapter 2 — Risk Language, Risk Criteria and Tolerability (1/2)",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 6,
            title: "Chapter 2 — Risk Language, Risk Criteria and Tolerability (2/2)",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 7,
            title: "Risk tolerability in practice",
            bulletPoints: [],
            notes: [],
          },
        ],
      },
    });

    expect(imported.modules.map((module) => module.title)).toEqual([
      "Chapter 1: Why QRA Matters",
      "Chapter 2: Risk Language, Risk Criteria and Tolerability",
    ]);
    expect(imported.modules[0]?.slides.map((slide) => slide.title)).toEqual([
      "Course intro",
      "Chapter 1 — Why QRA Matters (1/2)",
      "Chapter 1 — Why QRA Matters (2/2)",
      "Why high-hazard facilities need structured risk evidence",
    ]);
    expect(imported.modules[1]?.slides).toHaveLength(3);
  });

  it("treats audience-level title slides as module boundaries when no chapter labels are present", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/hazard-identification.pptx",
      courseTitle:
        "Hazard Identification and Process Safety Engineering: A Practical Barrier-Based Training Guide",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title: "HAZID as the Foundation of the Safety Case",
            bulletPoints: ["Audience level: Advanced", "Explain why HAZID comes first."],
            notes: [],
          },
          {
            slideNumber: 2,
            title: "Chapter intent",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 3,
            title: "Preparing for a HAZID Study",
            bulletPoints: ["Audience level: Intermediate", "Define the study basis."],
            notes: [],
          },
          {
            slideNumber: 4,
            title: "Scope and boundaries",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 5,
            title: "Appendix A",
            bulletPoints: ["Audience level: Reference", "Use the supporting templates."],
            notes: [],
          },
          {
            slideNumber: 6,
            title: "Template set overview",
            bulletPoints: [],
            notes: [],
          },
        ],
      },
    });

    expect(imported.modules.map((module) => module.title)).toEqual([
      "HAZID as the Foundation of the Safety Case",
      "Preparing for a HAZID Study",
      "Appendix A",
    ]);
    expect(imported.modules[2]?.slides.map((slide) => slide.title)).toEqual([
      "Appendix A",
      "Template set overview",
    ]);
  });

  it("treats an appendix divider slide as its own module", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/fire-explosion-basis.pptx",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title: "Gas Dispersion, Fires, Explosions and Major Fire Hazards",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 2,
            title: "Chapter 1: The Release",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 3,
            title: "How loss of containment begins",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 4,
            title: "Appendix — Plain-English Hazard Appreciation Toolkit",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 5,
            title: "A.1 Plain-English Glossary",
            bulletPoints: [],
            notes: [],
          },
        ],
      },
    });

    expect(imported.modules.map((module) => module.title)).toEqual([
      "Chapter 1: The Release",
      "Appendix: Plain-English Hazard Appreciation Toolkit",
    ]);
    expect(imported.modules[1]?.slides.map((slide) => slide.title)).toEqual([
      "Appendix — Plain-English Hazard Appreciation Toolkit",
      "A.1 Plain-English Glossary",
    ]);
  });

  it("folds audience-level course intro slides into the first real chapter module", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/nfha.pptx",
      courseTitle:
        "Hazard Identification and Non-Flammable Hazards Assessment: A Practical Training Course in Process Safety and Major Accident Risk",
      courseSlug: "hazard-identification-and-non-flammable-hazards-assessment",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title:
              "Hazard Identification and Non-Flammable Hazards Assessment: A Practical Training Course in Process Safety and Major Accident Risk",
            bulletPoints: ["Audience level: Intermediate", "Course orientation"],
            notes: [],
          },
          {
            slideNumber: 2,
            title: "What this course is about",
            bulletPoints: ["Course overview"],
            notes: [],
          },
          {
            slideNumber: 3,
            title: "Chapter 1: Foundations of NFHA and the Safety Case Mindset",
            bulletPoints: ["Audience level: Advanced", "Chapter objectives"],
            notes: [],
          },
          {
            slideNumber: 4,
            title: "Chapter 2: Regulatory Architecture and Standards for NFHA",
            bulletPoints: ["Audience level: Intermediate", "Regulatory context"],
            notes: [],
          },
        ],
      },
    });

    expect(imported.modules.map((module) => module.title)).toEqual([
      "Chapter 1: Foundations of NFHA and the Safety Case Mindset",
      "Chapter 2: Regulatory Architecture and Standards for NFHA",
    ]);
    expect(imported.modules[0]?.slides.map((slide) => slide.title)).toEqual([
      "Hazard Identification and Non-Flammable Hazards Assessment: A Practical Training Course in Process Safety and Major Accident Risk",
      "What this course is about",
      "Chapter 1: Foundations of NFHA and the Safety Case Mindset",
    ]);
  });

  it("folds a generic course introduction boundary slide into the first real chapter module", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/practical-process-safety.pptx",
      courseTitle:
        "Practical Process Safety: Permit-to-Work, Confined Space and Gas Testing",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title: "Course introduction",
            bulletPoints: ["Orientation"],
            notes: [],
          },
          {
            slideNumber: 2,
            title:
              "Practical Process Safety: Permit-to-Work, Confined Space and Gas Testing",
            bulletPoints: ["Audience level: Intermediate", "Context"],
            notes: [],
          },
          {
            slideNumber: 3,
            title: "Chapter 1 — Why safety is different",
            bulletPoints: ["Audience level: Advanced", "Chapter objectives"],
            notes: [],
          },
          {
            slideNumber: 4,
            title: "Chapter 2 — The language of risk",
            bulletPoints: ["Audience level: Intermediate", "Key terms"],
            notes: [],
          },
        ],
      },
    });

    expect(imported.modules.map((module) => module.title)).toEqual([
      "Chapter 1: Why safety is different",
      "Chapter 2: The language of risk",
    ]);
    expect(imported.modules[0]?.slides.map((slide) => slide.title)).toEqual([
      "Course introduction",
      "Practical Process Safety: Permit-to-Work, Confined Space and Gas Testing",
      "Chapter 1 — Why safety is different",
    ]);
  });

  it("uses explicit course description overrides when provided", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/overrides.pptx",
      courseShortDescription: "Plain-English QRA training for engineers and HSE leaders.",
      courseDescription:
        "A practical specialist course covering consequence modelling, risk interpretation, uncertainty, and emergency decision support.",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title: "Course intro",
            bulletPoints: [],
            notes: [],
          },
          {
            slideNumber: 2,
            title: "Chapter 1: Overview",
            bulletPoints: [],
            notes: [],
          },
        ],
      },
    });

    expect(imported.shortDescription).toBe(
      "Plain-English QRA training for engineers and HSE leaders.",
    );
    expect(imported.description).toBe(
      "A practical specialist course covering consequence modelling, risk interpretation, uncertainty, and emergency decision support.",
    );
  });

  it("imports a deck with no section dividers as one short-course module", () => {
    const imported = buildCourseFromPptxDeck({
      sourcePath: "C:/training/introduction-to-alarp.pptx",
      courseTitle: "Introduction to ALARP Demonstration",
      deck: {
        slides: [
          {
            slideNumber: 1,
            title: "Introduction to",
            bulletPoints: ["Build clearer, more defensible ALARP decisions."],
            notes: ["Course opening note."],
          },
          {
            slideNumber: 2,
            title: "Evidence to decision pathway",
            bulletPoints: ["Scenario evidence", "Option consideration", "ALARP judgement"],
            notes: ["Explain the method."],
          },
        ],
      },
    });

    expect(imported.modules).toHaveLength(1);
    expect(imported.modules[0]?.title).toBe("Introduction to ALARP Demonstration");
    expect(imported.modules[0]?.slug).toBe("introduction-to-alarp-demonstration");
    expect(imported.modules[0]?.slides.map((slide) => slide.slideNumber)).toEqual([1, 2]);
  });
});
