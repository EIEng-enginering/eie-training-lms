import { login, loginSchema } from "@/lib/mobile/accounts";
import { json } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "none" }, async (ctx) => json(await login(await readJson(ctx.req, loginSchema), ctx.ip)));
