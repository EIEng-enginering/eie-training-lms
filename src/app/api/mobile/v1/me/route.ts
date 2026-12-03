import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/mobile/context";
import { json } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";
import { userDto } from "@/lib/mobile/sessions";

export const dynamic = "force-dynamic";

export const GET = mobile({ auth: "required" }, async (ctx) => {
  const user = requireUser(ctx);
  const devices = await prisma.mobileDevice.findMany({ where: { userId: user.id, revokedAt: null }, orderBy: { lastSeenAt: "desc" }, take: 20 });
  return json({
    ...userDto({ ...user, authVersion: 0 }),
    devices: devices.map((device) => ({ id: device.deviceId, name: device.name ?? "Android device", lastSeenAt: device.lastSeenAt.toISOString(), current: device.deviceId === ctx.deviceId })),
  });
});
