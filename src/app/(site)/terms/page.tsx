import { SectionHeading } from "@/components/section-heading";

export default function TermsPage() {
  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading eyebrow="Terms" title="Terms and conditions" description="Placeholder legal copy for Phase 1. Replace with approved company legal terms before launch." />
      <div className="surface-card p-8 text-sm leading-8 text-slate-600">
        Use of EIE Training is subject to approved commercial and legal terms set by
        Enhance Integration Engineering Pty Ltd, including user conduct,
        intellectual property restrictions, payment terms, and certificate
        verification conditions.
      </div>
    </div>
  );
}
