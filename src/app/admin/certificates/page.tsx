import Link from "next/link";
import { SectionHeading } from "@/components/section-heading";
import { prisma } from "@/lib/prisma";
import { dateFormatter } from "@/lib/utils";

export default async function AdminCertificatesPage() {
  const certificates = await prisma.certificate.findMany({
    include: {
      user: true,
      course: true,
      module: true,
    },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="space-y-6">
      <SectionHeading eyebrow="Certificates" title="Issued certificate records" description="Review issued certificates, download PDFs, and verify course or module completions." />
      <div className="grid gap-4">
        {certificates.map((certificate) => (
          <article key={certificate.id} className="surface-card flex items-center justify-between gap-4 p-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{certificate.user.firstName} {certificate.user.lastName}</h2>
              <p className="mt-2 text-sm text-slate-600">
                {certificate.module?.title || certificate.course?.title} • {certificate.certificateNumber} • {dateFormatter(certificate.issuedAt)}
              </p>
            </div>
            <Link href={`/api/certificates/${certificate.id}/download`} className="rounded-full border border-[color:var(--border)] px-4 py-2 text-sm font-semibold text-slate-700">
              Download
            </Link>
          </article>
        ))}
      </div>
    </div>
  );
}
