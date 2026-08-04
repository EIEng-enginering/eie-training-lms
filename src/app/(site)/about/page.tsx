import { SectionHeading } from "@/components/section-heading";

export default function AboutPage() {
  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading
        eyebrow="About EIE Training"
        title="Professional training from Enhance Integration Engineering Pty Ltd."
        description="EIE Training extends Enhance Integration Engineering’s professional engineering services into structured online learning for process safety and operational risk management."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        {[
          "Engineering-led training design grounded in process safety practice.",
          "Corporate-ready delivery model supporting individuals, teams, and enterprise licences.",
          "Structured assessments, progress tracking, and branded completion certificates.",
        ].map((point) => (
          <article key={point} className="surface-card p-8 text-sm leading-7 text-slate-600">
            {point}
          </article>
        ))}
      </div>
    </div>
  );
}
