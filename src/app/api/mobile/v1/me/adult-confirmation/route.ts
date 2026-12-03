import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/mobile/context";
import { ApiError, noContent } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

/** Records the date the reader confirmed they are 18 or older. It applies on the website too, and there is no way to take it back through the API. */
export const PUT = mobile({ auth: "required" }, async (ctx) => {
  const user = requireUser(ctx);
  const body = await readJson(ctx.req, z.object({ confirmed: z.literal(true) }));
  if (!body.confirmed) throw new ApiError("validation_failed");
  await prisma.user.updateMany({ where: { id: user.id, adultConfirmedAt: null }, data: { adultConfirmedAt: new Date() } });
  return noContent();
});
