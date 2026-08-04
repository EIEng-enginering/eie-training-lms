import { createCouponAction } from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { prisma } from "@/lib/prisma";

export default async function AdminCouponsPage() {
  const [coupons, courses, modules, bundles] = await Promise.all([
    prisma.coupon.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.course.findMany(),
    prisma.module.findMany(),
    prisma.bundle.findMany(),
  ]);

  return (
    <div className="space-y-8">
      <SectionHeading eyebrow="Coupons" title="Discount and campaign codes" description="Support percentage or fixed AUD discounts with optional scope and expiry rules." />
      <div className="grid gap-4">
        {coupons.map((coupon) => (
          <article key={coupon.id} className="surface-card p-6">
            <h2 className="text-lg font-semibold text-slate-900">{coupon.code}</h2>
            <p className="mt-2 text-sm text-slate-600">{coupon.type} • {coupon.value.toString()} • {coupon.active ? "Active" : "Inactive"}</p>
          </article>
        ))}
      </div>
      <div className="surface-card p-8">
        <form action={createCouponAction} className="grid gap-4 md:grid-cols-2">
          <input name="code" placeholder="Coupon code" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <select name="type" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="PERCENTAGE">Percentage</option>
            <option value="FIXED_AUD">Fixed AUD</option>
          </select>
          <input name="value" placeholder="Value" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="expiresAt" type="date" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="usageLimit" placeholder="Usage limit" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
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
          <label className="flex items-center gap-3 text-sm text-slate-700 md:col-span-2">
            <input type="checkbox" name="active" defaultChecked />
            Coupon is active
          </label>
          <div className="md:col-span-2">
            <SubmitButton label="Create coupon" pendingLabel="Saving..." />
          </div>
        </form>
      </div>
    </div>
  );
}
