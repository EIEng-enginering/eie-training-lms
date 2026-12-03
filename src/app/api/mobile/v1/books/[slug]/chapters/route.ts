import { json } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";
import { listChapters } from "@/lib/mobile/reader";

export const dynamic = "force-dynamic";

export const GET = mobile<{ slug: string }>({ auth: "optional" }, async (ctx, { slug }) => json(await listChapters(ctx, slug), { headers: { "Cache-Control": "private, no-cache" } }));
