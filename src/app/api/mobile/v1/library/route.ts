import { json } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";
import { libraryPage } from "@/lib/mobile/library";

export const dynamic = "force-dynamic";

export const GET = mobile({ auth: "required" }, async (ctx) => json(await libraryPage(ctx), { headers: { "Cache-Control": "private, no-store" } }));
