import { SectionHeading } from "@/components/section-heading";

export default function PrivacyPage() {
  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading eyebrow="Privacy" title="Privacy policy" description="Placeholder privacy policy for Phase 1. Replace with approved privacy language before launch." />
      <div className="surface-card p-8 text-sm leading-8 text-slate-600">
        EIE Training stores account information, enrolment records, progress data,
        exam attempts, certificates, and payment references only for the purposes of
        operating the training platform and supporting compliance, invoicing, and
        learner reporting.
      </div>
    </div>
  );
}
