import path from "node:path";
import type { ExtractedSlideDeck } from "./pptx";
import { slugify } from "./utils";

type ImportedPptxModule = {
  title: string;
  slug: string;
  shortDescription: string;
  description: string;
  slides: ExtractedSlideDeck["slides"];
  estimatedMinutes: number;
};

type ImportedPptxCourse = {
  title: string;
  slug: string;
  shortDescription: string;
  description: string;
  modules: ImportedPptxModule[];
};

const BOUNDARY_IDENTIFIER_PATTERN = String.raw`(?:\d+|[A-Z]|[IVXLCDM]+)`;
const APPENDIX_IDENTIFIER_PATTERN = String.raw`(?:[A-Z])`;
const APPENDIX_BOUNDARY_PATTERN = String.raw`appendix(?:\s+${APPENDIX_IDENTIFIER_PATTERN})?(?:\s*(?::|[-\u2013\u2014])\s*|\s*$)`;
const AUDIENCE_LEVEL_PATTERN = /^audience(?:\s+level)?\s*:/iu;
const BOUNDARY_PATTERN = new RegExp(
  String.raw`^(?:${APPENDIX_BOUNDARY_PATTERN}|(chapter|section|part|module)\s+${BOUNDARY_IDENTIFIER_PATTERN}\b)`,
  "iu",
);
const CONTINUATION_SUFFIX_PATTERN =
  /\s*\((?:\d+\s*\/\s*\d+|part\s+\d+\s+of\s+\d+)\)\s*$/iu;

function normaliseWhitespace(input: string) {
  return input.replace(/\s+/gu, " ").trim();
}

function truncateText(input: string, maxLength: number) {
  const normalised = normaliseWhitespace(input);

  if (normalised.length <= maxLength) {
    return normalised;
  }

  return `${normalised.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

function cleanDescriptionSegment(input: string) {
  return normaliseWhitespace(
    input
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&quot;", '"')
      .replaceAll("&apos;", "'")
      .replaceAll("&amp;", "&")
      .replace(/<[^>]+>/gu, " "),
  );
}

function stripBoundaryPrefix(title: string) {
  return normaliseWhitespace(
    title.replace(
      new RegExp(
        String.raw`^(?:appendix(?:\s+${APPENDIX_IDENTIFIER_PATTERN})?|(chapter|section|part|module)\s+${BOUNDARY_IDENTIFIER_PATTERN})\s*(?::|[-\u2013\u2014])?\s*`,
        "iu",
      ),
      "",
    ),
  );
}

function normaliseBoundaryTitle(rawTitle: string) {
  const normalised = normaliseWhitespace(rawTitle);
  const match = new RegExp(
    String.raw`^(appendix|chapter|section|part|module)(?:\s+(${BOUNDARY_IDENTIFIER_PATTERN}))?\s*(?::|[-\u2013\u2014])\s*(.*)$|^(appendix)\s*$`,
    "iu",
  ).exec(normalised);

  if (!match) {
    return normalised;
  }

  const label = match[1] || match[4];
  const identifier = match[2];
  const remainder = match[3] || "";
  const prefixLabel = `${label.charAt(0).toUpperCase()}${label.slice(1).toLowerCase()}`;
  const prefix = identifier ? `${prefixLabel} ${identifier.toUpperCase()}` : prefixLabel;
  const cleanedRemainder = normaliseWhitespace(remainder).replace(CONTINUATION_SUFFIX_PATTERN, "");

  return cleanedRemainder ? `${prefix}: ${cleanedRemainder}` : prefix;
}

function isMetaLine(input: string) {
  return /^(learning objectives:?|course agenda|agenda|chapter intent|chapter\s+\d+\s+key takeaway|chapter\s+\d+\s+lms exam bank|lms exam bank|key terms(?: to keep consistent)?|audience(?:\s+level)?\s*:.*|summary\b|knowledge check\b|references\b|wrap-up\b|technical background\b|practical application\b|controls and barriers\b)$/iu.test(
    normaliseWhitespace(input),
  );
}

function getSlideTextSegments(slide: ExtractedSlideDeck["slides"][number]) {
  return [slide.title, ...slide.bulletPoints]
    .map((segment) => normaliseWhitespace(segment))
    .filter(Boolean)
    .filter((segment, index, values) => values.indexOf(segment) === index);
}

function getBoundaryLine(slide: ExtractedSlideDeck["slides"][number]) {
  const title = normaliseWhitespace(slide.title);

  if (title && BOUNDARY_PATTERN.test(title) && !isMetaLine(title)) {
    return title;
  }

  const nonTitleSegments = getSlideTextSegments(slide).filter((segment) => segment !== title);
  const boundarySegments = nonTitleSegments.filter(
    (segment) => BOUNDARY_PATTERN.test(segment) && !isMetaLine(segment),
  );

  if (boundarySegments.length !== 1) {
    return null;
  }

  if (isMetaLine(title) || nonTitleSegments.some((segment) => AUDIENCE_LEVEL_PATTERN.test(segment))) {
    return boundarySegments[0] ?? null;
  }

  return null;
}

function isAudienceLevelBoundarySlide(slide: ExtractedSlideDeck["slides"][number]) {
  const title = normaliseWhitespace(slide.title);

  return (
    Boolean(title) &&
    !isMetaLine(title) &&
    getSlideTextSegments(slide).some((segment) => AUDIENCE_LEVEL_PATTERN.test(segment))
  );
}

function getBoundaryKey(slide: ExtractedSlideDeck["slides"][number]) {
  const boundaryLine = getBoundaryLine(slide);

  if (boundaryLine) {
    return normaliseBoundaryTitle(boundaryLine);
  }

  if (isAudienceLevelBoundarySlide(slide)) {
    return normaliseBoundaryTitle(slide.title);
  }

  return null;
}

const INTRO_BOUNDARY_TITLE_PATTERN =
  /^(course\s+introduction|introduction|welcome|overview)$/iu;

function isIntroAudienceBoundarySlide(input: {
  slide: ExtractedSlideDeck["slides"][number];
  previousSlide?: ExtractedSlideDeck["slides"][number];
  courseTitle: string;
  hasLaterConventionalBoundary: boolean;
  boundaryIndex: number;
}) {
  const title = normaliseWhitespace(input.slide.title);
  const matchesCourseTitle =
    title.localeCompare(normaliseWhitespace(input.courseTitle), undefined, {
      sensitivity: "accent",
    }) === 0;
  const previousTitle = normaliseWhitespace(input.previousSlide?.title || "");
  const followsIntroSlide = INTRO_BOUNDARY_TITLE_PATTERN.test(previousTitle);

  return (
    input.boundaryIndex <= 1 &&
    input.hasLaterConventionalBoundary &&
    isAudienceLevelBoundarySlide(input.slide) &&
    (matchesCourseTitle ||
      INTRO_BOUNDARY_TITLE_PATTERN.test(title) ||
      followsIntroSlide)
  );
}

function getBoundaryDescriptor(slide: ExtractedSlideDeck["slides"][number], boundaryLine: string) {
  const candidates = getSlideTextSegments(slide).filter(
    (segment) => segment !== boundaryLine && !BOUNDARY_PATTERN.test(segment) && !isMetaLine(segment),
  );

  return candidates.find((segment) => /[A-Za-z]/u.test(segment)) ?? null;
}

function buildModuleTitle(slide: ExtractedSlideDeck["slides"][number]) {
  const boundaryLine = getBoundaryLine(slide);

  if (!boundaryLine) {
    if (isAudienceLevelBoundarySlide(slide)) {
      return normaliseBoundaryTitle(slide.title) || `Module ${slide.slideNumber}`;
    }

    return normaliseWhitespace(slide.title) || `Module ${slide.slideNumber}`;
  }

  const descriptorInBoundary = stripBoundaryPrefix(boundaryLine);

  if (descriptorInBoundary) {
    return normaliseBoundaryTitle(boundaryLine);
  }

  if (new RegExp(`^${APPENDIX_BOUNDARY_PATTERN}$`, "iu").test(normaliseWhitespace(boundaryLine))) {
    return normaliseBoundaryTitle(boundaryLine);
  }

  const descriptor = getBoundaryDescriptor(slide, boundaryLine);

  if (descriptor) {
    return normaliseBoundaryTitle(`${boundaryLine}: ${descriptor}`);
  }

  return normaliseBoundaryTitle(boundaryLine);
}

function createFallbackCourseTitle(sourcePath: string) {
  const baseName = path.basename(sourcePath, path.extname(sourcePath));

  return normaliseWhitespace(
    baseName
      .replace(/^T-\d{3,}-\d{2}-\d{2}-(?:PP|Book)\s+/iu, "")
      .replace(/\s+Rev\s+[A-Z]$/iu, "")
      .replace(/[_-]+/gu, " "),
  );
}

function buildCourseShortDescription(moduleTitles: string[]) {
  const topics = moduleTitles
    .map(stripBoundaryPrefix)
    .filter(Boolean)
    .slice(0, 4);

  if (!topics.length) {
    return "Professional EIE Training course imported from a PowerPoint source deck.";
  }

  return truncateText(
    `Professional EIE Training covering ${topics.join(", ")}${moduleTitles.length > topics.length ? ", and additional process safety topics" : ""}.`,
    220,
  );
}

function buildCourseDescription(courseTitle: string, moduleTitles: string[]) {
  const topics = moduleTitles
    .map(stripBoundaryPrefix)
    .filter(Boolean)
    .slice(0, 8);

  if (!topics.length) {
    return `${courseTitle} is a professional EIE Training course delivered through secure PowerPoint-based modules with slide notes and learner-ready lesson assets.`;
  }

  return truncateText(
    `${courseTitle} is a professional EIE Training course delivered through secure PowerPoint-based modules with slide notes and learner-ready lesson assets. It covers ${topics.join("; ")}${moduleTitles.length > topics.length ? "; plus additional advanced chapters." : "."}`,
    420,
  );
}

function buildModuleDescriptions(title: string, slides: ExtractedSlideDeck["slides"]) {
  const contentSegments = slides
    .flatMap((slide) => [slide.title, ...slide.bulletPoints, ...slide.notes])
    .map((segment) => cleanDescriptionSegment(segment))
    .filter(Boolean)
    .filter((segment) => !/[<>]/u.test(segment))
    .filter((segment) => !BOUNDARY_PATTERN.test(segment))
    .filter((segment) => !isMetaLine(segment))
    .filter((segment) => !/^[-*•]\s*/u.test(segment))
    .slice(0, 8);
  const topic = stripBoundaryPrefix(title) || title;
  const fallback =
    `This EIE Training module covers ${topic} through secure PowerPoint-based lesson content, teacher notes, and module learning activities.`;

  if (!contentSegments.length) {
    return {
      shortDescription: truncateText(fallback, 220),
      description: truncateText(fallback, 320),
    };
  }

  return {
    shortDescription: truncateText(contentSegments.slice(0, 2).join(" "), 220),
    description: truncateText(contentSegments.join(" "), 320),
  };
}

export function buildCourseFromPptxDeck(input: {
  deck: ExtractedSlideDeck;
  sourcePath: string;
  courseTitle?: string;
  courseSlug?: string;
  courseShortDescription?: string;
  courseDescription?: string;
}) {
  const courseTitle =
    input.courseTitle ||
    normaliseWhitespace(input.deck.slides[0]?.title || "") ||
    createFallbackCourseTitle(input.sourcePath) ||
    "Imported EIE Training Course";
  const hasLaterConventionalBoundary = input.deck.slides
    .slice(1)
    .some((slide) => Boolean(getBoundaryLine(slide)));
  const boundaryIndexes = input.deck.slides
    .map((slide, index) => (getBoundaryKey(slide) ? index : -1))
    .filter((index) => index >= 0);
  const filteredBoundaryIndexes = boundaryIndexes.filter((boundaryIndex) => {
    const slide = input.deck.slides[boundaryIndex];

    if (!slide) {
      return false;
    }

    return !isIntroAudienceBoundarySlide({
      slide,
      previousSlide: input.deck.slides[boundaryIndex - 1],
      courseTitle,
      hasLaterConventionalBoundary,
      boundaryIndex,
    });
  });

  const boundaryGroups = filteredBoundaryIndexes.reduce<
    Array<{ startBoundaryIndex: number; boundaryIndexes: number[]; key: string }>
  >((groups, boundaryIndex) => {
    const slide = input.deck.slides[boundaryIndex];
    const key = getBoundaryKey(slide);

    if (!key) {
      return groups;
    }

    const previousGroup = groups.at(-1);
    const previousBoundaryIndex = previousGroup?.boundaryIndexes.at(-1);

    if (
      previousGroup &&
      previousBoundaryIndex !== undefined &&
      previousBoundaryIndex === boundaryIndex - 1 &&
      previousGroup.key === key
    ) {
      previousGroup.boundaryIndexes.push(boundaryIndex);
      return groups;
    }

    groups.push({
      startBoundaryIndex: boundaryIndex,
      boundaryIndexes: [boundaryIndex],
      key,
    });

    return groups;
  }, []);

  const usesSingleModuleFallback = boundaryGroups.length === 0;
  const moduleRanges = boundaryGroups.length
    ? boundaryGroups.map((group, index) => ({
        startIndex: index === 0 ? 0 : group.startBoundaryIndex,
        boundaryIndex: group.startBoundaryIndex,
        endIndex:
          index < boundaryGroups.length - 1
            ? boundaryGroups[index + 1]!.startBoundaryIndex - 1
            : input.deck.slides.length - 1,
      }))
    : [
        {
          startIndex: 0,
          boundaryIndex: 0,
          endIndex: input.deck.slides.length - 1,
        },
      ];

  const courseSlug = input.courseSlug || slugify(courseTitle);
  const modules: ImportedPptxModule[] = moduleRanges.map((range) => {
    const boundarySlide = input.deck.slides[range.boundaryIndex];
    const sourceSlides = input.deck.slides.slice(range.startIndex, range.endIndex + 1);
    const title = usesSingleModuleFallback ? courseTitle : buildModuleTitle(boundarySlide);
    const moduleSlides = sourceSlides.map((slide, index) => ({
      ...slide,
      slideNumber: index + 1,
    }));
    const descriptions = buildModuleDescriptions(title, moduleSlides);

    return {
      title,
      slug: slugify(title),
      shortDescription: descriptions.shortDescription,
      description: descriptions.description,
      slides: moduleSlides,
      estimatedMinutes: Math.max(20, moduleSlides.length * 4),
    };
  });

  return {
    title: courseTitle,
    slug: courseSlug,
    shortDescription:
      normaliseWhitespace(input.courseShortDescription || "") ||
      buildCourseShortDescription(modules.map((module) => module.title)),
    description:
      normaliseWhitespace(input.courseDescription || "") ||
      buildCourseDescription(courseTitle, modules.map((module) => module.title)),
    modules,
  } satisfies ImportedPptxCourse;
}
