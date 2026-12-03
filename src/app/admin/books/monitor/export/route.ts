import { getActiveSessionUser } from "@/lib/session";
import { monitorCsv, monitorRows, parseMonitorFilter } from "@/lib/fiction/monitor";

export async function GET(request: Request) {
  const user = await getActiveSessionUser();
  if (!user || user.role !== "SUPER_ADMIN") return new Response(null, { status: 404 });
  const params = new URL(request.url).searchParams;
  const rows = await monitorRows(parseMonitorFilter({ q: params.get("q") ?? undefined, vis: params.get("vis") ?? undefined, sort: params.get("sort") ?? undefined }));
  return new Response(`﻿${monitorCsv(rows)}`, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="book-activity-${new Date().toISOString().slice(0, 10)}.csv"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
