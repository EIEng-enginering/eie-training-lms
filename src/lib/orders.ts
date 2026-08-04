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

export async function createOrderForProduct(input: {
  userId: string;
  productId: string;
  paymentMethod: PaymentMethod;
}) {
  const product = await prisma.product.findUnique({
    where: { id: input.productId },
    include: {
      course: { select: { status: true } },
      module: { select: { status: true } },
    },
  });

  if (!product) {
    throw new Error("Product not found.");
  }

  if (product.status !== ProductStatus.ACTIVE) {
    throw new Error("Product is not available for purchase.");
  }

  if (product.course && product.course.status !== "PUBLISHED") {
    throw new Error("Course is not available for purchase.");
  }

  if (product.module && product.module.status !== "PUBLISHED") {
    throw new Error("Module is not available for purchase.");
  }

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
    include: {
      items: {
        include: {
          product: true,
        },
      },
    },
  });

  if (!order) {
    throw new Error("Order not found.");
  }

  for (const item of order.items) {
    const { product } = item;

    switch (product.type) {
      case ProductType.COURSE:
        await ensureEnrolment(db, {
          userId: order.userId,
          courseId: product.courseId,
          accessType: EnrolmentAccessType.COURSE,
          sourceOrderId: order.id,
        });
        break;
      case ProductType.MODULE:
        await ensureEnrolment(db, {
          userId: order.userId,
          moduleId: product.moduleId,
          accessType: EnrolmentAccessType.MODULE,
          sourceOrderId: order.id,
        });
        break;
      case ProductType.BUNDLE:
        if (product.bundleId) {
          await grantBundleEnrolments(db, order.userId, product.bundleId, order.id);
        }
        break;
      case ProductType.SUBSCRIPTION:
        if (product.subscriptionPlanId) {
          await grantSubscriptionAccess(db, order.userId, product.subscriptionPlanId, order.id);
        }
        break;
      case ProductType.TEAM_LICENCE:
        await grantTeamLicence(db, order.id, order.userId, product);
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

export async function cancelPendingPayPalOrder(input: { orderId: string; userId: string }) {
  return prisma.order.updateMany({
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
    data: {
      status: OrderStatus.CANCELLED,
    },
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
