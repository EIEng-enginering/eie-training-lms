import Link from "next/link";
import { SectionHeading } from "@/components/section-heading";
import { getStudentDashboard } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { currencyFormatter, dateFormatter, decimalToNumber } from "@/lib/utils";

function getOrderStatusMessage(order: NonNullable<Awaited<ReturnType<typeof getStudentDashboard>>>["orders"][number]) {
  if (order.status === "PAID" && order.payment?.status === "PAID") {
    if (order.paymentMethod === "BANK_TRANSFER") {
      return "Bank transfer approved - access granted.";
    }

    if (order.paymentMethod === "MANUAL") {
      return "No-payment purchase recorded - access granted.";
    }

    return "Payment successful - access granted.";
  }

  if (order.status === "PENDING_BANK_TRANSFER") {
    return "Bank transfer awaiting review. No course access is granted until approval.";
  }

  if (order.status === "PENDING_PAYMENT") {
    return "Payment awaiting completion or reconciliation.";
  }

  if (order.status === "CANCELLED") {
    return "Payment cancelled.";
  }

  if (order.status === "FAILED") {
    return order.paymentMethod === "BANK_TRANSFER"
      ? "Bank transfer rejected or expired."
      : "Payment failed.";
  }

  return order.status.replaceAll("_", " ");
}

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
      {query.existingBankTransfer ? (
        <div className="surface-card p-6 text-sm text-slate-600">
          You already have a pending bank-transfer order for that item. Use the existing reference below.
        </div>
      ) : null}
      {query.paypal === "success" ? (
        <div className="surface-card border-emerald-200 bg-emerald-50/90 p-6 text-sm text-emerald-700">
          PayPal payment completed. Access has been granted.
        </div>
      ) : null}
      {query.paypal === "failed" ? (
        <div className="surface-card border-rose-200 bg-rose-50/90 p-6 text-sm text-rose-700">
          PayPal payment could not be completed or reconciled. No access was granted.
        </div>
      ) : null}
      {query.paypal === "cancelled" ? (
        <div className="surface-card border-amber-200 bg-amber-50/90 p-6 text-sm text-amber-800">
          PayPal payment was cancelled.
        </div>
      ) : null}
      <div className="grid gap-4">
        {dashboard?.orders.map((order) => (
          <article key={order.id} className="surface-card p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Order {order.orderReference}</h2>
                <p className="mt-2 text-sm text-slate-600">
                  {dateFormatter(order.createdAt)} • {getOrderStatusMessage(order)}
                </p>
                {order.paymentMethod === "BANK_TRANSFER" ? (
                  <p className="mt-2 text-sm text-slate-600">
                    Bank reference: <span className="font-semibold text-slate-900">{order.payment?.bankReference ?? order.orderReference}</span>
                  </p>
                ) : null}
                {order.expiresAt && order.status !== "PAID" ? (
                  <p className="mt-2 text-xs text-slate-500">Pending order expires {dateFormatter(order.expiresAt)}.</p>
                ) : null}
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
