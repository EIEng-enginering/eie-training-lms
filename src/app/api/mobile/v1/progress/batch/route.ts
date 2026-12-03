import { requireUser } from "@/lib/mobile/context";
import { json } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";
import { batchBody, batchProgress } from "@/lib/mobile/library";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "required" }, async (ctx) => {
  requireUser(ctx);
  return json(await batchProgress(ctx, await readJson(ctx.req, batchBody)));
});
