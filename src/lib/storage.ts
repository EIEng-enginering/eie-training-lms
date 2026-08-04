import fs from "node:fs/promises";
import path from "node:path";

function resolveStorageDir(envName: string, fallbackLeaf: string) {
  const configured = process.env[envName];
  const resolved = configured
    ? path.resolve(configured)
    : path.resolve(/* turbopackIgnore: true */ process.cwd(), "storage", fallbackLeaf);
  const publicDir = path.resolve(/* turbopackIgnore: true */ process.cwd(), "public");

  if (isPathWithinDirectory(publicDir, resolved) || resolved === publicDir) {
    throw new Error(`${envName} must not point inside the public directory.`);
  }

  return resolved;
}

export function getPrivateUploadDir() {
  return resolveStorageDir("PRIVATE_UPLOAD_DIR", "private");
}

export function getCertificateStorageDir() {
  return resolveStorageDir("CERTIFICATE_STORAGE_DIR", "certificates");
}

export async function ensureStorageDirectories() {
  await Promise.all([
    fs.mkdir(getPrivateUploadDir(), { recursive: true }),
    fs.mkdir(getCertificateStorageDir(), { recursive: true }),
  ]);
}

export function getModuleAssetDir(moduleId: string) {
  return resolvePrivatePath(getPrivateUploadDir(), "modules", moduleId);
}

export async function writePrivateFile(filePath: string, contents: Buffer | string) {
  const resolvedPath = path.resolve(filePath);
  const privateRoot = getPrivateUploadDir();

  if (!isPathWithinDirectory(privateRoot, resolvedPath)) {
    throw new Error("Refusing to write outside the private upload directory.");
  }

  await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
  await fs.writeFile(resolvedPath, contents);
}

export function isPathWithinDirectory(rootDirectory: string, targetPath: string) {
  const relative = path.relative(path.resolve(rootDirectory), path.resolve(targetPath));
  return Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative);
}

export function resolvePrivatePath(rootDirectory: string, ...segments: string[]) {
  const resolved = path.resolve(rootDirectory, ...segments);

  if (!isPathWithinDirectory(rootDirectory, resolved)) {
    throw new Error("Resolved path is outside the configured private storage root.");
  }

  return resolved;
}
