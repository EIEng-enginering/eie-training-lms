import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import { calculationActor, getCalculationApiUser } from "@/lib/calculations/access";
import { getUploadFile } from "@/lib/calculations/case-db";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ uploadId: string }> }) {
  const user = await getCalculationApiUser();
  if (!user) {
    return NextResponse.json({ error: "Calculations are available to trainers and admins only." }, { status: 403 });
  }
  const { uploadId } = await context.params;
  const id = Number(uploadId);
  const file = Number.isInteger(id) ? await getUploadFile(calculationActor(user), id) : null;
  if (!file) {
    return NextResponse.json({ error: "Upload was not found." }, { status: 404 });
  }
  const bytes = await readFile(file.storagePath);
  return new NextResponse(bytes, {
    headers: {
      "Content-Type": file.contentType || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${file.originalName.replace(/"/g, "")}"`,
      "Cache-Control": "no-store",
    },
  });
}
