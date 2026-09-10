import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import { calculationActor, getCalculationApiUser } from "@/lib/calculations/access";
import { getExportFile } from "@/lib/calculations/case-db";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ exportId: string }> }) {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to trainers and admins only." }, { status: 403 });
  }
  const { exportId } = await context.params;
  const id = Number(exportId);
  const file = Number.isInteger(id) ? await getExportFile(calculationActor(user), id) : null;
  if (!file) {
    return NextResponse.json({ error: "Export was not found." }, { status: 404 });
  }
  const bytes = await readFile(file.storagePath);
  const type = file.exportType === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8";
  return new NextResponse(bytes, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${file.fileName.replace(/"/g, "")}"`,
      "Cache-Control": "no-store",
    },
  });
}
