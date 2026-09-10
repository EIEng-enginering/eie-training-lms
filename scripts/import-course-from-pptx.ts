import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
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

const execFileAsync = promisify(execFile);
const FALLBACK_IMAGE_WIDTH = 1600;
const FALLBACK_IMAGE_HEIGHT = 900;

type ImportOptions = {
  source: string;
  courseTitle?: string;
  courseSlug?: string;
  courseShortDescription?: string;
  courseDescription?: string;
  coursePriceAud: string;
  modulePriceAud: string;
  featuredImage: string;
  skipExams: boolean;
};

function parseArgs(argv: string[]): ImportOptions {
  const optionMap = new Map<string, string>();
  let skipExams = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--skip-exams") {
      skipExams = true;
      continue;
    }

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
    skipExams,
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

async function renderExtractedSlidesAsTextImages(input: {
  courseTitle: string;
  slides: Array<{
    slideNumber: number;
    title: string;
    bulletPoints: string[];
  }>;
  outputDir: string;
}) {
  if (process.platform !== "win32") {
    throw new Error("Text fallback slide rendering currently requires Windows.");
  }

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "eie-training-pptx-text-render-"));
  const jsonPath = path.join(tempDir, "slides.json");
  const scriptPath = path.join(tempDir, "render-text-slides.ps1");

  const script = String.raw`
param(
  [string]$SlidesJsonPath,
  [string]$OutputDir,
  [int]$Width,
  [int]$Height
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$payload = Get-Content -LiteralPath $SlidesJsonPath -Raw | ConvertFrom-Json
[System.IO.Directory]::CreateDirectory($OutputDir) | Out-Null

$headerColor = [System.Drawing.Color]::FromArgb(10, 93, 168)
$accentColor = [System.Drawing.Color]::FromArgb(241, 122, 26)
$surfaceColor = [System.Drawing.Color]::FromArgb(245, 248, 252)
$textColor = [System.Drawing.Color]::FromArgb(16, 35, 59)
$mutedColor = [System.Drawing.Color]::FromArgb(86, 97, 112)

foreach ($slide in $payload.slides) {
  $bitmap = New-Object System.Drawing.Bitmap($Width, $Height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)

  try {
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $graphics.Clear($surfaceColor)

    $headerBrush = New-Object System.Drawing.SolidBrush($headerColor)
    $accentBrush = New-Object System.Drawing.SolidBrush($accentColor)
    $textBrush = New-Object System.Drawing.SolidBrush($textColor)
    $mutedBrush = New-Object System.Drawing.SolidBrush($mutedColor)
    $whiteBrush = [System.Drawing.Brushes]::White

    $graphics.FillRectangle($headerBrush, 0, 0, $Width, 138)
    $graphics.FillRectangle($accentBrush, 0, 138, $Width, 10)

    $brandFont = New-Object System.Drawing.Font('Segoe UI', 20, [System.Drawing.FontStyle]::Bold)
    $courseFont = New-Object System.Drawing.Font('Segoe UI', 14, [System.Drawing.FontStyle]::Bold)
    $titleFont = New-Object System.Drawing.Font('Segoe UI', 30, [System.Drawing.FontStyle]::Bold)
    $bodyFont = New-Object System.Drawing.Font('Segoe UI', 22, [System.Drawing.FontStyle]::Regular)
    $footerFont = New-Object System.Drawing.Font('Segoe UI', 14, [System.Drawing.FontStyle]::Bold)

    $format = New-Object System.Drawing.StringFormat
    $format.Alignment = [System.Drawing.StringAlignment]::Near
    $format.LineAlignment = [System.Drawing.StringAlignment]::Near
    $format.Trimming = [System.Drawing.StringTrimming]::EllipsisWord

    $graphics.DrawString('EIE Training', $brandFont, $whiteBrush, [System.Drawing.RectangleF]::new(72, 28, $Width - 144, 36), $format)
    $graphics.DrawString($payload.courseTitle, $courseFont, $whiteBrush, [System.Drawing.RectangleF]::new(72, 76, $Width - 144, 30), $format)
    $graphics.DrawString($slide.title, $titleFont, $textBrush, [System.Drawing.RectangleF]::new(92, 190, $Width - 184, 120), $format)

    $bulletLines = @()
    foreach ($point in $slide.bulletPoints) {
      if ($point) {
        $bulletLines += ([char]0x2022 + ' ' + $point)
      }
    }

    if (-not $bulletLines.Count) {
      $bulletLines += 'Teaching content imported from the PowerPoint source deck.'
    }

    $bodyText = [string]::Join([Environment]::NewLine + [Environment]::NewLine, $bulletLines)
    $graphics.DrawString($bodyText, $bodyFont, $textBrush, [System.Drawing.RectangleF]::new(110, 320, $Width - 220, $Height - 470), $format)
    $graphics.DrawString(('Source slide ' + $slide.slideNumber), $footerFont, $mutedBrush, [System.Drawing.RectangleF]::new($Width - 230, $Height - 92, 150, 28), $format)

    $outputPath = Join-Path $OutputDir ('slide-' + ([int]$slide.slideNumber).ToString('000') + '.png')
    $bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
  }
  finally {
    if ($brandFont) { $brandFont.Dispose() }
    if ($courseFont) { $courseFont.Dispose() }
    if ($titleFont) { $titleFont.Dispose() }
    if ($bodyFont) { $bodyFont.Dispose() }
    if ($footerFont) { $footerFont.Dispose() }
    if ($headerBrush) { $headerBrush.Dispose() }
    if ($accentBrush) { $accentBrush.Dispose() }
    if ($textBrush) { $textBrush.Dispose() }
    if ($mutedBrush) { $mutedBrush.Dispose() }
    if ($format) { $format.Dispose() }
    $graphics.Dispose()
    $bitmap.Dispose()
  }
}
`;

  await fs.mkdir(input.outputDir, { recursive: true });
  await fs.writeFile(jsonPath, JSON.stringify(input, null, 2), "utf8");
  await fs.writeFile(scriptPath, script, "utf8");

  try {
    await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        scriptPath,
        "-SlidesJsonPath",
        jsonPath,
        "-OutputDir",
        input.outputDir,
        "-Width",
        `${FALLBACK_IMAGE_WIDTH}`,
        "-Height",
        `${FALLBACK_IMAGE_HEIGHT}`,
      ],
      {
        windowsHide: true,
        timeout: 5 * 60 * 1000,
        maxBuffer: 1024 * 1024,
      },
    );
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }

  return {
    imageWidth: FALLBACK_IMAGE_WIDTH,
    imageHeight: FALLBACK_IMAGE_HEIGHT,
  };
}

async function copyAdjacentSlideImages(input: {
  sourcePath: string;
  outputDir: string;
  slideCount: number;
}) {
  const sourceDirectory = path.dirname(input.sourcePath);
  const sourcePaths = Array.from({ length: input.slideCount }, (_, index) =>
    path.join(sourceDirectory, `${index + 1}.png`),
  );
  const available = await Promise.all(
    sourcePaths.map(async (sourcePath) => {
      try {
        await fs.access(sourcePath);
        return true;
      } catch {
        return false;
      }
    }),
  );

  if (!available.every(Boolean)) {
    return null;
  }

  await fs.mkdir(input.outputDir, { recursive: true });
  await Promise.all(
    sourcePaths.map((sourcePath, index) =>
      fs.copyFile(
        sourcePath,
        path.join(input.outputDir, `slide-${String(index + 1).padStart(3, "0")}.png`),
      ),
    ),
  );

  const firstImage = await fs.readFile(sourcePaths[0]);
  const isPng =
    firstImage.length >= 24 &&
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).every(
      (byte, index) => firstImage[index] === byte,
    );

  return {
    imageWidth: isPng ? firstImage.readUInt32BE(16) : FALLBACK_IMAGE_WIDTH,
    imageHeight: isPng ? firstImage.readUInt32BE(20) : FALLBACK_IMAGE_HEIGHT,
  };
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

  let renderResult: { imageWidth: number; imageHeight: number };

  try {
    renderResult = await renderSlideImagesWithPowerPoint({
      pptxPath: copiedSourcePath,
      outputDir: renderedSlidesDirectory,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown PowerPoint render error.";
    const suppliedSlideImages = await copyAdjacentSlideImages({
      sourcePath,
      outputDir: renderedSlidesDirectory,
      slideCount: extractedDeck.slides.length,
    });

    if (suppliedSlideImages) {
      console.warn(
        `PowerPoint render failed; using the complete adjacent slide-image set. ${message}`,
      );
      renderResult = suppliedSlideImages;
    } else {
      console.warn(`PowerPoint render failed; using text-image fallback. ${message}`);
      renderResult = await renderExtractedSlidesAsTextImages({
        courseTitle: importedCourse.title,
        slides: extractedDeck.slides,
        outputDir: renderedSlidesDirectory,
      });
    }
  }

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

  const provisionedExams = options.skipExams
    ? []
    : await (async () => {
        await ensureExamsForCourseAndModules(course.id);
        return regeneratePublishedExamsForCourse(course.id);
      })();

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
