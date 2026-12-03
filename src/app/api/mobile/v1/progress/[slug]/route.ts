import { requireUser } from "@/lib/mobile/context";
import { json } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";
import { progressBody, putProgress } from "@/lib/mobile/library";

export const dynamic = "force-dynamic";

export const PUT = mobile<{ slug: string }>({ auth: "required" }, async (ctx, { slug }) => {
  requireUser(ctx);
  return json(await putProgress(ctx, slug, await readJson(ctx.req, progressBody)));
});
