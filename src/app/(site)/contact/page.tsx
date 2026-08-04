import { SectionHeading } from "@/components/section-heading";
import { siteConfig } from "@/lib/site";

export default function ContactPage() {
  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading
        eyebrow="Contact"
        title="Talk to EIE Training about individuals, teams, or enterprise licensing."
        description="Use the contact details below to discuss training requirements, company licences, or custom rollout support."
      />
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
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Phone</p>
          <p className="mt-4 text-lg font-semibold text-slate-900">{siteConfig.phone}</p>
        </article>
        <article className="surface-card p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Region</p>
          <p className="mt-4 text-lg font-semibold text-slate-900">{siteConfig.address}</p>
        </article>
      </div>
    </div>
  );
}
