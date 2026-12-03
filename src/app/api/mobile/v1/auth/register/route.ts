import { register, registerSchema } from "@/lib/mobile/accounts";
import { json } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "none" }, async (ctx) => {
  const result = await register(await readJson(ctx.req, registerSchema), ctx.ip);
  return json(result.body, { status: result.status });
});
