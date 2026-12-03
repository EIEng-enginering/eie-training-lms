import { resetPassword, resetSchema } from "@/lib/mobile/accounts";
import { noContent } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "none" }, async (ctx) => {
  const body = await readJson(ctx.req, resetSchema);
  await resetPassword(body.token, body.password);
  return noContent();
});
