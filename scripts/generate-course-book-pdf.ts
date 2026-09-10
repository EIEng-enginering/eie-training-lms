import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { CourseBookStatus } from "@prisma/client";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { prisma } from "../src/lib/prisma";
import { getPrivateUploadDir, resolvePrivatePath } from "../src/lib/storage";
import { slugify } from "../src/lib/utils";

const execFileAsync = promisify(execFile);

type Options = {
  courseSlug: string;
};

type CourseBookParagraph = {
  styleId: string;
  text: string;
};

function parseArgs(argv: string[]): Options {
  const options: Partial<Options> = {};

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === "--course-slug" && next) {
      options.courseSlug = next;
      index += 1;
    }
  }

  if (!options.courseSlug) {
    throw new Error("Usage: tsx scripts/generate-course-book-pdf.ts --course-slug <course-slug>");
  }

  return {
    courseSlug: options.courseSlug,
  };
}

function isCourseBookParagraph(value: unknown): value is CourseBookParagraph {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Record<string, unknown>;

  return typeof candidate.styleId === "string" && typeof candidate.text === "string";
}

function extractCourseBookParagraphs(value: unknown) {
  const maybeParagraphs =
    value && typeof value === "object" && "paragraphs" in value
      ? (value as { paragraphs?: unknown }).paragraphs
      : value;

  return Array.isArray(maybeParagraphs) ? maybeParagraphs.filter(isCourseBookParagraph) : [];
}

function headingLevel(styleId: string) {
  const match = /^Heading([1-4])$/iu.exec(styleId);

  return match ? Number(match[1]) : 0;
}

function sanitisePdfText(value: string) {
  return value
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201c|\u201d/g, '"')
    .replace(/\u2013|\u2014/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/\u00a0/g, " ")
    .replace(/[^\x09\x0a\x0d\x20-\x7e]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function wrapText(input: string, font: PDFFont, fontSize: number, maxWidth: number) {
  const words = sanitisePdfText(input).split(/\s+/u).filter(Boolean);
  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;

    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      line = candidate;
      continue;
    }

    if (line) {
      lines.push(line);
      line = word;
      continue;
    }

    let chunk = "";

    for (const character of word) {
      const candidateChunk = `${chunk}${character}`;

      if (font.widthOfTextAtSize(candidateChunk, fontSize) <= maxWidth) {
        chunk = candidateChunk;
        continue;
      }

      if (chunk) {
        lines.push(chunk);
      }

      chunk = character;
    }

    line = chunk;
  }

  if (line) {
    lines.push(line);
  }

  return lines;
}

function drawPageFooter(page: PDFPage, pageNumber: number, font: PDFFont) {
  page.drawText(`EIE course book PDF - page ${pageNumber}`, {
    x: 52,
    y: 28,
    size: 8,
    font,
    color: rgb(0.33, 0.38, 0.45),
  });
}

async function createParsedTextPdf(input: {
  courseTitle: string;
  originalFileName: string | null;
  paragraphs: CourseBookParagraph[];
  outputPath: string;
  generatedAt: Date;
}) {
  const pdf = await PDFDocument.create();
  const regularFont = await pdf.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 52;
  const maxWidth = pageWidth - marginX * 2;
  const bottomMargin = 54;
  let pageNumber = 0;
  let page: PDFPage | null = null;
  let y = 0;

  const addPage = () => {
    if (page) {
      drawPageFooter(page, pageNumber, regularFont);
    }

    page = pdf.addPage([pageWidth, pageHeight]);
    pageNumber += 1;
    y = pageHeight - 54;
  };

  const ensureSpace = (height: number) => {
    if (y - height < bottomMargin) {
      addPage();
    }
  };

  const drawWrapped = (text: string, options: { font: PDFFont; size: number; lineHeight: number; color?: ReturnType<typeof rgb> }) => {
    const lines = wrapText(text, options.font, options.size, maxWidth);
    const blockHeight = Math.max(options.lineHeight, lines.length * options.lineHeight);

    ensureSpace(blockHeight);

    for (const line of lines) {
      if (!page) {
        addPage();
      }

      const currentPage = page;

      if (!currentPage) {
        throw new Error("PDF page could not be created.");
      }

      currentPage.drawText(line, {
        x: marginX,
        y,
        size: options.size,
        font: options.font,
        color: options.color ?? rgb(0.12, 0.16, 0.22),
      });
      y -= options.lineHeight;
    }
  };

  addPage();
  drawWrapped(input.courseTitle, {
    font: boldFont,
    size: 22,
    lineHeight: 28,
    color: rgb(0.02, 0.16, 0.37),
  });
  y -= 8;
  drawWrapped("Course book", {
    font: boldFont,
    size: 13,
    lineHeight: 18,
    color: rgb(0.94, 0.33, 0.04),
  });
  drawWrapped(`Source: ${input.originalFileName ?? "uploaded Word course book"}`, {
    font: regularFont,
    size: 9,
    lineHeight: 14,
    color: rgb(0.33, 0.38, 0.45),
  });
  drawWrapped(`Generated: ${input.generatedAt.toISOString().slice(0, 10)}`, {
    font: regularFont,
    size: 9,
    lineHeight: 14,
    color: rgb(0.33, 0.38, 0.45),
  });
  y -= 16;

  const visibleParagraphs = input.paragraphs
    .map((paragraph) => ({
      ...paragraph,
      text: sanitisePdfText(paragraph.text),
    }))
    .filter((paragraph) => paragraph.text);

  for (const paragraph of visibleParagraphs) {
    const level = headingLevel(paragraph.styleId);

    if (level > 0) {
      y -= level === 1 ? 16 : 10;
      drawWrapped(paragraph.text, {
        font: boldFont,
        size: level === 1 ? 16 : 13,
        lineHeight: level === 1 ? 21 : 18,
        color: rgb(0.02, 0.16, 0.37),
      });
      y -= 5;
      continue;
    }

    drawWrapped(paragraph.text, {
      font: regularFont,
      size: 10,
      lineHeight: 15,
    });
    y -= 7;
  }

  if (!visibleParagraphs.length) {
    drawWrapped("No parsed course-book text is available yet.", {
      font: regularFont,
      size: 10,
      lineHeight: 15,
    });
  }

  if (page) {
    drawPageFooter(page, pageNumber, regularFont);
  }
  await fs.writeFile(input.outputPath, await pdf.save());
}

async function convertDocxToPdfWithWord(inputPath: string, outputPath: string) {
  if (process.platform !== "win32") {
    throw new Error("Course book PDF generation currently requires Microsoft Word on Windows.");
  }

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "eie-course-book-pdf-"));
  const scriptPath = path.join(tempDir, "convert-docx-to-pdf.ps1");
  const script = String.raw`
param(
  [string]$InputPath,
  [string]$OutputPath
)

$ErrorActionPreference = "Stop"
$word = $null
$document = $null

try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $document = $word.Documents.Open($InputPath, $false, $true)
  $document.ExportAsFixedFormat($OutputPath, 17)
}
finally {
  if ($document -ne $null) {
    $document.Close($false)
  }

  if ($word -ne $null) {
    $word.Quit()
  }
}
`;

  try {
    await fs.writeFile(scriptPath, script, "utf8");
    await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        scriptPath,
        "-InputPath",
        inputPath,
        "-OutputPath",
        outputPath,
      ],
      {
        windowsHide: true,
        timeout: 120_000,
      },
    );
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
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
          originalPrivatePath: true,
          extractedTextJson: true,
        },
      },
    },
  });

  if (!course?.courseBookSource) {
    throw new Error(`No course book is attached to "${options.courseSlug}".`);
  }

  const generatedAt = new Date();
  const pdfFileName = `${slugify(
    path.basename(course.courseBookSource.originalFileName ?? course.title, ".docx"),
  )}-${generatedAt.toISOString().replace(/[:.]/g, "-")}.pdf`;
  const pdfPath = resolvePrivatePath(
    getPrivateUploadDir(),
    "course-books",
    course.id,
    pdfFileName,
  );

  await fs.mkdir(path.dirname(pdfPath), { recursive: true });
  let generationMethod = "word";
  let conversionWarning: string | null = null;

  if (course.courseBookSource.originalPrivatePath) {
    try {
      await convertDocxToPdfWithWord(course.courseBookSource.originalPrivatePath, pdfPath);
    } catch (error) {
      generationMethod = "parsed-text";
      conversionWarning = error instanceof Error ? error.message : String(error);
    }
  } else {
    generationMethod = "parsed-text";
  }

  if (generationMethod === "parsed-text") {
    const paragraphs = extractCourseBookParagraphs(course.courseBookSource.extractedTextJson);

    await createParsedTextPdf({
      courseTitle: course.title,
      originalFileName: course.courseBookSource.originalFileName,
      paragraphs,
      outputPath: pdfPath,
      generatedAt,
    });
  }

  const pdfStat = await fs.stat(pdfPath);

  if (!pdfStat.isFile() || pdfStat.size <= 0) {
    throw new Error("PDF generation did not produce a valid file.");
  }

  await prisma.courseBookSource.update({
    where: { id: course.courseBookSource.id },
    data: {
      pdfPrivatePath: pdfPath,
      pdfGeneratedAt: generatedAt,
      status: CourseBookStatus.READY,
    },
  });

  console.log(
    JSON.stringify(
      {
        course: {
          title: course.title,
          slug: course.slug,
        },
        pdf: {
          privatePath: pdfPath,
          byteLength: pdfStat.size,
          generatedAt: generatedAt.toISOString(),
          generationMethod,
          conversionWarning,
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
