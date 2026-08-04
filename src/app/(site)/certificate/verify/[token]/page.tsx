import { notFound } from "next/navigation";
import { SectionHeading } from "@/components/section-heading";
import { prisma } from "@/lib/prisma";
import { dateFormatter } from "@/lib/utils";

export default async function CertificateVerifyPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const certificate = await prisma.certificate.findUnique({
    where: { verificationToken: token },
    include: {
      user: true,
      course: true,
      module: true,
    },
  });

  if (!certificate) {
    notFound();
  }

  return (
    <div className="container-shell py-16">
      <div className="surface-card p-10">
        <SectionHeading
          eyebrow="Certificate Verification"
          title="Certificate record located."
          description="Use the details below to verify the certificate issued by EIE Training."
        />
        <div className="mt-8 grid gap-4 text-sm text-slate-600 sm:grid-cols-2">
          <div className="rounded-2xl bg-slate-50 p-5">
            <p className="font-semibold text-slate-900">Certificate Number</p>
            <p className="mt-2">{certificate.certificateNumber}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-5">
            <p className="font-semibold text-slate-900">Student</p>
            <p className="mt-2">{certificate.user.firstName} {certificate.user.lastName}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-5">
            <p className="font-semibold text-slate-900">Issued</p>
            <p className="mt-2">{dateFormatter(certificate.issuedAt)}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-5">
            <p className="font-semibold text-slate-900">Training Item</p>
            <p className="mt-2">{certificate.module?.title || certificate.course?.title || "Course completion"}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
