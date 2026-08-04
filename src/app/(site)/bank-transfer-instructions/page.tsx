import { SectionHeading } from "@/components/section-heading";
import { prisma } from "@/lib/prisma";

export default async function BankTransferInstructionsPage() {
  const settings = await prisma.settings.findUnique({
    where: { key: "bankTransferInstructions" },
  });
  const value = (settings?.valueJson ?? {}) as {
    accountName?: string;
    bsb?: string;
    accountNumber?: string;
    referenceHint?: string;
    notes?: string;
  };

  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading
        eyebrow="Bank Transfer"
        title="Manual bank transfer payment instructions."
        description="Students selecting bank transfer create a pending order first. Access is granted only after an administrator approves payment receipt."
      />
      <div className="surface-card grid gap-6 p-8 md:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Account Name</p>
          <p className="mt-3 text-lg font-semibold text-slate-900">{value.accountName || "Configure in settings"}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">BSB</p>
          <p className="mt-3 text-lg font-semibold text-slate-900">{value.bsb || "Configure in settings"}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Account Number</p>
          <p className="mt-3 text-lg font-semibold text-slate-900">{value.accountNumber || "Configure in settings"}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Reference</p>
          <p className="mt-3 text-lg font-semibold text-slate-900">{value.referenceHint || "Use your order number"}</p>
        </div>
        <div className="md:col-span-2">
          <p className="text-sm leading-7 text-slate-600">{value.notes || "Update these details before accepting live payments."}</p>
        </div>
      </div>
    </div>
  );
}
