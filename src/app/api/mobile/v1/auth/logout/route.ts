import { z } from "zod";
import { noContent } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";
import { endSession } from "@/lib/mobile/sessions";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "none" }, async (ctx) => {
  await endSession((await readJson(ctx.req, z.object({ refreshToken: z.string().min(10).max(200) }))).refreshToken);
  return noContent();
});
