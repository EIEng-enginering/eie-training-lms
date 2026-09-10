import Link from "next/link";
import { SectionHeading } from "@/components/section-heading";
import { currentPricingOffer } from "@/lib/pricing";
import { siteConfig } from "@/lib/site";

const brochureHref = "/brochures/eie-short-course-brochure.pdf";
const heroImage = "/short-courses/front.png";

const valuePoints = [
  {
    title: "Mix & Match Modules",
    copy: "Choose and combine proven modules to meet specific training requirements for teams, sites, projects, or refresher programs.",
  },
  {
    title: "Industry Focused",
    copy: "Designed for oil and gas, LNG, petrochemical and chemical operations where process safety decisions must stand up in practice.",
  },
  {
    title: "Practical & Applicable",
    copy: "Real-world examples, case studies and hands-on activities help learners apply the material immediately in the workplace.",
  },
  {
    title: "Build Capability",
    copy: "Strengthen technical knowledge, improve operational performance and support a stronger process safety culture.",
  },
];

const moduleAreas = [
  "Process safety fundamentals",
  "Cyber-process safety and OT safeguards",
  "Hazard identification and HAZID",
  "HAZOP and study participation",
  "LOPA and risk reduction",
  "Formal safety assessment",
  "Safety case and safety report support",
  "Major accident events and barriers",
  "Permit to work, confined space and gas testing",
  "Management of change",
  "Incident investigation and learning",
];

const courseShowcase = [
  {
    title: "Introduction to Process Safety",
    category: "Process Safety Fundamentals",
    image: "/short-courses/process-safety.png",
    href: "/courses/introduction-to-process-safety",
  },
  {
    title: "Process Hazard Awareness",
    category: "Process Safety Fundamentals",
    image: "/short-courses/process-hazard-awareness.png",
    href: "/courses/process-hazard-awareness",
  },
  {
    title: "Introduction to Human Factors in Process Safety",
    category: "Leadership, Safety Culture & Human Factors",
    image: "/short-courses/human-factors-process-safety.png",
    href: "/courses/introduction-to-human-factors-in-process-safety",
  },
  {
    title: "Consequences of Major Hazard Events",
    category: "Process Safety Fundamentals",
    image: "/short-courses/consequences.png",
    href: "/courses/consequences-of-major-hazard-events",
  },
  {
    title: "Escape, Evacuation, Rescue and Temporary Refuge",
    category: "Process Safety Fundamentals",
    image: "/short-courses/eeratr.png",
    href: "/courses/introduction-to-escape-evacuation-rescue-and-temporary-refuge-assessment",
  },
  {
    title: "Emergency Protection Systems",
    category: "Process Safety Fundamentals",
    image: "/short-courses/emergency-protection-systems.png",
    href: "/courses/emergency-protection-systems-in-oil-and-gas-facilities",
  },
  {
    title: "Emergency Systems Survivability Assessment",
    category: "Process Safety Fundamentals",
    image: "/short-courses/essa.png",
    href: "/courses/introduction-to-emergency-systems-survivability-assessment",
  },
  {
    title: "Introduction to Hazard Identification and HAZID",
    category: "Process Safety Fundamentals",
    image: "/short-courses/hazid.png",
    href: "/courses/introduction-to-hazard-identification-and-hazid",
  },
  {
    title: "Introduction to HAZOP",
    category: "Short Course",
    image: "/short-courses/hazop.png",
    href: "/courses/introduction-to-hazop",
  },
  {
    title: "Quantitative Risk Assessment",
    category: "Risk and Assurance",
    image: "/short-courses/qra.png",
    href: "/courses/introduction-to-quantitative-risk-assessment",
  },
  {
    title: "Introduction to Fire and Explosion Assessment",
    category: "Process Safety Fundamentals",
    image: "/short-courses/fire-and-explosion-risk.png",
    href: "/courses/introduction-to-fire-and-explosion-assessment",
  },
  {
    title: "Non-Flammable Hazards Assessment",
    category: "Formal Safety Assessment",
    image: "/short-courses/nfha.png",
    href: "/courses/introduction-to-non-flammable-hazards-assessment",
  },
  {
    title: "Fire and Explosion Fundamentals",
    category: "Process Safety Fundamentals",
    image: "/short-courses/fire-and-explosion-fundamentals.png",
    href: "/courses/fire-and-explosion-fundamentals",
  },
  {
    title: "From Wellhead to Product",
    category: "Oil and Gas Fundamentals",
    image: "/short-courses/from-wellhead-to-product.png",
    href: "/courses/from-wellhead-to-product",
  },
  {
    title: "Global Oil Commodities",
    category: "Commercial & Market Fundamentals",
    image: "/short-courses/global-oil-commodities.png",
    href: "/courses/global-oil-commodities",
  },
  {
    title: "How Onshore Gas Plants Work",
    category: "Oil and Gas Fundamentals",
    image: "/short-courses/how-onshore-gas-plants-work.png",
    href: "/courses/how-onshore-gas-plants-work",
  },
  {
    title: "How Offshore Oil and Gas Facilities Work",
    category: "Engineering Fundamentals",
    image: "/short-courses/offshore-facilities.png",
    href: "/courses/how-offshore-oil-and-gas-facilities-work",
  },
  {
    title: "Learning from Offshore Process Accidents",
    category: "Offshore Process Safety",
    image: "/short-courses/process-accidents-offshore.png",
    href: "/courses/learning-from-offshore-process-accidents",
  },
  {
    title: "Introduction to Offshore Subsea Systems",
    category: "Offshore Subsea Fundamentals",
    image: "/short-courses/subsea.png",
    href: "/courses/introduction-to-offshore-subsea-systems",
  },
  {
    title: "Reading Process Drawings",
    category: "Engineering Fundamentals",
    image: "/short-courses/pids.png",
    href: "/courses/reading-process-drawings",
  },
  {
    title: "Emergent Airborne Drone Technology",
    category: "Digital Inspection & Emerging Technology",
    image: "/short-courses/emergent-airborne-drone-technology.png",
    href: "/courses/emergent-airborne-drone-technology",
  },
  {
    title: "How Industrial AI Actually Works",
    category: "Digital Inspection & Emerging Technology",
    image: "/short-courses/how-industrial-ai-actually-works.png",
    href: "/courses/how-industrial-ai-actually-works",
  },
  {
    title: "When the Control Room Can No Longer Be Trusted",
    category: "Cyber-Process Safety",
    image: "/short-courses/cyber-process-safety.png",
    href: "/courses/when-the-control-room-can-no-longer-be-trusted",
  },
  {
    title: "Safety Integrity Level Fundamentals",
    category: "Functional Safety Fundamentals",
    image: "/short-courses/sil.png",
    href: "/courses/safety-integrity-level-fundamentals",
  },
  {
    title: "Safe Plant Intervention",
    category: "Operations and Maintenance",
    image: "/short-courses/safe-plant-intervention.png",
    href: "/courses/safe-plant-intervention",
  },
  {
    title: "Performance Standards",
    category: "Risk and Assurance",
    image: "/short-courses/performance-standards.png",
    href: "/courses/introduction-to-performance-standards-in-the-fsa-process",
  },
  {
    title: "Offshore Facility Safety Cases in Australia",
    category: "Formal Safety Case Development",
    image: "/short-courses/offshore-facility-safety-cases-australia.png",
    href: "/courses/introduction-to-offshore-facility-safety-cases-in-australia",
  },
  {
    title: "Offshore Petroleum Safety Assurance in Thailand",
    category: "Formal Safety Case Development",
    image: "/short-courses/thailand-offshore-petroleum-safety-assurance.png",
    href: "/courses/offshore-petroleum-safety-assurance-in-thailand",
  },
  {
    title: "Offshore HSE Case and Safety Assurance in Malaysia",
    category: "Formal Safety Case Development",
    image: "/short-courses/malaysia-offshore-hse-case-safety-assurance.png",
    href: "/courses/offshore-hse-case-and-safety-assurance-in-malaysia",
  },
  {
    title: "Nigeria Upstream Petroleum Safety Case Regime",
    category: "Formal Safety Case Development",
    image: "/short-courses/nigeria-upstream-petroleum-safety-case-regime.png",
    href: "/courses/nigeria-upstream-petroleum-safety-case-regime",
  },
  {
    title: "Process Control Without the Mathematics",
    category: "Process Control Fundamentals",
    image: "/short-courses/process-control.png",
    href: "/courses/process-control-without-the-mathematics",
  },
];

const examplePackages = [
  {
    title: "Site Awareness Package",
    copy: "A compact program for operational teams needing shared language around process safety, major hazards and critical controls.",
  },
  {
    title: "Study Team Package",
    copy: "Focused preparation for personnel joining HAZID, HAZOP, LOPA or safety assessment workshops.",
  },
  {
    title: "Safety Case Package",
    copy: "A tailored pathway for teams developing, reviewing or maintaining formal safety case evidence.",
  },
];

export default function ShortCoursesPage() {
  const enquiryHref = `mailto:${siteConfig.supportEmail}?subject=${encodeURIComponent(
    "Short-course training enquiry",
  )}`;

  return (
    <div className="space-y-16 pb-20">
      <section className="border-b border-white/60 bg-white/70">
        <div className="container-shell grid gap-10 py-16 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div className="space-y-8">
            <span className="eyebrow">EIE Short Courses</span>
            <div className="space-y-5">
              <h1 className="max-w-4xl font-[family-name:var(--font-display)] text-5xl font-bold uppercase leading-[0.98] tracking-[0.04em] text-slate-950">
                Tailored courses for industry needs.
              </h1>
              <p className="max-w-2xl text-lg leading-8 text-slate-600">
                Mix and match proven modules to build the right training solution
                for process safety, risk management and formal safety case
                capability.
              </p>
            <p className="max-w-2xl text-base leading-8 text-slate-600">
              Practical short-course training aligned with the real challenges
              of oil and gas, LNG, petrochemical and chemical industries.
            </p>
            <p className="max-w-2xl text-sm font-semibold leading-7 text-[color:var(--primary)]">
              {currentPricingOffer.note} {currentPricingOffer.onsiteNote}
            </p>
            </div>
            <div className="flex flex-wrap gap-4">
              <a
                href={brochureHref}
                download
                className="rounded-full bg-[color:var(--primary)] px-6 py-4 text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
              >
                Download Course Brochure
              </a>
              <Link
                href="/contact?topic=short-courses"
                className="rounded-full border border-[color:var(--border)] bg-white/80 px-6 py-4 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
              >
                Discuss Your Training Needs
              </Link>
            </div>
          </div>
          <figure className="overflow-hidden rounded-md border border-[color:var(--border)] bg-white shadow-sm">
            <img
              src={heroImage}
              alt="EIE Short Courses promotional brochure cover"
              className="h-full max-h-[680px] w-full object-cover object-top"
            />
          </figure>
        </div>
      </section>

      <section className="container-shell space-y-10">
        <SectionHeading
          eyebrow="Training Value"
          title="Practical short courses shaped for technical teams."
          description="EIE short courses are built around flexible module selection, industry-relevant scenarios and clear workplace application."
        />
        <div className="grid gap-6 lg:grid-cols-4">
          {valuePoints.map((item) => (
            <article key={item.title} className="surface-card p-6">
              <h2 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.04em] text-slate-900">
                {item.title}
              </h2>
              <p className="mt-3 text-sm leading-7 text-slate-600">{item.copy}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="container-shell space-y-10">
        <SectionHeading
          eyebrow="Mix & Match"
          title="Build a short-course pathway from proven module areas."
          description="Short-course modules can be combined to match site risks, project needs, team experience and the level of technical depth required."
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {moduleAreas.map((area) => (
            <div key={area} className="rounded-md border border-[color:var(--border)] bg-white px-5 py-4 text-sm font-semibold text-slate-700">
              {area}
            </div>
          ))}
        </div>
      </section>

      <section className="container-shell space-y-10">
        <SectionHeading
          eyebrow="Module Showcase"
          title="Real short-course topics ready to shape into a program."
          description="These promotional sheets show the kind of focused three-hour modules that can be combined for in-house, public or live-online delivery."
        />
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {courseShowcase.map((course) => (
            <article key={course.title} className="surface-card overflow-hidden">
              <Link
                href={course.href || "/contact?topic=short-courses"}
                aria-label={
                  course.href
                    ? `View and buy ${course.title}`
                    : `Enquire about ${course.title}`
                }
                className="block aspect-[4/5] bg-white transition hover:brightness-95 focus:outline-none focus:ring-2 focus:ring-[color:var(--primary)] focus:ring-offset-2"
              >
                <img
                  src={course.image}
                  alt={`${course.title} promotional course sheet`}
                  loading="lazy"
                  className="h-full w-full object-contain"
                />
              </Link>
              <div className="border-t border-[color:var(--border)] p-6">
                <p className="eyebrow">{course.category}</p>
                <Link
                  href={course.href || "/contact?topic=short-courses"}
                  className="mt-3 block font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.04em] text-slate-900 transition hover:text-[color:var(--primary)]"
                >
                  {course.title}
                </Link>
                <Link
                  href={course.href || "/contact?topic=short-courses"}
                  className="mt-5 inline-flex rounded-full border border-[color:var(--border)] px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
                >
                  {course.href ? "View and buy" : "Enquire"}
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="container-shell space-y-10">
        <SectionHeading
          eyebrow="Example Packages"
          title="Start with a package, then tailor the module mix."
          description="These examples show how EIE can shape short-course delivery for different industry audiences. Final module selection can be confirmed during enquiry."
        />
        <div className="grid gap-6 lg:grid-cols-3">
          {examplePackages.map((item) => (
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
        <div className="surface-card flex flex-col gap-6 p-10 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-3">
            <p className="eyebrow">Course Uploads Coming Later</p>
            <h2 className="font-[family-name:var(--font-display)] text-3xl font-bold tracking-[0.04em] text-slate-900">
              Short-course delivery can be set up now, with module uploads added when ready.
            </h2>
            <p className="max-w-3xl text-sm leading-7 text-slate-600">
              This page supports brochure downloads, course enquiries and online
              purchase where a short course has been uploaded. In-house and
              on-site delivery pricing remains indicative until EIE confirms the
              scope, location, learner numbers and delivery requirements.
            </p>
          </div>
          <a
            href={enquiryHref}
            className="rounded-full bg-[color:var(--accent)] px-6 py-4 text-sm font-semibold text-white transition hover:brightness-95"
          >
            Email EIE About Short Courses
          </a>
        </div>
      </section>
    </div>
  );
}
