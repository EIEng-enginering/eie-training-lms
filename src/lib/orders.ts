import {
  EnrolmentAccessType,
  EnrolmentStatus,
  GstMode,
  OrderStatus,
  PaymentMethod,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  ProductStatus,
  ProductType,
  TeamLicenceStatus,
} from "@prisma/client";
import { addDays } from "date-fns";
import { prisma } from "./prisma";
import { sendBankTransferApprovedEmail, sendPurchaseEmail } from "./email";
import { decimalToNumber } from "./utils";

type OrderDb = Prisma.TransactionClient;
type SupportedCheckoutProduct = {
  id: string;
  type: ProductType;
  title: string;
  priceAud: Prisma.Decimal;
  gstMode: GstMode;
  status: ProductStatus;
  accessDurationDays: number | null;
  seatCount: number | null;
  courseId: string | null;
  moduleId: string | null;
  bundleId: string | null;
  subscriptionPlanId: string | null;
  course?: { status: string } | null;
  module?: { status: string; courseId: string } | null;
};

export function calculateTaxInclusiveTotals(priceAud: number) {
  const gst = Number((priceAud / 11).toFixed(2));
  const subtotal = Number((priceAud - gst).toFixed(2));
  return { subtotal, gst, total: priceAud };
}

export function calculateTaxExclusiveTotals(priceAud: number) {
  const gst = Number((priceAud * 0.1).toFixed(2));
  const total = Number((priceAud + gst).toFixed(2));
  return { subtotal: priceAud, gst, total };
}

export function calculateProductTotals(priceAud: number, gstMode: GstMode) {
  if (gstMode === GstMode.EXCLUSIVE) {
    return calculateTaxExclusiveTotals(priceAud);
  }

  if (gstMode === GstMode.EXEMPT) {
    return { subtotal: priceAud, gst: 0, total: priceAud };
  }

  return calculateTaxInclusiveTotals(priceAud);
}

export function getInitialOrderState(paymentMethod: PaymentMethod) {
  switch (paymentMethod) {
    case PaymentMethod.PAYPAL:
      return {
        orderStatus: OrderStatus.PENDING_PAYMENT,
        provider: PaymentProvider.PAYPAL,
      };
    case PaymentMethod.BANK_TRANSFER:
      return {
        orderStatus: OrderStatus.PENDING_BANK_TRANSFER,
        provider: PaymentProvider.BANK_TRANSFER,
      };
    case PaymentMethod.MANUAL:
    default:
      return {
        orderStatus: OrderStatus.PENDING_PAYMENT,
        provider: PaymentProvider.MANUAL,
      };
  }
}

function assertProductCanBePurchased(product: SupportedCheckoutProduct) {
  if (product.status !== ProductStatus.ACTIVE) {
    throw new Error("Product is not available for purchase.");
  }

  if (product.type === ProductType.COURSE) {
    if (!product.courseId || product.moduleId || product.bundleId || product.subscriptionPlanId) {
      throw new Error("Course product is not configured correctly.");
    }

    if (!product.course || product.course.status !== "PUBLISHED") {
      throw new Error("Course is not available for purchase.");
    }

    return;
  }

  if (product.type === ProductType.MODULE) {
    if (!product.moduleId || product.courseId || product.bundleId || product.subscriptionPlanId) {
      throw new Error("Module product is not configured correctly.");
    }

    if (!product.module || product.module.status !== "PUBLISHED") {
      throw new Error("Module is not available for purchase.");
    }

    return;
  }

  throw new Error("This product type is not available for public checkout yet.");
}

function getAccessWindow(accessDurationDays: number | null | undefined) {
  if (!accessDurationDays) {
    return {};
  }

  const startsAt = new Date();
  return {
    startsAt,
    endsAt: addDays(startsAt, accessDurationDays),
  };
}

async function assertUserCanPurchaseProduct(userId: string, product: SupportedCheckoutProduct) {
  const now = new Date();

  if (product.type === ProductType.COURSE && product.courseId) {
    const existing = await prisma.enrolment.findFirst({
      where: {
        userId,
        courseId: product.courseId,
        moduleId: null,
        status: EnrolmentStatus.ACTIVE,
        OR: [{ startsAt: null }, { startsAt: { lte: now } }],
        AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
      },
      select: { id: true },
    });

    if (existing) {
      throw new Error("You already have active access to this course.");
    }
  }

  if (product.type === ProductType.MODULE && product.moduleId && product.module?.courseId) {
    const existing = await prisma.enrolment.findFirst({
      where: {
        userId,
        status: EnrolmentStatus.ACTIVE,
        OR: [
          { moduleId: product.moduleId },
          {
            courseId: product.module.courseId,
            moduleId: null,
          },
        ],
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      select: { id: true },
    });

    if (existing) {
      throw new Error("You already have active access to this module.");
    }
  }
}

export async function createOrderForProduct(input: {
  userId: string;
  productId: string;
  paymentMethod: PaymentMethod;
}) {
  const product = await prisma.product.findUnique({
    where: { id: input.productId },
    include: {
      course: { select: { status: true } },
      module: { select: { status: true, courseId: true } },
    },
  });

  if (!product) {
    throw new Error("Product not found.");
  }

  assertProductCanBePurchased(product);
  await assertUserCanPurchaseProduct(input.userId, product);

  const priceAud = decimalToNumber(product.priceAud);
  const totals = calculateProductTotals(priceAud, product.gstMode);
  const { orderStatus, provider } = getInitialOrderState(input.paymentMethod);

  const order = await prisma.order.create({
    data: {
      userId: input.userId,
      status: orderStatus,
      paymentMethod: input.paymentMethod,
      subtotalAud: new Prisma.Decimal(totals.subtotal),
      gstAud: new Prisma.Decimal(totals.gst),
      totalAud: new Prisma.Decimal(totals.total),
      currency: "AUD",
      items: {
        create: {
          productId: product.id,
          quantity: 1,
          unitPriceAud: product.priceAud,
          gstAud: new Prisma.Decimal(totals.gst),
          totalAud: new Prisma.Decimal(totals.total),
          productTitle: product.title,
          productTypeSnapshot: product.type,
          gstModeSnapshot: product.gstMode,
          courseIdSnapshot: product.courseId,
          moduleIdSnapshot: product.moduleId,
          bundleIdSnapshot: product.bundleId,
          subscriptionPlanIdSnapshot: product.subscriptionPlanId,
          accessDurationDaysSnapshot: product.accessDurationDays,
          seatCountSnapshot: product.seatCount,
        },
      },
      payment: {
        create: {
          provider,
          status: PaymentStatus.PENDING,
          amountAud: new Prisma.Decimal(totals.total),
        },
      },
    },
    include: {
      payment: true,
      user: true,
      items: {
        include: {
          product: true,
        },
      },
    },
  });

  await sendPurchaseEmail(order.user.email, order.id);

  return order;
}

async function ensureEnrolment(
  db: OrderDb,
  input: {
    userId: string;
    courseId?: string | null;
    moduleId?: string | null;
    accessType: EnrolmentAccessType;
    sourceOrderId: string;
    startsAt?: Date;
    endsAt?: Date;
  },
) {
  const now = new Date();
  const courseId = input.accessType === EnrolmentAccessType.MODULE ? null : (input.courseId ?? null);
  const moduleId = input.accessType === EnrolmentAccessType.COURSE ? null : (input.moduleId ?? null);
  const existing = await db.enrolment.findFirst({
    where: {
      userId: input.userId,
      courseId,
      moduleId,
      accessType: input.accessType,
      status: EnrolmentStatus.ACTIVE,
    },
  });

  if (existing) {
    if (existing.endsAt && existing.endsAt <= now) {
      return db.enrolment.update({
        where: { id: existing.id },
        data: {
          sourceOrderId: input.sourceOrderId,
          startsAt: input.startsAt ?? null,
          endsAt: input.endsAt ?? null,
        },
      });
    }

    return existing;
  }

  try {
    return await db.enrolment.create({
      data: {
        userId: input.userId,
        courseId,
        moduleId,
        accessType: input.accessType,
        sourceOrderId: input.sourceOrderId,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        status: EnrolmentStatus.ACTIVE,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const createdByConcurrentRequest = await db.enrolment.findFirst({
        where: {
          userId: input.userId,
          courseId,
          moduleId,
          accessType: input.accessType,
          status: EnrolmentStatus.ACTIVE,
        },
      });

      if (createdByConcurrentRequest) {
        return createdByConcurrentRequest;
      }
    }

    throw error;
  }
}

async function grantBundleEnrolments(db: OrderDb, userId: string, bundleId: string, sourceOrderId: string) {
  const bundle = await db.bundle.findUnique({
    where: { id: bundleId },
    include: {
      items: true,
    },
  });

  if (!bundle) {
    return;
  }

  await Promise.all(
    bundle.items.map((item) =>
      ensureEnrolment(db, {
        userId,
        courseId: item.courseId,
        moduleId: item.moduleId,
        accessType: EnrolmentAccessType.BUNDLE,
        sourceOrderId,
      }),
    ),
  );
}

async function grantSubscriptionAccess(db: OrderDb, userId: string, subscriptionPlanId: string, sourceOrderId: string) {
  const subscription = await db.subscriptionPlan.findUnique({
    where: { id: subscriptionPlanId },
  });

  if (!subscription) {
    return;
  }

  const publishedCourses = await db.course.findMany({
    where: { status: "PUBLISHED" },
    select: { id: true },
  });

  const endsAt = addDays(new Date(), subscription.durationDays);

  await Promise.all(
    publishedCourses.map((course) =>
      ensureEnrolment(db, {
        userId,
        courseId: course.id,
        accessType: EnrolmentAccessType.SUBSCRIPTION,
        sourceOrderId,
        startsAt: new Date(),
        endsAt,
      }),
    ),
  );
}

async function grantTeamLicence(
  db: OrderDb,
  orderId: string,
  userId: string,
  product: { seatCount: number | null; accessDurationDays: number | null },
) {
  const endsAt = addDays(new Date(), product.accessDurationDays ?? 365);

  await db.teamLicence.upsert({
    where: { sourceOrderId: orderId },
    update: {},
    create: {
      purchaserUserId: userId,
      companyName: "Team Licence Purchaser",
      seatLimit: product.seatCount ?? 10,
      startDate: new Date(),
      endDate: endsAt,
      status: TeamLicenceStatus.ACTIVE,
      sourceOrderId: orderId,
    },
  });

  await ensureEnrolment(db, {
    userId,
    accessType: EnrolmentAccessType.TEAM_LICENCE,
    sourceOrderId: orderId,
  });
}

export async function grantAccessForOrder(orderId: string, db: OrderDb = prisma) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });

  if (!order) {
    throw new Error("Order not found.");
  }

  for (const item of order.items) {
    const accessWindow = getAccessWindow(item.accessDurationDaysSnapshot);

    switch (item.productTypeSnapshot) {
      case ProductType.COURSE:
        if (!item.courseIdSnapshot) {
          throw new Error("Paid course order item is missing its entitlement snapshot.");
        }

        await ensureEnrolment(db, {
          userId: order.userId,
          courseId: item.courseIdSnapshot,
          accessType: EnrolmentAccessType.COURSE,
          sourceOrderId: order.id,
          ...accessWindow,
        });
        break;
      case ProductType.MODULE:
        if (!item.moduleIdSnapshot) {
          throw new Error("Paid module order item is missing its entitlement snapshot.");
        }

        await ensureEnrolment(db, {
          userId: order.userId,
          moduleId: item.moduleIdSnapshot,
          accessType: EnrolmentAccessType.MODULE,
          sourceOrderId: order.id,
          ...accessWindow,
        });
        break;
      case ProductType.BUNDLE:
        if (item.bundleIdSnapshot) {
          await grantBundleEnrolments(db, order.userId, item.bundleIdSnapshot, order.id);
        }
        break;
      case ProductType.SUBSCRIPTION:
        if (item.subscriptionPlanIdSnapshot) {
          await grantSubscriptionAccess(db, order.userId, item.subscriptionPlanIdSnapshot, order.id);
        }
        break;
      case ProductType.TEAM_LICENCE:
        await grantTeamLicence(db, order.id, order.userId, {
          seatCount: item.seatCountSnapshot,
          accessDurationDays: item.accessDurationDaysSnapshot,
        });
        break;
    }
  }
}

export async function markOrderPaid(input: {
  orderId: string;
  providerPaymentId?: string | null;
  providerOrderId?: string | null;
  payerEmail?: string | null;
  rawMetadata?: Prisma.JsonValue;
  approvedByAdminId?: string;
}) {
  const order = await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id: input.orderId },
      include: { payment: true },
    });

    if (!existing || !existing.payment) {
      throw new Error("Order not found.");
    }

    if (existing.status === OrderStatus.PAID && existing.payment.status === PaymentStatus.PAID) {
      await grantAccessForOrder(existing.id, tx);
      return existing;
    }

    if (
      existing.status === OrderStatus.CANCELLED ||
      existing.status === OrderStatus.FAILED ||
      existing.status === OrderStatus.REFUNDED
    ) {
      throw new Error("Order cannot be marked paid from its current state.");
    }

    const paidOrder = await tx.order.update({
      where: { id: input.orderId },
      data: {
        status: OrderStatus.PAID,
        payment: {
          update: {
            providerOrderId: input.providerOrderId ?? undefined,
            providerPaymentId: input.providerPaymentId ?? undefined,
            status: PaymentStatus.PAID,
            payerEmail: input.payerEmail ?? undefined,
            rawMetadata: input.rawMetadata ?? undefined,
            approvedByAdminId: input.approvedByAdminId ?? undefined,
            approvedAt: input.approvedByAdminId ? new Date() : undefined,
          },
        },
      },
    });

    await grantAccessForOrder(paidOrder.id, tx);

    return paidOrder;
  });

  return order;
}

export async function recordProviderOrderId(input: { orderId: string; providerOrderId: string }) {
  return prisma.payment.update({
    where: { orderId: input.orderId },
    data: {
      providerOrderId: input.providerOrderId,
    },
  });
}

export async function markOrderFailed(input: { orderId: string; reason: string }) {
  return prisma.order.update({
    where: { id: input.orderId },
    data: {
      status: OrderStatus.FAILED,
      payment: {
        update: {
          status: PaymentStatus.FAILED,
          rawMetadata: {
            failureReason: input.reason,
            failedAt: new Date().toISOString(),
          },
        },
      },
    },
  });
}

export async function cancelPendingPayPalOrder(input: { orderId: string; userId: string }) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: {
        id: input.orderId,
        userId: input.userId,
        status: OrderStatus.PENDING_PAYMENT,
        paymentMethod: PaymentMethod.PAYPAL,
        payment: {
          is: {
            status: PaymentStatus.PENDING,
          },
        },
      },
      select: { id: true },
    });

    if (!order) {
      return { count: 0 };
    }

    await tx.payment.update({
      where: { orderId: order.id },
      data: { status: PaymentStatus.CANCELLED },
    });

    await tx.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.CANCELLED },
    });

    return { count: 1 };
  });
}

export async function approveBankTransfer(orderId: string, adminUserId: string) {
  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    include: { payment: true },
  });

  if (!existing || existing.paymentMethod !== PaymentMethod.BANK_TRANSFER || !existing.payment) {
    throw new Error("Bank-transfer order not found.");
  }

  const wasAlreadyPaid = existing.status === OrderStatus.PAID && existing.payment.status === PaymentStatus.PAID;

  const order = await markOrderPaid({
    orderId,
    approvedByAdminId: adminUserId,
    rawMetadata: {
      approvedManually: true,
      approvedAt: new Date().toISOString(),
    },
  });

  if (wasAlreadyPaid) {
    return order;
  }

  const orderWithUser = await prisma.order.findUnique({
    where: { id: order.id },
    include: { user: true },
  });

  if (orderWithUser) {
    await sendBankTransferApprovedEmail(orderWithUser.user.email, order.id);
  }

  return order;
}
