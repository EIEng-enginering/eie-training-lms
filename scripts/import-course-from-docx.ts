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
import { buildCourseFromParagraphs, buildTextSlidesForModule, deriveCourseTitleFromFileName, parseDocxParagraphs } from "../src/lib/docx-course-import";
import { regeneratePublishedExamsForCourse } from "../src/lib/exam-generation";
import { ensureExamsForCourseAndModules } from "../src/lib/exam-provisioning";
import { prisma } from "../src/lib/prisma";
import { getModuleAssetDir, getPrivateUploadDir, writePrivateFile } from "../src/lib/storage";
import { slugify } from "../src/lib/utils";

const execFileAsync = promisify(execFile);
const DEFAULT_IMAGE_WIDTH = 1600;
const DEFAULT_IMAGE_HEIGHT = 900;

type ImportOptions = {
  source: string;
  courseTitle?: string;
  courseSlug?: string;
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
    throw new Error("Usage: tsx scripts/import-course-from-docx.ts --source <path> [--course-title <title>] [--course-slug <slug>] [--course-price-aud <price>] [--module-price-aud <price>] [--featured-image <path>]");
  }

  return {
    source,
    courseTitle: optionMap.get("course-title") || undefined,
    courseSlug: optionMap.get("course-slug") || undefined,
    coursePriceAud: optionMap.get("course-price-aud") || "3495.00",
    modulePriceAud: optionMap.get("module-price-aud") || "495.00",
    featuredImage: optionMap.get("featured-image") || "/eie-logo.jpg",
  };
}

async function renderTextSlidesToPng(input: {
  courseTitle: string;
  moduleTitle: string;
  slides: Array<{
    slideNumber: number;
    title: string;
    bulletPoints: string[];
  }>;
  outputDir: string;
  width?: number;
  height?: number;
}) {
  if (process.platform !== "win32") {
    throw new Error("Text slide rendering currently requires Windows.");
  }

  const width = input.width ?? DEFAULT_IMAGE_WIDTH;
  const height = input.height ?? DEFAULT_IMAGE_HEIGHT;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "eie-training-docx-import-"));
  const jsonPath = path.join(tempDir, "slides.json");
  const scriptPath = path.join(tempDir, "render-text-slides.ps1");

  const payload = {
    courseTitle: input.courseTitle,
    moduleTitle: input.moduleTitle,
    slides: input.slides,
  };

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

    $displayFont = New-Object System.Drawing.Font('Segoe UI', 20, [System.Drawing.FontStyle]::Bold)
    $titleFont = New-Object System.Drawing.Font('Segoe UI', 28, [System.Drawing.FontStyle]::Bold)
    $bodyFont = New-Object System.Drawing.Font('Segoe UI', 22, [System.Drawing.FontStyle]::Regular)
    $footerFont = New-Object System.Drawing.Font('Segoe UI', 14, [System.Drawing.FontStyle]::Bold)

    $headerFormat = New-Object System.Drawing.StringFormat
    $headerFormat.Alignment = [System.Drawing.StringAlignment]::Near
    $headerFormat.LineAlignment = [System.Drawing.StringAlignment]::Near

    $graphics.DrawString('EIE Training', $displayFont, $whiteBrush, [System.Drawing.RectangleF]::new(72, 28, $Width - 144, 36), $headerFormat)
    $graphics.DrawString($payload.courseTitle, $footerFont, $whiteBrush, [System.Drawing.RectangleF]::new(72, 74, $Width - 144, 30), $headerFormat)

    $titleFormat = New-Object System.Drawing.StringFormat
    $titleFormat.Alignment = [System.Drawing.StringAlignment]::Near
    $titleFormat.LineAlignment = [System.Drawing.StringAlignment]::Near
    $titleFormat.Trimming = [System.Drawing.StringTrimming]::EllipsisWord

    $graphics.DrawString($slide.title, $titleFont, $textBrush, [System.Drawing.RectangleF]::new(92, 190, $Width - 184, 120), $titleFormat)

    $bulletLines = @()
    foreach ($point in $slide.bulletPoints) {
      if ($point) {
        $bulletLines += ([char]0x2022 + ' ' + $point)
      }
    }

    if (-not $bulletLines.Count) {
      $bulletLines += 'Teaching content imported from the structured source document.'
    }

    $bodyText = [string]::Join([Environment]::NewLine + [Environment]::NewLine, $bulletLines)
    $bodyFormat = New-Object System.Drawing.StringFormat
    $bodyFormat.Alignment = [System.Drawing.StringAlignment]::Near
    $bodyFormat.LineAlignment = [System.Drawing.StringAlignment]::Near

    $graphics.DrawString($bodyText, $bodyFont, $textBrush, [System.Drawing.RectangleF]::new(110, 320, $Width - 220, $Height - 470), $bodyFormat)
    $graphics.DrawString($payload.moduleTitle, $footerFont, $mutedBrush, [System.Drawing.RectangleF]::new(92, $Height - 92, $Width - 250, 28), $headerFormat)
    $graphics.DrawString(('Slide ' + $slide.slideNumber), $footerFont, $mutedBrush, [System.Drawing.RectangleF]::new($Width - 200, $Height - 92, 110, 28), $headerFormat)

    $outputPath = Join-Path $OutputDir ('slide-' + ([int]$slide.slideNumber).ToString('000') + '.png')
    $bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
  }
  finally {
    if ($displayFont) { $displayFont.Dispose() }
    if ($titleFont) { $titleFont.Dispose() }
    if ($bodyFont) { $bodyFont.Dispose() }
    if ($footerFont) { $footerFont.Dispose() }
    if ($headerBrush) { $headerBrush.Dispose() }
    if ($accentBrush) { $accentBrush.Dispose() }
    if ($textBrush) { $textBrush.Dispose() }
    if ($mutedBrush) { $mutedBrush.Dispose() }
    if ($headerFormat) { $headerFormat.Dispose() }
    if ($titleFormat) { $titleFormat.Dispose() }
    if ($bodyFormat) { $bodyFormat.Dispose() }
    $graphics.Dispose()
    $bitmap.Dispose()
  }
}
`;

  await fs.writeFile(jsonPath, JSON.stringify(payload, null, 2), "utf8");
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
        `${width}`,
        "-Height",
        `${height}`,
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
    imageWidth: width,
    imageHeight: height,
  };
}

async function createModuleAsset(input: {
  moduleId: string;
  moduleTitle: string;
  courseTitle: string;
  originalSourceFileName: string;
  originalSourcePath: string;
  slides: Array<{
    slideNumber: number;
    title: string;
    bulletPoints: string[];
    notes: string[];
  }>;
}) {
  const moduleDirectory = getModuleAssetDir(input.moduleId);
  const timestamp = `${Date.now()}`;
  const renderedSlidesDirectory = path.join(moduleDirectory, `${timestamp}-slide-images`);
  const renderedPath = path.join(moduleDirectory, `${timestamp}-slides.json`);
  const renderResult = await renderTextSlidesToPng({
    courseTitle: input.courseTitle,
    moduleTitle: input.moduleTitle,
    slides: input.slides.map((slide) => ({
      slideNumber: slide.slideNumber,
      title: slide.title,
      bulletPoints: slide.bulletPoints,
    })),
    outputDir: renderedSlidesDirectory,
  });

  const renderedDeck = {
    imageWidth: renderResult.imageWidth,
    imageHeight: renderResult.imageHeight,
    slides: input.slides.map((slide) => ({
      ...slide,
      imagePath: path.join(
        `${timestamp}-slide-images`,
        `slide-${slide.slideNumber.toString().padStart(3, "0")}.png`,
      ),
    })),
  };

  await writePrivateFile(renderedPath, JSON.stringify(renderedDeck, null, 2));

  return prisma.lessonAsset.create({
    data: {
      moduleId: input.moduleId,
      originalFileName: input.originalSourceFileName,
      originalPrivatePath: input.originalSourcePath,
      renderedAssetPath: renderedPath,
      extractedTextJson: renderedDeck,
      assetType: AssetType.SLIDE_IMAGES,
      slideCount: renderedDeck.slides.length,
      status: AssetStatus.READY,
    },
  });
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

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const sourcePath = path.resolve(options.source);
  const sourceStats = await fs.stat(sourcePath).catch(() => null);

  if (!sourceStats?.isFile()) {
    throw new Error(`Source file not found: ${sourcePath}`);
  }

  if (path.extname(sourcePath).toLowerCase() !== ".docx") {
    throw new Error("This importer currently supports structured .docx source files.");
  }

  const paragraphs = await parseDocxParagraphs(sourcePath);
  const courseTitle = options.courseTitle || deriveCourseTitleFromFileName(sourcePath) || "Imported EIE Training Course";
  const courseSlug = options.courseSlug || slugify(courseTitle);
  const importedCourse = buildCourseFromParagraphs({
    courseTitle,
    courseSlug,
    paragraphs,
  });

  if (!importedCourse.modules.length) {
    throw new Error("No top-level modules were found in the source document.");
  }

  const importsDir = path.join(getPrivateUploadDir(), "imports", importedCourse.slug);
  await fs.mkdir(importsDir, { recursive: true });
  const copiedSourcePath = path.join(importsDir, path.basename(sourcePath));
  await fs.copyFile(sourcePath, copiedSourcePath);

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

  for (const [index, moduleDefinition] of importedCourse.modules.entries()) {
    const slides = buildTextSlidesForModule(moduleDefinition);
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
        estimatedMinutes: Math.max(20, slides.length * 4),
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
        estimatedMinutes: Math.max(20, slides.length * 4),
      },
    });

    await createModuleAsset({
      moduleId: moduleRecord.id,
      moduleTitle: moduleRecord.title,
      courseTitle: course.title,
      originalSourceFileName: path.basename(sourcePath),
      originalSourcePath: copiedSourcePath,
      slides,
    });

    await prisma.product.upsert({
      where: { id: `module-product-${course.slug}-${moduleRecord.slug}` },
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
        id: `module-product-${course.slug}-${moduleRecord.slug}`,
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
      slideCount: slides.length,
    });
    activeModuleSlugs.add(moduleRecord.slug);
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
    where: { id: `course-product-${course.slug}` },
    update: {
      title: `${course.title} Course`,
      description: `Full course access for all ${course.title} modules and lesson content.`,
      type: ProductType.COURSE,
      priceAud: new Prisma.Decimal(options.coursePriceAud),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ACTIVE,
      courseId: course.id,
    },
    create: {
      id: `course-product-${course.slug}`,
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
