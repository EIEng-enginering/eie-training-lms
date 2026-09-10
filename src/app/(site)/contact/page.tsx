import { SectionHeading } from "@/components/section-heading";
import { currentPricingOffer } from "@/lib/pricing";
import { siteConfig } from "@/lib/site";

export default async function ContactPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const query = await searchParams;
  const isShortCourseEnquiry = query.topic === "short-courses";

  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading
        eyebrow={isShortCourseEnquiry ? "Short-Course Enquiry" : "Contact"}
        title={
          isShortCourseEnquiry
            ? "Discuss a tailored short-course program with EIE Training."
            : "Talk to EIE Training about individuals, teams, or enterprise licensing."
        }
        description={
          isShortCourseEnquiry
            ? "Use the contact details below to discuss module selection, audience, delivery format, timing and industry training needs."
            : `Use the contact details below to discuss training requirements, company licences, on-site delivery, or custom rollout support. ${currentPricingOffer.onsiteNote}`
        }
      />
      {isShortCourseEnquiry ? (
        <article className="surface-card p-8">
          <p className="eyebrow">Recommended enquiry details</p>
          <div className="mt-4 grid gap-4 text-sm leading-7 text-slate-600 lg:grid-cols-3">
            <p>Industry, site type and learner audience.</p>
            <p>Preferred module areas and capability goals.</p>
            <p>Delivery timing, location and number of participants.</p>
          </div>
          <p className="mt-5 text-sm font-semibold leading-7 text-[color:var(--primary)]">
            {currentPricingOffer.onsiteNote}
          </p>
        </article>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-3">
        <article className="surface-card p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Email</p>
          <a
            href={`mailto:${siteConfig.supportEmail}`}
            className="mt-4 inline-flex text-lg font-semibold text-slate-900 transition hover:text-[color:var(--primary)]"
          >
            {siteConfig.supportEmail}
          </a>
        </article>
        <article className="surface-card p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Region</p>
          <p className="mt-4 text-lg font-semibold text-slate-900">{siteConfig.address}</p>
        </article>
      </div>
    </div>
  );
}
