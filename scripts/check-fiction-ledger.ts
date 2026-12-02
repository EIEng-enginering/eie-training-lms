import assert from "node:assert/strict";
import { PaymentMethod, PrismaClient, ProductType } from "@prisma/client";
import { appendCredits } from "../src/lib/fiction/commerce";
import { applyCurrentPricingReduction } from "../src/lib/pricing";
import { approveBankTransfer, calculateProductTotals, createOrderForProduct, markOrderPaid } from "../src/lib/orders";

const db = new PrismaClient();

async function check() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname.endsWith("_fiction"), "Use a dedicated local _fiction database.");
  assert.equal(process.env.ENABLE_FICTION_COMMERCE, "true", "Enable commerce only in the dedicated test environment.");
  const admin = await db.user.findUniqueOrThrow({ where: { username: "fictionadmin" } });
  const buyer = await db.user.findUniqueOrThrow({ where: { username: "fictiondemo0" } });
  const book = await db.fictionBook.findUniqueOrThrow({ where: { slug: "after-midnight-preview" } });
  await db.fictionEdition.create({ data: { bookId: book.id, format: "epub", storageKey: "ledger-check.epub" } });
  const [volume, pack, course] = await Promise.all([
    db.product.create({ data: { type: ProductType.FICTION_BOOK, fictionBookId: book.id, title: "Ledger Test Volume", description: "Local verification", priceAud: 11, status: "ACTIVE" } }),
    db.product.create({ data: { id: "fiction-credits-50", type: ProductType.FICTION_CREDITS, fictionCredits: 50, title: "50 reading credits", description: "Local verification", priceAud: 5, status: "ACTIVE" } }),
    db.course.create({ data: { title: "Checkout verification", slug: "checkout-verification-course", shortDescription: "Checkout verification", description: "Checkout verification", priceAud: 22, status: "PUBLISHED" } }),
  ]);
  const courseModule = await db.module.create({ data: { courseId: course.id, title: "Module", slug: "checkout-verification-module", description: "Local fixture", priceAud: 11, status: "PUBLISHED" } });
  const [courseProduct, moduleProduct] = await Promise.all([
    db.product.create({ data: { title: "Course fixture", description: "Local verification", type: "COURSE", courseId: course.id, priceAud: 22, status: "ACTIVE" } }),
    db.product.create({ data: { title: "Module fixture", description: "Local verification", type: "MODULE", moduleId: courseModule.id, priceAud: 11, status: "ACTIVE" } }),
  ]);
  const order = (productId: string, userId = buyer.id, fictionCouponCode?: string) =>
    createOrderForProduct({ userId, productId, paymentMethod: PaymentMethod.BANK_TRANSFER, fictionCouponCode });
  const approve = (orderId: string, amountReceivedAud?: number) => approveBankTransfer({ orderId, adminUserId: admin.id, amountReceivedAud });

  await assert.rejects(order(pack.id), /Fiction checkout is unavailable/);
  const moduleOrder = await order(moduleProduct.id);
  assert.equal(Number(moduleOrder.gstAud), calculateProductTotals(applyCurrentPricingReduction(11), "INCLUSIVE").gst);
  await approve(moduleOrder.id);
  assert.equal(await db.enrolment.count({ where: { userId: buyer.id, moduleId: courseModule.id, accessType: "MODULE" } }), 1);
  const courseOrder = await order(courseProduct.id);
  assert.equal(Number(courseOrder.gstAud), calculateProductTotals(applyCurrentPricingReduction(22), "INCLUSIVE").gst);
  await approve(courseOrder.id);
  assert.equal(await db.enrolment.count({ where: { userId: buyer.id, courseId: course.id, accessType: "COURSE" } }), 1);

  // Each paid capability is separate: chapter locks alone take no payments.
  await db.fictionCommerce.create({ data: { id: "fiction", salesEnabled: true, chapterLocksEnabled: true, payoutsEnabled: true } });
  await assert.rejects(order(volume.id), /Fiction checkout is unavailable/);
  await assert.rejects(order(pack.id), /Fiction checkout is unavailable/);
  await db.fictionCommerce.update({ where: { id: "fiction" }, data: { bookSalesEnabled: true } });
  await assert.rejects(order(pack.id), /Fiction checkout is unavailable/);
  await db.coupon.create({ data: { code: "DB_ONLY", type: "PERCENTAGE", value: 10, productId: volume.id, usageLimit: 1 } });
  const volumeOrder = await order(volume.id, buyer.id, "db_only");
  assert.equal(Number(volumeOrder.totalAud), 9.9);
  assert.equal(Number(volumeOrder.gstAud), 0.9);
  const other = await db.user.findUniqueOrThrow({ where: { username: "fictiondemo2" } });
  await assert.rejects(order(volume.id, other.id, "DB_ONLY"), /fully redeemed/);
  await assert.rejects(approve(volumeOrder.id, 1), /must match/);
  await approve(volumeOrder.id, Number(volumeOrder.totalAud));
  await markOrderPaid({ orderId: volumeOrder.id });
  assert.equal(await db.fictionBookAccess.count({ where: { userId: buyer.id, bookId: book.id } }), 1);
  assert.equal((await db.fictionEarning.findFirstOrThrow({ where: { authorId: book.authorId } })).cents, 630);

  await db.fictionCommerce.update({ where: { id: "fiction" }, data: { creditSalesEnabled: true } });
  const packOrder = await order(pack.id);
  await approve(packOrder.id, Number(packOrder.totalAud));
  await Promise.all([markOrderPaid({ orderId: packOrder.id }), markOrderPaid({ orderId: packOrder.id })]);
  assert.equal((await db.fictionWallet.findUniqueOrThrow({ where: { userId: buyer.id } })).balance, 50);
  assert.equal(await db.fictionCreditEntry.count({ where: { userId: buyer.id } }), 1);
  const charges = await Promise.all([
    db.$transaction((tx) => appendCredits(tx, buyer.id, "test:charge:a", -35)),
    db.$transaction((tx) => appendCredits(tx, buyer.id, "test:charge:b", -35)),
  ]);
  assert.deepEqual(charges.sort(), ["applied", "insufficient"]);
  assert.equal((await db.fictionWallet.findUniqueOrThrow({ where: { userId: buyer.id } })).balance, 15);

  await db.fictionCommerce.update({ where: { id: "fiction" }, data: { salesEnabled: false, chapterLocksEnabled: false, creditSalesEnabled: false, bookSalesEnabled: false, payoutsEnabled: false } });
  console.log("PASS: course and module enrolments, free-default checkout guard, separate lock/e-book/credit capabilities, coupon limits, GST, whole-book access, author share, payment replay and concurrent debit protection.");
}

check().finally(() => db.$disconnect());
