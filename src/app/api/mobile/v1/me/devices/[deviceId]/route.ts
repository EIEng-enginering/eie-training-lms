import { requireUser } from "@/lib/mobile/context";
import { noContent } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";
import { endDevice } from "@/lib/mobile/sessions";

export const dynamic = "force-dynamic";

export const DELETE = mobile<{ deviceId: string }>({ auth: "required" }, async (ctx, { deviceId }) => {
  await endDevice(requireUser(ctx).id, deviceId);
  return noContent();
});
