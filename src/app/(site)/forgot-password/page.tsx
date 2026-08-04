import { requestPasswordResetAction } from "@/actions/auth-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;

  return (
    <div className="container-shell grid gap-10 py-16 lg:grid-cols-[0.8fr_1.2fr]">
      <SectionHeading
        eyebrow="Password Reset"
        title="Request a password reset email."
        description="A secure reset link will be sent using the configured email transport, or captured in the local development mailbox when SMTP is not configured."
      />
      <div className="surface-card p-8">
        <form action={requestPasswordResetAction} className="grid gap-5">
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Email
            <input name="email" type="email" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <SubmitButton label="Send reset link" pendingLabel="Sending..." />
        </form>
        {params.sent ? (
          <p className="mt-6 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            If an account exists for that email, a reset link has been sent.
          </p>
        ) : null}
      </div>
    </div>
  );
}
