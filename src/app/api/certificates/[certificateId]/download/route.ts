import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { getActiveSessionUser } from "@/lib/session";
import { getCertificateStorageDir } from "@/lib/storage";

function isPathWithinDirectory(baseDir: string, candidatePath: string) {
  const relative = path.relative(path.resolve(baseDir), path.resolve(candidatePath));

  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ certificateId: string }> },
) {
  const user = await getActiveSessionUser();

  if (!user) {
    return new Response("Unauthorised", { status: 401 });
  }

  const { certificateId } = await params;
  const certificate = await prisma.certificate.findUnique({
    where: { id: certificateId },
    select: {
      id: true,
      userId: true,
      courseId: true,
      moduleId: true,
      pdfPath: true,
      certificateNumber: true,
    },
  });

  if (!certificate) {
    return new Response("Not found", { status: 404 });
  }

  const isOwner = certificate.userId === user.id;
  const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  let isAssignedTrainer = false;

  if (user.role === "TRAINER") {
    const scopeChecks = [
      certificate.moduleId ? { moduleId: certificate.moduleId } : null,
      certificate.courseId ? { courseId: certificate.courseId } : null,
    ].filter((scope): scope is { moduleId: string } | { courseId: string } => Boolean(scope));

    const assignment = await prisma.trainerAssignment.findFirst({
      where: {
        userId: user.id,
        OR: scopeChecks.length ? scopeChecks : [{ id: "__never__" }],
      },
      select: { id: true },
    });

    isAssignedTrainer = Boolean(assignment);
  }

  if (!isOwner && !isAdmin && !isAssignedTrainer) {
    return new Response("Forbidden", { status: 403 });
  }

  if (!isPathWithinDirectory(getCertificateStorageDir(), certificate.pdfPath)) {
    return new Response("Certificate file path is invalid", { status: 500 });
  }

  const bytes = await fs.readFile(certificate.pdfPath);

  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${certificate.certificateNumber}.pdf"`,
    },
  });
}
