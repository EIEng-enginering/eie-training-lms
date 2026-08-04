import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/tokens";
import { SectionHeading } from "@/components/section-heading";

export default async function VerifyRegistrationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const token = params.token;
  let verified = false;

  if (token) {
    const tokenRecord = await prisma.emailVerificationToken.findUnique({
      where: { token: hashToken(token) },
    });

    if (tokenRecord && tokenRecord.expiresAt > new Date() && !tokenRecord.consumedAt) {
      const now = new Date();
      await prisma.$transaction([
        prisma.user.update({
          where: { id: tokenRecord.userId },
          data: {
            accountStatus: "ACTIVE",
            emailVerifiedAt: now,
          },
        }),
        prisma.emailVerificationToken.update({
          where: { id: tokenRecord.id },
          data: { consumedAt: now },
        }),
        prisma.emailVerificationToken.updateMany({
          where: {
            userId: tokenRecord.userId,
            id: { not: tokenRecord.id },
            consumedAt: null,
          },
          data: { consumedAt: now },
        }),
      ]);
      verified = true;
    }
  }

  return (
    <div className="container-shell py-16">
      <div className="surface-card max-w-3xl p-10">
        <SectionHeading
          eyebrow="Email Verification"
          title={verified ? "Your email has been verified." : "Verification link is invalid or expired."}
          description={
            verified
              ? "You can now sign in and access the EIE Training platform."
              : "Request a fresh verification email from the login page if you still need to activate your account."
          }
        />
        <div className="mt-8">
          <Link
            href="/login"
            className="rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
          >
            Go to login
          </Link>
        </div>
      </div>
    </div>
  );
}
