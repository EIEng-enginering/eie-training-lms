import { verifyEmail, verifySchema } from "@/lib/mobile/accounts";
import { noContent } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "none" }, async (ctx) => {
  await verifyEmail((await readJson(ctx.req, verifySchema)).token);
  return noContent();
});
