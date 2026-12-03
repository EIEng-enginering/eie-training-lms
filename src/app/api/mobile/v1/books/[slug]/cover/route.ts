import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { ApiError } from "@/lib/mobile/errors";
import { etagOf, mobile } from "@/lib/mobile/handler";
import { openBook } from "@/lib/mobile/reader";
import { getPrivateUploadDir, resolvePrivatePath } from "@/lib/storage";

export const dynamic = "force-dynamic";
const WIDTHS = [160, 300, 600, 1000];

/** The cover as a JPEG or PNG at the width the app asked for. Public books send a long-lived cache header for the versioned address; 18+ covers stay private. */
export const GET = mobile<{ slug: string }>({ auth: "optional" }, async (ctx, { slug }) => {
  const book = await openBook(ctx, slug);
  const key = book.coverKey;
  if (!key || !/^[\da-f-]{36}\.(?:png|jpg)$/.test(key)) throw new ApiError("not_found");
  const wanted = Number(ctx.url.searchParams.get("w") ?? 0);
  if (ctx.url.searchParams.has("w") && !WIDTHS.includes(wanted)) throw new ApiError("bad_request");
  let bytes: Buffer;
  try {
    bytes = await readFile(resolvePrivatePath(getPrivateUploadDir(), "fiction", key));
  } catch {
    throw new ApiError("not_found");
  }
  let type = key.endsWith(".png") ? "image/png" : "image/jpeg";
  if (wanted) {
    bytes = await sharp(bytes).resize({ width: wanted, withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
    type = "image/jpeg";
  }
  const etag = etagOf(key, wanted);
  const version = createHash("sha1").update(key).digest("hex").slice(0, 8);
  const immutable = !book.mature && ctx.url.searchParams.get("v") === version;
  const headers = {
    "Content-Type": type, ETag: etag, "X-Content-Type-Options": "nosniff",
    "Cache-Control": book.mature ? "private, max-age=86400" : immutable ? "public, max-age=604800, immutable" : "public, max-age=3600",
    Vary: "X-Adult-Confirmed, X-EIE-Show-Adult, Authorization",
  };
  if (ctx.req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(bytes), { headers });
});
