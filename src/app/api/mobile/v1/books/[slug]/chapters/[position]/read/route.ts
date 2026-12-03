import { readableChapter } from "@/lib/fiction/core";
import { noContent } from "@/lib/mobile/errors";
import { HOUR, limit } from "@/lib/mobile/limits";
import { mobile, positionParam } from "@/lib/mobile/handler";
import { openBook, recordMobileRead } from "@/lib/mobile/reader";

export const dynamic = "force-dynamic";

export const POST = mobile<{ slug: string; position: string }>({ auth: "optional" }, async (ctx, { slug, position }) => {
  limit(`mobile:read:${ctx.deviceId ?? ctx.ip}`, 120, HOUR);
  const n = positionParam(position);
  const book = await openBook(ctx, slug);
  await readableChapter(ctx.user?.id, book, n);
  if (!ctx.prefetch) await recordMobileRead(ctx, book.id, n);
  return noContent();
});
