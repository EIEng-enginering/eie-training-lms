import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";

type EnvironmentConfig = {
  sourceDatabaseUrl: string;
  targetDatabaseUrl: string;
  sourcePrivateDir: string;
  targetPrivateDir: string;
  sourceCertificateDir: string;
  targetCertificateDir: string;
  resetTarget: boolean;
};

function getRequiredEnv(name: string) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function resolveEnvironmentConfig(): EnvironmentConfig {
  const sourceDatabaseUrl = process.env.SOURCE_DATABASE_URL || process.env.DATABASE_URL;

  if (!sourceDatabaseUrl) {
    throw new Error("Set SOURCE_DATABASE_URL or DATABASE_URL before running the data clone.");
  }

  return {
    sourceDatabaseUrl,
    targetDatabaseUrl: getRequiredEnv("TARGET_DATABASE_URL"),
    sourcePrivateDir: path.resolve(
      process.env.SOURCE_PRIVATE_UPLOAD_DIR || path.join(process.cwd(), "storage", "private"),
    ),
    targetPrivateDir: path.resolve(getRequiredEnv("TARGET_PRIVATE_UPLOAD_DIR")),
    sourceCertificateDir: path.resolve(
      process.env.SOURCE_CERTIFICATE_STORAGE_DIR ||
        path.join(process.cwd(), "storage", "certificates"),
    ),
    targetCertificateDir: path.resolve(getRequiredEnv("TARGET_CERTIFICATE_STORAGE_DIR")),
    resetTarget: process.env.RESET_TARGET === "true",
  };
}

function rewriteAbsolutePath(
  value: string,
  sourceRoot: string,
  targetRoot: string,
) {
  if (!path.isAbsolute(value)) {
    return value;
  }

  const relativePath = path.relative(sourceRoot, value);

  if (relativePath === "") {
    return targetRoot;
  }

  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    return value;
  }

  return path.join(targetRoot, relativePath);
}

function rewriteValuePaths(value: unknown, config: EnvironmentConfig): unknown {
  if (typeof value === "string") {
    return rewriteAbsolutePath(
      rewriteAbsolutePath(
        value,
        config.sourcePrivateDir,
        config.targetPrivateDir,
      ),
      config.sourceCertificateDir,
      config.targetCertificateDir,
    );
  }

  if (Array.isArray(value)) {
    return value.map((item) => rewriteValuePaths(item, config));
  }

  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, rewriteValuePaths(item, config)]),
    );
  }

  return value;
}

function rewriteLessonAssetRecord(
  record: Prisma.LessonAssetCreateManyInput,
  config: EnvironmentConfig,
): Prisma.LessonAssetCreateManyInput {
  const nextRecord: Prisma.LessonAssetCreateManyInput = { ...record };

  if (typeof nextRecord.originalPrivatePath === "string") {
    nextRecord.originalPrivatePath = rewriteAbsolutePath(
      nextRecord.originalPrivatePath,
      config.sourcePrivateDir,
      config.targetPrivateDir,
    );
  }

  if (typeof nextRecord.renderedAssetPath === "string") {
    nextRecord.renderedAssetPath = rewriteAbsolutePath(
      nextRecord.renderedAssetPath,
      config.sourcePrivateDir,
      config.targetPrivateDir,
    );
  }

  if (nextRecord.extractedTextJson) {
    nextRecord.extractedTextJson = rewriteValuePaths(
      nextRecord.extractedTextJson,
      config,
    ) as Prisma.InputJsonValue;
  }

  return nextRecord;
}

function rewriteCertificateRecord(
  record: Prisma.CertificateCreateManyInput,
  config: EnvironmentConfig,
): Prisma.CertificateCreateManyInput {
  const nextRecord: Prisma.CertificateCreateManyInput = { ...record };

  if (typeof nextRecord.pdfPath === "string") {
    nextRecord.pdfPath = rewriteAbsolutePath(
      nextRecord.pdfPath,
      config.sourceCertificateDir,
      config.targetCertificateDir,
    );
  }

  return nextRecord;
}

async function ensureTargetIsEmptyOrReset(target: PrismaClient, resetTarget: boolean) {
  const courseCount = await target.course.count();

  if (!courseCount) {
    return;
  }

  if (!resetTarget) {
    throw new Error(
      "Target database already contains data. Set RESET_TARGET=true to clear it before cloning.",
    );
  }

  await target.examAnswer.deleteMany();
  await target.examAttempt.deleteMany();
  await target.question.deleteMany();
  await target.exam.deleteMany();
  await target.slideProgress.deleteMany();
  await target.moduleProgress.deleteMany();
  await target.lessonAsset.deleteMany();
  await target.certificate.deleteMany();
  await target.enrolment.deleteMany();
  await target.refund.deleteMany();
  await target.payment.deleteMany();
  await target.orderItem.deleteMany();
  await target.order.deleteMany();
  await target.announcement.deleteMany();
  await target.teamLicenceMember.deleteMany();
  await target.teamLicence.deleteMany();
  await target.trainerAssignment.deleteMany();
  await target.coupon.deleteMany();
  await target.product.deleteMany();
  await target.bundleItem.deleteMany();
  await target.bundle.deleteMany();
  await target.subscriptionPlan.deleteMany();
  await target.module.deleteMany();
  await target.course.deleteMany();
  await target.profile.deleteMany();
  await target.auditLog.deleteMany();
  await target.emailVerificationToken.deleteMany();
  await target.passwordResetToken.deleteMany();
  await target.session.deleteMany();
  await target.account.deleteMany();
  await target.user.deleteMany();
  await target.settings.deleteMany();
}

async function cloneData(config: EnvironmentConfig) {
  const source = new PrismaClient({
    datasources: {
      db: {
        url: config.sourceDatabaseUrl,
      },
    },
    log: ["error"],
  });
  const target = new PrismaClient({
    datasources: {
      db: {
        url: config.targetDatabaseUrl,
      },
    },
    log: ["error"],
  });

  try {
    await ensureTargetIsEmptyOrReset(target, config.resetTarget);

    const [
      users,
      profiles,
      courses,
      modules,
      lessonAssets,
      settings,
      bundles,
      bundleItems,
      subscriptionPlans,
      products,
      teamLicences,
      teamLicenceMembers,
      coupons,
      orders,
      orderItems,
      payments,
      enrolments,
      exams,
      questions,
      examAttempts,
      examAnswers,
      certificates,
      refunds,
      announcements,
      trainerAssignments,
      auditLogs,
    ] = await Promise.all([
      source.user.findMany(),
      source.profile.findMany(),
      source.course.findMany(),
      source.module.findMany(),
      source.lessonAsset.findMany(),
      source.settings.findMany(),
      source.bundle.findMany(),
      source.bundleItem.findMany(),
      source.subscriptionPlan.findMany(),
      source.product.findMany(),
      source.teamLicence.findMany(),
      source.teamLicenceMember.findMany(),
      source.coupon.findMany(),
      source.order.findMany(),
      source.orderItem.findMany(),
      source.payment.findMany(),
      source.enrolment.findMany(),
      source.exam.findMany(),
      source.question.findMany(),
      source.examAttempt.findMany(),
      source.examAnswer.findMany(),
      source.certificate.findMany(),
      source.refund.findMany(),
      source.announcement.findMany(),
      source.trainerAssignment.findMany(),
      source.auditLog.findMany(),
    ]);

    const lessonAssetInputs = lessonAssets.map((record) =>
      rewriteLessonAssetRecord(record as Prisma.LessonAssetCreateManyInput, config),
    );
    const certificateInputs = certificates.map((record) =>
      rewriteCertificateRecord(record as Prisma.CertificateCreateManyInput, config),
    );

    await target.user.createMany({ data: users as unknown as Prisma.UserCreateManyInput[] });
    await target.profile.createMany({
      data: profiles as unknown as Prisma.ProfileCreateManyInput[],
    });
    await target.course.createMany({ data: courses as unknown as Prisma.CourseCreateManyInput[] });
    await target.module.createMany({ data: modules as unknown as Prisma.ModuleCreateManyInput[] });
    await target.lessonAsset.createMany({
      data: lessonAssetInputs,
    });
    await target.settings.createMany({
      data: settings as unknown as Prisma.SettingsCreateManyInput[],
    });
    await target.bundle.createMany({ data: bundles as unknown as Prisma.BundleCreateManyInput[] });
    await target.bundleItem.createMany({
      data: bundleItems as unknown as Prisma.BundleItemCreateManyInput[],
    });
    await target.subscriptionPlan.createMany({
      data: subscriptionPlans as unknown as Prisma.SubscriptionPlanCreateManyInput[],
    });
    await target.product.createMany({ data: products as unknown as Prisma.ProductCreateManyInput[] });
    await target.teamLicence.createMany({
      data: teamLicences as unknown as Prisma.TeamLicenceCreateManyInput[],
    });
    await target.teamLicenceMember.createMany({
      data: teamLicenceMembers as unknown as Prisma.TeamLicenceMemberCreateManyInput[],
    });
    await target.coupon.createMany({ data: coupons as unknown as Prisma.CouponCreateManyInput[] });
    await target.order.createMany({ data: orders as unknown as Prisma.OrderCreateManyInput[] });
    await target.orderItem.createMany({
      data: orderItems as unknown as Prisma.OrderItemCreateManyInput[],
    });
    await target.payment.createMany({ data: payments as unknown as Prisma.PaymentCreateManyInput[] });
    await target.enrolment.createMany({
      data: enrolments as unknown as Prisma.EnrolmentCreateManyInput[],
    });
    await target.exam.createMany({ data: exams as unknown as Prisma.ExamCreateManyInput[] });
    await target.question.createMany({
      data: questions as unknown as Prisma.QuestionCreateManyInput[],
    });
    await target.examAttempt.createMany({
      data: examAttempts as unknown as Prisma.ExamAttemptCreateManyInput[],
    });
    await target.examAnswer.createMany({
      data: examAnswers as unknown as Prisma.ExamAnswerCreateManyInput[],
    });
    await target.certificate.createMany({
      data: certificateInputs,
    });
    await target.refund.createMany({ data: refunds as unknown as Prisma.RefundCreateManyInput[] });
    await target.announcement.createMany({
      data: announcements as unknown as Prisma.AnnouncementCreateManyInput[],
    });
    await target.trainerAssignment.createMany({
      data: trainerAssignments as unknown as Prisma.TrainerAssignmentCreateManyInput[],
    });
    await target.auditLog.createMany({ data: auditLogs as unknown as Prisma.AuditLogCreateManyInput[] });

    const [courseCount, moduleCount, assetCount] = await Promise.all([
      target.course.count(),
      target.module.count(),
      target.lessonAsset.count(),
    ]);

    console.log(
      JSON.stringify(
        {
          courseCount,
          moduleCount,
          assetCount,
        },
        null,
        2,
      ),
    );
  } finally {
    await Promise.all([source.$disconnect(), target.$disconnect()]);
  }
}

const config = resolveEnvironmentConfig();

cloneData(config).catch((error) => {
  console.error(error);
  process.exit(1);
});
