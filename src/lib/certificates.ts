import fs from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import { canAccessExam } from "./access";
import { prisma } from "./prisma";
import { getCertificateStorageDir } from "./storage";
import { siteConfig } from "./site";
import { createToken } from "./utils";

async function ensureCertificateDirectory() {
  await fs.mkdir(getCertificateStorageDir(), { recursive: true });
}

function createCertificateNumber() {
  return `EIE-${new Date().getFullYear()}-${createToken().slice(0, 10).toUpperCase()}`;
}

export async function issueCertificateForExamAttempt(attemptId: string) {
  const attempt = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    include: {
      user: true,
      exam: {
        include: {
          course: true,
          module: true,
        },
      },
    },
  });

  if (!attempt || !attempt.passed || !attempt.submittedAt) {
    throw new Error("Certificates can only be issued for passed attempts.");
  }

  if (attempt.exam.status !== "PUBLISHED") {
    throw new Error("Certificates can only be issued for published examinations.");
  }

  const hasEntitlement = await canAccessExam(attempt.userId, attempt.examId);

  if (!hasEntitlement) {
    throw new Error("Certificates can only be issued for entitled exam attempts.");
  }

  if (attempt.exam.moduleId) {
    const completion = await prisma.moduleProgress.findUnique({
      where: {
        userId_moduleId: {
          userId: attempt.userId,
          moduleId: attempt.exam.moduleId,
        },
      },
      select: { status: true },
    });

    if (completion?.status !== "COMPLETED") {
      throw new Error("Certificates require the module to be completed.");
    }
  }

  if (attempt.exam.courseId && !attempt.exam.moduleId) {
    const modules = await prisma.module.findMany({
      where: {
        courseId: attempt.exam.courseId,
        status: "PUBLISHED",
      },
      select: { id: true },
    });

    if (modules.length) {
      const completedModules = await prisma.moduleProgress.count({
        where: {
          userId: attempt.userId,
          moduleId: { in: modules.map((moduleRecord) => moduleRecord.id) },
          status: "COMPLETED",
        },
      });

      if (completedModules !== modules.length) {
        throw new Error("Certificates require all published course modules to be completed.");
      }
    }
  }

  const existing = await prisma.certificate.findFirst({
    where: {
      userId: attempt.userId,
      courseId: attempt.exam.courseId ?? undefined,
      moduleId: attempt.exam.moduleId ?? undefined,
      revokedAt: null,
    },
  });

  if (existing) {
    return existing;
  }

  await ensureCertificateDirectory();

  const certificateNumber = createCertificateNumber();
  const verificationToken = createToken();
  const pdfPath = path.join(getCertificateStorageDir(), `${certificateNumber}.pdf`);

  const pdfBytes = await buildCertificatePdf({
    studentName: `${attempt.user.firstName} ${attempt.user.lastName}`,
    courseName: attempt.exam.course?.title ?? null,
    moduleName: attempt.exam.module?.title ?? null,
    issuedAt: new Date(),
    certificateNumber,
    verificationUrl: `${siteConfig.url}/certificate/verify/${verificationToken}`,
  });

  await fs.writeFile(pdfPath, pdfBytes);

  try {
    return await prisma.certificate.create({
      data: {
        userId: attempt.userId,
        courseId: attempt.exam.courseId ?? undefined,
        moduleId: attempt.exam.moduleId ?? undefined,
        certificateNumber,
        pdfPath,
        verificationToken,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const createdByConcurrentRequest = await prisma.certificate.findFirst({
        where: {
          userId: attempt.userId,
          courseId: attempt.exam.courseId ?? undefined,
          moduleId: attempt.exam.moduleId ?? undefined,
          revokedAt: null,
        },
      });

      if (createdByConcurrentRequest) {
        await fs.unlink(pdfPath).catch(() => {});
        return createdByConcurrentRequest;
      }
    }

    throw error;
  }
}

export async function buildCertificatePdf(input: {
  studentName: string;
  courseName: string | null;
  moduleName: string | null;
  issuedAt: Date;
  certificateNumber: string;
  verificationUrl: string;
}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([842, 595]);
  const logoPath = path.join(/* turbopackIgnore: true */ process.cwd(), "public", "eie-logo.jpg");
  const [fontRegular, fontBold, logoBytes, qrDataUrl] = await Promise.all([
    pdf.embedFont(StandardFonts.Helvetica),
    pdf.embedFont(StandardFonts.HelveticaBold),
    fs.readFile(logoPath),
    QRCode.toDataURL(input.verificationUrl),
  ]);
  const logoImage = await pdf.embedJpg(logoBytes);
  const qrImage = await pdf.embedPng(Buffer.from(qrDataUrl.split(",")[1], "base64"));

  page.drawRectangle({
    x: 20,
    y: 20,
    width: 802,
    height: 555,
    borderColor: rgb(0.06, 0.37, 0.66),
    borderWidth: 2,
  });

  page.drawRectangle({
    x: 40,
    y: 450,
    width: 762,
    height: 90,
    color: rgb(0.96, 0.97, 0.99),
  });

  page.drawImage(logoImage, {
    x: 60,
    y: 460,
    width: 110,
    height: 110,
  });

  page.drawText("EIE Training", {
    x: 190,
    y: 520,
    size: 28,
    font: fontBold,
    color: rgb(0.06, 0.37, 0.66),
  });

  page.drawText(siteConfig.companyName, {
    x: 190,
    y: 495,
    size: 14,
    font: fontRegular,
    color: rgb(0.32, 0.38, 0.44),
  });

  page.drawText("Certificate of Completion", {
    x: 240,
    y: 400,
    size: 26,
    font: fontBold,
    color: rgb(0.06, 0.14, 0.23),
  });

  page.drawText("This certifies that", {
    x: 330,
    y: 360,
    size: 14,
    font: fontRegular,
    color: rgb(0.32, 0.38, 0.44),
  });

  page.drawText(input.studentName, {
    x: 220,
    y: 320,
    size: 30,
    font: fontBold,
    color: rgb(0.95, 0.48, 0.10),
  });

  page.drawText(
    `successfully completed ${input.moduleName ? `the module "${input.moduleName}"` : `the course "${input.courseName}"`}.`,
    {
      x: 140,
      y: 275,
      size: 16,
      font: fontRegular,
      color: rgb(0.06, 0.14, 0.23),
    },
  );

  page.drawText(`Completion Date: ${input.issuedAt.toLocaleDateString("en-AU")}`, {
    x: 80,
    y: 180,
    size: 12,
    font: fontRegular,
    color: rgb(0.32, 0.38, 0.44),
  });

  page.drawText(`Certificate Number: ${input.certificateNumber}`, {
    x: 80,
    y: 155,
    size: 12,
    font: fontRegular,
    color: rgb(0.32, 0.38, 0.44),
  });

  page.drawText("Authorised by EIE Training", {
    x: 80,
    y: 120,
    size: 12,
    font: fontBold,
    color: rgb(0.06, 0.37, 0.66),
  });

  page.drawImage(qrImage, {
    x: 650,
    y: 90,
    width: 110,
    height: 110,
  });

  page.drawText("Scan to verify", {
    x: 664,
    y: 74,
    size: 11,
    font: fontRegular,
    color: rgb(0.32, 0.38, 0.44),
  });

  return pdf.save();
}
