import fs from "node:fs/promises";
import path from "node:path";

export function getPrivateUploadDir() {
  return path.resolve(
    process.env.PRIVATE_UPLOAD_DIR ||
      path.join(/* turbopackIgnore: true */ process.cwd(), "storage", "private"),
  );
}

export function getCertificateStorageDir() {
  return path.resolve(
    process.env.CERTIFICATE_STORAGE_DIR ||
      path.join(/* turbopackIgnore: true */ process.cwd(), "storage", "certificates"),
  );
}

export async function ensureStorageDirectories() {
  await Promise.all([
    fs.mkdir(getPrivateUploadDir(), { recursive: true }),
    fs.mkdir(getCertificateStorageDir(), { recursive: true }),
  ]);
}

export function getModuleAssetDir(moduleId: string) {
  return path.join(getPrivateUploadDir(), "modules", moduleId);
}

export async function writePrivateFile(filePath: string, contents: Buffer | string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, contents);
}
