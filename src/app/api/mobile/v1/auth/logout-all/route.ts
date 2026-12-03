import { requireUser } from "@/lib/mobile/context";
import { noContent } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";
import { endAllSessions } from "@/lib/mobile/sessions";

export const dynamic = "force-dynamic";

export const POST = mobile({ auth: "required" }, async (ctx) => {
  await endAllSessions(requireUser(ctx).id);
  return noContent();
});
