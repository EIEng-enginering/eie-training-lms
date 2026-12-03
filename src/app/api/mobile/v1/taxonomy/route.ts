import { taxonomyPayload } from "@/lib/mobile/catalogue";
import { etagOf, mobile, withEtag } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

export const GET = mobile({ auth: "none" }, async (ctx) => {
  const taxonomy = await taxonomyPayload();
  return withEtag(ctx.req, etagOf(taxonomy.version), taxonomy, "public, max-age=60");
});
