import { home } from "@/lib/mobile/catalogue";
import { json } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";
import { homeLibrary } from "@/lib/mobile/library";

export const dynamic = "force-dynamic";

export const GET = mobile({ auth: "optional" }, async (ctx) => json(await home(ctx, homeLibrary), { headers: { "Cache-Control": "private, no-cache", Vary: "Authorization, X-Adult-Confirmed, X-EIE-Show-Adult" } }));
