import { prisma } from "@/lib/prisma";
import { siteConfig } from "@/lib/site";
import { toSentenceCase } from "@/lib/utils";
import { SectionHeading } from "@/components/section-heading";

export default async function PricingPage() {
  const products = await prisma.product.findMany({
    where: {
      status: "ACTIVE",
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading
        eyebrow="Pricing"
        title="Flexible pricing across courses, modules, bundles, subscriptions, and team licences."
        description="Pricing is temporarily being handled directly by EIE. Enquire with our team using the contact details for current course, module, bundle, subscription, and licence options."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        {products.map((product) => (
          <article key={product.id} className="surface-card p-8">
            <span className="eyebrow">{toSentenceCase(product.type)}</span>
            <h2 className="mt-6 font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
              {product.title}
            </h2>
            <p className="mt-4 text-sm leading-7 text-slate-600">{product.description}</p>
            <p className="mt-8 text-4xl font-bold text-[color:var(--primary)]">
              {siteConfig.temporaryPricingMessage}
            </p>
            <div className="mt-6 grid gap-3">
              <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
                Enquire with EIE for pricing and availability using the contact details.
              </p>
              <a
                href={`mailto:${siteConfig.supportEmail}`}
                className="w-full rounded-full bg-[color:var(--primary)] px-5 py-3 text-center text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
              >
                Contact sales
              </a>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
