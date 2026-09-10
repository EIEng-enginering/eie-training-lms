import fs from "node:fs/promises";
import path from "node:path";
import { CourseStatus } from "@prisma/client";
import { canAccessCourse, canAccessModule } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { getActiveSessionUser } from "@/lib/session";
import { getPrivateUploadDir, isPathWithinDirectory } from "@/lib/storage";
import { slugify } from "@/lib/utils";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const user = await getActiveSessionUser();

  if (!user) {
    return new Response("Authentication required", { status: 401 });
  }

  const { slug } = await params;
  const course = await prisma.course.findFirst({
    where: {
      slug,
      status: CourseStatus.PUBLISHED,
    },
    select: {
      id: true,
      title: true,
      courseBookSource: {
        select: {
          pdfPrivatePath: true,
          originalFileName: true,
        },
      },
      modules: {
        where: { status: "PUBLISHED" },
        select: {
          id: true,
          slug: true,
        },
      },
    },
  });

  if (!course?.courseBookSource?.pdfPrivatePath) {
    return new Response("Course book PDF not found", { status: 404 });
  }

  if (!isPathWithinDirectory(getPrivateUploadDir(), course.courseBookSource.pdfPrivatePath)) {
    return new Response("Course book PDF path is invalid", { status: 500 });
  }

  const requestUrl = new URL(request.url);
  const moduleSlug = requestUrl.searchParams.get("module");
  const courseAccess = await canAccessCourse(user.id, course.id);
  const moduleRecord = moduleSlug
    ? course.modules.find((moduleItem) => moduleItem.slug === moduleSlug)
    : null;
  const moduleAccess = moduleRecord
    ? await canAccessModule(user.id, moduleRecord.id, { allowPreview: false })
    : false;

  if (!courseAccess && !moduleAccess) {
    return new Response("Course book PDF access denied", { status: 403 });
  }

  const bytes = await fs.readFile(course.courseBookSource.pdfPrivatePath);
  const fileName = `${slugify(
    path.basename(
      course.courseBookSource.originalFileName ?? course.title,
      path.extname(course.courseBookSource.originalFileName ?? ""),
    ),
  )}.pdf`;

  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
    },
  });
}
