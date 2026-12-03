import { requireUser } from "@/lib/mobile/context";
import { noContent } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";
import { deviceBody, registerDevice, unregisterDevice } from "@/lib/mobile/library";

export const dynamic = "force-dynamic";

export const PUT = mobile({ auth: "required" }, async (ctx) => {
  requireUser(ctx);
  await registerDevice(ctx, await readJson(ctx.req, deviceBody));
  return noContent();
});

export const DELETE = mobile({ auth: "required" }, async (ctx) => {
  requireUser(ctx);
  await unregisterDevice(ctx);
  return noContent();
});
