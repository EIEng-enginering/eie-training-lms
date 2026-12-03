import { emailSchema, forgotPassword } from "@/lib/mobile/accounts";
import { noContent } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "none" }, async (ctx) => {
  const body = await readJson(ctx.req, emailSchema);
  await forgotPassword(body.email, body.integrityToken, ctx.ip, ctx.deviceId);
  return noContent();
});
