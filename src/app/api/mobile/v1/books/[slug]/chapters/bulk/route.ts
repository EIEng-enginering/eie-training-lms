import { json } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";
import { bulkChapters } from "@/lib/mobile/reader";

export const dynamic = "force-dynamic";

export const GET = mobile<{ slug: string }>({ auth: "optional" }, async (ctx, { slug }) => json(await bulkChapters(ctx, slug), { headers: { "Cache-Control": "private, no-store" } }));
