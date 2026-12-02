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
import { approveBankTransfer, rejectBankTransfer } from "@/lib/orders";
import { generateExamFromModule } from "@/lib/openai";
import { sendAnnouncementEmail, sendInvitationEmail } from "@/lib/email";
import { createSecureToken, hashToken } from "@/lib/tokens";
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

  if (parsed.data.id && parsed.data.status === CourseStatus.ARCHIVED) {
    const archiveForm = new FormData();
    archiveForm.set("courseId", parsed.data.id);
    await archiveCourseAction(archiveForm);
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

export async function archiveCourseAction(formData: FormData) {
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
          products: {
            select: {
              id: true,
            },
          },
        },
      },
      products: {
        select: {
          id: true,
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

    if (productIds.length) {
      await tx.product.updateMany({
        where: {
          id: {
            in: productIds,
          },
        },
        data: {
          status: ProductStatus.ARCHIVED,
        },
      });
    }

    await tx.module.updateMany({
      where: { courseId: course.id },
      data: { status: ModuleStatus.ARCHIVED },
    });

    await tx.exam.updateMany({
      where: {
        OR: [{ courseId: course.id }, { moduleId: { in: moduleIds } }],
      },
      data: { status: "ARCHIVED" },
    });

    await tx.course.update({
      where: { id: course.id },
      data: { status: CourseStatus.ARCHIVED },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        action: "course.archived",
        entityType: "Course",
        entityId: course.id,
        metadata: {
          title: course.title,
          archivedProductIds: productIds,
          archivedModuleIds: moduleIds,
        },
      },
    });
  });

  revalidatePath("/admin/courses");
  redirect("/admin/courses?archived=1");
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

  if (parsed.data.status === ProductStatus.ACTIVE && parsed.data.courseId) {
    const course = await prisma.course.findUnique({
      where: { id: parsed.data.courseId },
      select: { status: true },
    });

    if (course?.status !== CourseStatus.PUBLISHED) {
      redirect("/admin/products?error=target_not_published");
    }
  }

  if (parsed.data.status === ProductStatus.ACTIVE && parsed.data.moduleId) {
    const moduleRecord = await prisma.module.findUnique({
      where: { id: parsed.data.moduleId },
      select: {
        status: true,
        course: {
          select: {
            status: true,
          },
        },
      },
    });

    if (
      moduleRecord?.status !== ModuleStatus.PUBLISHED ||
      moduleRecord.course.status !== CourseStatus.PUBLISHED
    ) {
      redirect("/admin/products?error=target_not_published");
    }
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

  let certificate: Awaited<ReturnType<typeof issueCertificateForExamAttempt>>;

  try {
    certificate = await issueCertificateForExamAttempt(attemptId);
  } catch (error) {
    console.error("Certificate approval failed", error);
    redirect(`/admin/exams/${examId}?error=certificate_requirements`);
  }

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
  const amountReceived = String(formData.get("amountReceivedAud") || "").trim();
  const customerBankReference = String(formData.get("customerBankReference") || "").trim();
  const paymentDateValue = String(formData.get("paymentDate") || "").trim();
  const adminNote = String(formData.get("adminNote") || "").trim();

  if (!orderId) {
    redirect("/admin/bank-transfers?error=missing_order");
  }

  const parsedAmountReceived = amountReceived ? Number(amountReceived) : undefined;
  if (parsedAmountReceived !== undefined && (!Number.isFinite(parsedAmountReceived) || parsedAmountReceived < 0)) {
    redirect("/admin/bank-transfers?error=invalid_amount");
  }

  const parsedPaymentDate = paymentDateValue ? new Date(paymentDateValue) : undefined;
  if (parsedPaymentDate && Number.isNaN(parsedPaymentDate.getTime())) {
    redirect("/admin/bank-transfers?error=invalid_date");
  }

  let result;
  try {
    result = await approveBankTransfer({
      orderId,
      adminUserId: actor.id,
      amountReceivedAud: parsedAmountReceived,
      customerBankReference: customerBankReference || undefined,
      paymentDate: parsedPaymentDate,
      adminNote: adminNote || undefined,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Fiction transfer amount must match the order total.") {
      redirect("/admin/bank-transfers?error=fiction_amount");
    }
    throw error;
  }

  if (result.transitioned) {
    await recordAudit({
      actorUserId: actor.id,
      action: "bank_transfer.approved",
      entityType: "Order",
      entityId: orderId,
    });
  }

  revalidatePath("/admin/bank-transfers");
  redirect(result.transitioned ? "/admin/bank-transfers?approved=1" : "/admin/bank-transfers?alreadyProcessed=1");
}

export async function rejectBankTransferAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const orderId = String(formData.get("orderId") || "");
  const rejectionReason = String(formData.get("rejectionReason") || "").trim();
  const adminNote = String(formData.get("adminNote") || "").trim();

  if (!orderId || !rejectionReason) {
    redirect("/admin/bank-transfers?error=missing_rejection");
  }

  const result = await rejectBankTransfer({
    orderId,
    adminUserId: actor.id,
    rejectionReason,
    adminNote: adminNote || undefined,
  });

  if (result.transitioned) {
    await recordAudit({
      actorUserId: actor.id,
      action: "bank_transfer.rejected",
      entityType: "Order",
      entityId: orderId,
    });
  }

  revalidatePath("/admin/bank-transfers");
  redirect(result.transitioned ? "/admin/bank-transfers?rejected=1" : "/admin/bank-transfers?alreadyProcessed=1");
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
  });

  if (!parsed.success) {
    redirect("/admin/users?error=invalid_user");
  }

  if (actor.role !== Role.SUPER_ADMIN && parsed.data.role !== Role.STUDENT) {
    redirect("/admin/users?error=insufficient_role");
  }

  let user;
  const invitationToken = createSecureToken();

  try {
    user = await prisma.user.create({
      data: {
        email: parsed.data.email,
        passwordHash: await hashPassword(createSecureToken()),
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        role: parsed.data.role,
        accountStatus: "INVITED",
        profile: {
          create: {},
        },
        invitationTokens: {
          create: {
            token: hashToken(invitationToken),
            expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 7),
          },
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
    action: "user.invited",
    entityType: "User",
    entityId: user.id,
  });

  await sendInvitationEmail(user.email, invitationToken);

  revalidatePath("/admin/users");
  redirect("/admin/users?invited=1");
}

async function ensureUserManagementAllowed(actor: { id: string; role: Role }, targetRole: Role) {
  if (actor.role === Role.SUPER_ADMIN) {
    return;
  }

  if (targetRole !== Role.STUDENT) {
    redirect("/admin/users?error=insufficient_role");
  }
}

async function ensureNotFinalActiveSuperAdmin(targetUserId: string) {
  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      role: true,
      accountStatus: true,
    },
  });

  if (target?.role !== Role.SUPER_ADMIN || target.accountStatus !== "ACTIVE") {
    return;
  }

  const activeSuperAdmins = await prisma.user.count({
    where: {
      role: Role.SUPER_ADMIN,
      accountStatus: "ACTIVE",
      id: { not: targetUserId },
    },
  });

  if (activeSuperAdmins === 0) {
    redirect("/admin/users?error=final_super_admin");
  }
}

export async function resendInvitationAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const userId = String(formData.get("userId") || "");

  const user = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user || user.accountStatus !== "INVITED") {
    redirect("/admin/users?error=invite_not_available");
  }

  await ensureUserManagementAllowed(actor, user.role);

  const invitationToken = createSecureToken();

  await prisma.$transaction(async (tx) => {
    await tx.userInvitationToken.updateMany({
      where: {
        userId: user.id,
        consumedAt: null,
      },
      data: {
        consumedAt: new Date(),
      },
    });

    await tx.userInvitationToken.create({
      data: {
        userId: user.id,
        token: hashToken(invitationToken),
        expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 7),
      },
    });
  });

  await sendInvitationEmail(user.email, invitationToken);

  await recordAudit({
    actorUserId: actor.id,
    action: "user.invitation_resent",
    entityType: "User",
    entityId: user.id,
  });

  revalidatePath("/admin/users");
  redirect("/admin/users?invitationResent=1");
}

export async function setUserStatusAction(formData: FormData) {
  const actor = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const userId = String(formData.get("userId") || "");
  const status = String(formData.get("status") || "");

  if (!["ACTIVE", "SUSPENDED", "DISABLED"].includes(status)) {
    redirect("/admin/users?error=invalid_status");
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
    },
  });

  if (!user) {
    redirect("/admin/users?error=user_not_found");
  }

  await ensureUserManagementAllowed(actor, user.role);

  if (user.id === actor.id && status !== "ACTIVE") {
    redirect("/admin/users?error=self_status");
  }

  if (status !== "ACTIVE") {
    await ensureNotFinalActiveSuperAdmin(user.id);
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      accountStatus: status as "ACTIVE" | "SUSPENDED" | "DISABLED",
      authVersion: { increment: 1 },
    },
  });

  await recordAudit({
    actorUserId: actor.id,
    action: "user.status_changed",
    entityType: "User",
    entityId: user.id,
    metadata: { status },
  });

  revalidatePath("/admin/users");
  redirect("/admin/users?statusUpdated=1");
}

export async function changeUserRoleAction(formData: FormData) {
  const actor = await requireRole(Role.SUPER_ADMIN);
  const userId = String(formData.get("userId") || "");
  const role = String(formData.get("role") || "") as Role;

  if (!Object.values(Role).includes(role)) {
    redirect("/admin/users?error=invalid_role");
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
    },
  });

  if (!user) {
    redirect("/admin/users?error=user_not_found");
  }

  if (user.id === actor.id && role !== user.role) {
    redirect("/admin/users?error=self_role");
  }

  if (user.role === Role.SUPER_ADMIN && role !== Role.SUPER_ADMIN) {
    await ensureNotFinalActiveSuperAdmin(user.id);
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      role,
      authVersion: { increment: 1 },
    },
  });

  await recordAudit({
    actorUserId: actor.id,
    action: "user.role_changed",
    entityType: "User",
    entityId: user.id,
    metadata: { role },
  });

  revalidatePath("/admin/users");
  redirect("/admin/users?roleUpdated=1");
}
