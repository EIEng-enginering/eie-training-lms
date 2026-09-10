import fs from "node:fs/promises";
import path from "node:path";
import { CourseBookStatus, CourseEnhancementStatus } from "@prisma/client";
import { parseDocxParagraphs, type SourceParagraph } from "../src/lib/docx-course-import";
import { prisma } from "../src/lib/prisma";
import { getPrivateUploadDir, resolvePrivatePath, writePrivateFile } from "../src/lib/storage";
import { slugify } from "../src/lib/utils";

type ImportOptions = {
  source: string;
  courseSlug: string;
};

type ParsedChapter = {
  title: string;
  styleId: string;
  sortOrder: number;
  paragraphCount: number;
  preview: string[];
};

function parseArgs(argv: string[]): ImportOptions {
  const options: Partial<ImportOptions> = {};

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === "--source" && next) {
      options.source = next;
      index += 1;
      continue;
    }

    if (arg === "--course-slug" && next) {
      options.courseSlug = next;
      index += 1;
    }
  }

  if (!options.source || !options.courseSlug) {
    throw new Error("Usage: tsx scripts/import-course-book.ts --source <book.docx> --course-slug <course-slug>");
  }

  return {
    source: path.resolve(options.source),
    courseSlug: options.courseSlug,
  };
}

function isHeading(paragraph: SourceParagraph) {
  return /^Heading[1-4]$/iu.test(paragraph.styleId);
}

function buildChapterOutline(paragraphs: SourceParagraph[]): ParsedChapter[] {
  const chapters: ParsedChapter[] = [];
  let current: ParsedChapter | null = null;

  for (const paragraph of paragraphs) {
    if (isHeading(paragraph)) {
      current = {
        title: paragraph.text,
        styleId: paragraph.styleId,
        sortOrder: chapters.length + 1,
        paragraphCount: 0,
        preview: [],
      };
      chapters.push(current);
      continue;
    }

    if (!current) {
      continue;
    }

    current.paragraphCount += 1;

    if (current.preview.length < 3) {
      current.preview.push(paragraph.text);
    }
  }

  return chapters;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const sourceStat = await fs.stat(options.source);

  if (!sourceStat.isFile() || path.extname(options.source).toLowerCase() !== ".docx") {
    throw new Error("Course books must be uploaded as .docx files.");
  }

  const course = await prisma.course.findUnique({
    where: { slug: options.courseSlug },
    select: {
      id: true,
      title: true,
      slug: true,
      enhancementStatus: true,
    },
  });

  if (!course) {
    throw new Error(`No course found for slug "${options.courseSlug}".`);
  }

  const sourceBuffer = await fs.readFile(options.source);
  const paragraphs = await parseDocxParagraphs(options.source);
  const chapters = buildChapterOutline(paragraphs);
  const importedAt = new Date();
  const storageFileName = `${slugify(path.basename(options.source, ".docx"))}-${importedAt
    .toISOString()
    .replace(/[:.]/g, "-")}.docx`;
  const privatePath = resolvePrivatePath(
    getPrivateUploadDir(),
    "course-books",
    course.id,
    storageFileName,
  );

  await writePrivateFile(privatePath, sourceBuffer);

  const nextEnhancementStatus = CourseEnhancementStatus.READY;

  await prisma.$transaction([
    prisma.courseBookSource.upsert({
      where: { courseId: course.id },
      create: {
        courseId: course.id,
        status: CourseBookStatus.READY,
        originalFileName: path.basename(options.source),
        originalPrivatePath: privatePath,
        extractedTextJson: {
          paragraphs,
        },
        parsedStructureJson: {
          importedAt: importedAt.toISOString(),
          sourceByteLength: sourceStat.size,
          paragraphCount: paragraphs.length,
          headingCount: chapters.length,
          chapters,
        },
        uploadedAt: importedAt,
        adminNote:
          "Imported as the private Word course-book source for matched lesson reading and PDF course-book download.",
      },
      update: {
        status: CourseBookStatus.READY,
        originalFileName: path.basename(options.source),
        originalPrivatePath: privatePath,
        extractedTextJson: {
          paragraphs,
        },
        parsedStructureJson: {
          importedAt: importedAt.toISOString(),
          sourceByteLength: sourceStat.size,
          paragraphCount: paragraphs.length,
          headingCount: chapters.length,
          chapters,
        },
        uploadedAt: importedAt,
        adminNote:
          "Imported as the private Word course-book source for matched lesson reading and PDF course-book download.",
      },
    }),
    prisma.course.update({
      where: { id: course.id },
      data: {
        enhancementStatus: nextEnhancementStatus,
        enhancementVersion: {
          increment: 1,
        },
      },
    }),
  ]);

  console.log(
    JSON.stringify(
      {
        course: {
          title: course.title,
          slug: course.slug,
        },
        book: {
          fileName: path.basename(options.source),
          privatePath,
          paragraphCount: paragraphs.length,
          headingCount: chapters.length,
          status: CourseBookStatus.READY,
        },
        enhancementStatus: nextEnhancementStatus,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
