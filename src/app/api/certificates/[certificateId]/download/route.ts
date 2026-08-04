import fs from "node:fs/promises";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ certificateId: string }> },
) {
  const session = await auth();

  if (!session?.user) {
    return new Response("Unauthorised", { status: 401 });
  }

  const { certificateId } = await params;
  const certificate = await prisma.certificate.findUnique({
    where: { id: certificateId },
  });

  if (!certificate) {
    return new Response("Not found", { status: 404 });
  }

  if (
    certificate.userId !== session.user.id &&
    !["ADMIN", "SUPER_ADMIN", "TRAINER"].includes(session.user.role)
  ) {
    return new Response("Forbidden", { status: 403 });
  }

  const bytes = await fs.readFile(certificate.pdfPath);

  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${certificate.certificateNumber}.pdf"`,
    },
  });
}
