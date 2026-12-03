import { json } from "@/lib/mobile/errors";
import { idempotent } from "@/lib/mobile/idempotency";
import { mobile, parseJson } from "@/lib/mobile/handler";
import { requireUser } from "@/lib/mobile/context";
import { listReviews, postReview, reviewBody } from "@/lib/mobile/social";

export const dynamic = "force-dynamic";

export const GET = mobile<{ slug: string }>({ auth: "optional" }, async (ctx, { slug }) => json(await listReviews(ctx, slug), { headers: { "Cache-Control": "private, no-cache" } }));

export const POST = mobile<{ slug: string }>({ auth: "required" }, async (ctx, { slug }) => {
  const user = requireUser(ctx);
  const text = await ctx.req.text();
  const body = parseJson(text, reviewBody);
  return idempotent(ctx.req, user.id, text, async () => ({ status: 200, body: await postReview(ctx, slug, body) }));
});
