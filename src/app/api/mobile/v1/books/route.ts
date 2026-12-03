import { listBooks } from "@/lib/mobile/catalogue";
import { json } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

export const GET = mobile({ auth: "optional" }, async (ctx) => json(await listBooks(ctx), { headers: { "Cache-Control": "private, no-cache", Vary: "Authorization, X-Adult-Confirmed, X-EIE-Show-Adult" } }));
