import fs from "node:fs/promises";
import { existsSync } from "node:fs";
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
import { prisma } from "../src/lib/prisma";
import { ensureCourseExamForCourse, ensureModuleExamForModule } from "../src/lib/exam-provisioning";

type CourseBackup = {
  key: string;
  title: string;
  slug: string;
  priceAud: string;
};

type SlideDeck = {
  imageWidth?: number;
  imageHeight?: number;
  slides: Array<{
    slideNumber: number;
    title: string;
    bulletPoints?: string[];
    notes?: string[];
    imagePath?: string;
  }>;
};

const courseBackups: CourseBackup[] = [
  {
    key: "basic-formal-safety-assessment-storage",
    title: "Basic Formal Safety Assessment for the Offshore Oil and Gas Industry",
    slug: "basic-formal-safety-assessment-offshore-oil-gas",
    priceAud: "2495.00",
  },
  {
    key: "gas-fire-course",
    title: "Gas Dispersion, Fires, Explosions and Major Fire Hazards",
    slug: "gas-dispersion-fires-explosions-major-fire-hazards",
    priceAud: "2495.00",
  },
  {
    key: "hazard-identification-course",
    title: "Hazard Identification and Process Safety Engineering",
    slug: "hazard-identification-process-safety-engineering",
    priceAud: "2495.00",
  },
  {
    key: "qra-course-storage",
    title: "QRA, Consequence Modelling and Emergency Decision Making Basis",
    slug: "qra-consequence-modelling-emergency-decision-making",
    priceAud: "2495.00",
  },
  {
    key: "practical-process-safety-storage",
    title: "Practical Process Safety, Permit to Work, Confined Space and Gas Testing",
    slug: "practical-process-safety-permit-to-work-confined-space-gas-testing",
    priceAud: "2495.00",
  },
  {
    key: "fire-explosion-dust-storage",
    title: "Fire, Explosion, Hazardous Areas and Dust Risk Masterclass",
    slug: "fire-explosion-hazardous-areas-dust-risk-masterclass",
    priceAud: "1495.00",
  },
  {
    key: "hazardous-area-classification-storage",
    title: "Hazardous Area Classification, Zones, Ignition Sources and Common Mistakes",
    slug: "hazardous-area-classification-zones-ignition-sources",
    priceAud: "1495.00",
  },
  {
    key: "hazop-course-storage",
    title: "HAZOP for Team Members: How to Contribute Well",
    slug: "hazop-for-team-members",
    priceAud: "1495.00",
  },
  {
    key: "hydrogen-ammonia-lng-storage",
    title: "Hydrogen, Ammonia and LNG Safety Engineering Masterclass",
    slug: "hydrogen-ammonia-lng-safety-engineering",
    priceAud: "2495.00",
  },
  {
    key: "lopa-hazop-storage",
    title: "LOPA and HAZOP Study Practice",
    slug: "lopa-hazop-study-practice",
    priceAud: "2495.00",
  },
  {
    key: "moc-course-storage",
    title: "Management of Change: The Process Safety Weak Point",
    slug: "management-of-change-process-safety",
    priceAud: "1495.00",
  },
  {
    key: "nfha-wwwroot-storage",
    title: "Hazard Identification and Non-Flammable Hazards Assessment",
    slug: "hazard-identification-non-flammable-hazards-assessment",
    priceAud: "2495.00",
  },
  {
    key: "process-safety-incident-investigation-wwwroot-storage",
    title: "Process Safety Incident Investigation: Finding System Causes",
    slug: "process-safety-incident-investigation",
    priceAud: "1495.00",
  },
  {
    key: "safety-critical-elements-wwwroot-storage",
    title: "Safety Critical Elements and Performance Standards: From Paper to Proof",
    slug: "safety-critical-elements-performance-standards",
    priceAud: "1495.00",
  },
  {
    key: "sil-course-storage",
    title: "SIL and Safety Instrumented Systems for Non-Specialists",
    slug: "sil-safety-instrumented-systems-non-specialists",
    priceAud: "1495.00",
  },
];

function slugify(input: string) {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function findFiles(root: string, predicate: (filePath: string) => boolean) {
  const results: string[] = [];

  async function walk(directory: string) {
    const entries = await fs.readdir(directory, { withFileTypes: true });

    for (const entry of entries) {
      const entryPath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        await walk(entryPath);
      } else if (entry.isFile() && predicate(entryPath)) {
        results.push(entryPath);
      }
    }
  }

  if (existsSync(root)) {
    await walk(root);
  }

  return results.sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
}

function getPrivateRelativePath(inputPath: string) {
  const normalised = path.normalize(inputPath);
  const markers = [
    `${path.sep}storage${path.sep}private${path.sep}`,
    `${path.sep}eie-training${path.sep}private${path.sep}`,
    `${path.sep}private${path.sep}`,
  ];
  const lower = normalised.toLowerCase();

  for (const marker of markers) {
    const index = lower.lastIndexOf(marker.toLowerCase());

    if (index >= 0) {
      return normalised.slice(index + marker.length);
    }
  }

  return normalised;
}

function resolveBackedUpPath(courseRoot: string, jsonPath: string, originalPath?: string) {
  if (!originalPath) {
    return originalPath;
  }

  const candidates = [
    path.isAbsolute(originalPath) ? path.normalize(originalPath) : "",
    path.join(path.dirname(jsonPath), originalPath),
    path.join(courseRoot, originalPath),
    path.join(courseRoot, "private", getPrivateRelativePath(originalPath)),
    path.join(courseRoot, "storage", "private", getPrivateRelativePath(originalPath)),
    path.join(courseRoot, getPrivateRelativePath(originalPath)),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return path.normalize(candidate);
    }
  }

  return path.normalize(candidates[candidates.length - 1] || originalPath);
}

function normaliseDeck(courseRoot: string, jsonPath: string, deck: SlideDeck): SlideDeck {
  return {
    imageWidth: deck.imageWidth ?? 1600,
    imageHeight: deck.imageHeight ?? 900,
    slides: deck.slides.map((slide) => ({
      slideNumber: slide.slideNumber,
      title: slide.title || `Slide ${slide.slideNumber}`,
      bulletPoints: slide.bulletPoints ?? [],
      notes: slide.notes ?? [],
      imagePath: resolveBackedUpPath(courseRoot, jsonPath, slide.imagePath),
    })),
  };
}

function getModuleTitle(deck: SlideDeck, index: number) {
  const fallback = `Module ${index + 1}`;
  const title = deck.slides[0]?.title?.trim() || fallback;
  return title.length > 120 ? `${title.slice(0, 117)}...` : title;
}

function getCourseDescription(title: string) {
  return `${title} is restored from the local EIE Training offline storage backup with private slide assets, secure lesson viewing, progress tracking, and purchasing enabled for local testing.`;
}

async function importCourse(courseRoot: string, backup: CourseBackup) {
  const jsonFiles = await findFiles(courseRoot, (filePath) => filePath.endsWith("-slides.json"));

  if (!jsonFiles.length) {
    return { title: backup.title, modules: 0, skipped: true };
  }

  const course = await prisma.course.upsert({
    where: { slug: backup.slug },
    update: {
      title: backup.title,
      shortDescription: getCourseDescription(backup.title),
      description: getCourseDescription(backup.title),
      featuredImage: "/eie-logo.jpg",
      status: CourseStatus.PUBLISHED,
      priceAud: new Prisma.Decimal(backup.priceAud),
      gstMode: GstMode.INCLUSIVE,
    },
    create: {
      title: backup.title,
      slug: backup.slug,
      shortDescription: getCourseDescription(backup.title),
      description: getCourseDescription(backup.title),
      featuredImage: "/eie-logo.jpg",
      status: CourseStatus.PUBLISHED,
      priceAud: new Prisma.Decimal(backup.priceAud),
      gstMode: GstMode.INCLUSIVE,
    },
  });

  await prisma.product.upsert({
    where: { id: `course-product-${backup.slug}` },
    update: {
      title: `${backup.title} Course`,
      description: getCourseDescription(backup.title),
      type: ProductType.COURSE,
      priceAud: new Prisma.Decimal(backup.priceAud),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ACTIVE,
      courseId: course.id,
      moduleId: null,
      bundleId: null,
      subscriptionPlanId: null,
    },
    create: {
      id: `course-product-${backup.slug}`,
      title: `${backup.title} Course`,
      description: getCourseDescription(backup.title),
      type: ProductType.COURSE,
      priceAud: new Prisma.Decimal(backup.priceAud),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ACTIVE,
      courseId: course.id,
      moduleId: null,
      bundleId: null,
      subscriptionPlanId: null,
    },
  });

  const importedModuleSlugs = new Set<string>();

  for (const [index, jsonPath] of jsonFiles.entries()) {
    const rawDeck = JSON.parse((await fs.readFile(jsonPath, "utf8")).replace(/^\uFEFF/u, "")) as SlideDeck;
    const deck = normaliseDeck(courseRoot, jsonPath, rawDeck);
    const moduleTitle = getModuleTitle(deck, index);
    const moduleSlug = `${backup.slug}-${index + 1}-${slugify(moduleTitle) || "module"}`;
    importedModuleSlugs.add(moduleSlug);
    const moduleRecord = await prisma.module.upsert({
      where: { slug: moduleSlug },
      update: {
        courseId: course.id,
        title: moduleTitle,
        description: `${moduleTitle} is part of ${backup.title}.`,
        sortOrder: index + 1,
        isPreview: index === 0,
        priceAud: new Prisma.Decimal("395.00"),
        status: ModuleStatus.PUBLISHED,
        estimatedMinutes: Math.max(30, deck.slides.length * 2),
      },
      create: {
        courseId: course.id,
        title: moduleTitle,
        slug: moduleSlug,
        description: `${moduleTitle} is part of ${backup.title}.`,
        sortOrder: index + 1,
        isPreview: index === 0,
        priceAud: new Prisma.Decimal("395.00"),
        status: ModuleStatus.PUBLISHED,
        estimatedMinutes: Math.max(30, deck.slides.length * 2),
      },
    });

    await fs.writeFile(jsonPath, JSON.stringify(deck, null, 2));
    await prisma.lessonAsset.deleteMany({ where: { moduleId: moduleRecord.id } });
    await prisma.lessonAsset.create({
      data: {
        moduleId: moduleRecord.id,
        originalFileName: `${backup.slug}-offline-backup`,
        originalPrivatePath: courseRoot,
        renderedAssetPath: path.normalize(jsonPath),
        extractedTextJson: deck as Prisma.InputJsonValue,
        assetType: AssetType.SLIDE_IMAGES,
        slideCount: deck.slides.length,
        status: AssetStatus.READY,
      },
    });

    await ensureModuleExamForModule(moduleRecord.id);
  }

  await prisma.module.updateMany({
    where: {
      courseId: course.id,
      slug: {
        notIn: Array.from(importedModuleSlugs),
      },
    },
    data: {
      status: ModuleStatus.ARCHIVED,
      isPreview: false,
    },
  });

  await ensureCourseExamForCourse(course.id);

  return { title: backup.title, modules: jsonFiles.length, skipped: false };
}

async function main() {
  const rootArg = process.argv.find((arg) => arg.startsWith("--root="));
  const backupRoot = path.resolve(
    rootArg?.slice("--root=".length) || path.join(process.cwd(), "storage", "private", "offline-backup"),
  );
  const summaries = [];

  for (const backup of courseBackups) {
    summaries.push(await importCourse(path.join(backupRoot, backup.key), backup));
  }

  console.table(summaries);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
