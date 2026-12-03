import { emailSchema, resendVerification } from "@/lib/mobile/accounts";
import { noContent } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "none" }, async (ctx) => {
  await resendVerification((await readJson(ctx.req, emailSchema)).email, ctx.ip, ctx.deviceId);
  return noContent();
});
