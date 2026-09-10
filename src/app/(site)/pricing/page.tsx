import Link from "next/link";
import { ProductType } from "@prisma/client";
import { startBankTransferOrderAction, startPayPalCheckoutAction } from "@/actions/student-actions";
import { isTestCheckoutEnabled } from "@/lib/checkout";
import { prisma } from "@/lib/prisma";
import { applyCurrentPricingReduction, currentPricingOffer, hasCurrentPricingReduction } from "@/lib/pricing";
import { getCurrentSession } from "@/lib/session";
import { siteConfig } from "@/lib/site";
import { currencyFormatter, decimalToNumber, toSentenceCase } from "@/lib/utils";
import { SectionHeading } from "@/components/section-heading";

export default async function PricingPage() {
  const session = await getCurrentSession();
  const testCheckoutEnabled = isTestCheckoutEnabled();
  const products = await prisma.product.findMany({
    where: {
      status: "ACTIVE",
      OR: [
        {
          type: ProductType.COURSE,
          courseId: { not: null },
          moduleId: null,
          bundleId: null,
          subscriptionPlanId: null,
          course: { status: "PUBLISHED" },
        },
        {
          type: ProductType.MODULE,
          courseId: null,
          moduleId: { not: null },
          bundleId: null,
          subscriptionPlanId: null,
          module: {
            status: "PUBLISHED",
            course: {
              status: "PUBLISHED",
            },
          },
        },
      ],
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading
        eyebrow="Pricing"
        title="Flexible pricing for course and module enrolments."
        description={
          testCheckoutEnabled
            ? "Local no-payment checkout is enabled. Purchases are recorded, marked paid, and granted access immediately for offline demonstration."
            : `${currentPricingOffer.note} Choose a product and pay online with PayPal or create a bank-transfer order for admin approval. ${currentPricingOffer.onsiteNote}`
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        {products.map((product) => {
          const basePriceAud = decimalToNumber(product.priceAud);
          const currentPriceAud = applyCurrentPricingReduction(basePriceAud);

          return (
            <article key={product.id} className="surface-card p-8">
              <span className="eyebrow">{toSentenceCase(product.type)}</span>
              <h2 className="mt-6 font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
                {product.title}
              </h2>
              <p className="mt-4 text-sm leading-7 text-slate-600">{product.description}</p>
              {hasCurrentPricingReduction() ? (
                <p className="mt-8 text-xs font-semibold uppercase tracking-[0.24em] text-[color:var(--accent)]">
                  {currentPricingOffer.label}
                </p>
              ) : null}
              <p className={hasCurrentPricingReduction() ? "mt-2 text-4xl font-bold text-[color:var(--primary)]" : "mt-8 text-4xl font-bold text-[color:var(--primary)]"}>
                {currencyFormatter(currentPriceAud)}
              </p>
              {hasCurrentPricingReduction() ? (
                <p className="mt-2 text-sm text-slate-500">
                  Standard price {currencyFormatter(basePriceAud)}
                </p>
              ) : null}
              <p className="mt-2 text-sm text-slate-500">{toSentenceCase(product.gstMode)} GST</p>
              <p className="mt-3 text-sm leading-6 text-slate-500">
                {currentPricingOffer.onsiteNote}
              </p>
            <div className="mt-6 grid gap-3">
              {session?.user ? (
                <>
                  {testCheckoutEnabled ? (
                    <form action={startBankTransferOrderAction}>
                      <input type="hidden" name="productId" value={product.id} />
                      <button
                        type="submit"
                        className="w-full rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
                      >
                        Record no-payment purchase
                      </button>
                    </form>
                  ) : (
                    <>
                      <form action={startPayPalCheckoutAction}>
                        <input type="hidden" name="productId" value={product.id} />
                        <button
                          type="submit"
                          className="w-full rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
                        >
                          Pay with PayPal
                        </button>
                      </form>
                      <form action={startBankTransferOrderAction}>
                        <input type="hidden" name="productId" value={product.id} />
                        <button
                          type="submit"
                          className="w-full rounded-full border border-[color:var(--border)] px-5 py-3 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
                        >
                          Request bank transfer
                        </button>
                      </form>
                    </>
                  )}
                </>
              ) : (
                <Link
                  href="/login?redirectTo=/pricing"
                  className="w-full rounded-full bg-[color:var(--primary)] px-5 py-3 text-center text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
                >
                  Sign in to buy
                </Link>
              )}
              <a
                href={`mailto:${siteConfig.supportEmail}`}
                className="w-full rounded-full border border-[color:var(--border)] px-5 py-3 text-center text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
              >
                Contact sales
              </a>
            </div>
          </article>
          );
        })}
      </div>
    </div>
  );
}
