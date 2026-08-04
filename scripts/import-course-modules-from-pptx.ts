import fs from "node:fs/promises";
import path from "node:path";
import {
  AssetStatus,
  AssetType,
  GstMode,
  ModuleStatus,
  Prisma,
  ProductStatus,
  ProductType,
} from "@prisma/client";
import { regeneratePublishedExamsForCourse } from "../src/lib/exam-generation";
import { ensureExamsForCourseAndModules } from "../src/lib/exam-provisioning";
import { extractSlidesFromPptx, renderSlideImagesWithPowerPoint } from "../src/lib/pptx";
import { prisma } from "../src/lib/prisma";
import { getModuleAssetDir, writePrivateFile } from "../src/lib/storage";
import { slugify } from "../src/lib/utils";

type ImportOptions = {
  courseSlug: string;
  sources: string[];
  modulePriceAud: string;
};

type ImportedDeckModule = {
  sourcePath: string;
  title: string;
  slug: string;
  description: string;
  sortKey: number;
  slides: Array<{
    slideNumber: number;
    title: string;
    bulletPoints: string[];
    notes: string[];
  }>;
};

function parseArgs(argv: string[]): ImportOptions {
  const sources: string[] = [];
  let courseSlug: string | undefined;
  let modulePriceAud = "495.00";

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--source") {
      const value = argv[index + 1];

      if (!value || value.startsWith("--")) {
        throw new Error("Missing value for --source");
      }

      sources.push(value);
      index += 1;
      continue;
    }

    if (arg === "--course-slug") {
      const value = argv[index + 1];

      if (!value || value.startsWith("--")) {
        throw new Error("Missing value for --course-slug");
      }

      courseSlug = value;
      index += 1;
      continue;
    }

    if (arg === "--module-price-aud") {
      const value = argv[index + 1];

      if (!value || value.startsWith("--")) {
        throw new Error("Missing value for --module-price-aud");
      }

      modulePriceAud = value;
      index += 1;
    }
  }

  if (!courseSlug || !sources.length) {
    throw new Error(
      "Usage: tsx scripts/import-course-modules-from-pptx.ts --course-slug <slug> --source <path> [--source <path> ...] [--module-price-aud <price>]",
    );
  }

  return {
    courseSlug,
    sources,
    modulePriceAud,
  };
}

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

function extractChapterNumber(input: string) {
  const match = /chapter\s*[- ]?(\d+)/iu.exec(input);

  if (!match) {
    return null;
  }

  return Number.parseInt(match[1], 10);
}

function buildModuleTitle(input: {
  sourcePath: string;
  slides: ImportedDeckModule["slides"];
}) {
  const firstTitle = normaliseWhitespace(input.slides[0]?.title || "");

  if (firstTitle) {
    return firstTitle;
  }

  return normaliseWhitespace(path.basename(input.sourcePath, path.extname(input.sourcePath)));
}

function buildModuleDescription(input: {
  title: string;
  slides: ImportedDeckModule["slides"];
}) {
  const content = input.slides
    .flatMap((slide) => [slide.title, ...slide.bulletPoints, ...slide.notes])
    .map(normaliseWhitespace)
    .filter(Boolean)
    .filter((segment) => segment !== input.title)
    .slice(0, 6)
    .join(" ");

  if (!content) {
    return `${input.title} is delivered through secure PowerPoint-based lesson slides and teacher notes in EIE Training.`;
  }

  return truncateText(content, 320);
}

async function resolveModuleSlug(input: {
  courseId: string;
  courseSlug: string;
  desiredSlug: string;
}) {
  const existing = await prisma.module.findUnique({
    where: { slug: input.desiredSlug },
    select: {
      id: true,
      courseId: true,
    },
  });

  if (!existing || existing.courseId === input.courseId) {
    return input.desiredSlug;
  }

  const fallbackSlug = `${input.desiredSlug}-${input.courseSlug}`;
  const fallbackExisting = await prisma.module.findUnique({
    where: { slug: fallbackSlug },
    select: {
      id: true,
      courseId: true,
    },
  });

  if (!fallbackExisting || fallbackExisting.courseId === input.courseId) {
    return fallbackSlug;
  }

  return `${fallbackSlug}-${Date.now()}`;
}

function createModuleProductId(courseSlug: string, moduleSlug: string) {
  return `module-product-${courseSlug}-${moduleSlug}`;
}

async function createModuleAsset(input: {
  moduleId: string;
  sourcePath: string;
  originalFileName: string;
  imageWidth: number;
  imageHeight: number;
  renderedSlidesDirectory: string;
  slides: ImportedDeckModule["slides"];
}) {
  const moduleDirectory = getModuleAssetDir(input.moduleId);
  const timestamp = `${Date.now()}`;
  const renderedPath = path.join(moduleDirectory, `${timestamp}-slides.json`);
  const renderedDeck = {
    imageWidth: input.imageWidth,
    imageHeight: input.imageHeight,
    slides: input.slides.map((slide) => ({
      ...slide,
      imagePath: path.join(
        input.renderedSlidesDirectory,
        `slide-${slide.slideNumber.toString().padStart(3, "0")}.png`,
      ),
    })),
  };

  await writePrivateFile(renderedPath, JSON.stringify(renderedDeck, null, 2));

  return prisma.lessonAsset.create({
    data: {
      moduleId: input.moduleId,
      originalFileName: input.originalFileName,
      originalPrivatePath: input.sourcePath,
      renderedAssetPath: renderedPath,
      extractedTextJson: renderedDeck,
      assetType: AssetType.SLIDE_IMAGES,
      slideCount: renderedDeck.slides.length,
      status: AssetStatus.READY,
    },
  });
}

function compareModuleOrder(
  left: { title: string; fallbackSortOrder: number },
  right: { title: string; fallbackSortOrder: number },
) {
  const leftChapter = extractChapterNumber(left.title);
  const rightChapter = extractChapterNumber(right.title);

  if (leftChapter !== null && rightChapter !== null && leftChapter !== rightChapter) {
    return leftChapter - rightChapter;
  }

  if (leftChapter !== null && rightChapter === null) {
    return -1;
  }

  if (leftChapter === null && rightChapter !== null) {
    return 1;
  }

  return left.fallbackSortOrder - right.fallbackSortOrder || left.title.localeCompare(right.title);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const course = await prisma.course.findUnique({
    where: { slug: options.courseSlug },
    select: {
      id: true,
      title: true,
      slug: true,
    },
  });

  if (!course) {
    throw new Error(`Course not found: ${options.courseSlug}`);
  }
  const importedModules: ImportedDeckModule[] = [];

  for (const sourceArg of options.sources) {
    const sourcePath = path.resolve(sourceArg);
    const sourceStats = await fs.stat(sourcePath).catch(() => null);

    if (!sourceStats?.isFile()) {
      throw new Error(`Source file not found: ${sourcePath}`);
    }

    if (path.extname(sourcePath).toLowerCase() !== ".pptx") {
      throw new Error(`Only .pptx files are supported for module import: ${sourcePath}`);
    }

    const sourceBuffer = await fs.readFile(sourcePath);
    const extractedDeck = await extractSlidesFromPptx(sourceBuffer);
    const title = buildModuleTitle({
      sourcePath,
      slides: extractedDeck.slides,
    });

    importedModules.push({
      sourcePath,
      title,
      slug: slugify(title),
      description: buildModuleDescription({
        title,
        slides: extractedDeck.slides,
      }),
      sortKey:
        extractChapterNumber(title) ??
        extractChapterNumber(path.basename(sourcePath)) ??
        Number.MAX_SAFE_INTEGER,
      slides: extractedDeck.slides,
    });
  }

  importedModules.sort((left, right) => left.sortKey - right.sortKey || left.title.localeCompare(right.title));

  const createdModules: Array<{ id: string; title: string; slug: string; slideCount: number }> = [];

  for (const moduleDefinition of importedModules) {
    const moduleSlug = await resolveModuleSlug({
      courseId: course.id,
      courseSlug: course.slug,
      desiredSlug: moduleDefinition.slug,
    });

    const existingModule = await prisma.module.findUnique({
      where: { slug: moduleSlug },
      select: {
        id: true,
        isPreview: true,
      },
    });

    const moduleRecord = existingModule
      ? await prisma.module.update({
          where: { id: existingModule.id },
          data: {
            courseId: course.id,
            title: moduleDefinition.title,
            description: moduleDefinition.description,
            priceAud: new Prisma.Decimal(options.modulePriceAud),
            status: ModuleStatus.PUBLISHED,
            estimatedMinutes: Math.max(20, moduleDefinition.slides.length * 4),
          },
        })
      : await prisma.module.create({
          data: {
            courseId: course.id,
            title: moduleDefinition.title,
            slug: moduleSlug,
            description: moduleDefinition.description,
            sortOrder: createdModules.length + 1,
            isPreview: false,
            priceAud: new Prisma.Decimal(options.modulePriceAud),
            status: ModuleStatus.PUBLISHED,
            estimatedMinutes: Math.max(20, moduleDefinition.slides.length * 4),
          },
        });

    const moduleDirectory = getModuleAssetDir(moduleRecord.id);
    const assetTimestamp = `${Date.now()}`;
    const copiedSourcePath = path.join(moduleDirectory, `${assetTimestamp}-source.pptx`);
    const renderedSlidesDirectory = path.join(moduleDirectory, `${assetTimestamp}-slide-images`);
    await fs.copyFile(moduleDefinition.sourcePath, copiedSourcePath);

    const renderResult = await renderSlideImagesWithPowerPoint({
      pptxPath: copiedSourcePath,
      outputDir: renderedSlidesDirectory,
    });

    await createModuleAsset({
      moduleId: moduleRecord.id,
      sourcePath: copiedSourcePath,
      originalFileName: path.basename(moduleDefinition.sourcePath),
      imageWidth: renderResult.imageWidth,
      imageHeight: renderResult.imageHeight,
      renderedSlidesDirectory,
      slides: moduleDefinition.slides,
    });

    await prisma.product.upsert({
      where: { id: createModuleProductId(course.slug, moduleSlug) },
      update: {
        title: `${moduleDefinition.title} Module`,
        description: `Individual module access for ${moduleDefinition.title}.`,
        type: ProductType.MODULE,
        priceAud: new Prisma.Decimal(options.modulePriceAud),
        gstMode: GstMode.INCLUSIVE,
        status: ProductStatus.ACTIVE,
        courseId: course.id,
        moduleId: moduleRecord.id,
      },
      create: {
        id: createModuleProductId(course.slug, moduleSlug),
        title: `${moduleDefinition.title} Module`,
        description: `Individual module access for ${moduleDefinition.title}.`,
        type: ProductType.MODULE,
        priceAud: new Prisma.Decimal(options.modulePriceAud),
        gstMode: GstMode.INCLUSIVE,
        status: ProductStatus.ACTIVE,
        courseId: course.id,
        moduleId: moduleRecord.id,
      },
    });

    createdModules.push({
      id: moduleRecord.id,
      title: moduleDefinition.title,
      slug: moduleSlug,
      slideCount: moduleDefinition.slides.length,
    });
  }

  const allModules = await prisma.module.findMany({
    where: {
      courseId: course.id,
      status: {
        not: ModuleStatus.ARCHIVED,
      },
    },
    select: {
      id: true,
      title: true,
      sortOrder: true,
      isPreview: true,
    },
  });

  const sortedModules = [...allModules].sort((left, right) =>
    compareModuleOrder(
      { title: left.title, fallbackSortOrder: left.sortOrder },
      { title: right.title, fallbackSortOrder: right.sortOrder },
    ),
  );

  await Promise.all(
    sortedModules.map((moduleRecord, index) =>
      prisma.module.update({
        where: { id: moduleRecord.id },
        data: {
          sortOrder: index + 1,
        },
      }),
    ),
  );

  await ensureExamsForCourseAndModules(course.id);
  const provisionedExams = await regeneratePublishedExamsForCourse(course.id);

  console.log(
    JSON.stringify(
      {
        course: {
          id: course.id,
          title: course.title,
          slug: course.slug,
          moduleCount: sortedModules.length,
        },
        modules: sortedModules.map((moduleRecord, index) => ({
          id: moduleRecord.id,
          title: moduleRecord.title,
          sortOrder: index + 1,
          isPreview: moduleRecord.isPreview,
        })),
        importedModules: createdModules,
        exams: {
          generatedExamCount: provisionedExams.length,
        },
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
