import { requireUser } from "@/lib/mobile/context";
import { noContent } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";
import { markUpdateRead, readOneBody } from "@/lib/mobile/library";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "required" }, async (ctx) => {
  requireUser(ctx);
  await markUpdateRead(ctx, (await readJson(ctx.req, readOneBody)).chapterId);
  return noContent();
});
