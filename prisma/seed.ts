import {
  BundleStatus,
  CourseStatus,
  Difficulty,
  GstMode,
  ModuleStatus,
  Prisma,
  ProductStatus,
  ProductType,
  QuestionStatus,
  QuestionType,
  Role,
  SubscriptionStatus,
} from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/lib/passwords";
import { slugify } from "../src/lib/utils";

const moduleTitles = [
  "Introduction to Process Safety Engineering",
  "Hazard Identification",
  "Risk Assessment",
  "Layers of Protection",
  "Safety Instrumented Systems",
  "Incident Investigation",
  "Management of Change",
  "Process Safety Leadership",
];

async function upsertUser(input: {
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  password: string;
  company?: string;
}) {
  const passwordHash = await hashPassword(input.password);

  return prisma.user.upsert({
    where: { email: input.email },
    update: {
      firstName: input.firstName,
      lastName: input.lastName,
      role: input.role,
      passwordHash,
      emailVerifiedAt: new Date(),
      profile: {
        upsert: {
          create: {
            company: input.company,
            country: "Australia",
          },
          update: {
            company: input.company,
            country: "Australia",
          },
        },
      },
    },
    create: {
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      role: input.role,
      passwordHash,
      emailVerifiedAt: new Date(),
      profile: {
        create: {
          company: input.company,
          country: "Australia",
        },
      },
    },
  });
}

async function main() {
  const [superAdmin, trainer, student] = await Promise.all([
    upsertUser({
      email: "superadmin@eietraining.local",
      firstName: "EIE",
      lastName: "Super Admin",
      role: Role.SUPER_ADMIN,
      password: "ChangeMe123!",
      company: "Enhance Integration Engineering Pty Ltd",
    }),
    upsertUser({
      email: "trainer@eietraining.local",
      firstName: "Training",
      lastName: "Lead",
      role: Role.TRAINER,
      password: "ChangeMe123!",
      company: "Enhance Integration Engineering Pty Ltd",
    }),
    upsertUser({
      email: "student@eietraining.local",
      firstName: "Alex",
      lastName: "Student",
      role: Role.STUDENT,
      password: "ChangeMe123!",
      company: "Example Process Systems",
    }),
  ]);

  const course = await prisma.course.upsert({
    where: { slug: "process-safety-engineering" },
    update: {
      title: "Process Safety Engineering",
      shortDescription:
        "Professional process safety engineering training designed for engineers, leaders, and technical teams.",
      description:
        "This flagship EIE Training course introduces practical process safety engineering, from hazard identification and risk assessment through to management of change and leadership. Training is delivered through secure online slide-based modules, professional assessments, and branded completion certificates.",
      featuredImage: "/eie-logo.jpg",
      status: CourseStatus.PUBLISHED,
      priceAud: new Prisma.Decimal("2495.00"),
      gstMode: GstMode.INCLUSIVE,
    },
    create: {
      title: "Process Safety Engineering",
      slug: "process-safety-engineering",
      shortDescription:
        "Professional process safety engineering training designed for engineers, leaders, and technical teams.",
      description:
        "This flagship EIE Training course introduces practical process safety engineering, from hazard identification and risk assessment through to management of change and leadership. Training is delivered through secure online slide-based modules, professional assessments, and branded completion certificates.",
      featuredImage: "/eie-logo.jpg",
      status: CourseStatus.PUBLISHED,
      priceAud: new Prisma.Decimal("2495.00"),
      gstMode: GstMode.INCLUSIVE,
    },
  });

  const modules = [];

  for (const [index, title] of moduleTitles.entries()) {
    const moduleRecord = await prisma.module.upsert({
      where: { slug: slugify(title) },
      update: {
        courseId: course.id,
        title,
        description: `${title} introduces practical guidance, structured lessons, and assessment checkpoints aligned to EIE Training's process safety curriculum.`,
        sortOrder: index + 1,
        isPreview: index === 0,
        priceAud: new Prisma.Decimal("395.00"),
        status: ModuleStatus.PUBLISHED,
        estimatedMinutes: 45,
      },
      create: {
        courseId: course.id,
        title,
        slug: slugify(title),
        description: `${title} introduces practical guidance, structured lessons, and assessment checkpoints aligned to EIE Training's process safety curriculum.`,
        sortOrder: index + 1,
        isPreview: index === 0,
        priceAud: new Prisma.Decimal("395.00"),
        status: ModuleStatus.PUBLISHED,
        estimatedMinutes: 45,
      },
    });

    modules.push(moduleRecord);
  }

  const existingAsset = await prisma.lessonAsset.findFirst({
    where: { moduleId: modules[0].id },
  });

  if (!existingAsset) {
    await prisma.lessonAsset.create({
      data: {
        moduleId: modules[0].id,
        originalFileName: "process-safety-introduction-demo.pptx",
        originalPrivatePath: "seed/process-safety-introduction-demo.pptx",
        renderedAssetPath: "seed/process-safety-introduction-demo.json",
        assetType: "TEXT_SLIDES",
        slideCount: 4,
        status: "READY",
        extractedTextJson: {
          slides: [
            {
              slideNumber: 1,
              title: "Process Safety Engineering",
              bulletPoints: [
                "Why process safety matters in industrial operations",
                "How EIE Training structures learning outcomes and assessments",
              ],
            },
            {
              slideNumber: 2,
              title: "Learning Objectives",
              bulletPoints: [
                "Recognise key hazard categories and escalation pathways",
                "Apply risk-based thinking to engineering decisions",
              ],
            },
            {
              slideNumber: 3,
              title: "Typical Failure Pathways",
              bulletPoints: [
                "Loss of containment",
                "Ignition sources",
                "Human factors and procedure breakdowns",
              ],
            },
            {
              slideNumber: 4,
              title: "Assessment Preview",
              bulletPoints: [
                "Multiple choice and true/false assessments",
                "Branded certificate after successful completion",
              ],
            },
          ],
        },
      },
    });
  }

  await prisma.product.upsert({
    where: { id: "course-product-process-safety" },
    update: {
      title: "Process Safety Engineering Course",
      description: "Full course access for all Process Safety Engineering modules and exams.",
      type: ProductType.COURSE,
      priceAud: new Prisma.Decimal("2495.00"),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ACTIVE,
      courseId: course.id,
    },
    create: {
      id: "course-product-process-safety",
      title: "Process Safety Engineering Course",
      description: "Full course access for all Process Safety Engineering modules and exams.",
      type: ProductType.COURSE,
      priceAud: new Prisma.Decimal("2495.00"),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ACTIVE,
      courseId: course.id,
    },
  });

  for (const moduleRecord of modules.slice(0, 3)) {
    await prisma.product.upsert({
      where: { id: `module-product-${moduleRecord.slug}` },
      update: {
        title: `${moduleRecord.title} Module`,
        description: `Individual module access for ${moduleRecord.title}.`,
        type: ProductType.MODULE,
        priceAud: moduleRecord.priceAud,
        gstMode: GstMode.INCLUSIVE,
        status: ProductStatus.ACTIVE,
        courseId: null,
        moduleId: moduleRecord.id,
      },
      create: {
        id: `module-product-${moduleRecord.slug}`,
        title: `${moduleRecord.title} Module`,
        description: `Individual module access for ${moduleRecord.title}.`,
        type: ProductType.MODULE,
        priceAud: moduleRecord.priceAud,
        gstMode: GstMode.INCLUSIVE,
        status: ProductStatus.ACTIVE,
        courseId: null,
        moduleId: moduleRecord.id,
      },
    });
  }

  const bundle = await prisma.bundle.upsert({
    where: { id: "bundle-process-safety-foundations" },
    update: {
      title: "Process Safety Foundations Bundle",
      description: "A bundled offering covering the first three modules in the program.",
      priceAud: new Prisma.Decimal("995.00"),
      status: BundleStatus.ACTIVE,
    },
    create: {
      id: "bundle-process-safety-foundations",
      title: "Process Safety Foundations Bundle",
      description: "A bundled offering covering the first three modules in the program.",
      priceAud: new Prisma.Decimal("995.00"),
      status: BundleStatus.ACTIVE,
    },
  });

  await prisma.bundleItem.deleteMany({ where: { bundleId: bundle.id } });
  await prisma.bundleItem.createMany({
    data: modules.slice(0, 3).map((moduleRecord) => ({
      bundleId: bundle.id,
      moduleId: moduleRecord.id,
    })),
  });

  await prisma.product.upsert({
    where: { id: "bundle-product-process-safety-foundations" },
    update: {
      title: "Process Safety Foundations Bundle",
      description: "Bundle access for the first three process safety modules.",
      type: ProductType.BUNDLE,
      priceAud: new Prisma.Decimal("995.00"),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ARCHIVED,
      bundleId: bundle.id,
    },
    create: {
      id: "bundle-product-process-safety-foundations",
      title: "Process Safety Foundations Bundle",
      description: "Bundle access for the first three process safety modules.",
      type: ProductType.BUNDLE,
      priceAud: new Prisma.Decimal("995.00"),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ARCHIVED,
      bundleId: bundle.id,
    },
  });

  const subscription = await prisma.subscriptionPlan.upsert({
    where: { id: "subscription-annual-all-access" },
    update: {
      title: "Annual All Access Subscription",
      description: "Twelve months of access to current EIE Training courses and updates.",
      priceAud: new Prisma.Decimal("3495.00"),
      billingPeriod: "annual",
      status: SubscriptionStatus.ACTIVE,
      accessAllCourses: true,
      durationDays: 365,
    },
    create: {
      id: "subscription-annual-all-access",
      title: "Annual All Access Subscription",
      description: "Twelve months of access to current EIE Training courses and updates.",
      priceAud: new Prisma.Decimal("3495.00"),
      billingPeriod: "annual",
      status: SubscriptionStatus.ACTIVE,
      accessAllCourses: true,
      durationDays: 365,
    },
  });

  await prisma.product.upsert({
    where: { id: "subscription-product-annual-all-access" },
    update: {
      title: "Annual All Access Subscription",
      description: "Access all current training content for 12 months.",
      type: ProductType.SUBSCRIPTION,
      priceAud: new Prisma.Decimal("3495.00"),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ARCHIVED,
      subscriptionPlanId: subscription.id,
      accessDurationDays: 365,
    },
    create: {
      id: "subscription-product-annual-all-access",
      title: "Annual All Access Subscription",
      description: "Access all current training content for 12 months.",
      type: ProductType.SUBSCRIPTION,
      priceAud: new Prisma.Decimal("3495.00"),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ARCHIVED,
      subscriptionPlanId: subscription.id,
      accessDurationDays: 365,
    },
  });

  await prisma.product.upsert({
    where: { id: "team-licence-product-process-safety" },
    update: {
      title: "Process Safety Team Licence (10 Seats)",
      description: "Company/team licence for 10 learners with admin-managed seat assignment.",
      type: ProductType.TEAM_LICENCE,
      priceAud: new Prisma.Decimal("7995.00"),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ARCHIVED,
      seatCount: 10,
      accessDurationDays: 365,
      courseId: course.id,
    },
    create: {
      id: "team-licence-product-process-safety",
      title: "Process Safety Team Licence (10 Seats)",
      description: "Company/team licence for 10 learners with admin-managed seat assignment.",
      type: ProductType.TEAM_LICENCE,
      priceAud: new Prisma.Decimal("7995.00"),
      gstMode: GstMode.INCLUSIVE,
      status: ProductStatus.ARCHIVED,
      seatCount: 10,
      accessDurationDays: 365,
      courseId: course.id,
    },
  });

  const introExam = await prisma.exam.upsert({
    where: { id: "exam-process-safety-introduction" },
    update: {
      courseId: course.id,
      moduleId: modules[0].id,
      title: "Introduction to Process Safety Engineering Assessment",
      instructions:
        "Answer each question based on the module content. You must achieve the pass mark before a certificate is issued.",
      passMark: 75,
      status: "PUBLISHED",
      randomizeQuestionOrder: true,
      randomizeAnswerOrder: true,
    },
    create: {
      id: "exam-process-safety-introduction",
      courseId: course.id,
      moduleId: modules[0].id,
      title: "Introduction to Process Safety Engineering Assessment",
      instructions:
        "Answer each question based on the module content. You must achieve the pass mark before a certificate is issued.",
      passMark: 75,
      status: "PUBLISHED",
      randomizeQuestionOrder: true,
      randomizeAnswerOrder: true,
    },
  });

  await prisma.question.deleteMany({ where: { examId: introExam.id } });
  await prisma.question.createMany({
    data: [
      {
        examId: introExam.id,
        type: QuestionType.MULTIPLE_CHOICE,
        text: "What is the primary goal of process safety engineering?",
        optionsJson: [
          "To optimise payroll systems",
          "To prevent major process-related incidents and limit consequences",
          "To replace equipment inspections with automation",
          "To remove the need for operating procedures",
        ],
        correctAnswerJson: ["To prevent major process-related incidents and limit consequences"],
        explanation:
          "Process safety engineering focuses on preventing catastrophic events such as fires, explosions, and toxic releases.",
        sourceReference: "Slide 1",
        difficulty: Difficulty.FOUNDATION,
        status: QuestionStatus.PUBLISHED,
      },
      {
        examId: introExam.id,
        type: QuestionType.TRUE_FALSE,
        text: "Process safety is only relevant after an incident has already occurred.",
        optionsJson: ["True", "False"],
        correctAnswerJson: ["False"],
        explanation:
          "Process safety is proactive and should be built into design, operations, management systems, and leadership behaviours.",
        sourceReference: "Slide 2",
        difficulty: Difficulty.FOUNDATION,
        status: QuestionStatus.PUBLISHED,
      },
    ],
  });

  await prisma.trainerAssignment.upsert({
    where: { id: "trainer-assignment-process-safety" },
    update: {
      userId: trainer.id,
      courseId: course.id,
    },
    create: {
      id: "trainer-assignment-process-safety",
      userId: trainer.id,
      courseId: course.id,
    },
  });

  await prisma.settings.upsert({
    where: { key: "bankTransferInstructions" },
    update: {
      valueJson: {
        accountName: "Enhance Integration Engineering Pty Ltd",
        bsb: "00-000",
        accountNumber: "00000000",
        referenceHint: "Use your order number as the payment reference.",
        notes: "Replace these placeholder banking details before accepting live payments.",
      },
    },
    create: {
      key: "bankTransferInstructions",
      valueJson: {
        accountName: "Enhance Integration Engineering Pty Ltd",
        bsb: "00-000",
        accountNumber: "00000000",
        referenceHint: "Use your order number as the payment reference.",
        notes: "Replace these placeholder banking details before accepting live payments.",
      },
    },
  });

  await prisma.settings.upsert({
    where: { key: "invoiceSettings" },
    update: {
      valueJson: {
        companyName: "Enhance Integration Engineering Pty Ltd",
        abn: "ABN TO BE CONFIGURED",
        gstInclusive: true,
      },
    },
    create: {
      key: "invoiceSettings",
      valueJson: {
        companyName: "Enhance Integration Engineering Pty Ltd",
        abn: "ABN TO BE CONFIGURED",
        gstInclusive: true,
      },
    },
  });

  console.log("Seed complete.");
  console.table([
    {
      role: "SUPER_ADMIN",
      email: superAdmin.email,
      password: "ChangeMe123!",
    },
    {
      role: "TRAINER",
      email: trainer.email,
      password: "ChangeMe123!",
    },
    {
      role: "STUDENT",
      email: student.email,
      password: "ChangeMe123!",
    },
  ]);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
