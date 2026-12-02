import {
  BankTransferReviewStatus,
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
import { randomBytes } from "node:crypto";
import { addDays, addMinutes } from "date-fns";
import { prisma } from "./prisma";
import {
  sendBankTransferApprovedEmail,
  sendBankTransferRejectedEmail,
  sendPaymentCompletedEmail,
  sendPurchaseEmail,
} from "./email";
import { applyCurrentPricingReduction } from "./pricing";
import { decimalToNumber } from "./utils";
import { appendCredits, bookEntitlement, creditPacks, fictionProductPurchasable, fictionSettings, recordEarning } from "./fiction/commerce";

type OrderDb = Prisma.TransactionClient;
type OrderWithDetails = Prisma.OrderGetPayload<{
  include: {
    payment: true;
    user: true;
    items: {
      include: {
        product: true;
      };
    };
  };
}>;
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
  fictionBookId?: string | null;
  fictionCredits?: number | null;
  course?: { status: string } | null;
  module?: { status: string; courseId: string; course?: { status: string } | null } | null;
};

const PAYPAL_ORDER_EXPIRY_MINUTES = 60;
const BANK_TRANSFER_ORDER_EXPIRY_DAYS = 7;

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

function getOrderExpiry(paymentMethod: PaymentMethod) {
  const now = new Date();

  if (paymentMethod === PaymentMethod.BANK_TRANSFER) {
    return addDays(now, BANK_TRANSFER_ORDER_EXPIRY_DAYS);
  }

  return addMinutes(now, PAYPAL_ORDER_EXPIRY_MINUTES);
}

function getOrderReference() {
  return `EIE-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

function getPurchaseKey(userId: string, product: SupportedCheckoutProduct) {
  if (product.type === ProductType.COURSE && product.courseId) {
    return `${userId}:course:${product.courseId}`;
  }

  if (product.type === ProductType.MODULE && product.moduleId) {
    return `${userId}:module:${product.moduleId}`;
  }

  if (product.type === ProductType.FICTION_BOOK && product.fictionBookId) {
    return `${userId}:fiction-book:${product.fictionBookId}`;
  }
  if (product.type === ProductType.FICTION_CREDITS && product.fictionCredits) {
    return `${userId}:fiction-credits:${product.id}`;
  }
  throw new Error("Product does not have a supported entitlement target.");
}

function getExistingOrderQuery(activePurchaseKey: string) {
  return {
    where: {
      activePurchaseKey,
      status: {
        in: [OrderStatus.PENDING_PAYMENT, OrderStatus.PENDING_BANK_TRANSFER],
      },
      payment: {
        is: {
          status: PaymentStatus.PENDING,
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
  } satisfies Prisma.OrderFindFirstArgs;
}

async function expireStalePendingPurchase(db: OrderDb, activePurchaseKey: string, now: Date) {
  const staleOrders = await db.order.findMany({
    where: {
      activePurchaseKey,
      status: {
        in: [OrderStatus.PENDING_PAYMENT, OrderStatus.PENDING_BANK_TRANSFER],
      },
      expiresAt: {
        lte: now,
      },
    },
    select: { id: true },
  });

  if (!staleOrders.length) {
    return;
  }

  const staleOrderIds = staleOrders.map((order) => order.id);

  await db.payment.updateMany({
    where: {
      orderId: { in: staleOrderIds },
      status: PaymentStatus.PENDING,
    },
    data: {
      status: PaymentStatus.FAILED,
      rawMetadata: {
        failureReason: "Pending order expired before payment.",
        failedAt: now.toISOString(),
      },
    },
  });

  await db.order.updateMany({
    where: { id: { in: staleOrderIds } },
    data: {
      status: OrderStatus.FAILED,
      activePurchaseKey: null,
    },
  });
}

function assertExistingPendingOrderCanBeReused(
  existing: OrderWithDetails,
  requestedPaymentMethod: PaymentMethod,
) {
  if (existing.paymentMethod === requestedPaymentMethod) {
    return;
  }

  if (existing.paymentMethod === PaymentMethod.BANK_TRANSFER) {
    throw new Error("A bank-transfer order already exists for this item.");
  }

  throw new Error("A payment attempt already exists for this item.");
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

    if (!product.module || product.module.status !== "PUBLISHED" || product.module.course?.status !== "PUBLISHED") {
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

async function assertUserCanPurchaseProduct(
  db: OrderDb,
  userId: string,
  product: SupportedCheckoutProduct,
) {
  const now = new Date();

  if (product.type === ProductType.COURSE && product.courseId) {
    const existing = await db.enrolment.findFirst({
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
    const existing = await db.enrolment.findFirst({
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
  allowMatureFiction?: boolean;
  fictionCouponCode?: string;
}) {
  const result = await prisma.$transaction(async (tx) => {
    const product = await tx.product.findUnique({
      where: { id: input.productId },
      include: {
        course: { select: { status: true } },
        module: {
          select: {
            status: true,
            courseId: true,
            course: { select: { status: true } },
          },
        },
      },
    });

    if (!product) {
      throw new Error("Product not found.");
    }

    const fiction = product.type === ProductType.FICTION_BOOK || product.type === ProductType.FICTION_CREDITS;
    if (fiction) {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${input.userId} FOR UPDATE`;
      if (!fictionProductPurchasable(await fictionSettings(tx), product.type) || product.status !== ProductStatus.ACTIVE) {
        throw new Error("Fiction checkout is unavailable.");
      }
      if (product.type === ProductType.FICTION_BOOK) {
        const book = product.fictionBookId ? await tx.fictionBook.findFirst({
          where: {
            id: product.fictionBookId, ebook: true, approval: "APPROVED",
            ...(input.allowMatureFiction ? {} : { mature: false }),
            author: { approval: "APPROVED", user: { accountStatus: "ACTIVE" } },
            editions: { some: {} },
            chapters: { some: { hidden: false, releaseAt: { lte: new Date() } } },
          },
          select: { id: true },
        }) : null;
        if (!book || await bookEntitlement(tx, input.userId, book.id)) throw new Error("This book cannot be purchased.");
      } else if (!creditPacks.some((pack) => pack.id === product.id && pack.credits === product.fictionCredits && pack.price === Number(product.priceAud))) {
        throw new Error("Credit pack is unavailable.");
      }
    } else {
      assertProductCanBePurchased(product);
      await assertUserCanPurchaseProduct(tx, input.userId, product);
    }

    const activePurchaseKey = getPurchaseKey(input.userId, product);
    const now = new Date();

    await expireStalePendingPurchase(tx, activePurchaseKey, now);

    const existing = await tx.order.findFirst(getExistingOrderQuery(activePurchaseKey));

    if (existing) {
      assertExistingPendingOrderCanBeReused(existing, input.paymentMethod);

      return { order: existing, created: false };
    }

    const basePriceAud = decimalToNumber(product.priceAud);
    let priceAud = fiction ? basePriceAud : applyCurrentPricingReduction(basePriceAud);
    let couponId: string | undefined;
    if (product.type === ProductType.FICTION_BOOK && input.fictionCouponCode) {
      const code = input.fictionCouponCode.trim().toUpperCase();
      if (code.length > 50) throw new Error("Invalid fiction coupon.");
      await tx.$queryRaw`SELECT id FROM "Coupon" WHERE code = ${code} FOR UPDATE`;
      const coupon = await tx.coupon.findFirst({
        where: { code, productId: product.id, active: true, courseId: null, moduleId: null, bundleId: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      });
      if (!coupon) throw new Error("Invalid fiction coupon.");
      if (coupon.usageLimit !== null) {
        const reserved = await tx.order.count({
          where: { couponId: coupon.id, OR: [
            { status: { in: [OrderStatus.PAID, OrderStatus.REFUNDED] } },
            { status: { in: [OrderStatus.PENDING_PAYMENT, OrderStatus.PENDING_BANK_TRANSFER] }, expiresAt: { gt: now } },
          ] },
        });
        if (reserved >= coupon.usageLimit) throw new Error("Fiction coupon is fully redeemed.");
      }
      const discount = coupon.type === "PERCENTAGE" ? product.priceAud.times(coupon.value).dividedBy(100) : coupon.value;
      priceAud = Number(product.priceAud.minus(discount).toDecimalPlaces(2));
      if (priceAud < 1) throw new Error("Discounted book price must be at least A$1.00.");
      couponId = coupon.id;
    }
    const totals = calculateProductTotals(priceAud, product.gstMode);
    const { orderStatus, provider } = getInitialOrderState(input.paymentMethod);
    const orderReference = getOrderReference();

    try {
      const order = await tx.order.create({
        data: {
          orderReference,
          userId: input.userId,
          status: orderStatus,
          paymentMethod: input.paymentMethod,
          subtotalAud: new Prisma.Decimal(totals.subtotal),
          gstAud: new Prisma.Decimal(totals.gst),
          totalAud: new Prisma.Decimal(totals.total),
          currency: "AUD",
          couponId,
          activePurchaseKey,
          expiresAt: getOrderExpiry(input.paymentMethod),
          items: {
            create: {
              productId: product.id,
              quantity: 1,
              unitPriceAud: new Prisma.Decimal(priceAud),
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
              fictionBookIdSnapshot: product.fictionBookId,
              fictionCreditsSnapshot: product.fictionCredits,
            },
          },
          payment: {
            create: {
              provider,
              status: PaymentStatus.PENDING,
              amountAud: new Prisma.Decimal(totals.total),
              bankReference: input.paymentMethod === PaymentMethod.BANK_TRANSFER ? orderReference : undefined,
              amountExpectedAud:
                input.paymentMethod === PaymentMethod.BANK_TRANSFER
                  ? new Prisma.Decimal(totals.total)
                  : undefined,
              reviewStatus:
                input.paymentMethod === PaymentMethod.BANK_TRANSFER ? "PENDING" : "NOT_REQUIRED",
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

      return { order, created: true };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const createdByConcurrentRequest = await tx.order.findFirst(getExistingOrderQuery(activePurchaseKey));

        if (createdByConcurrentRequest) {
          assertExistingPendingOrderCanBeReused(createdByConcurrentRequest, input.paymentMethod);
          return { order: createdByConcurrentRequest, created: false };
        }
      }

      throw error;
    }
  });

  if (result.created) {
    await sendPurchaseEmail(result.order.user.email, result.order.orderReference);
  }

  return result.order;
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
      case ProductType.FICTION_BOOK: {
        if (order.status !== OrderStatus.PAID || !item.fictionBookIdSnapshot) throw new Error("Missing paid book snapshot.");
        const book = await db.fictionBook.findUniqueOrThrow({ where: { id: item.fictionBookIdSnapshot }, select: { id: true, authorId: true } });
        const granted = await db.fictionBookAccess.createMany({
          data: { sourceItemId: item.id, userId: order.userId, bookId: book.id }, skipDuplicates: true,
        });
        if (granted.count) await recordEarning(db, `book:${item.id}`, book.authorId, Number(item.totalAud.minus(item.gstAud).times(100)));
        break;
      }
      case ProductType.FICTION_CREDITS:
        if (order.status !== OrderStatus.PAID || !item.fictionCreditsSnapshot || item.fictionCreditsSnapshot < 1) throw new Error("Missing paid credit-pack snapshot.");
        await appendCredits(db, order.userId, `purchase:${item.id}`, item.fictionCreditsSnapshot);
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
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id: input.orderId },
      include: { payment: true, user: true },
    });

    if (!existing || !existing.payment) {
      throw new Error("Order not found.");
    }

    if (existing.status === OrderStatus.PAID && existing.payment.status === PaymentStatus.PAID) {
      await grantAccessForOrder(existing.id, tx);
      return { order: existing, transitioned: false };
    }

    if (
      existing.status === OrderStatus.CANCELLED ||
      existing.status === OrderStatus.FAILED ||
      existing.status === OrderStatus.REFUNDED
    ) {
      throw new Error("Order cannot be marked paid from its current state.");
    }

    const transitioned = await tx.order.updateMany({
      where: {
        id: input.orderId,
        status: {
          in: [OrderStatus.PENDING_PAYMENT, OrderStatus.PENDING_BANK_TRANSFER, OrderStatus.DRAFT],
        },
      },
      data: {
        status: OrderStatus.PAID,
        activePurchaseKey: null,
      },
    });

    if (transitioned.count !== 1) {
      const current = await tx.order.findUnique({
        where: { id: input.orderId },
        include: { payment: true, user: true },
      });

      if (current?.status === OrderStatus.PAID && current.payment?.status === PaymentStatus.PAID) {
        await grantAccessForOrder(current.id, tx);
        return { order: current, transitioned: false };
      }

      throw new Error("Order could not be marked paid from its current state.");
    }

    await tx.payment.update({
      where: { orderId: input.orderId },
      data: {
        providerOrderId: input.providerOrderId ?? undefined,
        providerPaymentId: input.providerPaymentId ?? undefined,
        status: PaymentStatus.PAID,
        payerEmail: input.payerEmail ?? undefined,
        rawMetadata: input.rawMetadata ?? undefined,
        approvedByAdminId: input.approvedByAdminId ?? undefined,
        approvedAt: input.approvedByAdminId ? new Date() : undefined,
      },
    });

    const paidOrder = await tx.order.update({
      where: { id: input.orderId },
      data: {},
      include: { payment: true, user: true },
    });

    await grantAccessForOrder(paidOrder.id, tx);

    return { order: paidOrder, transitioned: true };
  });

  if (result.transitioned) {
    await sendPaymentCompletedEmail(result.order.user.email, result.order.orderReference);
  }

  return result.order;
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
      activePurchaseKey: null,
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
      data: { status: OrderStatus.CANCELLED, activePurchaseKey: null },
    });

    return { count: 1 };
  });
}

export async function approveBankTransfer(input: {
  orderId: string;
  adminUserId: string;
  amountReceivedAud?: number | null;
  customerBankReference?: string | null;
  paymentDate?: Date | null;
  adminNote?: string | null;
}) {
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id: input.orderId },
      include: { payment: true, user: true },
    });

    if (!existing || existing.paymentMethod !== PaymentMethod.BANK_TRANSFER || !existing.payment) {
      throw new Error("Bank-transfer order not found.");
    }

    if (existing.status === OrderStatus.PAID && existing.payment.status === PaymentStatus.PAID) {
      return { order: existing, transitioned: false };
    }

    const fictionOrder = await tx.orderItem.findFirst({
      where: { orderId: existing.id, productTypeSnapshot: { in: [ProductType.FICTION_BOOK, ProductType.FICTION_CREDITS] } },
      select: { id: true },
    });
    if (fictionOrder && (input.amountReceivedAud == null || !existing.totalAud.equals(input.amountReceivedAud))) {
      throw new Error("Fiction transfer amount must match the order total.");
    }

    const transitioned = await tx.order.updateMany({
      where: {
        id: input.orderId,
        status: OrderStatus.PENDING_BANK_TRANSFER,
        payment: {
          is: {
            status: PaymentStatus.PENDING,
          },
        },
      },
      data: {
        status: OrderStatus.PAID,
        activePurchaseKey: null,
      },
    });

    if (transitioned.count !== 1) {
      const current = await tx.order.findUnique({
        where: { id: input.orderId },
        include: { payment: true, user: true },
      });

      return { order: current ?? existing, transitioned: false };
    }

    await tx.payment.update({
      where: { orderId: input.orderId },
      data: {
        status: PaymentStatus.PAID,
        amountReceivedAud:
          input.amountReceivedAud === undefined || input.amountReceivedAud === null
            ? existing.totalAud
            : new Prisma.Decimal(input.amountReceivedAud),
        customerBankReference: input.customerBankReference || undefined,
        paymentDate: input.paymentDate || undefined,
        reviewStatus: BankTransferReviewStatus.APPROVED,
        reviewedByAdminId: input.adminUserId,
        reviewedAt: new Date(),
        approvedByAdminId: input.adminUserId,
        approvedAt: new Date(),
        adminNote: input.adminNote || undefined,
        rawMetadata: {
          approvedManually: true,
          approvedAt: new Date().toISOString(),
        },
      },
    });

    const paidOrder = await tx.order.findUniqueOrThrow({
      where: { id: input.orderId },
      include: { payment: true, user: true },
    });

    await grantAccessForOrder(paidOrder.id, tx);

    return { order: paidOrder, transitioned: true };
  });

  if (result.transitioned) {
    await sendBankTransferApprovedEmail(result.order.user.email, result.order.orderReference);
  }

  return result;
}

export async function rejectBankTransfer(input: {
  orderId: string;
  adminUserId: string;
  rejectionReason: string;
  adminNote?: string | null;
}) {
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id: input.orderId },
      include: { payment: true, user: true },
    });

    if (!existing || existing.paymentMethod !== PaymentMethod.BANK_TRANSFER || !existing.payment) {
      throw new Error("Bank-transfer order not found.");
    }

    const transitioned = await tx.order.updateMany({
      where: {
        id: input.orderId,
        status: OrderStatus.PENDING_BANK_TRANSFER,
        payment: {
          is: {
            status: PaymentStatus.PENDING,
          },
        },
      },
      data: {
        status: OrderStatus.FAILED,
        activePurchaseKey: null,
      },
    });

    if (transitioned.count !== 1) {
      return { order: existing, transitioned: false };
    }

    await tx.payment.update({
      where: { orderId: input.orderId },
      data: {
        status: PaymentStatus.FAILED,
        reviewStatus: BankTransferReviewStatus.REJECTED,
        reviewedByAdminId: input.adminUserId,
        reviewedAt: new Date(),
        rejectionReason: input.rejectionReason,
        adminNote: input.adminNote || undefined,
        rawMetadata: {
          rejectedManually: true,
          rejectedAt: new Date().toISOString(),
        },
      },
    });

    const rejectedOrder = await tx.order.findUniqueOrThrow({
      where: { id: input.orderId },
      include: { payment: true, user: true },
    });

    return { order: rejectedOrder, transitioned: true };
  });

  if (result.transitioned) {
    await sendBankTransferRejectedEmail(
      result.order.user.email,
      result.order.orderReference,
      input.rejectionReason,
    );
  }

  return result;
}
