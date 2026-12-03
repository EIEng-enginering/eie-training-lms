import { requireUser } from "@/lib/mobile/context";
import { idempotent } from "@/lib/mobile/idempotency";
import { mobile, parseJson } from "@/lib/mobile/handler";
import { deleteShelf, putShelf, shelfBody } from "@/lib/mobile/library";

export const dynamic = "force-dynamic";

export const PUT = mobile<{ slug: string }>({ auth: "required" }, async (ctx, { slug }) => {
  const user = requireUser(ctx);
  const text = await ctx.req.text();
  const body = parseJson(text, shelfBody);
  return idempotent(ctx.req, user.id, text, async () => ({ status: 200, body: await putShelf(ctx, slug, body) }));
});

export const DELETE = mobile<{ slug: string }>({ auth: "required" }, async (ctx, { slug }) => {
  const user = requireUser(ctx);
  return idempotent(ctx.req, user.id, "", async () => { await deleteShelf(ctx, slug); return { status: 204, body: null }; });
});
