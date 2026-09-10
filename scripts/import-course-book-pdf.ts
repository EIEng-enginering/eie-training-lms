import fs from "node:fs/promises";
import path from "node:path";
import { CourseBookStatus } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { getPrivateUploadDir, resolvePrivatePath, writePrivateFile } from "../src/lib/storage";
import { slugify } from "../src/lib/utils";

type ImportOptions = {
  source: string;
  courseSlug: string;
};

function parseArgs(argv: string[]): ImportOptions {
  const options: Partial<ImportOptions> = {};

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === "--source" && next) {
      options.source = next;
      index += 1;
      continue;
    }

    if (arg === "--course-slug" && next) {
      options.courseSlug = next;
      index += 1;
    }
  }

  if (!options.source || !options.courseSlug) {
    throw new Error(
      "Usage: tsx scripts/import-course-book-pdf.ts --source <book.pdf> --course-slug <course-slug>",
    );
  }

  return {
    source: path.resolve(options.source),
    courseSlug: options.courseSlug,
  };
}

async function assertPdfFile(filePath: string) {
  const stat = await fs.stat(filePath);

  if (!stat.isFile() || path.extname(filePath).toLowerCase() !== ".pdf") {
    throw new Error("Course-book downloads must be uploaded as .pdf files.");
  }

  const fileHandle = await fs.open(filePath, "r");

  try {
    const headerBuffer = Buffer.alloc(5);
    await fileHandle.read(headerBuffer, 0, headerBuffer.length, 0);

    if (headerBuffer.toString("utf8") !== "%PDF-") {
      throw new Error("The selected file does not look like a valid PDF.");
    }
  } finally {
    await fileHandle.close();
  }

  return stat;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const sourceStat = await assertPdfFile(options.source);
  const course = await prisma.course.findUnique({
    where: { slug: options.courseSlug },
    select: {
      id: true,
      title: true,
      slug: true,
      courseBookSource: {
        select: {
          id: true,
          originalFileName: true,
        },
      },
    },
  });

  if (!course) {
    throw new Error(`No course found for slug "${options.courseSlug}".`);
  }

  const importedAt = new Date();
  const pdfFileName = `${slugify(path.basename(options.source, ".pdf"))}.pdf`;
  const privatePath = resolvePrivatePath(
    getPrivateUploadDir(),
    "course-books",
    course.id,
    pdfFileName,
  );

  await writePrivateFile(privatePath, await fs.readFile(options.source));

  if (course.courseBookSource) {
    await prisma.courseBookSource.update({
      where: { id: course.courseBookSource.id },
      data: {
        status: CourseBookStatus.READY,
        pdfPrivatePath: privatePath,
        pdfGeneratedAt: importedAt,
        adminNote:
          "Customer-download PDF imported. Original Word course-book source remains private.",
      },
    });
  } else {
    await prisma.courseBookSource.create({
      data: {
        courseId: course.id,
        status: CourseBookStatus.READY,
        originalFileName: path.basename(options.source),
        pdfPrivatePath: privatePath,
        pdfGeneratedAt: importedAt,
        uploadedAt: importedAt,
        adminNote:
          "Customer-download PDF imported. Original Word course-book source remains private.",
      },
    });
  }

  console.log(
    JSON.stringify(
      {
        course: {
          title: course.title,
          slug: course.slug,
        },
        pdf: {
          fileName: pdfFileName,
          privatePath,
          byteLength: sourceStat.size,
          importedAt: importedAt.toISOString(),
        },
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
