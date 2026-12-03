import { requireUser } from "@/lib/mobile/context";
import { idempotent } from "@/lib/mobile/idempotency";
import { mobile } from "@/lib/mobile/handler";
import { markAllUpdatesRead } from "@/lib/mobile/library";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "required" }, async (ctx) => {
  const user = requireUser(ctx);
  return idempotent(ctx.req, user.id, "", async () => { await markAllUpdatesRead(ctx); return { status: 204, body: null }; });
});
