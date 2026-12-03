import { etagOf, mobile, positionParam, withEtag } from "@/lib/mobile/handler";
import { getChapter } from "@/lib/mobile/reader";

export const dynamic = "force-dynamic";

export const GET = mobile<{ slug: string; position: string }>({ auth: "optional" }, async (ctx, { slug, position }) => {
  const { chapter, body } = await getChapter(ctx, slug, positionParam(position));
  return withEtag(ctx.req, etagOf(chapter.id, chapter.updatedAt, ctx.user?.id ?? "guest"), body, "private, no-cache");
});
