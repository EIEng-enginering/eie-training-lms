import Link from "next/link";
import { notFound } from "next/navigation";
import { startBankTransferOrderAction, startPayPalCheckoutAction } from "@/actions/student-actions";
import { SectionHeading } from "@/components/section-heading";
import { StatusBadge } from "@/components/status-badge";
import { applyCurrentPricingReduction, currentPricingOffer, hasCurrentPricingReduction } from "@/lib/pricing";
import { getCourseBySlug } from "@/lib/queries";
import { getCurrentSession } from "@/lib/session";
import { siteConfig } from "@/lib/site";
import { currencyFormatter, decimalToNumber } from "@/lib/utils";

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const course = await getCourseBySlug(slug);
  const session = await getCurrentSession();

  if (!course) {
    notFound();
  }

  const previewModules = course.modules.filter((module) => module.isPreview);
  const courseProduct = course.products.find(
    (product) =>
      product.type === "COURSE" &&
      product.courseId === course.id &&
      !product.moduleId &&
      !product.bundleId &&
      !product.subscriptionPlanId,
  );
  const coursePath = `/courses/${course.slug}`;
  const courseBasePriceAud = courseProduct ? decimalToNumber(courseProduct.priceAud) : null;
  const courseCurrentPriceAud =
    courseBasePriceAud === null ? null : applyCurrentPricingReduction(courseBasePriceAud);

  return (
    <div className="container-shell space-y-12 py-16">
      <SectionHeading
        eyebrow="Course Details"
        title={course.title}
        description={course.description}
      />

      <div className="grid gap-8 lg:grid-cols-[1.2fr_0.8fr]">
        <section className="space-y-6">
          <article className="surface-card p-8">
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
              Course outline
            </h2>
            <div className="mt-6 grid gap-4">
              {course.modules.map((module, index) => {
                const moduleProduct = module.products.find(
                  (product) =>
                    product.type === "MODULE" &&
                    product.moduleId === module.id &&
                    !product.courseId &&
                    !product.bundleId &&
                    !product.subscriptionPlanId,
                );
                return (
                  <div
                    key={module.id}
                    className="flex items-start justify-between gap-4 rounded-2xl border border-[color:var(--border)] bg-slate-50 p-5"
                  >
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
                        Module {index + 1}
                      </p>
                      <h3 className="mt-2 text-lg font-semibold text-slate-900">{module.title}</h3>
                      <p className="mt-2 text-sm leading-7 text-slate-600">{module.description}</p>
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      {module.isPreview ? <StatusBadge label="Preview" variant="success" /> : null}
                      {moduleProduct ? (
                        <>
                          {(() => {
                            const moduleBasePriceAud = decimalToNumber(moduleProduct.priceAud);
                            const moduleCurrentPriceAud = applyCurrentPricingReduction(moduleBasePriceAud);

                            return (
                              <div className="text-right">
                                {hasCurrentPricingReduction() ? (
                                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[color:var(--accent)]">
                                    {currentPricingOffer.label}
                                  </p>
                                ) : null}
                                <p className="text-sm font-semibold text-[color:var(--primary)]">
                                  {currencyFormatter(moduleCurrentPriceAud)}
                                </p>
                                {hasCurrentPricingReduction() ? (
                                  <p className="text-xs text-slate-500">
                                    Standard {currencyFormatter(moduleBasePriceAud)}
                                  </p>
                                ) : null}
                              </div>
                            );
                          })()}
                          {session?.user ? (
                            <div className="grid w-44 gap-2">
                              <form action={startPayPalCheckoutAction}>
                                <input type="hidden" name="productId" value={moduleProduct.id} />
                                <button
                                  type="submit"
                                  className="w-full rounded-full bg-[color:var(--primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
                                >
                                  PayPal
                                </button>
                              </form>
                              <form action={startBankTransferOrderAction}>
                                <input type="hidden" name="productId" value={moduleProduct.id} />
                                <button
                                  type="submit"
                                  className="w-full rounded-full border border-[color:var(--border)] bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
                                >
                                  Bank transfer
                                </button>
                              </form>
                            </div>
                          ) : (
                            <Link
                              href={`/login?redirectTo=${encodeURIComponent(coursePath)}`}
                              className="rounded-full border border-[color:var(--border)] bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
                            >
                              Sign in to buy
                            </Link>
                          )}
                        </>
                      ) : (
                        <p className="text-sm font-semibold text-[color:var(--primary)]">
                          {siteConfig.temporaryPricingMessage}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </article>

          <article className="surface-card p-8">
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
              Guest preview available
            </h2>
            <p className="mt-4 text-sm leading-7 text-slate-600">
              Selected preview modules include sample slide content and sample exam
              questions so prospective students can review the learning style before
              purchasing access.
            </p>
            <div className="mt-6 flex flex-wrap gap-4">
              {previewModules.map((module) => (
                <Link
                  key={module.id}
                  href="/preview"
                  className="rounded-full border border-[color:var(--border)] bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
                >
                  {module.title}
                </Link>
              ))}
            </div>
          </article>
        </section>

        <aside className="space-y-6">
          <article className="surface-card p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Whole Course</p>
            {courseProduct && hasCurrentPricingReduction() ? (
              <p className="mt-4 text-xs font-semibold uppercase tracking-[0.24em] text-[color:var(--accent)]">
                {currentPricingOffer.label}
              </p>
            ) : null}
            <p className="mt-4 font-[family-name:var(--font-display)] text-5xl font-bold text-[color:var(--primary)]">
              {courseCurrentPriceAud === null ? siteConfig.temporaryPricingMessage : currencyFormatter(courseCurrentPriceAud)}
            </p>
            {courseBasePriceAud !== null && hasCurrentPricingReduction() ? (
              <p className="mt-2 text-sm text-slate-500">
                Standard price {currencyFormatter(courseBasePriceAud)}
              </p>
            ) : null}
            <p className="mt-4 text-sm leading-7 text-slate-600">
              Buy the full course online, create a bank-transfer order for admin
              approval, or contact EIE for bundle, subscription, and team licence
              options.
            </p>
            <p className="mt-3 text-sm leading-7 text-slate-500">
              {currentPricingOffer.onsiteNote}
            </p>
            <div className="mt-8 grid gap-3">
              {courseProduct ? (
                session?.user ? (
                  <>
                    <form action={startPayPalCheckoutAction}>
                      <input type="hidden" name="productId" value={courseProduct.id} />
                      <button
                        type="submit"
                        className="w-full rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
                      >
                        Pay with PayPal
                      </button>
                    </form>
                    <form action={startBankTransferOrderAction}>
                      <input type="hidden" name="productId" value={courseProduct.id} />
                      <button
                        type="submit"
                        className="w-full rounded-full border border-[color:var(--border)] px-5 py-3 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
                      >
                        Request bank transfer
                      </button>
                    </form>
                  </>
                ) : (
                  <Link
                    href={`/login?redirectTo=${encodeURIComponent(coursePath)}`}
                    className="w-full rounded-full bg-[color:var(--primary)] px-5 py-3 text-center text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
                  >
                    Sign in to buy
                  </Link>
                )
              ) : (
                <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
                  Enquire with EIE directly for the current commercial arrangement
                  for this course.
                </p>
              )}
              {session?.user ? (
                <Link
                  href={`/dashboard/courses/${course.slug}`}
                  className="w-full rounded-full border border-[color:var(--border)] px-5 py-3 text-center text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
                >
                  Open training area
                </Link>
              ) : (
                <Link
                  href={`/login?redirectTo=${encodeURIComponent(`/dashboard/courses/${course.slug}`)}`}
                  className="w-full rounded-full border border-[color:var(--border)] px-5 py-3 text-center text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
                >
                  Sign in to access training
                </Link>
              )}
              <a
                href={`mailto:${siteConfig.supportEmail}`}
                className="w-full rounded-full bg-[color:var(--primary)] px-5 py-3 text-center text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
              >
                Email sales
              </a>
            </div>
          </article>

          <article className="surface-card p-8">
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
              Included in Phase 1
            </h2>
            <ul className="mt-5 space-y-3 text-sm text-slate-600">
              <li>Secure web-based slide viewing</li>
              <li>Progress tracking and resume</li>
              <li>Multiple choice and true/false exams</li>
              <li>Branded PDF certificates</li>
              <li>PayPal and manual bank transfer workflow</li>
            </ul>
          </article>
        </aside>
      </div>
    </div>
  );
}
