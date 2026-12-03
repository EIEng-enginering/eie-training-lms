import { approveBankTransferAction, rejectBankTransferAction } from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { prisma } from "@/lib/prisma";
import { currencyFormatter, decimalToNumber } from "@/lib/utils";

export default async function AdminBankTransfersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const query = await searchParams;
  const orders = await prisma.order.findMany({
    where: {
      status: "PENDING_BANK_TRANSFER",
    },
    include: {
      user: true,
      items: true,
      payment: true,
    },
    orderBy: { createdAt: "desc" },
  });
  const errorMessage =
    query.error === "missing_order"
      ? "The selected order could not be found. Refresh and try again."
      : query.error === "missing_rejection"
        ? "Enter a rejection reason before rejecting a transfer."
        : query.error === "invalid_amount"
          ? "Enter a valid non-negative AUD amount before approving the transfer."
          : query.error === "fiction_amount"
        ? "The received amount must match the fiction order total."
        : query.error === "invalid_date"
            ? "Enter a valid payment date before approving the transfer."
            : null;

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="Bank Transfers"
        title="Pending manual approvals"
        description="Access is granted only after an administrator confirms payment receipt."
      />
      {query.approved ? (
        <div className="surface-card border-emerald-200 bg-emerald-50/90 p-5 text-sm text-emerald-700">
          Bank transfer approved and access granted.
        </div>
      ) : null}
      {query.rejected ? (
        <div className="surface-card border-amber-200 bg-amber-50/90 p-5 text-sm text-amber-800">
          Bank transfer rejected. No learner access was granted.
        </div>
      ) : null}
      {query.alreadyProcessed ? (
        <div className="surface-card border-slate-200 bg-slate-50 p-5 text-sm text-slate-700">
          That transfer had already been processed, so no duplicate action was taken.
        </div>
      ) : null}
      {errorMessage ? (
        <div className="surface-card border-rose-200 bg-rose-50/90 p-5 text-sm text-rose-800">{errorMessage}</div>
      ) : null}
      <div className="grid gap-4">
        {orders.map((order) => (
          <article key={order.id} className="surface-card p-6">
            <h2 className="text-lg font-semibold text-slate-900">Order {order.orderReference}</h2>
            <p className="mt-2 text-sm text-slate-600">
              {order.user.email} • {currencyFormatter(decimalToNumber(order.totalAud))}
            </p>
            <p className="mt-2 text-sm text-slate-600">
              Customer bank reference: <span className="font-semibold text-slate-900">{order.payment?.bankReference ?? order.orderReference}</span>
            </p>
            <div className="mt-4 space-y-2 text-sm text-slate-600">
              {order.items.map((item) => (
                <p key={item.id}>{item.productTitle}</p>
              ))}
            </div>
            <form action={approveBankTransferAction} className="mt-6 grid gap-3 md:grid-cols-2">
              <input type="hidden" name="orderId" value={order.id} />
              <input
                name="amountReceivedAud"
                placeholder="Amount received AUD"
                defaultValue={order.totalAud.toString()}
                className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
              />
              <input
                name="customerBankReference"
                placeholder="Customer bank reference"
                defaultValue={order.payment?.customerBankReference ?? order.payment?.bankReference ?? order.orderReference}
                className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
              />
              <input
                name="paymentDate"
                type="date"
                className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
              />
              <input
                name="adminNote"
                placeholder="Private admin note"
                className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
              />
              <div className="md:col-span-2">
                <SubmitButton label="Approve transfer" pendingLabel="Approving..." />
              </div>
            </form>
            <form action={rejectBankTransferAction} className="mt-4 grid gap-3 md:grid-cols-[1fr_auto]">
              <input type="hidden" name="orderId" value={order.id} />
              <input
                name="rejectionReason"
                required
                placeholder="Rejection reason"
                className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
              />
              <SubmitButton
                label="Reject transfer"
                pendingLabel="Rejecting..."
                className="bg-rose-700 hover:bg-rose-800"
              />
            </form>
          </article>
        ))}
        {orders.length === 0 ? (
          <div className="surface-card p-6 text-sm text-slate-600">No pending bank transfers are waiting for review.</div>
        ) : null}
      </div>
    </div>
  );
}
