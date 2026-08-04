import Link from "next/link";
import { SectionHeading } from "@/components/section-heading";
import { getStudentDashboard } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { currencyFormatter, dateFormatter, decimalToNumber } from "@/lib/utils";

export default async function DashboardPurchasesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const query = await searchParams;
  const dashboard = await getStudentDashboard(user.id);

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="Purchases"
        title="Orders, payments, and bank transfer follow-up."
        description="Pending bank transfers stay in review until an administrator approves payment receipt."
      />
      {query.bankTransfer ? (
        <div className="surface-card p-6 text-sm text-slate-600">
          Bank transfer order created. Review the payment instructions below and use
          the order number as your reference. <Link href="/bank-transfer-instructions" className="font-semibold text-[color:var(--primary)]">Open bank transfer instructions</Link>
        </div>
      ) : null}
      <div className="grid gap-4">
        {dashboard?.orders.map((order) => (
          <article key={order.id} className="surface-card p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Order {order.id}</h2>
                <p className="mt-2 text-sm text-slate-600">
                  {dateFormatter(order.createdAt)} • {order.status.replaceAll("_", " ")}
                </p>
              </div>
              <p className="text-xl font-bold text-[color:var(--primary)]">
                {currencyFormatter(decimalToNumber(order.totalAud))}
              </p>
            </div>
            <div className="mt-4 space-y-2 text-sm text-slate-600">
              {order.items.map((item) => (
                <p key={item.id}>{item.productTitle}</p>
              ))}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
