import { json } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";
import { updatesPage } from "@/lib/mobile/library";

export const dynamic = "force-dynamic";

export const GET = mobile({ auth: "required" }, async (ctx) => json(await updatesPage(ctx), { headers: { "Cache-Control": "private, no-store" } }));
