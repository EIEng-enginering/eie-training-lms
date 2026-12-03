import { authorPage } from "@/lib/mobile/catalogue";
import { json } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

export const GET = mobile<{ authorId: string }>({ auth: "optional" }, async (ctx, { authorId }) =>
  json(await authorPage(ctx, authorId), { headers: { "Cache-Control": "private, no-cache" } }));
