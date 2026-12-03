import { z } from "zod";
import { json } from "@/lib/mobile/errors";
import { mobile, readJson } from "@/lib/mobile/handler";
import { downloadStatus } from "@/lib/mobile/reader";

export const dynamic = "force-dynamic";
const schema = z.object({ items: z.array(z.object({ slug: z.string().min(1).max(200), position: z.number().int().min(1) }).strict()).min(1).max(50) }).strict();

export const POST = mobile({ auth: "optional" }, async (ctx) => json(await downloadStatus(ctx, (await readJson(ctx.req, schema)).items)));
