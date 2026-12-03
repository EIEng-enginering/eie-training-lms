import { seriesPage } from "@/lib/mobile/catalogue";
import { json } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

export const GET = mobile<{ authorId: string; seriesSlug: string }>({ auth: "optional" }, async (ctx, { authorId, seriesSlug }) =>
  json(await seriesPage(ctx, authorId, seriesSlug), { headers: { "Cache-Control": "private, no-cache" } }));
