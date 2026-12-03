import { bookDetail } from "@/lib/mobile/books";
import { publicOrigin } from "@/lib/mobile/config";
import { json } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";
import { openBook } from "@/lib/mobile/reader";

export const dynamic = "force-dynamic";

export const GET = mobile<{ slug: string }>({ auth: "optional" }, async (ctx, { slug }) => {
  const book = await openBook(ctx, slug);
  return json(await bookDetail(ctx, book, publicOrigin(ctx.req)), { headers: { "Cache-Control": "private, no-cache", Vary: "Authorization, X-Adult-Confirmed, X-EIE-Show-Adult" } });
});
