import { saveProductAction } from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { prisma } from "@/lib/prisma";
import { currencyFormatter, decimalToNumber, toSentenceCase } from "@/lib/utils";

export default async function AdminProductsPage() {
  const [products, courses, modules, bundles, subscriptions] = await Promise.all([
    prisma.product.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.course.findMany({ where: { status: "PUBLISHED" } }),
    prisma.module.findMany({ where: { status: "PUBLISHED" } }),
    prisma.bundle.findMany(),
    prisma.subscriptionPlan.findMany(),
  ]);

  return (
    <div className="space-y-8">
      <SectionHeading
        eyebrow="Products"
        title="Pricing and commerce products"
        description="Manage course, module, bundle, subscription, and team licence products that students can purchase."
      />
      <div className="grid gap-4">
        {products.map((product) => (
          <article key={product.id} className="surface-card p-6">
            <h2 className="text-lg font-semibold text-slate-900">{product.title}</h2>
            <p className="mt-2 text-sm text-slate-600">
              {toSentenceCase(product.type)} • {currencyFormatter(decimalToNumber(product.priceAud))}
            </p>
          </article>
        ))}
      </div>
      <div className="surface-card p-8">
        <form action={saveProductAction} className="grid gap-4 md:grid-cols-2">
          <input name="title" placeholder="Product title" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <select name="type" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="COURSE">Course</option>
            <option value="MODULE">Module</option>
            <option value="BUNDLE">Bundle</option>
            <option value="SUBSCRIPTION">Subscription</option>
            <option value="TEAM_LICENCE">Team licence</option>
          </select>
          <textarea name="description" placeholder="Description" className="rounded-2xl border border-[color:var(--border)] px-4 py-3 md:col-span-2" />
          <input name="priceAud" placeholder="Price AUD" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <select name="gstMode" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="INCLUSIVE">GST Inclusive</option>
            <option value="EXCLUSIVE">GST Exclusive</option>
            <option value="EXEMPT">GST Exempt</option>
          </select>
          <select name="status" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="ACTIVE">Active</option>
            <option value="DRAFT">Draft</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          <select name="courseId" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="">Optional course</option>
            {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
          </select>
          <select name="moduleId" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="">Optional module</option>
            {modules.map((module) => <option key={module.id} value={module.id}>{module.title}</option>)}
          </select>
          <select name="bundleId" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="">Optional bundle</option>
            {bundles.map((bundle) => <option key={bundle.id} value={bundle.id}>{bundle.title}</option>)}
          </select>
          <select name="subscriptionPlanId" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="">Optional subscription</option>
            {subscriptions.map((subscription) => <option key={subscription.id} value={subscription.id}>{subscription.title}</option>)}
          </select>
          <input name="accessDurationDays" placeholder="Access duration days" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="seatCount" placeholder="Seat count" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <div className="md:col-span-2">
            <SubmitButton label="Create product" pendingLabel="Saving..." />
          </div>
        </form>
      </div>
    </div>
  );
}
