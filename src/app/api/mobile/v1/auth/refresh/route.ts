import { z } from "zod";
import { json } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";
import { HOUR, limit } from "@/lib/mobile/limits";
import { rotateSession } from "@/lib/mobile/sessions";

export const dynamic = "force-dynamic";
const schema = z.object({ refreshToken: z.string().min(10).max(200), deviceId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) });

export const POST = mobile({ auth: "none" }, async (ctx) => {
  const body = await readJson(ctx.req, schema);
  limit(`mobile:refresh:${body.deviceId}`, 30, HOUR);
  return json(await rotateSession(body.refreshToken, body.deviceId));
});
