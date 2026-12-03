import { requireUser } from "@/lib/mobile/context";
import { idempotent } from "@/lib/mobile/idempotency";
import { mobile, parseJson } from "@/lib/mobile/handler";
import { report, reportBody } from "@/lib/mobile/social";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "required" }, async (ctx) => {
  const user = requireUser(ctx);
  const text = await ctx.req.text();
  const body = parseJson(text, reportBody);
  return idempotent(ctx.req, user.id, text, async () => { await report(ctx, body); return { status: 204, body: null }; });
});
