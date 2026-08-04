import { SectionHeading } from "@/components/section-heading";
import { prisma } from "@/lib/prisma";
import { currencyFormatter, dateFormatter, decimalToNumber } from "@/lib/utils";

export default async function AdminPaymentsPage() {
  const payments = await prisma.payment.findMany({
    include: {
      order: {
        include: {
          user: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  return (
    <div className="space-y-6">
      <SectionHeading eyebrow="Payments" title="Payment records" description="Review PayPal and manual payment records, amounts, payer emails, and status history." />
      <div className="grid gap-4">
        {payments.map((payment) => (
          <article key={payment.id} className="surface-card p-6">
            <h2 className="text-lg font-semibold text-slate-900">{payment.order.user.email}</h2>
            <p className="mt-2 text-sm text-slate-600">
              {payment.provider} • {payment.status} • {currencyFormatter(decimalToNumber(payment.amountAud))} • {dateFormatter(payment.createdAt)}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
