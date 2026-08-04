import { approveBankTransferAction } from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { prisma } from "@/lib/prisma";
import { currencyFormatter, decimalToNumber } from "@/lib/utils";

export default async function AdminBankTransfersPage() {
  const orders = await prisma.order.findMany({
    where: {
      status: "PENDING_BANK_TRANSFER",
    },
    include: {
      user: true,
      items: true,
    },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="Bank Transfers"
        title="Pending manual approvals"
        description="Access is granted only after an administrator confirms payment receipt."
      />
      <div className="grid gap-4">
        {orders.map((order) => (
          <article key={order.id} className="surface-card p-6">
            <h2 className="text-lg font-semibold text-slate-900">Order {order.id}</h2>
            <p className="mt-2 text-sm text-slate-600">
              {order.user.email} • {currencyFormatter(decimalToNumber(order.totalAud))}
            </p>
            <div className="mt-4 space-y-2 text-sm text-slate-600">
              {order.items.map((item) => (
                <p key={item.id}>{item.productTitle}</p>
              ))}
            </div>
            <form action={approveBankTransferAction} className="mt-6">
              <input type="hidden" name="orderId" value={order.id} />
              <SubmitButton label="Approve transfer" pendingLabel="Approving..." />
            </form>
          </article>
        ))}
      </div>
    </div>
  );
}
