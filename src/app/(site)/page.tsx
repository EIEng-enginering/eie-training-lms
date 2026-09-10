import Link from "next/link";
import { CourseCard } from "@/components/course-card";
import { MetricCard } from "@/components/metric-card";
import { SectionHeading } from "@/components/section-heading";
import { getPublishedCourses } from "@/lib/queries";
import { getCurrentSession } from "@/lib/session";

export default async function HomePage() {
  const session = await getCurrentSession();
  const courses = await getPublishedCourses();
  const showSuperAdminButton =
    session?.user.email?.toLowerCase() === "superadmin@eietraining.local";

  return (
    <div className="space-y-20 pb-20">
      <section className="hero-grid border-b border-white/60">
        <div className="container-shell grid gap-12 py-20 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
          <div className="space-y-8">
            <span className="eyebrow">Professional Engineering Training</span>
            <div className="space-y-6">
              <h1 className="max-w-4xl font-[family-name:var(--font-display)] text-5xl font-bold uppercase leading-[0.95] tracking-[0.04em] text-slate-950 sm:text-6xl">
                Process Safety Training that feels engineered, not improvised.
              </h1>
              <p className="max-w-2xl text-lg leading-8 text-slate-600">
                EIE Training provides professional engineering and process safety
                training through secure online slide-based modules. Learners can
                purchase full courses, modules, bundles, subscriptions, or company
                licences, complete exams, track progress, and receive branded
                certificates after passing.
              </p>
            </div>
            <div className="flex flex-wrap gap-4">
              <Link
                href="/courses"
                className="rounded-full bg-[color:var(--primary)] px-6 py-4 text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
              >
                Explore course catalogue
              </Link>
              <Link
                href="/preview"
                className="rounded-full border border-[color:var(--border)] bg-white/80 px-6 py-4 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
              >
                Preview sample material
              </Link>
              <Link
                href="/calculations"
                className="rounded-full border border-[color:var(--primary)] bg-white px-6 py-4 text-sm font-semibold text-[color:var(--primary)] transition hover:bg-sky-50"
              >
                Calculations
              </Link>

              {showSuperAdminButton ? (
                <Link
                  href="/admin"
                  className="rounded-full border border-[color:var(--primary)] bg-white px-6 py-4 text-sm font-semibold text-[color:var(--primary)] transition hover:bg-sky-50"
                >
                  Open admin dashboard
                </Link>
              ) : null}
            </div>
          </div>
          <div className="surface-card grid gap-5 p-8">
            <div className="grid gap-4 sm:grid-cols-2">
              <MetricCard label="Courses" value={`${courses.length}`} detail="Seeded catalogue ready for admin editing." />
              <MetricCard label="Delivery" value="Slide-Based" detail="Secure online lesson delivery with progress tracking." />
              <MetricCard label="Assessment" value="Exams" detail="Multiple choice and true/false assessments in Phase 1." />
              <MetricCard label="Certificates" value="PDF" detail="Branded certificates generated after successful completion." />
            </div>
          </div>
        </div>
      </section>

      <section className="container-shell space-y-10">
        <SectionHeading
          eyebrow="Why EIE Training"
          title="Built for technical teams, enterprise buyers, and individual learners."
          description="The platform is designed around professional engineering delivery standards with controlled access, branded reporting, and secure lesson viewing."
        />
        <div className="grid gap-6 lg:grid-cols-3">
          {[
            {
              title: "Flexible purchase models",
              copy: "Sell full courses, individual modules, bundles, annual access, or company/team licences from one catalogue.",
            },
            {
              title: "Professional learning flow",
              copy: "Students view secure lesson content in-platform, resume where they left off, sit exams, and receive branded certificates.",
            },
            {
              title: "Admin and trainer controls",
              copy: "Administrators manage content, payments, pricing, exams, certificates, coupons, refunds, reports, and announcements.",
            },
          ].map((item) => (
            <article key={item.title} className="surface-card p-8">
              <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-[0.04em] text-slate-900">
                {item.title}
              </h2>
              <p className="mt-4 text-sm leading-7 text-slate-600">{item.copy}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="container-shell">
        <div className="surface-card grid gap-8 p-10 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div className="space-y-5">
            <p className="eyebrow">EIE Short Courses</p>
            <h2 className="font-[family-name:var(--font-display)] text-3xl font-bold uppercase leading-tight tracking-[0.04em] text-slate-900">
              Tailored courses for industry needs.
            </h2>
            <p className="max-w-3xl text-sm leading-7 text-slate-600">
              Mix and match proven modules to build practical training in process
              safety, risk management and formal safety case for oil and gas,
              LNG, petrochemical and chemical teams.
            </p>
            <div className="flex flex-wrap gap-4">
              <Link
                href="/short-courses"
                className="rounded-full bg-[color:var(--primary)] px-6 py-4 text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
              >
                Explore short courses
              </Link>
              <a
                href="/brochures/eie-short-course-brochure.pdf"
                download
                className="rounded-full border border-[color:var(--border)] bg-white/80 px-6 py-4 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
              >
                Download brochure
              </a>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-[1.1fr_0.9fr]">
            <figure className="overflow-hidden rounded-md border border-[color:var(--border)] bg-white">
              <img
                src="/short-courses/front.png"
                alt="EIE Short Courses promotional cover"
                className="h-full max-h-[520px] w-full object-cover object-top"
              />
            </figure>
            <div className="grid gap-4">
              {[
                {
                  title: "Process safety",
                  image: "/short-courses/process-safety.png",
                },
                {
                  title: "HAZID",
                  image: "/short-courses/hazid.png",
                },
                {
                  title: "QRA",
                  image: "/short-courses/qra.png",
                },
              ].map((item) => (
                <figure key={item.title} className="overflow-hidden rounded-md border border-[color:var(--border)] bg-white">
                  <img
                    src={item.image}
                    alt={`${item.title} short-course promotional sheet`}
                    loading="lazy"
                    className="h-32 w-full object-cover object-top"
                  />
                </figure>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="container-shell space-y-10">
        <SectionHeading
          eyebrow="Initial Catalogue"
          title="Launch with the Process Safety Engineering flagship course."
          description="Administrators can edit the module list, pricing, preview flags, and lesson assets from the admin dashboard."
        />
        <div className="grid gap-6 lg:grid-cols-2">
          {courses.map((course) => (
            <CourseCard
              key={course.slug}
              course={{
                title: course.title,
                slug: course.slug,
                shortDescription: course.shortDescription,
                priceAud: course.priceAud,
                modules: course.modules,
              }}
            />
          ))}
        </div>
      </section>

      <section className="container-shell">
        <div className="surface-card flex flex-col gap-6 p-10 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-3">
            <p className="eyebrow">Preview Before Purchase</p>
            <h2 className="font-[family-name:var(--font-display)] text-3xl font-bold tracking-[0.04em] text-slate-900">
              Guests can preview selected modules, sample slides, and sample exam questions.
            </h2>
            <p className="max-w-3xl text-sm leading-7 text-slate-600">
              The public preview area makes it easy for potential learners and
              company buyers to inspect the training style before purchasing paid
              access.
            </p>
          </div>
          <Link
            href="/preview"
            className="rounded-full bg-[color:var(--accent)] px-6 py-4 text-sm font-semibold text-white transition hover:brightness-95"
          >
            Open guest preview
          </Link>
        </div>
      </section>
    </div>
  );
}
