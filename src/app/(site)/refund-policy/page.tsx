import { SectionHeading } from "@/components/section-heading";

export default function RefundPolicyPage() {
  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading eyebrow="Refunds" title="Refund policy" description="Placeholder refund guidance for Phase 1. Replace with approved commercial policy before launch." />
      <div className="surface-card p-8 text-sm leading-8 text-slate-600">
        Refund eligibility, timeframes, and access revocation conditions are managed
        by administrators within the EIE Training platform and should align with the
        final approved policy for Enhance Integration Engineering Pty Ltd.
      </div>
    </div>
  );
}
