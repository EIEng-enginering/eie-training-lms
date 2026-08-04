"use server";

import { CourseStatus, ModuleStatus, Prisma, ProductStatus, QuestionType, Role } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import {
  aiExamRequestSchema,
  announcementSchema,
  couponSchema,
  courseSchema,
  examSchema,
  moduleSchema,
  productSchema,
  questionSchema,
  userCreateSchema,
} from "@/lib/validators";
import { requireRole } from "@/lib/session";
import { hashPassword } from "@/lib/passwords";
import { slugify } from "@/lib/utils";
import { storeModulePptx } from "@/lib/pptx";
import { approveBankTransfer } from "@/lib/orders";
import { generateExamFromModule } from "@/lib/openai";
import { sendAnnouncementEmail } from "@/lib/email";
import { partitionCourseDeletionProducts, removeCourseStoragePaths } from "@/lib/course-deletion";
import { prepareCourseFormValues } from "@/lib/course-form";
import { buildWholeCourseProductData } from "@/lib/course-products";
import { issueCertificateForExamAttempt } from "@/lib/certificates";
import { canAccessExam } from "@/lib/access";
import {
  regeneratePublishedExamsForModule,
  regeneratePublishedQuestionSetForExam,
} from "@/lib/exam-generation";
import { ensureCourseExamForCourse, ensureModuleExamForModule } from "@/lib/exam-provisioning";
import { normaliseQuestionFields } from "@/lib/exam-management";
import { appendQueryParam, prepareModuleFormValues } from "@/lib/module-form";

async function recordAudit(input: {
  actorUserId: string;
  action: string;
  entityType: string;
  entityId?: string;
  metadata?: unknown;
}) {
  await prisma.auditLog.create({
    data: {
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: input.metadata as object | undefined,
    },
  });
}

export async function saveCourseAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const preparedValues = prepareCourseFormValues({
    id: formData.get("id"),
    returnTo: formData.get("returnTo"),
    title: formData.get("title"),
    slug: formData.get("slug") || slugify(String(formData.get("title") || "")),
    shortDescription: formData.get("shortDescription"),
    description: formData.get("description"),
    featuredImage: formData.get("featuredImage"),
    status: formData.get("status") || CourseStatus.DRAFT,
    priceAud: formData.get("priceAud"),
    gstMode: formData.get("gstMode"),
  });
  const returnTo =
    preparedValues.returnTo ||
    (preparedValues.id ? `/admin/courses/${preparedValues.id}` : "/admin/courses/new");
  const parsed = courseSchema.safeParse(preparedValues);

  if (!parsed.success) {
    redirect(`${returnTo}?error=invalid_course`);
  }

  let course;

  try {
    course = parsed.data.id
      ? await prisma.course.update({
          where: { id: parsed.data.id },
          data: parsed.data,
        })
      : await prisma.course.create({
          data: parsed.data,
        });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      redirect(`${returnTo}?error=course_slug_taken`);
    }

    redirect(`${returnTo}?error=course_save_failed`);
  }

  await recordAudit({
    actorUserId: actor.id,
    action: parsed.data.id ? "course.updated" : "course.created",
    entityType: "Course",
    entityId: course.id,
  });

  const existingCourseProduct = await prisma.product.findFirst({
    where: {
      courseId: course.id,
      type: "COURSE",
      moduleId: null,
      bundleId: null,
      subscriptionPlanId: null,
    },
    select: { id: true },
  });
  const wholeCourseProductData = buildWholeCourseProductData(course);

  if (existingCourseProduct) {
    await prisma.product.update({
      where: { id: existingCourseProduct.id },
      data: wholeCourseProductData,
    });
  } else {
    await prisma.product.create({
      data: wholeCourseProductData,
    });
  }

  await ensureCourseExamForCourse(course.id);

  revalidatePath("/admin/courses");
  revalidatePath("/admin/exams");
  redirect(`/admin/courses/${course.id}?saved=1`);
}

export async function deleteCourseAction(formData: FormData) {
  const actor = await requireRole(Role.SUPER_ADMIN);
  const courseId = String(formData.get("courseId") || "");

  if (!courseId) {
    redirect("/admin/courses?error=missing_course");
  }

  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: {
      modules: {
        select: {
          id: true,
          lessonAssets: {
            select: {
              originalPrivatePath: true,
              renderedAssetPath: true,
            },
          },
          products: {
            select: {
              id: true,
              orderItems: {
                select: { id: true },
                take: 1,
              },
            },
          },
        },
      },
      products: {
        select: {
          id: true,
          orderItems: {
            select: { id: true },
            take: 1,
          },
        },
      },
    },
  });

  if (!course) {
    redirect("/admin/courses?error=course_not_found");
  }

  const moduleIds = course.modules.map((moduleRecord) => moduleRecord.id);
  const productRecords = [
    ...course.products,
    ...course.modules.flatMap((moduleRecord) => moduleRecord.products),
  ];
  const couponWhere: Prisma.CouponWhereInput[] = [{ courseId: course.id }];

  if (moduleIds.length) {
    couponWhere.push({ moduleId: { in: moduleIds } });
  }

  const { deletableProductIds, archivalProductIds } = partitionCourseDeletionProducts(
    productRecords.map((product) => ({
      id: product.id,
      hasOrderHistory: product.orderItems.length > 0,
    })),
  );

  const productIds = productRecords.map((product) => product.id);

  await prisma.$transaction(async (tx) => {
    if (productIds.length) {
      await tx.coupon.updateMany({
        where: {
          productId: {
            in: productIds,
          },
        },
        data: {
          active: false,
          productId: null,
        },
      });
    }

    await tx.coupon.updateMany({
      where: {
        OR: couponWhere,
      },
      data: {
        active: false,
        courseId: null,
        moduleId: null,
      },
    });

    if (deletableProductIds.length) {
      await tx.product.deleteMany({
        where: {
          id: {
            in: deletableProductIds,
          },
        },
      });
    }

    if (archivalProductIds.length) {
      await tx.product.updateMany({
        where: {
          id: {
            in: archivalProductIds,
          },
        },
        data: {
          status: ProductStatus.ARCHIVED,
          courseId: null,
          moduleId: null,
        },
      });
    }

    await tx.course.delete({
      where: { id: course.id },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        action: "course.deleted",
        entityType: "Course",
        entityId: course.id,
        metadata: {
          title: course.title,
          archivedProductIds: archivalProductIds,
          deletedProductIds: deletableProductIds,
        },
      },
    });
  });

  await removeCourseStoragePaths({
    courseSlug: course.slug,
    moduleIds,
  });

  revalidatePath("/admin/courses");
  redirect("/admin/courses?deleted=1");
}

export async function saveModuleAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const moduleId = String(formData.get("id") || "").trim();
  const courseId = String(formData.get("courseId") || "").trim();
  const returnTo =
    String(formData.get("returnTo") || "").trim() ||
    (moduleId ? `/admin/modules/${moduleId}` : `/admin/courses/${courseId}#modules`);
  const lastModule = courseId
    ? await prisma.module.findFirst({
        where: { courseId },
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      })
    : null;
  const preparedValues = prepareModuleFormValues(
    {
      id: formData.get("id"),
      returnTo,
      courseId: formData.get("courseId"),
      title: formData.get("title"),
      slug: formData.get("slug") || slugify(String(formData.get("title") || "")),
      description: formData.get("description"),
      sortOrder: formData.get("sortOrder"),
      isPreview: formData.get("isPreview") === "on",
      priceAud: formData.get("priceAud"),
      status: formData.get("status") || ModuleStatus.DRAFT,
      estimatedMinutes: formData.get("estimatedMinutes"),
    },
    {
      defaultSortOrder: (lastModule?.sortOrder ?? 0) + 1,
    },
  );
  const parsed = moduleSchema.safeParse(preparedValues);

  if (!parsed.success) {
    redirect(appendQueryParam(returnTo, "error", "invalid_module"));
  }

  let moduleRecord;

  try {
    moduleRecord = parsed.data.id
      ? await prisma.module.update({
          where: { id: parsed.data.id },
          data: parsed.data,
        })
      : await prisma.module.create({
          data: parsed.data,
        });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      redirect(appendQueryParam(returnTo, "error", "module_slug_taken"));
    }

    redirect(appendQueryParam(returnTo, "error", "module_save_failed"));
  }

  await recordAudit({
    actorUserId: actor.id,
    action: parsed.data.id ? "module.updated" : "module.created",
    entityType: "Module",
    entityId: moduleRecord.id,
  });

  await ensureModuleExamForModule(moduleRecord.id);

  revalidatePath(`/admin/courses/${parsed.data.courseId}`);
  revalidatePath(`/admin/modules/${moduleRecord.id}`);
  revalidatePath("/admin/exams");
  redirect(
    parsed.data.id
      ? appendQueryParam(returnTo, "saved", "1")
      : appendQueryParam(returnTo, "moduleSaved", "1"),
  );
}

export async function uploadModuleAssetAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const moduleId = String(formData.get("moduleId") || "");
  const file = formData.get("file");

  if (!(file instanceof File) || !moduleId) {
    redirect(`/admin/modules/${moduleId}?error=missing_file`);
  }

  try {
    const arrayBuffer = await file.arrayBuffer();
    const asset = await storeModulePptx({
      moduleId,
      originalFileName: file.name,
      mimeType: file.type,
      fileBuffer: Buffer.from(arrayBuffer),
    });

    await recordAudit({
      actorUserId: actor.id,
      action: "module.asset_uploaded",
      entityType: "LessonAsset",
      entityId: asset.id,
    });

    await regeneratePublishedExamsForModule(moduleId);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "The PowerPoint upload could not be processed.";
    redirect(`/admin/modules/${moduleId}?error=${encodeURIComponent(message)}`);
  }

  revalidatePath(`/admin/modules/${moduleId}`);
  revalidatePath("/admin/exams");
  redirect(`/admin/modules/${moduleId}?uploaded=1`);
}

export async function saveProductAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const parsed = productSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description"),
    type: formData.get("type"),
    priceAud: formData.get("priceAud"),
    gstMode: formData.get("gstMode"),
    status: formData.get("status") || ProductStatus.ACTIVE,
    courseId: formData.get("courseId") || undefined,
    moduleId: formData.get("moduleId") || undefined,
    bundleId: formData.get("bundleId") || undefined,
    subscriptionPlanId: formData.get("subscriptionPlanId") || undefined,
    accessDurationDays: formData.get("accessDurationDays") || undefined,
    seatCount: formData.get("seatCount") || undefined,
  });

  if (!parsed.success) {
    redirect("/admin/products?error=invalid_product");
  }

  const product = await prisma.product.create({
    data: parsed.data,
  });

  await recordAudit({
    actorUserId: actor.id,
    action: "product.created",
    entityType: "Product",
    entityId: product.id,
  });

  revalidatePath("/admin/products");
  redirect("/admin/products?saved=1");
}

export async function saveExamAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const requestedModuleId = String(formData.get("moduleId") || "").trim() || undefined;
  const requestedCourseId = String(formData.get("courseId") || "").trim() || undefined;
  let resolvedCourseId = requestedCourseId;

  if (requestedModuleId) {
    const linkedModule = await prisma.module.findUnique({
      where: { id: requestedModuleId },
      select: {
        id: true,
        courseId: true,
      },
    });

    if (!linkedModule) {
      redirect("/admin/exams?error=module_not_found");
    }

    resolvedCourseId = linkedModule.courseId;
  }

  const parsed = examSchema.safeParse({
    id: formData.get("id"),
    title: formData.get("title"),
    instructions: formData.get("instructions"),
    passMark: formData.get("passMark"),
    timeLimitMinutes: formData.get("timeLimitMinutes") || undefined,
    retakeLimit: formData.get("retakeLimit") || undefined,
    status: formData.get("status"),
    courseId: resolvedCourseId,
    moduleId: requestedModuleId,
    randomizeQuestionOrder: formData.get("randomizeQuestionOrder") === "on",
    randomizeAnswerOrder: formData.get("randomizeAnswerOrder") === "on",
  });

  if (!parsed.success) {
    redirect("/admin/exams?error=invalid_exam");
  }

  const exam = parsed.data.id
    ? await prisma.exam.update({
        where: { id: parsed.data.id },
        data: parsed.data,
      })
    : await prisma.exam.create({
        data: parsed.data,
      });

  await recordAudit({
    actorUserId: actor.id,
    action: parsed.data.id ? "exam.updated" : "exam.created",
    entityType: "Exam",
    entityId: exam.id,
  });

  revalidatePath("/admin/exams");
  redirect(`/admin/exams/${exam.id}?saved=1`);
}

export async function regenerateExamQuestionsAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const examId = String(formData.get("examId") || "").trim();

  if (!examId) {
    redirect("/admin/exams?error=missing_exam");
  }

  const regenerated = await regeneratePublishedQuestionSetForExam(examId);

  await recordAudit({
    actorUserId: actor.id,
    action: "exam.questions_regenerated",
    entityType: "Exam",
    entityId: examId,
    metadata: {
      questionCount: regenerated.questionCount,
      title: regenerated.title,
    },
  });

  revalidatePath("/admin/exams");
  revalidatePath(`/admin/exams/${examId}`);
  redirect(`/admin/exams/${examId}?regenerated=1`);
}

export async function saveQuestionAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const questionId = String(formData.get("id") || "").trim();
  const type = String(formData.get("type") || "") as QuestionType;
  const options = String(formData.get("options") || "")
    .split("\n")
    .map((option) => option.trim())
    .filter(Boolean);
  const correctAnswer = String(formData.get("correctAnswer") || "")
    .split("\n")
    .map((option) => option.trim())
    .filter(Boolean);
  const normalisedQuestionFields = normaliseQuestionFields({
    type,
    options,
    correctAnswer,
  });

  const parsed = questionSchema.safeParse({
    id: questionId || undefined,
    examId: formData.get("examId"),
    type,
    text: formData.get("text"),
    options: normalisedQuestionFields.options,
    correctAnswer: normalisedQuestionFields.correctAnswer,
    explanation: formData.get("explanation"),
    sourceReference: formData.get("sourceReference") || undefined,
    difficulty: formData.get("difficulty"),
    status: formData.get("status"),
  });

  if (!parsed.success) {
    redirect(`/admin/exams/${encodeURIComponent(String(formData.get("examId") || ""))}?error=invalid_question`);
  }

  if (
    parsed.data.type === QuestionType.MULTIPLE_CHOICE &&
    (!parsed.data.options || parsed.data.options.length < 2)
  ) {
    redirect(`/admin/exams/${parsed.data.examId}?error=multiple_choice_needs_options`);
  }

  const optionPool = parsed.data.options ?? [];

  if (parsed.data.correctAnswer.some((answer) => !optionPool.includes(answer))) {
    redirect(`/admin/exams/${parsed.data.examId}?error=correct_answer_must_match_option`);
  }

  const questionData = {
    examId: parsed.data.examId,
    type: parsed.data.type,
    text: parsed.data.text,
    optionsJson: parsed.data.options,
    correctAnswerJson: parsed.data.correctAnswer,
    explanation: parsed.data.explanation,
    sourceReference: parsed.data.sourceReference,
    difficulty: parsed.data.difficulty,
    status: parsed.data.status,
  };

  const question = parsed.data.id
    ? await prisma.question.update({
        where: { id: parsed.data.id },
        data: questionData,
      })
    : await prisma.question.create({
        data: questionData,
      });

  await recordAudit({
    actorUserId: actor.id,
    action: parsed.data.id ? "question.updated" : "question.created",
    entityType: "Question",
    entityId: question.id,
  });

  revalidatePath(`/admin/exams/${parsed.data.examId}`);
  redirect(`/admin/exams/${parsed.data.examId}?questionSaved=1`);
}

export async function publishExamAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const examId = String(formData.get("examId") || "");

  await prisma.exam.update({
    where: { id: examId },
    data: {
      status: "PUBLISHED",
      questions: {
        updateMany: {
          where: {
            status: "DRAFT",
          },
          data: {
            status: "PUBLISHED",
          },
        },
      },
    },
  });

  await recordAudit({
    actorUserId: actor.id,
    action: "exam.published",
    entityType: "Exam",
    entityId: examId,
  });

  redirect(`/admin/exams/${examId}?published=1`);
}

export async function approveExamAttemptAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const attemptId = String(formData.get("attemptId") || "").trim();
  const examId = String(formData.get("examId") || "").trim();

  if (!attemptId || !examId) {
    redirect("/admin/exams?error=missing_attempt");
  }

  const attempt = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    include: {
      exam: true,
    },
  });

  if (!attempt || !attempt.submittedAt) {
    redirect(`/admin/exams/${examId}?error=attempt_not_ready`);
  }

  if (!(await canAccessExam(attempt.userId, attempt.examId))) {
    redirect(`/admin/exams/${examId}?error=learner_access_required`);
  }

  await prisma.examAttempt.update({
    where: { id: attemptId },
    data: {
      passed: true,
      resultJson: {
        ...(typeof attempt.resultJson === "object" && attempt.resultJson ? attempt.resultJson : {}),
        approvedByAdminId: actor.id,
        approvedAt: new Date().toISOString(),
      },
    },
  });

  const certificate = await issueCertificateForExamAttempt(attemptId);

  await recordAudit({
    actorUserId: actor.id,
    action: "exam_attempt.approved",
    entityType: "ExamAttempt",
    entityId: attemptId,
    metadata: {
      examId,
      certificateId: certificate.id,
    },
  });

  revalidatePath(`/admin/exams/${examId}`);
  revalidatePath("/admin/certificates");
  redirect(`/admin/exams/${examId}?attemptApproved=1`);
}

export async function generateAiExamAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const parsed = aiExamRequestSchema.safeParse({
    moduleId: formData.get("moduleId"),
    questionCount: formData.get("questionCount"),
    questionMix: formData.get("questionMix"),
    difficulty: formData.get("difficulty"),
    passMark: formData.get("passMark"),
  });

  if (!parsed.success) {
    redirect("/admin/ai-exam-generator?error=invalid_request");
  }

  const exam = await generateExamFromModule({
    ...parsed.data,
    actorUserId: actor.id,
  });

  redirect(`/admin/exams/${exam.id}?generated=1`);
}

export async function approveBankTransferAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const orderId = String(formData.get("orderId") || "");

  if (!orderId) {
    redirect("/admin/bank-transfers?error=missing_order");
  }

  await approveBankTransfer(orderId, actor.id);

  await recordAudit({
    actorUserId: actor.id,
    action: "bank_transfer.approved",
    entityType: "Order",
    entityId: orderId,
  });

  revalidatePath("/admin/bank-transfers");
  redirect("/admin/bank-transfers?approved=1");
}

export async function createCouponAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const parsed = couponSchema.safeParse({
    code: formData.get("code"),
    type: formData.get("type"),
    value: formData.get("value"),
    courseId: formData.get("courseId") || undefined,
    moduleId: formData.get("moduleId") || undefined,
    bundleId: formData.get("bundleId") || undefined,
    expiresAt: formData.get("expiresAt") || undefined,
    usageLimit: formData.get("usageLimit") || undefined,
    active: formData.get("active") === "on",
  });

  if (!parsed.success) {
    redirect("/admin/coupons?error=invalid_coupon");
  }

  await prisma.coupon.create({
    data: {
      ...parsed.data,
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : undefined,
    },
  });

  await recordAudit({
    actorUserId: actor.id,
    action: "coupon.created",
    entityType: "Coupon",
  });

  revalidatePath("/admin/coupons");
  redirect("/admin/coupons?saved=1");
}

export async function createAnnouncementAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const parsed = announcementSchema.safeParse({
    title: formData.get("title"),
    body: formData.get("body"),
    audienceType: formData.get("audienceType"),
    courseId: formData.get("courseId") || undefined,
    moduleId: formData.get("moduleId") || undefined,
    teamLicenceId: formData.get("teamLicenceId") || undefined,
  });

  if (!parsed.success) {
    redirect("/admin/announcements?error=invalid_announcement");
  }

  const announcement = await prisma.announcement.create({
    data: {
      ...parsed.data,
      sentByAdminId: actor.id,
      sentAt: new Date(),
    },
  });

  const recipients = await prisma.user.findMany({
    where:
      parsed.data.audienceType === "ALL_USERS"
        ? {}
        : parsed.data.audienceType === "PAID_STUDENTS"
          ? { enrolments: { some: { status: "ACTIVE" } } }
          : parsed.data.audienceType === "COURSE_STUDENTS" && parsed.data.courseId
            ? { enrolments: { some: { courseId: parsed.data.courseId, status: "ACTIVE" } } }
            : parsed.data.audienceType === "MODULE_STUDENTS" && parsed.data.moduleId
              ? { enrolments: { some: { moduleId: parsed.data.moduleId, status: "ACTIVE" } } }
              : {},
    select: {
      email: true,
    },
  });

  await Promise.all(
    recipients.map((recipient) =>
      sendAnnouncementEmail(recipient.email, parsed.data.title, parsed.data.body),
    ),
  );

  await recordAudit({
    actorUserId: actor.id,
    action: "announcement.sent",
    entityType: "Announcement",
    entityId: announcement.id,
    metadata: { recipients: recipients.length },
  });

  revalidatePath("/admin/announcements");
  redirect("/admin/announcements?sent=1");
}

export async function createUserAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const parsed = userCreateSchema.safeParse({
    firstName: formData.get("firstName"),
    lastName: formData.get("lastName"),
    email: formData.get("email"),
    role: formData.get("role"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    redirect("/admin/users?error=invalid_user");
  }

  if (actor.role !== Role.SUPER_ADMIN && parsed.data.role !== Role.STUDENT) {
    redirect("/admin/users?error=insufficient_role");
  }

  let user;

  try {
    user = await prisma.user.create({
      data: {
        email: parsed.data.email,
        passwordHash: await hashPassword(parsed.data.password),
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        role: parsed.data.role,
        accountStatus: "ACTIVE",
        emailVerifiedAt: new Date(),
        profile: {
          create: {},
        },
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      redirect("/admin/users?error=email_exists");
    }

    redirect("/admin/users?error=user_save_failed");
  }

  await recordAudit({
    actorUserId: actor.id,
    action: "user.created",
    entityType: "User",
    entityId: user.id,
  });

  revalidatePath("/admin/users");
  redirect("/admin/users?saved=1");
}
