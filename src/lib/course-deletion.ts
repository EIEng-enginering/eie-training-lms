import fs from "node:fs/promises";
import path from "node:path";
import { getModuleAssetDir, getPrivateUploadDir } from "./storage";

export type CourseDeletionProduct = {
  id: string;
  hasOrderHistory: boolean;
};

export function partitionCourseDeletionProducts(products: CourseDeletionProduct[]) {
  const deletableProductIds: string[] = [];
  const archivalProductIds: string[] = [];

  for (const product of products) {
    if (product.hasOrderHistory) {
      archivalProductIds.push(product.id);
      continue;
    }

    deletableProductIds.push(product.id);
  }

  return {
    deletableProductIds,
    archivalProductIds,
  };
}

export function isPathWithinDirectory(baseDir: string, candidatePath: string) {
  const relative = path.relative(path.resolve(baseDir), path.resolve(candidatePath));

  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function getCourseImportDirectory(courseSlug: string) {
  return path.join(getPrivateUploadDir(), "imports", courseSlug);
}

export async function removeCourseStoragePaths(input: {
  courseSlug: string;
  moduleIds: string[];
}) {
  const privateUploadDir = getPrivateUploadDir();
  const cleanupTargets = [
    ...input.moduleIds.map((moduleId) => getModuleAssetDir(moduleId)),
    getCourseImportDirectory(input.courseSlug),
  ];

  await Promise.all(
    [...new Set(cleanupTargets)].map(async (targetPath) => {
      if (!isPathWithinDirectory(privateUploadDir, targetPath)) {
        throw new Error(`Refusing to remove storage outside the private upload directory: ${targetPath}`);
      }

      await fs.rm(targetPath, { recursive: true, force: true });
    }),
  );
}
