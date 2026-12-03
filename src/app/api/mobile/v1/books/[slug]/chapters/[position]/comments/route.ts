import { json } from "@/lib/mobile/errors";
import { idempotent } from "@/lib/mobile/idempotency";
import { mobile, parseJson, positionParam } from "@/lib/mobile/handler";
import { requireUser } from "@/lib/mobile/context";
import { listComments } from "@/lib/mobile/reader";
import { commentBody, postComment } from "@/lib/mobile/social";

export const dynamic = "force-dynamic";

export const GET = mobile<{ slug: string; position: string }>({ auth: "optional" }, async (ctx, { slug, position }) =>
  json(await listComments(ctx, slug, positionParam(position)), { headers: { "Cache-Control": "private, no-cache" } }));

export const POST = mobile<{ slug: string; position: string }>({ auth: "required" }, async (ctx, { slug, position }) => {
  const user = requireUser(ctx);
  const text = await ctx.req.text();
  const body = parseJson(text, commentBody);
  return idempotent(ctx.req, user.id, text, async () => ({ status: 200, body: await postComment(ctx, slug, positionParam(position), body) }));
});
