import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { AssetStatus, PrismaClient } from "@prisma/client";
import { getPrivateUploadDir } from "@/lib/storage";

type RenderedSlide = {
  slideNumber: number;
  title: string;
  bulletPoints: string[];
  notes: string[];
  imagePath?: string | null;
};

type RenderedDeck = {
  imageWidth?: number;
  imageHeight?: number;
  slides: RenderedSlide[];
};

const prisma = new PrismaClient();

function resolvePrivateStoragePath(value: string) {
  const normalisedPath = path.normalize(value);

  if (!path.isAbsolute(normalisedPath)) {
    return path.join(getPrivateUploadDir(), normalisedPath);
  }

  if (existsSync(normalisedPath)) {
    return normalisedPath;
  }

  const privateRoot = getPrivateUploadDir();
  const lowerPath = normalisedPath.toLowerCase();
  const markers = [
    path.join("storage", "private"),
    path.join("eie-training", "private"),
    `${path.sep}private`,
  ];
  const matchedRoot = markers
    .map((marker) => ({
      marker,
      index: lowerPath.lastIndexOf(marker.toLowerCase()),
    }))
    .filter((match) => match.index >= 0)
    .sort((left, right) => right.index - left.index)[0];

  if (!matchedRoot) {
    return normalisedPath;
  }

  return path.join(
    privateRoot,
    normalisedPath.slice(matchedRoot.index + matchedRoot.marker.length),
  );
}

function getModuleSlideImageDir(deckPath: string) {
  const deckDirectory = path.dirname(deckPath);
  const deckName = path.basename(deckPath, ".json");
  const imageDirectoryName = deckName.replace(/-slides$/u, "-slide-images");

  return path.join(deckDirectory, imageDirectoryName);
}

function resolveSlideImagePath(deckPath: string, imagePath: string) {
  if (path.isAbsolute(path.normalize(imagePath))) {
    return resolvePrivateStoragePath(imagePath);
  }

  return path.join(path.dirname(deckPath), imagePath);
}

async function normaliseAsset(asset: {
  id: string;
  renderedAssetPath: string | null;
}) {
  if (!asset.renderedAssetPath) {
    return { changed: false, missing: 0 };
  }

  const deckPath = resolvePrivateStoragePath(asset.renderedAssetPath);

  if (!existsSync(deckPath)) {
    return { changed: false, missing: 1 };
  }

  const raw = await fs.readFile(deckPath, "utf8");
  const deck = JSON.parse(raw.replace(/^\uFEFF/u, "")) as RenderedDeck;
  const deckDirectory = path.dirname(deckPath);
  const targetImageDir = getModuleSlideImageDir(deckPath);
  let changed = false;
  let missing = 0;

  await fs.mkdir(targetImageDir, { recursive: true });

  for (const slide of deck.slides) {
    if (!slide.imagePath) {
      continue;
    }

    const sourceImagePath = resolveSlideImagePath(deckPath, slide.imagePath);
    const fileName = `slide-${slide.slideNumber.toString().padStart(3, "0")}.png`;
    const targetImagePath = path.join(targetImageDir, fileName);

    if (!existsSync(sourceImagePath)) {
      missing += 1;
      continue;
    }

    if (path.normalize(sourceImagePath) !== path.normalize(targetImagePath)) {
      await fs.copyFile(sourceImagePath, targetImagePath);
    }

    const nextImagePath = path.relative(deckDirectory, targetImagePath);
    if (slide.imagePath !== nextImagePath) {
      slide.imagePath = nextImagePath;
      changed = true;
    }
  }

  if (changed) {
    await fs.writeFile(deckPath, `${JSON.stringify(deck, null, 2)}\n`, "utf8");
    await prisma.lessonAsset.update({
      where: { id: asset.id },
      data: { extractedTextJson: deck },
    });
  }

  return { changed, missing };
}

async function main() {
  const assets = await prisma.lessonAsset.findMany({
    where: {
      status: AssetStatus.READY,
      renderedAssetPath: { not: null },
    },
    select: {
      id: true,
      renderedAssetPath: true,
    },
  });

  let changed = 0;
  let missing = 0;

  for (const asset of assets) {
    const result = await normaliseAsset(asset);
    if (result.changed) {
      changed += 1;
    }
    missing += result.missing;
  }

  console.log(
    JSON.stringify(
      {
        checked: assets.length,
        changed,
        missing,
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
