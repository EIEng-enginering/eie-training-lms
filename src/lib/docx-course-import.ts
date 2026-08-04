import fs from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { slugify } from "./utils";

export type SourceParagraph = {
  styleId: string;
  text: string;
};

export type ImportedModuleSection = {
  title: string;
  paragraphs: string[];
};

export type ImportedModule = {
  title: string;
  slug: string;
  shortDescription: string;
  description: string;
  sections: ImportedModuleSection[];
};

type ImportedCourseStructure = {
  title: string;
  slug: string;
  shortDescription: string;
  description: string;
  modules: ImportedModule[];
};

function decodeEntities(input: string) {
  return input
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
}

function normaliseWhitespace(input: string) {
  return input.replace(/\s+/gu, " ").trim();
}

function stripControlMarkup(input: string) {
  return input.replace(/<[^>]+>/gu, " ");
}

function truncateText(input: string, maxLength: number) {
  if (input.length <= maxLength) {
    return input;
  }

  return `${input.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function deriveCourseTitleFromFileName(fileName: string) {
  const baseName = path.basename(fileName, path.extname(fileName));
  const withoutPrefix = baseName
    .replace(/^T-\d{3,}-\d{2}-\d{2}-Book-/iu, "")
    .replace(/\s+Rev\s+[A-Z]$/iu, "")
    .replace(/[_-]+/gu, " ");

  return normaliseWhitespace(withoutPrefix)
    .replace(/\bfea\b/giu, "FEA")
    .replace(/\bfsa\b/giu, "FSA")
    .replace(/\b[A-Za-z]/gu, (match) => match.toUpperCase());
}

function paragraphTextOf(block: string) {
  const textRuns = [...block.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gu)]
    .map((match) => decodeEntities(match[1]))
    .join("");

  return normaliseWhitespace(textRuns || stripControlMarkup(block));
}

export async function parseDocxParagraphs(filePath: string): Promise<SourceParagraph[]> {
  const buffer = await fs.readFile(filePath);
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("word/document.xml")?.async("text");

  if (!xml) {
    throw new Error("The Word document does not contain a readable main document part.");
  }

  const paragraphs = [...xml.matchAll(/<w:p\b[\s\S]*?<\/w:p>/gu)];

  return paragraphs
    .map((match) => {
      const block = match[0];
      const styleId = /<w:pStyle[^>]*w:val="([^"]+)"\/?>/iu.exec(block)?.[1] ?? "unstyled";
      const text = paragraphTextOf(block);

      return {
        styleId,
        text,
      };
    })
    .filter((paragraph) => paragraph.text && !paragraph.styleId.startsWith("TOC"))
    .filter((paragraph) => !paragraph.text.startsWith("<w:tab "))
    .filter((paragraph) => paragraph.text !== "????" && paragraph.text !== "???" && paragraph.text !== "??");
}

export function isModuleHeading(paragraph: SourceParagraph) {
  if (!paragraph.text) {
    return false;
  }

  if (/^How to use this outline/iu.test(paragraph.text)) {
    return true;
  }

  if (!/^Heading\d$/iu.test(paragraph.styleId)) {
    return false;
  }

  return /^(Chapter\s+(?:\d+|[A-Z]))\b/iu.test(paragraph.text);
}

function isSubsectionHeading(paragraph: SourceParagraph) {
  return /^Heading[2-4]$/iu.test(paragraph.styleId) && !isModuleHeading(paragraph);
}

function createDescription(paragraphs: string[], fallback: string) {
  const text = normaliseWhitespace(paragraphs.join(" "));

  if (!text) {
    return fallback;
  }

  return truncateText(text, 240);
}

export function splitParagraphIntoSummary(paragraph: string) {
  const firstSentence = paragraph
    .split(/(?<=[.!?])\s+/u)
    .map((segment) => segment.trim())
    .find(Boolean);

  return truncateText(firstSentence || paragraph, 180);
}

export function buildModulesFromParagraphs(paragraphs: SourceParagraph[]): ImportedModule[] {
  const modules: ImportedModule[] = [];
  let currentModule: ImportedModule | null = null;
  let currentSection: ImportedModuleSection | null = null;

  const ensureSection = () => {
    if (!currentModule) {
      return null;
    }

    if (!currentSection) {
      currentSection = {
        title: "Overview",
        paragraphs: [],
      };
      currentModule.sections.push(currentSection);
    }

    return currentSection;
  };

  for (const paragraph of paragraphs) {
    if (isModuleHeading(paragraph)) {
      currentModule = {
        title: paragraph.text,
        slug: slugify(paragraph.text),
        shortDescription: "",
        description: "",
        sections: [],
      };
      currentSection = {
        title: "Overview",
        paragraphs: [],
      };
      currentModule.sections.push(currentSection);
      modules.push(currentModule);
      continue;
    }

    if (!currentModule) {
      continue;
    }

    if (isSubsectionHeading(paragraph)) {
      currentSection = {
        title: paragraph.text,
        paragraphs: [],
      };
      currentModule.sections.push(currentSection);
      continue;
    }

    ensureSection()?.paragraphs.push(paragraph.text);
  }

  return modules
    .map((module) => {
      const contentParagraphs = module.sections.flatMap((section) => section.paragraphs);
      const fallbackDescription = `${module.title} delivers structured EIE Training content built directly from the imported engineering training source.`;

      return {
        ...module,
        shortDescription: createDescription(contentParagraphs.slice(0, 2), fallbackDescription),
        description: createDescription(contentParagraphs.slice(0, 6), fallbackDescription),
        sections: module.sections.filter((section) => section.paragraphs.length > 0 || section.title !== "Overview"),
      };
    })
    .filter((module) => module.sections.length > 0);
}

export function buildCourseFromParagraphs(input: {
  courseTitle: string;
  courseSlug?: string;
  paragraphs: SourceParagraph[];
}) {
  const modules = buildModulesFromParagraphs(input.paragraphs);
  const firstModuleText = modules[0]?.sections.flatMap((section) => section.paragraphs).slice(0, 4) ?? [];
  const courseSlug = input.courseSlug || slugify(input.courseTitle);
  const defaultDescription =
    "Professional EIE Training content imported from a structured engineering source document and split into learner-ready modules.";

  const course: ImportedCourseStructure = {
    title: input.courseTitle,
    slug: courseSlug,
    shortDescription: createDescription(firstModuleText.slice(0, 2), defaultDescription),
    description: createDescription(firstModuleText, defaultDescription),
    modules,
  };

  return course;
}

export function buildTextSlidesForModule(module: ImportedModule) {
  const subsectionTitles = module.sections
    .map((section) => section.title)
    .filter((title) => title !== "Overview")
    .slice(0, 6);
  const overviewParagraphs = module.sections[0]?.paragraphs.slice(0, 4) ?? [];
  const slides: Array<{
    slideNumber: number;
    title: string;
    bulletPoints: string[];
    notes: string[];
  }> = [];

  slides.push({
    slideNumber: 1,
    title: module.title,
    bulletPoints: subsectionTitles.length
      ? subsectionTitles
      : overviewParagraphs.map(splitParagraphIntoSummary).slice(0, 5),
    notes: overviewParagraphs,
  });

  let slideNumber = 2;

  for (const section of module.sections) {
    if (section.title === "Overview" && !section.paragraphs.length) {
      continue;
    }

    const paragraphGroups: string[][] = [];

    for (let index = 0; index < section.paragraphs.length; index += 4) {
      paragraphGroups.push(section.paragraphs.slice(index, index + 4));
    }

    for (const [groupIndex, paragraphGroup] of paragraphGroups.entries()) {
      if (!paragraphGroup.length) {
        continue;
      }

      slides.push({
        slideNumber,
        title:
          section.title === "Overview"
            ? groupIndex === 0
              ? `${module.title} Overview`
              : `${module.title} Overview (Part ${groupIndex + 1})`
            : groupIndex === 0
              ? section.title
              : `${section.title} (Part ${groupIndex + 1})`,
        bulletPoints: paragraphGroup.map(splitParagraphIntoSummary).slice(0, 5),
        notes: paragraphGroup,
      });
      slideNumber += 1;
    }
  }

  return slides;
}
