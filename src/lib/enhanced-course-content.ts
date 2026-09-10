export type EnhancedSlideContent = {
  narrationText: string;
  keyIdea: string;
  pauseCue: string;
  transitionText: string;
  activityPrompt: string;
  misconceptionPrompt: string;
  sourceNotes: string[];
  bookPlaceholder: string;
  courseBook: MatchedCourseBookSection | null;
};

type StructuredNotes = {
  narration: string[];
  keyIdea: string[];
  pauseCue: string[];
  transition: string[];
  activity: string[];
  misconception: string[];
  sources: string[];
  unlabelled: string[];
};

type CourseBookParagraph = {
  styleId: string;
  text: string;
};

export type CourseBookSection = {
  title: string;
  styleId: string;
  level: number;
  sortOrder: number;
  paragraphs: string[];
  sourceSlideNumber?: number;
};

export type MatchedCourseBookSection = CourseBookSection & {
  matchStatus: "matched" | "fallback";
  matchScore: number;
};

type NoteSection = keyof StructuredNotes;

const SECTION_LABELS: Array<{
  section: NoteSection;
  pattern: RegExp;
}> = [
  { section: "narration", pattern: /^(?:youtube\s+)?narration\b/i },
  { section: "keyIdea", pattern: /^(?:key\s+idea|key\s+point|main\s+point)\b/i },
  { section: "pauseCue", pattern: /^(?:pause\s+cue|pause|reflection)\b/i },
  { section: "transition", pattern: /^transition\b/i },
  { section: "activity", pattern: /^(?:activity|exercise|learner\s+task|discussion)\b/i },
  { section: "misconception", pattern: /^(?:misconception|common\s+mistake|watch\s+for)\b/i },
  { section: "sources", pattern: /^(?:\[?sources?\]?|references?)\b/i },
];

function emptyStructuredNotes(): StructuredNotes {
  return {
    narration: [],
    keyIdea: [],
    pauseCue: [],
    transition: [],
    activity: [],
    misconception: [],
    sources: [],
    unlabelled: [],
  };
}

function cleanLine(value: string) {
  return value
    .replace(/^\s*[-*•]\s*/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitNotes(notes: string[]) {
  return notes.flatMap((note) => note.split(/\r?\n/u)).map(cleanLine).filter(Boolean);
}

function consumeSectionLabel(line: string) {
  for (const label of SECTION_LABELS) {
    const match = label.pattern.exec(line);

    if (!match) {
      continue;
    }

    const remainder = line.slice(match[0].length).replace(/^\s*[\]:\-–—]+\s*/u, "").trim();

    return {
      section: label.section,
      remainder,
    };
  }

  return null;
}

function joinSentences(values: string[]) {
  return values.map(cleanLine).filter(Boolean).join(" ");
}

function headingLevel(styleId: string) {
  const match = /^Heading([1-4])$/iu.exec(styleId);

  return match ? Number(match[1]) : 0;
}

function sourceSlideNumber(value: string) {
  const match = /\bSlide\s+(\d+)\b/iu.exec(value);

  return match ? Number(match[1]) : null;
}

function cleanFigureTitle(value: string) {
  return value.replace(/^Figure\s+\d+(?:\.\d+)*\s+(?:-|--|\u2013|\u2014)\s*/iu, "").trim();
}

function isFigureCaption(paragraph: CourseBookParagraph) {
  return (
    /^(?:(?:Figure)?Caption|unstyled)$/iu.test(paragraph.styleId) &&
    /^Figure\s+\d/iu.test(paragraph.text)
  );
}

function isFigureIntro(paragraph: CourseBookParagraph) {
  return /^FigureIntro$/iu.test(paragraph.styleId);
}

function isFigureLeadIn(paragraph: CourseBookParagraph) {
  return /^(?:This\s+(?:connects|leads)(?:\s+directly)?\s+to\s+Figure\s+\d+(?:\.\d+)*\b|Figure\s+\d+(?:\.\d+)*(?:\s+(?:develops|introduces|preserves|shows|illustrates|supports)|,\s+which\s+(?:develops|introduces|preserves|shows|illustrates|supports))\b)/iu.test(
    paragraph.text,
  );
}

function isCourseBookParagraph(value: unknown): value is CourseBookParagraph {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Record<string, unknown>;

  return typeof candidate.styleId === "string" && typeof candidate.text === "string";
}

export function buildCourseBookSectionsFromJson(value: unknown): CourseBookSection[] {
  const maybeParagraphs =
    value && typeof value === "object" && "paragraphs" in value
      ? (value as { paragraphs?: unknown }).paragraphs
      : value;
  const paragraphs = Array.isArray(maybeParagraphs)
    ? maybeParagraphs.filter(isCourseBookParagraph)
    : [];
  const sections: CourseBookSection[] = [];
  let currentSection: CourseBookSection | null = null;
  let skipParagraphIndex: number | null = null;
  let pendingFigureIntroductions: string[] = [];

  for (let index = 0; index < paragraphs.length; index += 1) {
    if (skipParagraphIndex === index) {
      continue;
    }

    const paragraph = paragraphs[index];
    const nextParagraph = paragraphs[index + 1];
    const nextSourceNote = nextParagraph?.text ?? "";
    const slideNumber = isFigureCaption(paragraph) ? sourceSlideNumber(nextSourceNote) : null;
    const level = headingLevel(paragraph.styleId);

    if (isFigureIntro(paragraph)) {
      pendingFigureIntroductions.push(paragraph.text);
      continue;
    }

    if (!slideNumber && isFigureLeadIn(paragraph)) {
      pendingFigureIntroductions.push(paragraph.text);
      continue;
    }

    if (slideNumber) {
      const figureParagraphs = [...pendingFigureIntroductions, paragraph.text, nextSourceNote];
      const shouldAttachToCurrentSection =
        /^(?:(?:Figure)?Caption|unstyled)$/iu.test(paragraph.styleId) &&
        currentSection &&
        currentSection.sourceSlideNumber === undefined;

      if (shouldAttachToCurrentSection && currentSection) {
        currentSection.sourceSlideNumber = slideNumber;
        currentSection.paragraphs.push(...figureParagraphs);
      } else {
        currentSection = {
          title: cleanFigureTitle(paragraph.text),
          styleId: paragraph.styleId,
          level: 3,
          sortOrder: sections.length + 1,
          paragraphs: figureParagraphs,
          sourceSlideNumber: slideNumber,
        };
        sections.push(currentSection);
      }

      pendingFigureIntroductions = [];
      skipParagraphIndex = index + 1;
      continue;
    }

    if (pendingFigureIntroductions.length) {
      if (level === 0) {
        pendingFigureIntroductions.push(paragraph.text);
        continue;
      }

      currentSection?.paragraphs.push(...pendingFigureIntroductions);
      pendingFigureIntroductions = [];
    }

    if (level > 0) {
      currentSection = {
        title: paragraph.text,
        styleId: paragraph.styleId,
        level,
        sortOrder: sections.length + 1,
        paragraphs: [],
      };
      sections.push(currentSection);
      continue;
    }

    if (!currentSection) {
      currentSection = {
        title: "Course book introduction",
        styleId: "unstyled",
        level: 0,
        sortOrder: sections.length + 1,
        paragraphs: [],
      };
      sections.push(currentSection);
    }

    currentSection.paragraphs.push(paragraph.text);
  }

  return sections.filter((section) => section.title || section.paragraphs.length);
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "for",
  "from",
  "how",
  "in",
  "into",
  "is",
  "it",
  "of",
  "on",
  "or",
  "the",
  "this",
  "to",
  "what",
  "when",
  "why",
  "with",
]);

function tokenise(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/gu, " ")
    .split(/\s+/u)
    .map((token) => token.trim())
    .filter((token) => token.length > 2 && !STOP_WORDS.has(token));
}

function normaliseMatchTitle(value: string) {
  return value
    .toLowerCase()
    .replace(/[\u2018\u2019]/gu, "'")
    .replace(/[\u201C\u201D]/gu, '"')
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

function scoreSection(input: {
  slideText: string;
  section: CourseBookSection;
}) {
  const slideTokens = new Set(tokenise(input.slideText));
  const sectionTokens = new Set(
    tokenise([input.section.title, ...input.section.paragraphs.slice(0, 8)].join(" ")),
  );

  if (!slideTokens.size || !sectionTokens.size) {
    return 0;
  }

  let matches = 0;

  for (const token of slideTokens) {
    if (sectionTokens.has(token)) {
      matches += 1;
    }
  }

  const titleBonus = tokenise(input.section.title).some((token) => slideTokens.has(token)) ? 0.18 : 0;

  return matches / Math.max(slideTokens.size, 1) + titleBonus;
}

function isBreakSlideTitle(value: string) {
  return /^break\b/iu.test(value.trim());
}

export function matchCourseBookSectionToSlide(input: {
  sections: CourseBookSection[];
  slideTitle: string;
  bulletPoints: string[];
  slideNumber: number;
  totalSlides: number;
}): MatchedCourseBookSection | null {
  if (!input.sections.length) {
    return null;
  }

  const normalisedSlideTitle = normaliseMatchTitle(input.slideTitle);
  const titleMatch = input.sections.find(
    (section) =>
      normalisedSlideTitle.length > 0 &&
      normaliseMatchTitle(section.title) === normalisedSlideTitle,
  );

  if (titleMatch) {
    return {
      ...titleMatch,
      matchStatus: "matched",
      matchScore: 1,
    };
  }

  const slideNumberMatch = input.sections.find(
    (section) => section.sourceSlideNumber === input.slideNumber,
  );

  if (slideNumberMatch) {
    return {
      ...slideNumberMatch,
      matchStatus: "matched",
      matchScore: 1,
    };
  }

  if (isBreakSlideTitle(input.slideTitle)) {
    return null;
  }

  const candidateSections = input.sections.some((section) => section.sourceSlideNumber !== undefined)
    ? input.sections.filter((section) => section.sourceSlideNumber === undefined)
    : input.sections;

  if (!candidateSections.length) {
    return null;
  }

  const slideText = [input.slideTitle, ...input.bulletPoints].join(" ");
  const scored = candidateSections
    .map((section) => ({
      section,
      score: scoreSection({ slideText, section }),
    }))
    .sort((left, right) => right.score - left.score);
  const best = scored[0];

  if (best && best.score >= 0.28) {
    return {
      ...best.section,
      matchStatus: "matched",
      matchScore: Number(best.score.toFixed(2)),
    };
  }

  const fallbackIndex = Math.min(
    candidateSections.length - 1,
    Math.max(
      0,
      Math.floor(((input.slideNumber - 1) / Math.max(input.totalSlides, 1)) * candidateSections.length),
    ),
  );

  return {
    ...candidateSections[fallbackIndex],
    matchStatus: "fallback",
    matchScore: best ? Number(best.score.toFixed(2)) : 0,
  };
}

export function parseSlideNotesForEnhancedContent(notes: string[]) {
  const structured = emptyStructuredNotes();
  let activeSection: NoteSection | null = null;

  for (const line of splitNotes(notes)) {
    const labelled = consumeSectionLabel(line);

    if (labelled) {
      activeSection = labelled.section;

      if (labelled.remainder) {
        structured[activeSection].push(labelled.remainder);
      }

      continue;
    }

    if (activeSection) {
      structured[activeSection].push(line);
      continue;
    }

    structured.unlabelled.push(line);
  }

  return structured;
}

export function buildEnhancedSlideContent(input: {
  moduleTitle: string;
  slideTitle: string;
  slideNumber: number;
  bulletPoints: string[];
  notes: string[];
  courseBookSection?: MatchedCourseBookSection | null;
}): EnhancedSlideContent {
  const structured = parseSlideNotesForEnhancedContent(input.notes);
  const unlabelledNarration = joinSentences(structured.unlabelled);
  const firstBullet = input.bulletPoints.map(cleanLine).find(Boolean) ?? "";
  const keyIdea =
    joinSentences(structured.keyIdea) ||
    firstBullet ||
    input.slideTitle ||
    `Slide ${input.slideNumber}`;
  const pauseCue = joinSentences(structured.pauseCue);
  const activityPrompt =
    joinSentences(structured.activity) ||
    pauseCue ||
    `Pause and identify one decision, assumption, or question this slide raises for ${input.moduleTitle}.`;

  return {
    narrationText: joinSentences(structured.narration) || unlabelledNarration,
    keyIdea,
    pauseCue,
    transitionText: joinSentences(structured.transition),
    activityPrompt,
    misconceptionPrompt:
      joinSentences(structured.misconception) ||
      "Check that the slide is being used as learning evidence, not as a final design or approval instruction.",
    sourceNotes: structured.sources.map(cleanLine).filter(Boolean),
    bookPlaceholder:
      input.courseBookSection
        ? "This section is matched from the uploaded course book for the current slide."
        : "When the Word course book is added, this lesson will show the matched reading, worked examples, glossary terms, and source references here.",
    courseBook: input.courseBookSection ?? null,
  };
}
