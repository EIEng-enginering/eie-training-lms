import fs from "node:fs/promises";
import path from "node:path";
import {
  AssetStatus,
  AssetType,
  CourseStatus,
  GstMode,
  ModuleStatus,
  Prisma,
  ProductStatus,
  ProductType,
} from "@prisma/client";
import { buildCourseFromPptxDeck } from "../src/lib/pptx-course-import";
import { regeneratePublishedExamsForCourse } from "../src/lib/exam-generation";
import { ensureExamsForCourseAndModules } from "../src/lib/exam-provisioning";
import { extractSlidesFromPptx, renderSlideImagesWithPowerPoint } from "../src/lib/pptx";
import { prisma } from "../src/lib/prisma";
import { getCourseImportDirectory, isPathWithinDirectory } from "../src/lib/course-deletion";
import { getModuleAssetDir, getPrivateUploadDir, writePrivateFile } from "../src/lib/storage";

type ImportOptions = {
  source: string;
  courseTitle?: string;
  courseSlug?: string;
  courseShortDescription?: string;
  courseDescription?: string;
  coursePriceAud: string;
  modulePriceAud: string;
  featuredImage: string;
};

function parseArgs(argv: string[]): ImportOptions {
  const optionMap = new Map<string, string>();

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (!arg?.startsWith("--")) {
      continue;
    }

    const key = arg.slice(2);
    const value = argv[index + 1];

    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for --${key}`);
    }

    optionMap.set(key, value);
    index += 1;
  }

  const source = optionMap.get("source");

  if (!source) {
    throw new Error(
      "Usage: tsx scripts/import-course-from-pptx.ts --source <path> [--course-title <title>] [--course-slug <slug>] [--course-short-description <text>] [--course-description <text>] [--course-price-aud <price>] [--module-price-aud <price>] [--featured-image <path>]",
    );
  }

  return {
    source,
    courseTitle: optionMap.get("course-title") || undefined,
    courseSlug: optionMap.get("course-slug") || undefined,
    courseShortDescription: optionMap.get("course-short-description") || undefined,
    courseDescription: optionMap.get("course-description") || undefined,
    coursePriceAud: optionMap.get("course-price-aud") || "3495.00",
    modulePriceAud: optionMap.get("module-price-aud") || "495.00",
    featuredImage: optionMap.get("featured-image") || "/eie-logo.jpg",
  };
}

function createModuleProductId(courseSlug: string, moduleSlug: string) {
  return `module-product-${courseSlug}-${moduleSlug}`;
}

function createCourseProductId(courseSlug: string) {
  return `course-product-${courseSlug}`;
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

async function createModuleAsset(input: {
  moduleId: string;
  sourcePath: string;
  originalFileName: string;
  imageWidth: number;
  imageHeight: number;
  renderedSlidesDirectory: string;
  slides: Array<{
    slideNumber: number;
    title: string;
    bulletPoints: string[];
    notes: string[];
  }>;
  sourceSlideOffset: number;
}) {
  const moduleDirectory = getModuleAssetDir(input.moduleId);
  const timestamp = `${Date.now()}`;
  const renderedPath = path.join(moduleDirectory, `${timestamp}-slides.json`);
  const renderedDeck = {
    imageWidth: input.imageWidth,
    imageHeight: input.imageHeight,
    slides: input.slides.map((slide, index) => {
      const sourceSlideNumber = input.sourceSlideOffset + index + 1;
      const imageFileName = `slide-${sourceSlideNumber.toString().padStart(3, "0")}.png`;

      return {
        ...slide,
        imagePath: path.join(input.renderedSlidesDirectory, imageFileName),
      };
    }),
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

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const sourcePath = path.resolve(options.source);
  const sourceStats = await fs.stat(sourcePath).catch(() => null);

  if (!sourceStats?.isFile()) {
    throw new Error(`Source file not found: ${sourcePath}`);
  }

  if (path.extname(sourcePath).toLowerCase() !== ".pptx") {
    throw new Error("This importer currently supports .pptx source files.");
  }

  const sourceBuffer = await fs.readFile(sourcePath);
  const extractedDeck = await extractSlidesFromPptx(sourceBuffer);
  const importedCourse = buildCourseFromPptxDeck({
    deck: extractedDeck,
    sourcePath,
    courseTitle: options.courseTitle,
    courseSlug: options.courseSlug || undefined,
    courseShortDescription: options.courseShortDescription,
    courseDescription: options.courseDescription,
  });

  if (!importedCourse.modules.length) {
    throw new Error("No top-level modules were found in the source presentation.");
  }

  const privateUploadDir = getPrivateUploadDir();
  const importsDir = getCourseImportDirectory(importedCourse.slug);
  const timestamp = `${Date.now()}`;
  const importRunDir = path.join(importsDir, timestamp);

  if (!isPathWithinDirectory(privateUploadDir, importRunDir)) {
    throw new Error("Refusing to write import files outside the private upload directory.");
  }

  await fs.mkdir(importRunDir, { recursive: true });

  const copiedSourcePath = path.join(importRunDir, path.basename(sourcePath));
  const renderedSlidesDirectory = path.join(importRunDir, "rendered-slide-images");
  await fs.copyFile(sourcePath, copiedSourcePath);

  const renderResult = await renderSlideImagesWithPowerPoint({
    pptxPath: copiedSourcePath,
    outputDir: renderedSlidesDirectory,
  });

  const course = await prisma.course.upsert({
    where: { slug: importedCourse.slug },
    update: {
      title: importedCourse.title,
      shortDescription: importedCourse.shortDescription,
      description: importedCourse.description,
      featuredImage: options.featuredImage,
      status: CourseStatus.PUBLISHED,
      priceAud: new Prisma.Decimal(options.coursePriceAud),
      gstMode: GstMode.INCLUSIVE,
    },
    create: {
      title: importedCourse.title,
      slug: importedCourse.slug,
      shortDescription: importedCourse.shortDescription,
      description: importedCourse.description,
      featuredImage: options.featuredImage,
      status: CourseStatus.PUBLISHED,
      priceAud: new Prisma.Decimal(options.coursePriceAud),
      gstMode: GstMode.INCLUSIVE,
    },
  });

  const existingModules = await prisma.module.findMany({
    where: { courseId: course.id },
    select: { id: true, slug: true },
  });

  const createdModules: Array<{ id: string; title: string; slug: string; slideCount: number }> = [];
  const activeModuleSlugs = new Set<string>();
  let consumedSlideCount = 0;

  for (const [index, moduleDefinition] of importedCourse.modules.entries()) {
    const moduleSlug = await resolveModuleSlug({
      courseId: course.id,
      courseSlug: course.slug,
      desiredSlug: moduleDefinition.slug,
    });
    const moduleRecord = await prisma.module.upsert({
      where: { slug: moduleSlug },
      update: {
        courseId: course.id,
        title: moduleDefinition.title,
        description: moduleDefinition.description,
        sortOrder: index + 1,
        isPreview: index === 0,
        priceAud: new Prisma.Decimal(options.modulePriceAud),
        status: ModuleStatus.PUBLISHED,
        estimatedMinutes: moduleDefinition.estimatedMinutes,
      },
      create: {
        courseId: course.id,
        title: moduleDefinition.title,
        slug: moduleSlug,
        description: moduleDefinition.description,
        sortOrder: index + 1,
        isPreview: index === 0,
        priceAud: new Prisma.Decimal(options.modulePriceAud),
        status: ModuleStatus.PUBLISHED,
        estimatedMinutes: moduleDefinition.estimatedMinutes,
      },
    });

    await createModuleAsset({
      moduleId: moduleRecord.id,
      sourcePath: copiedSourcePath,
      originalFileName: path.basename(sourcePath),
      imageWidth: renderResult.imageWidth,
      imageHeight: renderResult.imageHeight,
      renderedSlidesDirectory,
      slides: moduleDefinition.slides,
      sourceSlideOffset: consumedSlideCount,
    });

    await prisma.product.upsert({
      where: { id: createModuleProductId(course.slug, moduleRecord.slug) },
      update: {
        title: `${moduleRecord.title} Module`,
        description: `Individual module access for ${moduleRecord.title}.`,
        type: ProductType.MODULE,
        priceAud: new Prisma.Decimal(options.modulePriceAud),
        gstMode: GstMode.INCLUSIVE,
        status: ProductStatus.ACTIVE,
        courseId: course.id,
        moduleId: moduleRecord.id,
      },
      create: {
        id: createModuleProductId(course.slug, moduleRecord.slug),
        title: `${moduleRecord.title} Module`,
        description: `Individual module access for ${moduleRecord.title}.`,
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
      title: moduleRecord.title,
      slug: moduleRecord.slug,
      slideCount: moduleDefinition.slides.length,
    });
    activeModuleSlugs.add(moduleRecord.slug);

    consumedSlideCount += moduleDefinition.slides.length;
  }

  const staleModuleIds = existingModules
    .filter((moduleRecord) => !activeModuleSlugs.has(moduleRecord.slug))
    .map((moduleRecord) => moduleRecord.id);

  if (staleModuleIds.length) {
    await prisma.module.updateMany({
      where: { id: { in: staleModuleIds } },
      data: {
        status: ModuleStatus.ARCHIVED,
        isPreview: false,
      },
    });

    await prisma.product.updateMany({
      where: { moduleId: { in: staleModuleIds } },
      data: { status: ProductStatus.ARCHIVED },
    });
  }

  await prisma.product.upsert({
    where: { id: createCourseProductId(course.slug) },
    update: {
      title: `${course.title} Course`,
      description: `Full course access for all ${course.title} modules and lesson content.`,
      type: ProductType.COURSE,
      priceAud: new Prisma.Decimal(options.coursePriceAud),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ACTIVE,
      courseId: course.id,
      moduleId: null,
    },
    create: {
      id: createCourseProductId(course.slug),
      title: `${course.title} Course`,
      description: `Full course access for all ${course.title} modules and lesson content.`,
      type: ProductType.COURSE,
      priceAud: new Prisma.Decimal(options.coursePriceAud),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ACTIVE,
      courseId: course.id,
    },
  });

  await ensureExamsForCourseAndModules(course.id);
  const provisionedExams = await regeneratePublishedExamsForCourse(course.id);

  console.log(
    JSON.stringify(
      {
        course: {
          id: course.id,
          title: course.title,
          slug: course.slug,
          moduleCount: createdModules.length,
        },
        modules: createdModules,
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
