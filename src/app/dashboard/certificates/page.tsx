import Link from "next/link";
import { SectionHeading } from "@/components/section-heading";
import { getStudentDashboard } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { dateFormatter } from "@/lib/utils";

export default async function DashboardCertificatesPage() {
  const user = await requireUser();
  const dashboard = await getStudentDashboard(user.id);

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="Certificates"
        title="Your issued certificates."
        description="Certificates are generated as branded PDFs after successful completion and remain verifiable through the public verification route."
      />
      <div className="grid gap-4">
        {dashboard?.certificates.map((certificate) => (
          <article key={certificate.id} className="surface-card flex items-center justify-between gap-4 p-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {certificate.module?.title || certificate.course?.title || "Certificate"}
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Issued {dateFormatter(certificate.issuedAt)} • {certificate.certificateNumber}
              </p>
            </div>
            <Link
              href={`/api/certificates/${certificate.id}/download`}
              className="rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white"
            >
              Download PDF
            </Link>
          </article>
        ))}
      </div>
    </div>
  );
}
