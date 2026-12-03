import { readFile } from "node:fs/promises";
import { accessibleBook, volumeAccess } from "@/lib/fiction/access";
import { getActiveSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getPrivateUploadDir, resolvePrivatePath } from "@/lib/storage";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; asset: string }> }) {
  const { slug, asset } = await params;
  if (asset !== "cover" && asset !== "pdf" && asset !== "epub") return new Response(null, { status: 404 });
  const book = await accessibleBook(slug);
  if (!book) return new Response(null, { status: 404 });
  let key = book.coverKey;
  if (asset !== "cover") {
    const user = await getActiveSessionUser();
    if (!user) return new Response(null, { status: 401 });
    const access = await volumeAccess(book, user.id);
    if (access.downloadsRestricted) return new Response(null, { status: 403 });
    if (!book.ebook) return new Response(null, { status: 404 });
    const edition = await prisma.fictionEdition.findUnique({ where: { bookId_format: { bookId: book.id, format: asset } } });
    key = edition?.storageKey ?? null;
  }
  if (!key || !/^[\da-f-]{36}\.(?:png|jpg|pdf|epub)$/.test(key)) return new Response(null, { status: 404 });
  try {
    const bytes = await readFile(resolvePrivatePath(getPrivateUploadDir(), "fiction", key));
    return new Response(new Uint8Array(bytes), { headers: {
      "Content-Type": asset === "cover" ? key.endsWith(".png") ? "image/png" : "image/jpeg" : asset === "pdf" ? "application/pdf" : "application/epub+zip",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...(asset === "cover" ? {} : { "Content-Disposition": `attachment; filename="${book.slug}.${asset}"` }),
    } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
